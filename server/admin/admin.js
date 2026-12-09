// Админ-панель: вход, сводка, поиск и фильтры, смена статуса, заметки, удаление.
// Всё, что пришло из заявок (имена, комментарии), вставляется ТОЛЬКО как текст (textContent / текстовые узлы) —
// чужой HTML из формы не может выполниться. innerHTML в этом файле не используется.
'use strict'

const PAGE_SIZE = 25
const REFRESH_MS = 45_000

const $ = (sel, root = document) => root.querySelector(sel)

const state = {
  csrf: '', user: '',
  statuses: [], tariffs: [],
  filters: { q: '', status: '', tariff: '' },
  page: 0, total: 0, items: [], stats: null,
  openId: null,
  seenNew: null, // сколько «новых» было при прошлой загрузке — чтобы заметить свежие заявки
}

// ───────── мелкие помощники ─────────

function h(tag, props, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue
    if (k === 'class') el.className = v
    else if (k === 'text') el.textContent = v
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid) // строки становятся текстовыми узлами
  return el
}

const fmtDate = (iso) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const statusLabel = (key) => state.statuses.find((s) => s.key === key)?.label || key
const priceText = (p) => (p === 0 ? 'Бесплатно' : `${p} ₽`)

let toastTimer
function toast(text, bad = false) {
  const el = $('#toast')
  el.textContent = text
  el.classList.toggle('bad', bad)
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { el.hidden = true }, 3500)
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'X-Admin-Panel': '1' } // подсказка серверу: не включать окно пароля браузера, у панели своя форма
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (method !== 'GET' && state.csrf) headers['X-CSRF-Token'] = state.csrf
  const res = await fetch(path, { method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) })
  let data = null
  try { data = await res.json() } catch { /* ответ без тела */ }
  if (res.status === 401 && path !== '/api/admin/login') { showLogin(); throw Object.assign(new Error('Нужно войти'), { status: 401 }) }
  if (!res.ok) throw Object.assign(new Error(data?.message || `Ошибка ${res.status}`), { status: res.status, data })
  return data
}

// ───────── вход и выход ─────────

// «Глаз» в поле пароля: показать набранное, чтобы проверить, нет ли опечатки
const pwInput = $('#login-form [name=password]')
const pwToggle = $('#toggle-password')

function setPasswordVisible(visible) {
  pwInput.type = visible ? 'text' : 'password'
  const label = visible ? 'Скрыть пароль' : 'Показать пароль'
  pwToggle.setAttribute('aria-pressed', String(visible))
  pwToggle.setAttribute('aria-label', label)
  pwToggle.title = label
  $('.eye', pwToggle).toggleAttribute('hidden', visible)
  $('.eye-off', pwToggle).toggleAttribute('hidden', !visible)
}
// мышь и касание не уводят фокус из поля: на телефоне не закрывается клавиатура, в поле остаётся курсор
pwToggle.addEventListener('mousedown', (e) => e.preventDefault())
pwToggle.addEventListener('click', () => setPasswordVisible(pwInput.type === 'password'))

function showLogin(message) {
  state.csrf = ''
  $('#app').hidden = true
  $('#detail').open && $('#detail').close()
  $('#login').hidden = false
  const err = $('#login-error')
  err.hidden = !message
  err.textContent = message || ''
  document.title = 'Вход — Панель администратора'
  if (message) { pwInput.focus(); pwInput.select() } // не вошли: пароль под рукой, чтобы поправить
  else { setPasswordVisible(false); $('#login-form [name=user]').focus() } // вышли или сессия истекла: показанный пароль снова скрыт
}

function applySession(info) {
  state.csrf = info.csrf
  state.user = info.user
  state.statuses = info.statuses
  state.tariffs = info.tariffs
  $('#whoami').textContent = info.user
}

async function showApp() {
  $('#login').hidden = true
  $('#app').hidden = false
  buildFilters()
  await refresh()
}

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const form = e.currentTarget
  const btn = $('button[type=submit]', form)
  btn.disabled = true
  try {
    const info = await api('/api/admin/login', { method: 'POST', body: { user: form.user.value.trim(), password: form.password.value } })
    form.password.value = ''
    setPasswordVisible(false)
    applySession(info)
    await showApp()
  } catch (err) {
    showLogin(err.status === 401 || err.status === 429 ? err.message : 'Не удалось войти. Проверьте соединение и попробуйте ещё раз.')
  } finally { btn.disabled = false }
})

$('#logout').addEventListener('click', async () => {
  try { await api('/api/admin/logout', { method: 'POST' }) } catch { /* всё равно показываем вход */ }
  showLogin()
})

// ───────── данные ─────────

function queryString(extra = {}) {
  const p = new URLSearchParams()
  const { q, status, tariff } = state.filters
  if (q) p.set('q', q)
  if (status) p.set('status', status)
  if (tariff) p.set('tariff', tariff)
  for (const [k, v] of Object.entries(extra)) p.set(k, v)
  const s = p.toString()
  return s ? `?${s}` : ''
}

async function refresh({ quiet = false } = {}) {
  try {
    const [list, stats] = await Promise.all([
      api(`/api/admin/applications${queryString({ limit: PAGE_SIZE, offset: state.page * PAGE_SIZE })}`),
      api('/api/admin/stats'),
    ])
    // выбрали страницу дальше, чем теперь есть заявок (после удаления или фильтра) — возвращаемся на последнюю
    if (!list.items.length && list.total > 0 && state.page > 0) { state.page = Math.max(0, Math.ceil(list.total / PAGE_SIZE) - 1); return refresh({ quiet }) }
    state.items = list.items
    state.total = list.total
    const prevNew = state.seenNew
    state.stats = stats
    state.seenNew = stats.byStatus.new || 0
    if (quiet && prevNew !== null && state.seenNew > prevNew) toast(`Новых заявок: +${state.seenNew - prevNew}`)
    render()
  } catch (err) {
    if (err.status !== 401 && !quiet) toast(err.message, true)
  }
}

// ───────── отрисовка ─────────

function render() {
  renderStats()
  renderRows()
  renderPager()
  $('#csv').href = `/api/admin/applications.csv${queryString()}`
  const n = state.stats?.byStatus.new || 0
  document.title = `${n ? `(${n}) ` : ''}Панель администратора — Свой ориентир`
}

function buildFilters() {
  const st = $('#f-status')
  st.replaceChildren(h('option', { value: '', text: 'Все статусы' }), ...state.statuses.map((s) => h('option', { value: s.key, text: s.label })))
  st.value = state.filters.status
  const tr = $('#f-tariff')
  tr.replaceChildren(h('option', { value: '', text: 'Все тарифы' }), ...state.tariffs.map((t) => h('option', { value: t.key, text: t.title })))
  tr.value = state.filters.tariff
  $('#q').value = state.filters.q
}

function renderStats() {
  const s = state.stats
  if (!s) return
  const card = (label, n, { status, attention, sub } = {}) => {
    const pressed = status !== undefined && state.filters.status === status
    return h('button', { class: `stat${attention && n ? ' attention' : ''}`, type: 'button', 'aria-pressed': status === undefined ? null : String(pressed), onclick: () => { if (status !== undefined) setFilter('status', pressed ? '' : status) } },
      h('span', { class: 'stat-n', text: String(n) }), h('span', { class: 'stat-l', text: label }), sub ? h('span', { class: 'stat-sub', text: sub }) : null)
  }
  $('#stats').replaceChildren(
    card('Всего заявок', s.total, { status: '', sub: `за сутки: ${s.last24h} · за неделю: ${s.last7d}` }),
    ...state.statuses.map((st) => card(st.label, s.byStatus[st.key] || 0, { status: st.key, attention: st.key === 'new' })),
  )
}

function contactNode(contact) {
  const href = contact.includes('@') ? `mailto:${contact}` : `tel:${(contact.trim().startsWith('+') ? '+' : '') + contact.replace(/\D/g, '')}`
  return h('a', { class: 'contact', href, text: contact, onclick: (e) => e.stopPropagation() })
}

function statusSelect(item) {
  const sel = h('select', { class: `status-select s-${item.status}`, 'aria-label': `Статус заявки №${item.id}`, onclick: (e) => e.stopPropagation() },
    ...state.statuses.map((s) => h('option', { value: s.key, text: s.label })))
  sel.value = item.status
  sel.addEventListener('change', async () => {
    const prev = item.status
    try {
      const { item: saved } = await api(`/api/admin/applications/${item.id}`, { method: 'PATCH', body: { status: sel.value } })
      Object.assign(item, saved)
      toast(`Заявка №${item.id}: ${statusLabel(item.status)}`)
      await refresh({ quiet: true })
    } catch (err) {
      sel.value = prev
      if (err.status !== 401) toast(err.message, true)
    }
  })
  return sel
}

function renderRows() {
  const tbody = $('#rows')
  const filtered = state.filters.q || state.filters.status || state.filters.tariff
  $('#empty').hidden = state.items.length > 0
  $('#empty').textContent = filtered ? 'Ничего не найдено. Измените поиск или фильтры.' : 'Заявок пока нет. Как только кто-то запишется через сайт, заявка появится здесь.'
  $('#table').hidden = state.items.length === 0
  tbody.replaceChildren(...state.items.map((it) => h('tr', { class: it.status === 'new' ? 'is-new' : '', tabindex: '0', onclick: () => openDetail(it.id), onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) openDetail(it.id) } },
    h('td', { class: 'num', 'data-label': '№', text: String(it.id) }),
    h('td', { class: 'date', 'data-label': 'Дата', text: fmtDate(it.createdAt) }),
    h('td', { class: 'name', 'data-label': 'Имя', text: it.name }),
    h('td', { 'data-label': 'Контакт' }, contactNode(it.contact)),
    h('td', { 'data-label': 'Тариф' }, h('span', { class: 'tariff-chip', text: it.tariff?.title || '—' })),
    h('td', { 'data-label': 'Статус' }, statusSelect(it)),
    h('td', { class: 'note', 'data-label': 'Заметка' }, it.note ? h('span', { class: 'clip', text: it.note }) : null),
  )))
}

function renderPager() {
  const from = state.total ? state.page * PAGE_SIZE + 1 : 0
  const to = Math.min(state.total, (state.page + 1) * PAGE_SIZE)
  $('#range').textContent = state.total ? `${from}–${to} из ${state.total}` : ''
  $('#prev').disabled = state.page === 0
  $('#next').disabled = to >= state.total
}

// ───────── поиск и фильтры ─────────

function setFilter(key, value) {
  state.filters[key] = value
  state.page = 0
  buildFilters()
  refresh()
}

let searchTimer
$('#q').addEventListener('input', (e) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => { state.filters.q = e.target.value.trim(); state.page = 0; refresh() }, 300)
})
$('#f-status').addEventListener('change', (e) => setFilter('status', e.target.value))
$('#f-tariff').addEventListener('change', (e) => setFilter('tariff', e.target.value))
$('#refresh').addEventListener('click', () => refresh())
$('#prev').addEventListener('click', () => { state.page = Math.max(0, state.page - 1); refresh() })
$('#next').addEventListener('click', () => { state.page += 1; refresh() })

// ───────── карточка заявки ─────────

const dlg = $('#detail')

function openDetail(id) {
  const it = state.items.find((x) => x.id === id)
  if (!it) return
  state.openId = id
  $('#d-title').textContent = `Заявка №${it.id}`
  const row = (label, content) => h('div', null, h('dt', { text: label }), h('dd', null, content))
  $('#d-fields').replaceChildren(...[
    row('Получена', fmtDate(it.createdAt)),
    row('Тариф', `${it.tariff?.title || '—'} — ${priceText(it.price)}`),
    row('Имя', it.name),
    row('Контакт', contactNode(it.contact)),
    row('Комментарий', it.comment || '—'),
    row('Согласие на данные', it.consentAt ? fmtDate(it.consentAt) : it.consent ? 'да' : 'нет'),
    it.updatedAt ? row('Изменена', fmtDate(it.updatedAt)) : null,
  ].filter(Boolean)) // replaceChildren превращает null в текст «null», поэтому пустые элементы убираем
  const sel = $('#d-status')
  sel.replaceChildren(...state.statuses.map((s) => h('option', { value: s.key, text: s.label })))
  sel.value = it.status
  $('#d-note').value = it.note || ''
  $('#d-error').hidden = true
  $('#d-confirm').hidden = true
  $('#d-delete').hidden = false
  $('#d-confirm-id').textContent = String(it.id)
  dlg.showModal()
}

const closeDetail = () => { dlg.close(); state.openId = null }
$('#d-close').addEventListener('click', closeDetail)
dlg.addEventListener('click', (e) => { if (e.target === dlg) closeDetail() }) // клик по затемнению
dlg.addEventListener('close', () => { state.openId = null })

$('#detail-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const id = state.openId
  if (id == null) return
  const btn = $('#d-save')
  btn.disabled = true
  try {
    await api(`/api/admin/applications/${id}`, { method: 'PATCH', body: { status: $('#d-status').value, note: $('#d-note').value } })
    closeDetail()
    toast(`Заявка №${id} сохранена`)
    await refresh({ quiet: true })
  } catch (err) {
    if (err.status === 401) return
    const e2 = $('#d-error')
    e2.textContent = err.data?.fields ? Object.values(err.data.fields).join('. ') : err.message
    e2.hidden = false
  } finally { btn.disabled = false }
})

$('#d-delete').addEventListener('click', () => { $('#d-confirm').hidden = false; $('#d-delete').hidden = true; $('#d-delete-no').focus() })
$('#d-delete-no').addEventListener('click', () => { $('#d-confirm').hidden = true; $('#d-delete').hidden = false })
$('#d-delete-yes').addEventListener('click', async () => {
  const id = state.openId
  if (id == null) return
  try {
    await api(`/api/admin/applications/${id}`, { method: 'DELETE' })
    closeDetail()
    toast(`Заявка №${id} удалена`)
    await refresh({ quiet: true })
  } catch (err) {
    if (err.status === 401) return
    const e2 = $('#d-error')
    e2.textContent = err.message
    e2.hidden = false
  }
})

// ───────── автообновление и запуск ─────────

// раз в 45 с подтягиваем новое, пока вкладка открыта и карточка не редактируется
setInterval(() => {
  if (document.hidden || dlg.open || $('#app').hidden) return
  refresh({ quiet: true })
}, REFRESH_MS)
document.addEventListener('visibilitychange', () => { if (!document.hidden && !dlg.open && !$('#app').hidden) refresh({ quiet: true }) })

;(async function boot() {
  try {
    const info = await api('/api/admin/session')
    applySession(info)
    await showApp()
  } catch (err) {
    if (err.status !== 401) showLogin('Админ-панель недоступна: ' + err.message)
    // при 401 api() уже показал форму входа
  }
})()
