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
  contentTab: null, // данные вкладки «Контент сайта»: { palette, sections }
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
  setTab(location.hash === '#content' ? 'content' : 'apps') // вернулись по ссылке с открытым «Контентом»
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

// ───────── вкладки панели ─────────

const tabs = [...document.querySelectorAll('.tab')]

function setTab(name) {
  for (const t of tabs) t.setAttribute('aria-selected', String(t.dataset.tab === name))
  $('#tab-apps').hidden = name !== 'apps'
  $('#tab-content').hidden = name !== 'content'
  if (name === 'content' && !state.contentTab) loadContent() // первый раз при открытии вкладки, дальше — после правок
  try { history.replaceState(null, '', name === 'content' ? '#content' : location.pathname + location.search) } catch { /* ignore */ }
}
tabs.forEach((t) => t.addEventListener('click', () => setTab(t.dataset.tab)))

// ───────── контент сайта: разделы страницы и их окна ─────────

async function loadContent() {
  try {
    state.contentTab = await api('/api/admin/content')
    renderContent()
  } catch (err) {
    if (err.status !== 401) toast(err.message, true)
  }
}

// свёрнутые разделы помнятся между визитами панели — каждый раскрывается своим «шевроном»
const COLLAPSE_KEY = 'so-admin-collapsed-sections'
let dragendHandler = null
const readCollapsed = () => { try { return new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]')) } catch { return new Set() } }
const writeCollapsed = (set) => { try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...set])) } catch { /* ignore */ } }

async function renderContent() {
  const { palette, sections, pages, deletedPages, letters, terms, tariffs, tariffIntro, intro, privacy } = state.contentTab
  const colorOptions = () => palette.map((p) => h('option', { value: p.key, text: p.label }))
  const hexOf = (key) => palette.find((p) => p.key === key)?.hex || '#2d4b46'

  // подсказки к разделам, у которых есть особенности
  const PAGE_NOTES = {
    handy: 'Заголовок «Подручный» на странице нарисован картинкой — переименование меняет пункт меню, а не сам заголовок.',
    glossary: 'Ниже — весь алфавит сайта: наполните термины по каждой букве. Окна-разделы, если добавить, встанут под алфавитом.',
    tariffs: 'Ниже — текст и карточки тарифов. Окна-разделы, если добавить, встанут под карточками.',
  }

  // действия с разделами страницы: после успеха вкладка перезагружается целиком
  const fail = (ex) => { if (ex.status !== 401) toast(Object.values(ex.data?.fields || {})[0] || ex.message, true) }

  const movePage = async (key, dir) => {
    const order = pages.map((p) => p.key)
    const i = order.indexOf(key)
    if (i < 0 || i + dir < 0 || i + dir >= order.length) return
    ;[order[i], order[i + dir]] = [order[i + dir], order[i]]
    try {
      await api('/api/admin/pages', { method: 'PUT', body: { order } })
      toast('Порядок разделов сохранён')
      await loadContent()
    } catch (ex) { fail(ex) }
  }

  const setPageHidden = async (p, hidden) => {
    try {
      await api(`/api/admin/pages/${p.key}`, { method: 'PUT', body: { hidden } })
      toast(hidden ? `Раздел «${p.title}» скрыт с сайта` : `Раздел «${p.title}» снова виден на сайте`)
      await loadContent()
    } catch (ex) { fail(ex) }
  }

  const restorePage = async (p) => {
    try {
      await api(`/api/admin/pages/${p.key}/restore`, { method: 'POST' })
      toast(`Раздел «${p.title}» восстановлен на сайте`)
      await loadContent()
    } catch (ex) { fail(ex) }
  }

  // ── перетаскивание разделов: маркеры «до/после» на группах ──
  let dragKey = null
  const clearDropMarks = () => $('#tab-content').querySelectorAll('.drop-before, .drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'))
  // слушатель на dragend живёт один — при перерисовке вкладки старый снимается
  if (dragendHandler) document.removeEventListener('dragend', dragendHandler)
  dragendHandler = clearDropMarks
  document.addEventListener('dragend', dragendHandler)

  // ── одна карточка окна: добавление (s == null) или правка существующего окна-раздела ──
  // presetPage — раздел, у которого нажали «+ Добавить»; onCancel закрывает форму добавления
  const windowCard = (s, presetPage, onCancel) => {
    const isAdd = !s
    const err = h('p', { class: 'error', role: 'alert', hidden: '' })
    const title = h('input', { name: 'title', maxlength: '120', required: true, placeholder: isAdd ? 'Например: Ответы на частые вопросы' : undefined, value: s?.title || '' })
    const color = h('select', { name: 'color', 'aria-label': 'Цвет окна' }, ...colorOptions())
    color.value = palette.some((p) => p.key === s?.color) ? s?.color : palette[0].key
    // раздел, в котором живёт окно. Окно из удалённого раздела не переставляем:
    // сначала раздел нужно восстановить
    const inActive = isAdd || pages.some((x) => x.key === s.page)
    const pageSel = inActive ? h('select', { name: 'page', 'aria-label': 'Раздел, в котором живёт окно' }, ...pages.map((p) => h('option', { value: p.key, text: p.title }))) : null
    if (pageSel) pageSel.value = pages.some((x) => x.key === s?.page) ? s.page : (presetPage && pages.some((x) => x.key === presetPage) ? presetPage : pages[0]?.key)
    const text = h('textarea', { name: 'text', rows: '5', required: true, placeholder: 'Каждая строка — отдельный абзац на сайте. Пустая строка пропускается.' })
    text.value = s ? s.text.join('\n') : ''

    const save = async (e) => {
      e.preventDefault()
      const btn = e.currentTarget.querySelector('button[type=submit]')
      btn.disabled = true
      err.hidden = true
      try {
        const body = { title: title.value, color: color.value, text: text.value }
        if (pageSel) body.page = pageSel.value
        if (isAdd) {
          const res = await api('/api/admin/content', { method: 'POST', body })
          const where = pages.find((p) => p.key === res.section.page)
          toast(`Окно «${res.section.title}» добавлено в раздел «${where?.title || res.section.page}» — папка появится на сайте`)
        } else {
          const { section } = await api(`/api/admin/content/${s.key}`, { method: 'PUT', body })
          toast(`Окно «${section.title}» сохранено`)
        }
        await loadContent()
      } catch (ex) {
        if (ex.status === 401) return
        err.textContent = Object.values(ex.data?.fields || {}).join('. ') || ex.message
        err.hidden = false
      } finally { btn.disabled = false }
    }

    let delBtn = null
    let confirmBox = null
    if (s && !s.builtin) {
      const yes = async () => {
        try {
          await api(`/api/admin/content/${s.key}`, { method: 'DELETE' })
          toast(`Окно «${s.title}» удалено с сайта`)
          await loadContent()
        } catch (ex) {
          if (ex.status === 401) return
          err.textContent = Object.values(ex.data?.fields || {})[0] || ex.message
          err.hidden = false
          confirmBox.hidden = true
          delBtn.hidden = false
        }
      }
      delBtn = h('button', { class: 'btn danger', type: 'button', text: 'Удалить окно…', onclick: () => { confirmBox.hidden = false; delBtn.hidden = true; confirmBox.querySelector('.btn.danger').focus() } })
      confirmBox = h('div', { class: 'confirm', hidden: '' },
        h('p', { text: `Окно «${s.title}» исчезнет с сайта безвозвратно. Заявки это не затрагивает.` }),
        h('button', { class: 'btn danger', type: 'button', text: 'Да, удалить', onclick: yes }),
        h('button', { class: 'btn', type: 'button', text: 'Отмена', onclick: () => { confirmBox.hidden = true; delBtn.hidden = false } }),
      )
    }

    return h('form', { class: `card content-card${isAdd ? ' add' : ''}`, onsubmit: save },
      h('div', { class: 'cc-head' },
        isAdd
          ? h('h2', { text: 'Новое окно-раздел' })
          : [h('h2', null, s.title, h('span', { class: 'cc-key', text: `#${s.key}${s.builtin ? ' · зашитое' : ' · добавлено в панели'}` }))],
      ),
      h('div', { class: 'cc-row' },
        h('label', null, 'Название', title),
        h('label', null, 'Цвет окна', color),
        pageSel ? h('label', null, 'Раздел', pageSel) : h('p', { class: 'hint muted', text: 'Раздел удалён с сайта — окно вернётся на место после его восстановления' }),
      ),
      h('label', null, 'Текст — каждая строка станет абзацем на сайте', text),
      s?.key === 'video' ? h('p', { class: 'hint muted', text: 'Это окно показывает список видеофайлов из папки videos, поэтому текст не используется — применяются только название и цвет окна.' }) : null,
      err,
      h('div', { class: 'detail-actions' },
        h('button', { class: 'btn primary', type: 'submit', text: isAdd ? 'Добавить окно' : 'Сохранить' }),
        isAdd && onCancel ? h('button', { class: 'btn', type: 'button', text: 'Отмена', onclick: onCancel }) : null,
        h('span', { class: 'spacer' }),
        s && !s.builtin ? delBtn : h('span', { class: 'muted cc-builtin', text: s && s.builtin ? 'Зашитое на сайте окно: можно править, нельзя удалить' : '' }),
      ),
      confirmBox || null,
    )
  }

  // ── кнопка «+ Добавить» на всю ширину внизу раздела ──
  const addWindowButton = (p) => {
    const btn = h('button', { class: 'add-window', type: 'button', text: '+ Добавить' })
    const open = () => {
      const cancel = () => { form.remove(); btn.hidden = false }
      const form = windowCard(null, p.key, cancel)
      btn.hidden = true
      btn.after(form)
      form.querySelector('input[name=title]').focus()
      form.scrollIntoView({ block: 'nearest', behavior: 'auto' })
    }
    btn.addEventListener('click', open)
    return btn
  }

  // ── глоссарий: весь алфавит сайта с наполнением по каждой букве ──
  const glossaryBody = () => {
    const chips = []
    const editor = h('div', { class: 'gl-editor' })
    let openLetter = null

    const syncChips = () => chips.forEach(({ letter, el }) => {
      el.classList.toggle('is-open', openLetter === letter)
      el.setAttribute('aria-pressed', String(openLetter === letter))
    })

    const openEditor = (letter) => {
      if (openLetter === letter) { openLetter = null; editor.replaceChildren(); syncChips(); return }
      openLetter = letter
      syncChips()
      const err = h('p', { class: 'error', role: 'alert', hidden: '' })
      const rows = h('div', { class: 'gl-rows' })
      const list = (terms[letter] || []).map((t) => ({ ...t }))
      if (!list.length) list.push({ term: '', text: '' })

      const makeRow = (t) => {
        const term = h('input', { value: t.term, maxlength: '120', placeholder: 'Термин', 'aria-label': 'Термин' })
        const def = h('textarea', { rows: '2', maxlength: '2000', placeholder: 'Определение — покажется в окне буквы на сайте', 'aria-label': 'Определение термина' })
        def.value = t.text
        const row = h('div', { class: 'gl-row' },
          term, def,
          h('button', { class: 'btn small danger', type: 'button', text: 'Удалить', onclick: () => { row.remove(); if (!rows.children.length) rows.append(makeRow({ term: '', text: '' })) } }),
        )
        return row
      }
      for (const t of list) rows.append(makeRow(t))

      const save = async () => {
        const items = [...rows.children].map((r) => ({
          term: r.querySelector('input').value.trim(),
          text: r.querySelector('textarea').value.trim(),
        })).filter((x) => x.term || x.text)
        try {
          const res = await api(`/api/admin/terms/${encodeURIComponent(letter)}`, { method: 'PUT', body: { terms: items } })
          toast(`Буква «${letter}»: ${res.terms.length ? `сохранено терминов — ${res.terms.length}` : 'терминов нет'}`)
          await loadContent()
        } catch (ex) {
          if (ex.status === 401) return
          err.textContent = Object.values(ex.data?.fields || {})[0] || ex.message
          err.hidden = false
        }
      }

      editor.replaceChildren(
        h('h3', { text: `Термины на букву «${letter}»` }),
        err,
        rows,
        h('button', { class: 'btn', type: 'button', text: '+ Добавить термин', onclick: () => rows.append(makeRow({ term: '', text: '' })) }),
        h('div', { class: 'detail-actions' },
          h('button', { class: 'btn primary', type: 'button', text: 'Сохранить', onclick: save }),
          h('button', { class: 'btn', type: 'button', text: 'Закрыть', onclick: () => { openLetter = null; editor.replaceChildren(); syncChips() } }),
        ),
      )
      editor.scrollIntoView({ block: 'nearest', behavior: 'auto' })
    }

    const box = h('div', { class: 'gl-wrap' },
      h('p', { class: 'hint muted', text: 'Весь алфавит сайта — как на странице глоссария. Нажмите букву и наполните её терминами; счётчик показывает, сколько уже есть.' }),
      h('div', { class: 'gl-letters', role: 'group', 'aria-label': 'Буквы алфавита' },
        ...letters.map((letter) => {
          const count = (terms[letter] || []).length
          const el = h('button', { class: `gl-chip${count ? ' has-terms' : ''}`, type: 'button', title: count ? `${count} терм.` : 'Терминов ещё нет', 'aria-pressed': 'false', onclick: () => openEditor(letter) },
            h('span', { class: 'gl-letter', text: letter }),
            count ? h('span', { class: 'gl-count', text: String(count) }) : null,
          )
          chips.push({ letter, el })
          return el
        }),
      ),
      editor,
    )
    return box
  }

  // ── тарифы: текст раздела, замена фото и карточки тарифов ──
  const tariffsBody = () => {
    const err = h('p', { class: 'error', role: 'alert', hidden: '' })

    const text = h('textarea', { rows: '3', placeholder: 'Каждая строка — абзац.' })
    text.value = tariffIntro.text.join('\n')
    const listTitle = h('input', { value: tariffIntro.listTitle, maxlength: '120', 'aria-label': 'Заголовок списка' })
    const list = h('textarea', { rows: '4', placeholder: 'Каждая строка — пункт списка.' })
    list.value = tariffIntro.list.join('\n')
    const outro = h('textarea', { rows: '2' })
    outro.value = tariffIntro.outro.join('\n')

    // фото раздела: загруженное хранится на сервере, иначе — картинка из сборки сайта
    const photoErr = h('p', { class: 'error', role: 'alert', hidden: '' })
    const preview = h('img', { class: 'tg-photo', alt: 'Фото раздела «Тарифы»' })
    if (tariffIntro.photo) preview.src = tariffIntro.photo
    const file = h('input', { type: 'file', class: 'tg-file', accept: 'image/png,image/jpeg,image/webp,image/gif', 'aria-label': 'Заменить изображение' })
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0]
      if (!f) return
      photoErr.hidden = true
      if (f.size > 3 * 1024 * 1024) { photoErr.textContent = 'Файл больше 3 МБ — выберите поменьше'; photoErr.hidden = false; file.value = ''; return }
      const dataUrl = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('read')); r.readAsDataURL(f) }).catch(() => null)
      if (!dataUrl) { photoErr.textContent = 'Не удалось прочитать файл'; photoErr.hidden = false; return }
      try {
        const res = await api('/api/admin/media', { method: 'POST', body: { name: 'tariffs-photo', dataUrl } })
        await api('/api/admin/tariff-intro', { method: 'PUT', body: { photo: res.url } })
        toast('Фото раздела «Тарифы» заменено')
        await loadContent()
      } catch (ex) {
        if (ex.status === 401) return
        photoErr.textContent = Object.values(ex.data?.fields || {})[0] || ex.message
        photoErr.hidden = false
      } finally { file.value = '' }
    })

    const saveIntro = async () => {
      err.hidden = true
      try {
        await api('/api/admin/tariff-intro', { method: 'PUT', body: { text: text.value, listTitle: listTitle.value, list: list.value, outro: outro.value } })
        toast('Текст раздела «Тарифы» сохранён')
        await loadContent()
      } catch (ex) {
        if (ex.status === 401) return
        err.textContent = Object.values(ex.data?.fields || {}).join('. ') || ex.message
        err.hidden = false
      }
    }

    // карточка тарифа: название, цена, описание, пункты, плашка и цвет
    const tariffForm = (t) => {
      const terr = h('p', { class: 'error', role: 'alert', hidden: '' })
      const title = h('input', { value: t.title, maxlength: '120', required: true, 'aria-label': 'Название тарифа' })
      const price = h('input', { type: 'number', min: '0', max: '1000000', step: '1', value: String(t.price), 'aria-label': 'Цена тарифа, ₽' })
      const descr = h('input', { value: t.intro, maxlength: '300', 'aria-label': 'Короткое описание' })
      const items = h('textarea', { rows: '4', placeholder: 'Каждая строка — пункт.' })
      items.value = t.items.join('\n')
      const badge = h('input', { value: t.badge || '', maxlength: '120', placeholder: 'Необязательная плашка на карточке', 'aria-label': 'Плашка' })
      const color = h('select', { 'aria-label': 'Цвет карточки' }, ...colorOptions())
      color.value = palette.some((p) => p.key === t.color) ? t.color : 'green'
      const save = async () => {
        terr.hidden = true
        try {
          await api(`/api/admin/tariffs/${t.key}`, { method: 'PUT', body: { title: title.value, price: Number(price.value), intro: descr.value, items: items.value, badge: badge.value, color: color.value } })
          toast(`Тариф «${title.value.trim() || t.title}» сохранён`)
          await loadContent()
        } catch (ex) {
          if (ex.status === 401) return
          terr.textContent = Object.values(ex.data?.fields || {}).join('. ') || ex.message
          terr.hidden = false
        }
      }
      return h('form', { class: 'card tg-tariff', onsubmit: (e) => { e.preventDefault(); save() } },
        h('div', { class: 'tg-head' },
          h('span', { class: 'pg-dot', style: `background:${hexOf(t.color)}` }),
          h('h3', { text: `Тариф «${t.title}»` }),
          h('span', { class: 'cc-key', text: `#${t.key}` }),
        ),
        terr,
        h('div', { class: 'tg-grid' },
          h('label', null, 'Название', title),
          h('label', null, 'Цена, ₽ (0 — «Бесплатно»)', price),
        ),
        h('label', null, 'Короткое описание', descr),
        h('label', null, 'Пункты — каждая строка пункт на карточке', items),
        h('div', { class: 'tg-grid' },
          h('label', null, 'Плашка (необязательно)', badge),
          h('label', null, 'Цвет карточки', color),
        ),
        h('div', { class: 'detail-actions' },
          h('button', { class: 'btn primary', type: 'submit', text: 'Сохранить тариф' }),
        ),
      )
    }

    return h('div', { class: 'tg-wrap' },
      h('form', { class: 'card tg-intro', onsubmit: (e) => { e.preventDefault(); saveIntro() } },
        h('h3', { text: 'Текст раздела' }),
        err,
        h('label', null, 'Вступление', text),
        h('div', { class: 'tg-grid' },
          h('label', null, 'Заголовок списка', listTitle),
          h('label', null, 'Заключение', outro),
        ),
        h('label', null, 'Пункты списка — каждая строка пункт; **жирный** выделяется на сайте', list),
        h('div', { class: 'tg-photo-box' },
          tariffIntro.photo
            ? h('p', { class: 'hint muted', text: 'Загруженное фото показывается в разделе вместо картинки сайта.' })
            : h('p', { class: 'hint muted', text: 'Сейчас на сайте — картинка из сборки. Загрузите свою, чтобы заменить её.' }),
          preview,
          photoErr,
          h('div', { class: 'tg-photo-actions' },
            h('label', { class: 'btn' }, 'Заменить изображение…', file),
            tariffIntro.photo ? h('button', { class: 'btn small', type: 'button', text: 'Вернуть фото сайта', onclick: async () => {
              try { await api('/api/admin/tariff-intro', { method: 'PUT', body: { photo: null } }); toast('Вернулась картинка из сборки сайта'); await loadContent() } catch (ex) { fail(ex) }
            } }) : null,
          ),
        ),
        h('div', { class: 'detail-actions' }, h('button', { class: 'btn primary', type: 'submit', text: 'Сохранить текст' })),
      ),
      ...tariffs.map((t) => tariffForm(t)),
    )
  }

  // ── вступление: блок перед «Родителям» (текст под афишей и рядом с фотографиями) ──
  const introCard = () => {
    const err = h('p', { class: 'error', role: 'alert', hidden: '' })
    const hero = h('textarea', { rows: '9', placeholder: 'Каждая строка — абзац.' })
    hero.value = intro.hero.join('\n')
    const promo = h('textarea', { rows: '3' })
    promo.value = intro.promo.join('\n')
    const save = async (e) => {
      e.preventDefault()
      err.hidden = true
      try {
        await api('/api/admin/intro', { method: 'PUT', body: { hero: hero.value, promo: promo.value } })
        toast('Блок перед «Родителям» сохранён')
        await loadContent()
      } catch (ex) {
        if (ex.status === 401) return
        err.textContent = Object.values(ex.data?.fields || {}).join('. ') || ex.message
        err.hidden = false
      }
    }
    return h('form', { class: 'card intro-card', onsubmit: save },
      h('div', { class: 'cc-head' }, h('h2', { text: 'Блок перед «Родителям»' })),
      h('p', { class: 'hint muted', text: 'Это вступление под афишей в начале страницы и текст рядом с фотографиями. Часть строки между ** ** выделится цветом — как «Сезонный трек «Свой ориентир»».' }),
      err,
      h('div', { class: 'in-grid' },
        h('label', null, 'Вступление под афишей', hero),
        h('label', null, 'Текст рядом с фотографиями', promo),
      ),
      h('div', { class: 'detail-actions' }, h('button', { class: 'btn primary', type: 'submit', text: 'Сохранить' })),
    )
  }

  // ── «Добавить раздел»: кнопка наверху вкладки вместо блока «Дополнительные разделы» ──
  const addSectionBar = () => {
    const err = h('p', { class: 'error', role: 'alert', hidden: '' })
    const title = h('input', { maxlength: '120', required: true, placeholder: 'Например: Родительский клуб', 'aria-label': 'Название раздела' })
    const color = h('select', { 'aria-label': 'Цвет раздела' }, ...colorOptions())
    color.value = 'mint'
    const key = h('input', { maxlength: '32', placeholder: 'например: club (необязательно)', 'aria-label': 'Ключ раздела', autocapitalize: 'none', spellcheck: 'false' })
    const btn = h('button', { class: 'btn primary add-section', type: 'button', text: 'Добавить раздел' })
    const cancel = () => { form.hidden = true; btn.hidden = false }
    const form = h('form', { class: 'card add-section-form', hidden: '' },
      h('h2', { text: 'Новый раздел' }),
      h('p', { class: 'hint muted', text: 'Раздел появится на сайте после «Тарифов» и в меню — с папками окон внутри. Потом его можно перетащить на нужное место, скрыть, переименовать или удалить.' }),
      err,
      h('div', { class: 'as-grid' },
        h('label', null, 'Название', title),
        h('label', null, 'Цвет', color),
        h('label', null, 'Ключ (адрес)', key),
      ),
      h('div', { class: 'detail-actions' },
        h('button', { class: 'btn primary', type: 'submit', text: 'Создать раздел' }),
        h('button', { class: 'btn', type: 'button', text: 'Отмена', onclick: cancel }),
      ),
    )
    btn.addEventListener('click', () => { form.hidden = false; btn.hidden = true; title.focus() })
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      err.hidden = true
      try {
        const body = { title: title.value, color: color.value }
        if (key.value.trim()) body.key = key.value.trim().toLowerCase()
        const res = await api('/api/admin/pages', { method: 'POST', body })
        toast(`Раздел «${res.page.title}» создан — перетащите его на нужное место`)
        await loadContent()
      } catch (ex) {
        if (ex.status === 401) return
        err.textContent = Object.values(ex.data?.fields || {})[0] || ex.message
        err.hidden = false
      }
    })
    return h('div', { class: 'add-section-bar' }, btn, form)
  }

  // ── политика обработки персональных данных ──
  const privacyCard = () => {
    const err = h('p', { class: 'error', role: 'alert', hidden: '' })
    const lead = h('input', { value: privacy.lead, maxlength: '200', 'aria-label': 'Подзаголовок политики' })
    const rows = h('div', { class: 'pr-rows' })
    const list = privacy.sections.map((s) => ({ h: s.h, p: [...s.p] }))

    const makeRow = (s, idx) => {
      const heading = h('input', { value: s.h, maxlength: '120', placeholder: 'Например: 9. Контакты оператора', 'aria-label': `Заголовок пункта ${idx + 1}` })
      const body = h('textarea', { rows: '4', placeholder: 'Каждая строка — абзац. Строка, начинающаяся с «- », станет пунктом списка.' })
      body.value = s.p.join('\n')
      const row = h('div', { class: 'pr-row' })
      const up = h('button', { class: 'btn small', type: 'button', text: '↑', 'aria-label': 'Пункт выше', onclick: () => { if (row.previousElementSibling) row.previousElementSibling.before(row) } })
      const down = h('button', { class: 'btn small', type: 'button', text: '↓', 'aria-label': 'Пункт ниже', onclick: () => { if (row.nextElementSibling) row.nextElementSibling.after(row) } })
      const remove = h('button', { class: 'btn small danger', type: 'button', text: 'Удалить', onclick: () => { row.remove(); if (!rows.children.length) rows.append(makeRow(list[0] && list[0].h ? list[0] : { h: '', p: [] }, 0)) } })
      row.append(h('div', { class: 'pr-row-head' }, heading, h('span', { class: 'pr-ops' }, up, down, remove)), body)
      return row
    }
    list.forEach((s, i) => rows.append(makeRow(s, i)))

    const save = async (e) => {
      e.preventDefault()
      err.hidden = true
      const secs = [...rows.children].map((r) => ({
        h: r.querySelector('input').value.trim(),
        p: r.querySelector('textarea').value.split('\n').map((x) => x.trim()).filter(Boolean),
      }))
      try {
        await api('/api/admin/privacy', { method: 'PUT', body: { lead: lead.value, sections: secs } })
        toast('Политика обработки персональных данных сохранена — страница /privacy.html обновилась')
        await loadContent()
      } catch (ex) {
        if (ex.status === 401) return
        err.textContent = Object.values(ex.data?.fields || {})[0] || ex.message
        err.hidden = false
      }
    }

    return h('form', { class: 'card privacy-card', onsubmit: save },
      h('div', { class: 'cc-head' },
        h('h2', { text: 'Политика обработки персональных данных' }),
        h('a', { class: 'btn small', href: '/privacy.html', target: '_blank', rel: 'noopener', text: 'Открыть страницу' }),
      ),
      h('p', { class: 'hint muted', text: 'Страница политики, на которую ведёт ссылка из формы записи. Правки появляются на сайте сразу после сохранения.' }),
      err,
      h('label', null, 'Подзаголовок', lead),
      rows,
      h('button', { class: 'btn', type: 'button', text: '+ Добавить пункт', onclick: () => rows.append(makeRow({ h: '', p: [] }, rows.children.length)) }),
      h('div', { class: 'detail-actions' }, h('button', { class: 'btn primary', type: 'submit', text: 'Сохранить политику' })),
    )
  }

  // ── группа-раздел: шапка с операциями, окна внутри; deleted — ждёт восстановления ──
  const group = (p, { deleted = false } = {}) => {
    const err = h('p', { class: 'error', role: 'alert', hidden: '' })
    const i = pages.findIndex((x) => x.key === p.key)
    const windows = sections.filter((s) => s.page === p.key)
    const ops = h('div', { class: 'pg-ops' })
    const collapsed = readCollapsed()
    let isCollapsed = deleted ? false : collapsed.has(p.key)

    const chevron = h('span', { class: 'pg-chevron', 'aria-hidden': 'true' },
      h('span', { text: '▾' }))
    const toggle = h('button', { class: 'pg-toggle', type: 'button', title: isCollapsed ? 'Развернуть раздел' : 'Свернуть раздел', 'aria-label': `Свернуть или развернуть раздел «${p.title}»` }, chevron)

    const body = h('div', { class: 'pg-windows' })
    const applyCollapse = () => {
      body.hidden = isCollapsed
      toggle.setAttribute('aria-expanded', String(!isCollapsed))
      toggle.title = isCollapsed ? 'Развернуть раздел' : 'Свернуть раздел'
      chevron.classList.toggle('is-collapsed', isCollapsed)
    }
    toggle.addEventListener('click', () => {
      isCollapsed = !isCollapsed
      const set = readCollapsed()
      if (isCollapsed) set.add(p.key); else set.delete(p.key)
      writeCollapsed(set)
      applyCollapse()
    })

    let confirmBox = null
    const head = h('div', { class: 'pg-head' },
      h('span', { class: 'pg-dot', style: `background:${p.hex}` }),
      h('h2', { text: p.title }),
      h('span', { class: 'pg-key', text: p.custom ? `#${p.key} · свой` : `#${p.key}` }),
      deleted ? h('span', { class: 'pg-flag is-deleted', text: 'Удалён с сайта' }) : p.hidden ? h('span', { class: 'pg-flag', text: 'Скрыт с сайта' }) : null,
      ops,
    )

    function startRename() {
      const input = h('input', { name: 'title', maxlength: '120', value: p.title, 'aria-label': 'Название раздела' })
      let row = null
      const stop = () => { row.remove(); head.hidden = false }
      const send = async () => {
        const title = input.value.trim()
        if (!title) { input.focus(); return }
        try {
          await api(`/api/admin/pages/${p.key}`, { method: 'PUT', body: { title } })
          toast(`Раздел переименован: «${title}»`)
          await loadContent()
        } catch (ex) { fail(ex) }
      }
      row = h('div', { class: 'pg-rename' },
        input,
        h('button', { class: 'btn small primary', type: 'button', text: 'Сохранить', onclick: send }),
        h('button', { class: 'btn small', type: 'button', text: 'Отмена', onclick: stop }),
      )
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); send() }
        if (e.key === 'Escape') stop()
      })
      head.hidden = true
      head.after(row)
      input.focus()
      input.select()
    }

    function showDelete() {
      const yes = async () => {
        try {
          await api(`/api/admin/pages/${p.key}`, { method: 'DELETE' })
          toast(`Раздел «${p.title}» удалён с сайта — восстановить можно внизу страницы`)
          await loadContent()
        } catch (ex) {
          if (ex.status === 401) return
          confirmBox.hidden = true
          fail(ex)
        }
      }
      if (!confirmBox) {
        confirmBox = h('div', { class: 'confirm pg-confirm' },
          h('p', { text: `Раздел «${p.title}» исчезнет с сайта: пункт меню, заголовок и папки. Окна-разделы внутри сохранятся в панели — раздел можно будет восстановить.` }),
          h('button', { class: 'btn danger', type: 'button', text: 'Да, удалить с сайта', onclick: yes }),
          h('button', { class: 'btn', type: 'button', text: 'Отмена', onclick: () => { confirmBox.hidden = true } }),
        )
        head.after(err)
        err.after(confirmBox)
      }
      confirmBox.hidden = false
      confirmBox.querySelector('.btn.danger').focus()
    }

    ops.append(toggle)
    if (deleted) {
      ops.append(h('button', { class: 'btn small', type: 'button', text: 'Восстановить на сайт', onclick: () => restorePage(p) }))
    } else {
      // append превращает null в текст «null», поэтому пропускаем пустые элементы явно
      ops.append(...[
        h('button', { class: 'btn small', type: 'button', title: 'Показать или скрыть раздел на сайте', text: p.hidden ? 'Показать' : 'Скрыть', onclick: () => setPageHidden(p, !p.hidden) }),
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Переместить раздел выше', title: 'Переместить выше', text: '↑', disabled: i <= 0 || null, onclick: () => movePage(p.key, -1) }),
        h('button', { class: 'btn small', type: 'button', 'aria-label': 'Переместить раздел ниже', title: 'Переместить ниже', text: '↓', disabled: i < 0 || i >= pages.length - 1 || null, onclick: () => movePage(p.key, 1) }),
        h('button', { class: 'btn small', type: 'button', text: 'Переименовать', onclick: startRename }),
        p.custom ? h('button', { class: 'btn small', type: 'button', text: 'Цвет', title: 'Перекрасить значок и пункт меню', onclick: () => {
          const sel = h('select', { 'aria-label': 'Цвет раздела' }, ...colorOptions())
          sel.value = palette.find((x) => x.hex === p.hex)?.key || 'mint'
          const pop = h('span', { class: 'pg-color-pop' }, sel,
            h('button', { class: 'btn small primary', type: 'button', text: 'ОК', onclick: async () => {
              try { await api(`/api/admin/pages/${p.key}`, { method: 'PUT', body: { color: sel.value } }); toast(`Раздел «${p.title}» перекрашен`); await loadContent() } catch (ex) { fail(ex) }
            } }),
            h('button', { class: 'btn small', type: 'button', text: 'Отмена', onclick: () => pop.remove() }),
          )
          ops.append(pop)
          sel.focus()
        } }) : null,
        h('button', { class: 'btn small danger', type: 'button', text: 'Удалить…', onclick: showDelete }),
      ].filter(Boolean))
    }

    // тело раздела: сворачивается «шевроном»; внутри — окна и кнопка «+ Добавить».
    // append превращает null в текст «null», поэтому пустые элементы отфильтрованы
    body.append(...[
      p.key === 'glossary' && !deleted ? glossaryBody() : null,
      p.key === 'tariffs' && !deleted ? tariffsBody() : null,
      ...windows.map((s) => windowCard(s)),
      !windows.length && !PAGE_NOTES[p.key] && p.key !== 'glossary' && p.key !== 'tariffs' ? h('p', { class: 'hint muted pg-empty', text: 'В этом разделе окон-разделов нет — добавьте первым кнопкой «+ Добавить».' }) : null,
      windows.length && PAGE_NOTES[p.key] ? h('p', { class: 'hint muted pg-empty', text: PAGE_NOTES[p.key] }) : null,
      deleted ? null : addWindowButton(p),
    ].filter(Boolean))
    applyCollapse()

    const el = h('section', { class: `pgroup${p.hidden && !deleted ? ' is-hidden' : ''}${deleted ? ' is-deleted' : ''}` }, head, err, body)

    // перетаскивание: ручка слева от названия; после dropping — порядок сохраняется на сервере
    if (!deleted) {
      const handle = h('span', { class: 'pg-drag', role: 'button', tabindex: '0', title: 'Перетащите, чтобы поменять разделы местами', 'aria-label': `Перетащить раздел «${p.title}» — или используйте кнопки ↑ и ↓` }, h('span', { class: 'pg-drag-grip', 'aria-hidden': 'true', text: '⠿' }))
      head.prepend(handle)
      handle.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); movePage(p.key, e.shiftKey ? -1 : 1) }
      })
      handle.addEventListener('dragstart', (e) => {
        dragKey = p.key
        el.classList.add('is-dragging')
        e.dataTransfer.effectAllowed = 'move'
        try { e.dataTransfer.setData('text/plain', p.key) } catch { /* ignore */ }
      })
      handle.addEventListener('dragend', () => { dragKey = null; el.classList.remove('is-dragging'); clearDropMarks() })
      el.addEventListener('dragover', (e) => {
        if (!dragKey || dragKey === p.key) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const r = el.getBoundingClientRect()
        const before = (e.clientY - r.top) < r.height / 2
        clearDropMarks()
        el.classList.add(before ? 'drop-before' : 'drop-after')
      })
      el.addEventListener('drop', async (e) => {
        if (!dragKey || dragKey === p.key) return
        e.preventDefault()
        const before = el.classList.contains('drop-before')
        clearDropMarks()
        const key = dragKey
        dragKey = null
        const order = pages.map((x) => x.key).filter((k) => k !== key)
        const at = order.indexOf(p.key)
        order.splice(before ? at : at + 1, 0, key)
        try {
          await api('/api/admin/pages', { method: 'PUT', body: { order } })
          toast('Порядок разделов сохранён')
          await loadContent()
        } catch (ex) { fail(ex) }
      })
    }
    return el
  }

  $('#tab-content').replaceChildren(
    h('p', { class: 'content-lead muted', text: 'Разделы страницы — «Родителям», «Специалистам», «Подручный», «Глоссарий», «Тарифы» и свои разделы — можно перетаскивать, сворачивать, скрывать, переименовывать и удалять. Внутри разделов — окна-разделы: заголовок, цвет и текст окон, которые открывают папки на сайте. Правки появляются на сайте сразу после сохранения.' }),
    introCard(),
    addSectionBar(),
    ...pages.map((p) => group(p)),
    ...(deletedPages.length ? [
      h('h2', { class: 'pg-deleted-title', text: 'Удалённые разделы' }),
      h('p', { class: 'content-lead muted', text: 'Эти разделы не показаны на сайте. Окна внутри сохранены — восстановите раздел, и всё вернётся на свои места.' }),
      ...deletedPages.map((p) => group(p, { deleted: true })),
    ] : []),
    privacyCard(),
  )
}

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
