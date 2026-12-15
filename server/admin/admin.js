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
    else if (k === 'style' && typeof v === 'object') for (const [p, pv] of Object.entries(v)) el.style.setProperty(p, pv) // CSSOM: CSP запрещает style-атрибуты, а inline-стили через style-свойство разрешены
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
    else el.setAttribute(k, v === true ? '' : v)
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid) // строки становятся текстовыми узлами
  return el
}

// SVG-элемент для иконок панели (стрелки, шеврон, кружки): namespace обязателен
const svgEl = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
  for (const kid of kids.flat()) el.append(kid)
  return el
}
const chevronIcon = () => svgEl('svg', { viewBox: '0 0 16 16', width: '15', height: '15', 'aria-hidden': 'true', focusable: 'false' },
  svgEl('path', { d: 'M4 6l4 4 4-4', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }))
// глаз: тариф виден на сайте или скрыт (перечёркнутый)
const eyeIcon = (off = false) => svgEl('svg', { viewBox: '0 0 24 24', width: '18', height: '18', 'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
  off
    ? [
        svgEl('path', { d: 'M9.9 5.2A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.9 9.9 0 0 0 4.4-1' }),
        svgEl('path', { d: 'M9.9 9.9a3 3 0 0 0 4.2 4.2' }),
        svgEl('path', { d: 'M3 3l18 18' }),
      ]
    : [
        svgEl('path', { d: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z' }),
        svgEl('circle', { cx: '12', cy: '12', r: '3' }),
      ])
const gripIcon = (cls) => h('span', { class: cls, 'aria-hidden': 'true', text: '⠿' })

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

// ───────── выпадающий список в стилистике сайта ─────────
// Нативный select перекрасить нельзя: открытый список рисует система. Этот рисуем сами:
// закрытое поле — «пилюля» со стрелкой сайта, список — белая карточка с мятным наведением.
// options: [{ value, label, swatch? }] — swatch это hex цвета для кружка слева.
// Возвращает объект { el, value, close } — value читается и присваивается как у select.
let openSelect = null // открытый список один: открытие нового закрывает предыдущий

function siteSelect({ options, value, onChange, ariaLabel = '', className = '', alwaysNotify = false }) {
  let val = options.some((o) => o.value === value) ? value : options[0]?.value ?? ''
  let isOpen = false
  const root = h('span', { class: `site-select${className ? ` ${className}` : ''}` })
  const swatch = h('span', { class: 'ss-swatch', hidden: '' })
  const label = h('span', { class: 'ss-label' })
  const btn = h('button', { class: 'ss-btn', type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': ariaLabel || null }, swatch, label, chevronIcon())
  const pop = h('ul', { class: 'ss-pop', role: 'listbox', hidden: '' })
  const api = {}

  const renderBtn = () => {
    const o = options.find((x) => x.value === val)
    label.textContent = o ? o.label : ''
    if (o?.swatch) { swatch.hidden = false; swatch.style.setProperty('background', o.swatch) }
    else swatch.hidden = true
  }

  const renderPop = () => {
    pop.replaceChildren(...options.map((o) => {
      const opt = h('li', { role: 'option', 'aria-selected': String(o.value === val) },
        h('button', { class: `ss-opt${o.value === val ? ' is-picked' : ''}`, type: 'button', onclick: () => { pick(o.value, true); close(); btn.focus() } },
          o.swatch ? h('span', { class: 'ss-swatch', style: { background: o.swatch } }) : null,
          h('span', { class: 'ss-label', text: o.label }),
        ))
      return opt
    }))
  }

  const onOutside = (e) => { if (!root.contains(e.target)) close() }

  const open = () => {
    if (openSelect && openSelect !== api) openSelect.close()
    isOpen = true
    renderPop()
    pop.hidden = false
    btn.setAttribute('aria-expanded', 'true')
    root.classList.add('is-open')
    document.addEventListener('mousedown', onOutside)
    openSelect = api
    ;(pop.querySelector('.is-picked') || pop.querySelector('.ss-opt'))?.focus()
  }
  const close = () => {
    if (!isOpen) return
    isOpen = false
    pop.hidden = true
    btn.setAttribute('aria-expanded', 'false')
    root.classList.remove('is-open')
    document.removeEventListener('mousedown', onOutside)
    if (openSelect === api) openSelect = null
  }
  const pick = (v, fromUser = false) => {
    const same = v === val
    val = v
    renderBtn()
    // повторный выбор того же пункта по клику тоже уведомляет: в мини-редакторе «Обычный шрифт»
    // снимает шрифт с выделения даже тогда, когда «Обычный» уже показан в поле
    if (onChange && (!same || fromUser || alwaysNotify)) onChange(v)
  }

  btn.addEventListener('click', () => (isOpen ? close() : open()))
  btn.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open() } })
  pop.addEventListener('keydown', (e) => {
    const opts = [...pop.querySelectorAll('.ss-opt')]
    const i = opts.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') { e.preventDefault(); opts[Math.min(i + 1, opts.length - 1)]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); opts[Math.max(i - 1, 0)]?.focus() }
    else if (e.key === 'Escape') { e.preventDefault(); close(); btn.focus() }
    else if (e.key === 'Tab') close()
  })

  Object.assign(api, {
    el: root,
    close,
    get value() { return val },
    set value(v) { if (options.some((o) => o.value === v)) { val = v; renderBtn() } },
  })
  root.append(btn, pop)
  renderBtn()
  return api
}

// ───────── мини-редактор текста ─────────
// Жирный, курсив, шрифт и цвет — прямо в поле, без «**». Разметка хранится компактными
// тегами <b>, <i> и <span class="ff-…|tc-…"> — ровно тот набор, который сервер разрешает при сохранении.
const RICH_FONTS = [
  { value: '', label: 'Обычный' },
  { value: 'ff-accent', label: 'Акцентный' },
]
const RICH_COLORS = [
  { value: 'tc-ink', label: 'Основной', swatch: '#343a36' },
  { value: 'tc-mint', label: 'Зелёный акцент', swatch: '#19786f' },
]
// историческая разметка «**жирный**» из прежних текстов: при загрузке в редактор превращается в настоящее жирное
const STARS_RE = /\*\*(.+?)\*\*/g

function richEditor({ value = '', rows = 4, placeholder = '', ariaLabel = '', leadStars = false }) {
  const area = h('div', {
    class: 'rte-area',
    contenteditable: 'true',
    role: 'textbox',
    'aria-multiline': 'true',
    'aria-label': ariaLabel || 'Текст',
    'data-placeholder': placeholder || '',
  })
  area.style.setProperty('min-height', `${Math.max(2, rows) * 26 + 12}px`)

  // ── инструменты ──
  const currentSel = () => {
    const sel = document.getSelection()
    if (!sel.rangeCount) return null
    const r = sel.getRangeAt(0)
    return area.contains(r.commonAncestorContainer) ? r : null
  }
  // последнее выделение внутри поля: кнопки над полем забирают фокус, а выделение нужно вернуть,
  // чтобы действие применилось к тому, что администратор выделил (в т.ч. при возврате фокуса)
  let savedRange = null
  const rememberSel = () => { const r = currentSel(); if (r) savedRange = r.cloneRange() }
  area.addEventListener('blur', rememberSel)
  area.addEventListener('keyup', rememberSel)
  area.addEventListener('mouseup', rememberSel)
  const restoreSel = () => {
    const sel = document.getSelection()
    if (!currentSel() && savedRange) { try { sel.removeAllRanges(); sel.addRange(savedRange) } catch { /* ignore */ } }
    return sel
  }
  const exec = (cmd) => { area.focus(); restoreSel(); document.execCommand(cmd, false, null); savedRange = null }
  // обернуть выделение в span с классом (шрифт или цвет); без выделения — вставить слово «текст» под формат
  const wrapSpan = (cls) => {
    area.focus()
    const sel = restoreSel()
    const range = currentSel()
    savedRange = null
    if (!range || !sel) return
    const span = document.createElement('span')
    span.className = cls
    try {
      if (range.collapsed) {
        span.textContent = 'текст'
        range.insertNode(span)
        const r2 = document.createRange()
        r2.selectNodeContents(span)
        sel.removeAllRanges()
        sel.addRange(r2)
      } else {
        const frag = range.extractContents()
        span.append(frag)
        range.insertNode(span)
        const r2 = document.createRange()
        r2.selectNodeContents(span)
        sel.removeAllRanges()
        sel.addRange(r2)
      }
    } catch { /* выделение не внутри поля — ничего не делаем */ }
  }
  const unwrapRichIn = (el, which = /^(?:ff|tc)-/) => {
    el.querySelectorAll('span').forEach((sp) => {
      if (!which.test(sp.className)) return
      const parent = sp.parentNode
      if (!parent) return
      while (sp.firstChild) parent.insertBefore(sp.firstChild, sp)
      sp.remove()
    })
    el.normalize()
  }
  // снять класс-обёртку с выделения: какой — решает регулярка (шрифт ff-*, цвет tc-*).
  // Раскрываем все span-обёртки, пересекающиеся с выделением: выделение может целиком
  // лежать внутри span (тогда extractContents оставил бы пустой span) или пересекать несколько
  const unwrapSelection = (which) => {
    area.focus()
    const sel = restoreSel()
    const range = currentSel()
    savedRange = null
    if (!range || !sel) return
    if (range.collapsed) { unwrapRichIn(area, which); return }
    const targets = [...area.querySelectorAll('span')].filter((sp) => which.test(sp.className.trim()) && range.intersectsNode(sp))
    for (const sp of targets) {
      const parent = sp.parentNode
      if (!parent) continue
      while (sp.firstChild) parent.insertBefore(sp.firstChild, sp)
      sp.remove()
    }
    area.normalize()
  }
  const clearFmt = () => {
    area.focus()
    restoreSel()
    document.execCommand('removeFormat', false, null) // снимает жирный и курсив в выделении
    savedRange = null
    const range = currentSel()
    if (range && !range.collapsed) unwrapSelection(/^(?:ff|tc)-/)
    else { document.execCommand('removeFormat', false, null); unwrapRichIn(area) }
  }
  // «Акцентный» оборачивает выделение в ff-accent, «Обычный» — снимает шрифт с выделения
  const applyFont = (v) => { if (v) wrapSpan(v); else unwrapSelection(/^ff-/) }

  const toolbar = h('div', { class: 'rte-bar', role: 'toolbar', 'aria-label': 'Оформление текста' },
    h('button', { class: 'rte-btn', type: 'button', title: 'Жирный (Ctrl+B)', 'aria-label': 'Жирный', onclick: () => exec('bold') }, h('b', { text: 'Ж' })),
    h('button', { class: 'rte-btn', type: 'button', title: 'Курсив (Ctrl+I)', 'aria-label': 'Курсив', onclick: () => exec('italic') }, h('i', { text: 'К' })),
    h('span', { class: 'rte-sep' }),
    (() => { const s = siteSelect({ options: RICH_FONTS, value: '', ariaLabel: 'Шрифт', className: 'ss-mini', alwaysNotify: true, onChange: applyFont }); return s.el })(),
    (() => { const s = siteSelect({ options: RICH_COLORS, value: 'tc-ink', ariaLabel: 'Цвет текста', className: 'ss-mini', alwaysNotify: true, onChange: (v) => wrapSpan(v) }); return s.el })(),
    h('span', { class: 'rte-sep' }),
    h('button', { class: 'rte-btn rte-clear', type: 'button', title: 'Убрать оформление с выделенного текста', 'aria-label': 'Убрать оформление', onclick: clearFmt }, h('span', { class: 'rte-clear-x', 'aria-hidden': 'true', text: '✕' })),
  )

  // ── вставка только простым текстом: чужая разметка из буфера не ломает поле ──
  area.addEventListener('paste', (e) => {
    e.preventDefault()
    const text = String(e.clipboardData?.getData('text/plain') || '')
    document.execCommand('insertText', false, text.replace(/\r\n?/g, '\n'))
  })
  area.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); exec('bold') }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); exec('italic') }
  })

  // ── загрузка текста в поле: разрешённые теги → видимое оформление, остальное — текст ──
  const RICH_TOKEN = /(<\/?b>|<\/?strong>|<\/?i>|<\/?em>|<\/?span>|<span class="(?:ff-main|ff-accent|tc-ink|tc-mint|tc-green|tc-cactus|tc-red|tc-tiger)">)/
  const putLine = (line, block) => {
    // «**жирный**» из прежних текстов: во вступлении это зелёное выделение цветом, в остальном — жирный
    const prepared = String(line).replace(STARS_RE, leadStars ? '<b><span class="tc-mint">$1</span></b>' : '<b>$1</b>')
    const stack = [block]
    for (const token of prepared.split(RICH_TOKEN)) {
      if (!token) continue
      const top = stack[stack.length - 1]
      const spanOpen = /^<span class="((?:ff|tc)-[a-z]+)">$/.exec(token)
      if (token === '<b>' || token === '<strong>') { const el = document.createElement('b'); top.append(el); stack.push(el) }
      else if (token === '<i>' || token === '<em>') { const el = document.createElement('i'); top.append(el); stack.push(el) }
      else if (spanOpen) { const el = document.createElement('span'); el.className = spanOpen[1]; top.append(el); stack.push(el) }
      else if (token === '</b>' || token === '</strong>' || token === '</i>' || token === '</em>' || token === '</span>') { if (stack.length > 1) stack.pop() }
      else top.append(document.createTextNode(token.replace(/\u00a0/g, ' ')))
    }
    block.normalize()
  }
  const load = (text) => {
    area.replaceChildren()
    const lines = String(text).split('\n')
    for (const line of lines) {
      const block = document.createElement('div')
      putLine(line, block)
      area.append(block)
    }
    if (!area.children.length) area.append(document.createElement('div'))
    // строка с <br> в конце, чтобы пустое поле не схлопывалось и Enter работал предсказуемо
    if (!area.lastChild.childNodes.length) area.lastChild.append(document.createElement('br'))
  }

  // ── сборка текста из поля: блоки → строки, оформление → теги ──
  const serializeInline = (node) => {
    let out = ''
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) out += child.textContent.replace(/\u00a0/g, ' ')
      else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = child.tagName
        if (tag === 'BR') out += '\n'
        else if (tag === 'B' || tag === 'STRONG') out += `<b>${serializeInline(child)}</b>`
        else if (tag === 'I' || tag === 'EM') out += `<i>${serializeInline(child)}</i>`
        else if (tag === 'SPAN' && /^(?:ff|tc)-/.test(child.className)) out += `<span class="${child.className.trim()}">${serializeInline(child)}</span>`
        else out += serializeInline(child)
      }
    }
    return out
  }
  const getValue = () => {
    // блоки поля → строки; внутри строки BR тоже перевод строки; пустые строки отбрасываются (сервер так же)
    const lines = [...area.children].map((block) => serializeInline(block)).join('\n').split('\n').map((l) => l.trim()).filter(Boolean)
    return lines.join('\n')
  }

  load(value)

  return { el: h('div', { class: 'rte' }, toolbar, area), getValue, load }
}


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
  // фильтр по статусу не нужен: сводка выше и так фильтрует статусы кликом по карточкам.
  // Тариф — свой выпадающий список в стилистике сайта (нативный select перекрасить нельзя)
  const tr = siteSelect({
    options: [{ value: '', label: 'Все тарифы' }, ...state.tariffs.map((t) => ({ value: t.key, label: t.title }))],
    value: state.filters.tariff,
    ariaLabel: 'Фильтр по тарифу',
    className: 'ss-filter',
    onChange: (v) => setFilter('tariff', v),
  })
  $('#f-tariff').replaceChildren(tr.el)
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

// чип тарифа, покрашенный в цвет тарифа из панели (hex приходит в сессии)
function tariffChip(it) {
  const chip = h('span', { class: 'tariff-chip', text: it.tariff?.title || '—' })
  const t = state.tariffs.find((x) => (it.tariff?.key && x.key === it.tariff.key) || (it.tariff?.title && x.title === it.tariff.title))
  if (t?.hex) chip.style.setProperty('--tc', t.hex)
  return chip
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
    h('td', { 'data-label': 'Тариф' }, tariffChip(it)),
    // статус — просто цветная плашка: менять статус можно в карточке заявки, выпадающие меню в строках больше не нужны
    h('td', { 'data-label': 'Статус' }, h('span', { class: `status-pill s-${it.status}`, text: statusLabel(it.status) })),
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
$('#refresh').addEventListener('click', () => refresh())
$('#prev').addEventListener('click', () => { state.page = Math.max(0, state.page - 1); refresh() })
$('#next').addEventListener('click', () => { state.page += 1; refresh() })

// ───────── карточка заявки ─────────

const dlg = $('#detail')
let dStatusSel = null // статус в карточке — свой выпадающий список в стилистике сайта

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
  dStatusSel = siteSelect({
    options: state.statuses.map((s) => ({ value: s.key, label: s.label })),
    value: it.status,
    ariaLabel: 'Статус заявки',
    className: 'ss-status',
  })
  $('#d-status-slot').replaceChildren(dStatusSel.el)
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
    await api(`/api/admin/applications/${id}`, { method: 'PATCH', body: { status: dStatusSel.value, note: $('#d-note').value } })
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
  // палитра для своих дропдаунов: кружок-свотч слева от названия цвета
  const colorOptions = () => palette.map((p) => ({ value: p.key, label: p.label, swatch: p.hex }))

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
  let dragWin = null // ключ и раздел перетаскиваемого окна-раздела
  const clearDropMarks = () => $('#tab-content').querySelectorAll('.drop-before, .drop-after').forEach((el) => el.classList.remove('drop-before', 'drop-after'))
  // слушатель на dragend живёт один — при перерисовке вкладки старый снимается
  if (dragendHandler) document.removeEventListener('dragend', dragendHandler)
  dragendHandler = clearDropMarks
  document.addEventListener('dragend', dragendHandler)

  // ── перетаскивание окон-разделов внутри одного раздела страницы ──
  // порядок окон на сайте = порядок ключей в sections, поэтому после drop отправляем
  // полный порядок целиком — сервер пересобирает список атомарно
  const moveWindow = async (key, targetKey, before) => {
    const order = sections.map((x) => x.key).filter((k) => k !== key)
    const at = order.indexOf(targetKey)
    if (at < 0) return
    order.splice(before ? at : at + 1, 0, key)
    try {
      await api('/api/admin/sections-order', { method: 'PUT', body: { order } })
      toast('Порядок окон сохранён')
      await loadContent()
    } catch (ex) { fail(ex) }
  }

  // ── одна карточка окна: добавление (s == null) или правка существующего окна-раздела ──
  // presetPage — раздел, у которого нажали «+ Добавить»; onCancel закрывает форму добавления
  const windowCard = (s, presetPage, onCancel) => {
    const isAdd = !s
    const err = h('p', { class: 'error', role: 'alert', hidden: '' })
    const title = h('input', { name: 'title', maxlength: '120', required: true, placeholder: isAdd ? 'Например: Ответы на частые вопросы' : undefined, value: s?.title || '' })
    const color = siteSelect({ options: colorOptions(), value: palette.some((p) => p.key === s?.color) ? s?.color : palette[0].key, ariaLabel: 'Цвет окна' })
    // раздел, в котором живёт окно. Окно из удалённого раздела не переставляем:
    // сначала раздел нужно восстановить
    const inActive = isAdd || pages.some((x) => x.key === s.page)
    const pageSel = inActive ? siteSelect({ options: pages.map((p) => ({ value: p.key, label: p.title })), value: pages.some((x) => x.key === s?.page) ? s.page : (presetPage && pages.some((x) => x.key === presetPage) ? presetPage : pages[0]?.key), ariaLabel: 'Раздел, в котором живёт окно' }) : null
    const text = richEditor({
      value: s ? s.text.join('\n') : '',
      rows: 5,
      placeholder: 'Каждая строка — отдельный абзац на сайте. Пустая строка пропускается.',
      ariaLabel: 'Текст окна',
    })
    // исходное состояние — для «Вернуть как было» (отмена правок до сохранения)
    const initial = { title: s?.title || '', color: color.value, page: pageSel ? pageSel.value : null, text: s ? s.text.join('\n') : '' }
    const reset = () => {
      title.value = initial.title
      color.value = initial.color
      if (pageSel) pageSel.value = initial.page
      text.load(initial.text)
      err.hidden = true
      toast('Правки окна отменены — форма вернулась к сохранённому состоянию')
    }

    const save = async (e) => {
      e.preventDefault()
      const btn = e.currentTarget.querySelector('button[type=submit]')
      btn.disabled = true
      err.hidden = true
      try {
        const body = { title: title.value, color: color.value, text: text.getValue() }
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

    const form = h('form', { class: `card content-card${isAdd ? ' add' : ''}`, onsubmit: save },
      h('div', { class: 'cc-head' },
        isAdd
          ? h('h2', { text: 'Новое окно-раздел' })
          : [h('h2', null, s.title, h('span', { class: 'cc-key', text: `#${s.key}${s.builtin ? ' · зашитое' : ' · добавлено в панели'}` }))],
      ),
      h('div', { class: 'cc-row' },
        h('label', null, 'Название', title),
        h('label', null, 'Цвет окна', color.el),
        pageSel ? h('label', null, 'Раздел', pageSel.el) : h('p', { class: 'hint muted', text: 'Раздел удалён с сайта — окно вернётся на место после его восстановления' }),
      ),
      h('label', null, 'Текст — каждая строка станет абзацем на сайте', text.el),
      s?.key === 'video' ? h('p', { class: 'hint muted', text: 'Это окно показывает список видеофайлов из папки videos, поэтому текст не используется — применяются только название и цвет окна.' }) : null,
      err,
      h('div', { class: 'detail-actions' },
        h('button', { class: 'btn primary', type: 'submit', text: isAdd ? 'Добавить окно' : 'Сохранить' }),
        !isAdd ? h('button', { class: 'btn', type: 'button', text: 'Вернуть как было', title: 'Отменить правки: вернуть сохранённые значения', onclick: reset }) : null,
        isAdd && onCancel ? h('button', { class: 'btn', type: 'button', text: 'Отмена', onclick: onCancel }) : null,
        h('span', { class: 'spacer' }),
        s && !s.builtin ? delBtn : h('span', { class: 'muted cc-builtin', text: s && s.builtin ? 'Зашитое на сайте окно: можно править, нельзя удалить' : '' }),
      ),
      confirmBox || null,
    )

    // ── перетаскивание окна-раздела за ручку в шапке карточки: окна меняются местами внутри своего раздела ──
    if (!isAdd) {
      const grip = h('span', { class: 'cc-drag', draggable: 'true', role: 'button', tabindex: '0', title: 'Перетащите, чтобы поменять окна местами внутри раздела', 'aria-label': `Перетащить окно «${s.title}»` }, gripIcon('cc-drag-grip'))
      form.querySelector('.cc-head').prepend(grip)
      grip.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        // с клавиатуры окно шагает вверх/вниз среди окон своего раздела
        const samePage = sections.filter((x) => x.page === s.page)
        const i = samePage.findIndex((x) => x.key === s.key)
        const target = samePage[i + (e.shiftKey ? -1 : 1)]
        if (target) moveWindow(s.key, target.key, e.shiftKey)
      })
      grip.addEventListener('dragstart', (e) => {
        dragWin = { key: s.key, page: s.page }
        form.classList.add('is-dragging')
        e.dataTransfer.effectAllowed = 'move'
        try { e.dataTransfer.setData('text/plain', s.key) } catch { /* ignore */ }
      })
      grip.addEventListener('dragend', () => { dragWin = null; form.classList.remove('is-dragging'); clearDropMarks() })
      form.addEventListener('dragover', (e) => {
        if (!dragWin || dragWin.key === s.key || dragWin.page !== s.page) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
        const r = form.getBoundingClientRect()
        const before = (e.clientY - r.top) < r.height / 2
        clearDropMarks()
        form.classList.add(before ? 'drop-before' : 'drop-after')
      })
      form.addEventListener('drop', (e) => {
        if (!dragWin || dragWin.key === s.key || dragWin.page !== s.page) return
        e.preventDefault()
        const before = form.classList.contains('drop-before')
        clearDropMarks()
        const drag = dragWin
        dragWin = null
        moveWindow(drag.key, s.key, before)
      })
    }
    return form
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
        h('div', { class: 'detail-actions' },
          h('button', { class: 'btn primary', type: 'button', text: 'Сохранить', onclick: save }),
          h('button', { class: 'btn', type: 'button', text: 'Вернуть как было', title: 'Отменить правки: вернуть сохранённые термины', onclick: () => { rows.replaceChildren(...list.map((t) => makeRow(t))); err.hidden = true; toast('Правки отменены — термины вернулись к сохранённым') } }),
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

  // ── тарифы: единый текст раздела, текущее фото и карточки тарифов ──
  const tariffsBody = () => {
    const err = h('p', { class: 'error', role: 'alert', hidden: '' })

    // текст раздела — один общий блок: абзацы и пункты списка «- …» правятся в одном поле
    const initialText = tariffIntro.text.join('\n')
    const text = richEditor({
      value: initialText,
      rows: 8,
      placeholder: 'Каждая строка — абзац. Строка, начинающаяся с «- », — пункт списка.',
      ariaLabel: 'Текст раздела «Тарифы»',
    })
    const resetIntro = () => {
      text.load(initialText)
      err.hidden = true
      toast('Правки отменены — текст вернулся к сохранённому')
    }

    const saveIntro = async () => {
      err.hidden = true
      try {
        await api('/api/admin/tariff-intro', { method: 'PUT', body: { text: text.getValue() } })
        toast('Текст раздела «Тарифы» сохранён')
        await loadContent()
      } catch (ex) {
        if (ex.status === 401) return
        err.textContent = Object.values(ex.data?.fields || {}).join('. ') || ex.message
        err.hidden = false
      }
    }

    // фото раздела: показываем ТЕКУЩУЮ картинку — загруженную из панели или ту, что в сборке сайта
    const photoErr = h('p', { class: 'error', role: 'alert', hidden: '' })
    const preview = h('img', { class: 'tg-photo', alt: 'Текущее фото раздела «Тарифы»' })
    preview.src = tariffIntro.photo || '/kids.webp'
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

    // карточка тарифа: название, цена, описание, пункты, плашка и цвет + глаз (скрытие) и удаление
    const tariffForm = (t) => {
      const terr = h('p', { class: 'error', role: 'alert', hidden: '' })
      const title = h('input', { value: t.title, maxlength: '120', required: true, 'aria-label': 'Название тарифа' })
      const price = h('input', { type: 'number', min: '0', max: '1000000', step: '1', value: String(t.price), 'aria-label': 'Цена тарифа, ₽' })
      const descr = h('input', { value: t.intro, maxlength: '300', 'aria-label': 'Короткое описание' })
      const items = richEditor({ value: t.items.join('\n'), rows: 4, placeholder: 'Каждая строка — пункт.', ariaLabel: 'Пункты тарифа' })
      const badge = h('input', { value: t.badge || '', maxlength: '120', placeholder: 'Необязательная плашка на карточке', 'aria-label': 'Плашка' })
      const color = siteSelect({ options: colorOptions(), value: palette.some((p) => p.key === t.color) ? t.color : 'green', ariaLabel: 'Цвет карточки' })
      const isHidden = t.hidden === true
      // исходное состояние — для «Вернуть как было» (отмена правок до сохранения)
      const initial = { title: t.title, price: String(t.price), intro: t.intro, items: t.items.join('\n'), badge: t.badge || '', color: color.value }
      const reset = () => {
        title.value = initial.title
        price.value = initial.price
        descr.value = initial.intro
        items.load(initial.items)
        badge.value = initial.badge
        color.value = initial.color
        terr.hidden = true
        toast('Правки отменены — тариф вернулся к сохранённому')
      }
      const save = async () => {
        terr.hidden = true
        try {
          await api(`/api/admin/tariffs/${t.key}`, { method: 'PUT', body: { title: title.value, price: Number(price.value), intro: descr.value, items: items.getValue(), badge: badge.value, color: color.value } })
          toast(`Тариф «${title.value.trim() || t.title}» сохранён`)
          await loadContent()
        } catch (ex) {
          if (ex.status === 401) return
          terr.textContent = Object.values(ex.data?.fields || {}).join('. ') || ex.message
          terr.hidden = false
        }
      }
      // глаз: скрыть тариф с сайта (карточка и выбор в форме записи пропадают) или вернуть
      const setHidden = async () => {
        try {
          await api(`/api/admin/tariffs/${t.key}`, { method: 'PUT', body: { hidden: !isHidden } })
          toast(isHidden ? `Тариф «${t.title}» снова на сайте` : `Тариф «${t.title}» скрыт с сайта`)
          await loadContent()
        } catch (ex) {
          if (ex.status === 401) return
          terr.textContent = Object.values(ex.data?.fields || {})[0] || ex.message
          terr.hidden = false
        }
      }
      const eyeBtn = h('button', {
        class: `tg-eye${isHidden ? ' is-off' : ''}`, type: 'button',
        title: isHidden ? 'Вернуть тариф на сайт' : 'Скрыть тариф с сайта',
        'aria-label': isHidden ? `Вернуть тариф «${t.title}» на сайт` : `Скрыть тариф «${t.title}» с сайта`,
        onclick: setHidden,
      }, eyeIcon(isHidden))
      // удаление с подтверждением; последний тариф сервер не даст удалить
      const yes = async () => {
        try {
          await api(`/api/admin/tariffs/${t.key}`, { method: 'DELETE' })
          toast(`Тариф «${t.title}» удалён с сайта`)
          await loadContent()
        } catch (ex) {
          if (ex.status === 401) return
          terr.textContent = Object.values(ex.data?.fields || {})[0] || ex.message
          terr.hidden = false
          confirmBox.hidden = true
          delBtn.hidden = false
        }
      }
      const delBtn = h('button', { class: 'btn small danger', type: 'button', text: 'Удалить…', onclick: () => { confirmBox.hidden = false; delBtn.hidden = true; confirmBox.querySelector('.btn.danger').focus() } })
      const confirmBox = h('div', { class: 'confirm tg-confirm', hidden: '' },
        h('p', { text: `Тариф «${t.title}» исчезнет с сайта и из формы записи безвозвратно. Заявки это не затрагивает.` }),
        h('button', { class: 'btn danger', type: 'button', text: 'Да, удалить', onclick: yes }),
        h('button', { class: 'btn', type: 'button', text: 'Отмена', onclick: () => { confirmBox.hidden = true; delBtn.hidden = false } }),
      )
      return h('form', { class: `card tg-tariff${isHidden ? ' is-hidden' : ''}`, onsubmit: (e) => { e.preventDefault(); save() } },
        h('div', { class: 'tg-head' },
          h('h3', { text: `Тариф «${t.title}»` }),
          h('span', { class: 'cc-key', text: `#${t.key}${t.builtin ? ' · зашитый' : ''}` }),
          isHidden ? h('span', { class: 'pg-flag', text: 'Скрыт с сайта' }) : null,
          h('span', { class: 'tg-ops' }, eyeBtn, delBtn),
        ),
        terr,
        h('div', { class: 'tg-grid' },
          h('label', null, 'Название', title),
          h('label', null, 'Цена, ₽ (0 — «Бесплатно»)', price),
        ),
        h('label', null, 'Короткое описание', descr),
        h('label', null, 'Пункты — каждая строка пункт на карточке', items.el),
        h('div', { class: 'tg-grid' },
          h('label', null, 'Плашка (необязательно)', badge),
          h('label', null, 'Цвет карточки', color.el),
        ),
        h('div', { class: 'detail-actions' },
          h('button', { class: 'btn primary', type: 'submit', text: 'Сохранить тариф' }),
          h('button', { class: 'btn', type: 'button', text: 'Вернуть как было', title: 'Отменить правки: вернуть сохранённые значения', onclick: reset }),
        ),
        confirmBox,
      )
    }

    // «+ Добавить новый тариф» — на всю ширину, в одном стиле с «+ Добавить» и «Добавить раздел»
    const addTariffBar = () => {
      const aerr = h('p', { class: 'error', role: 'alert', hidden: '' })
      const atitle = h('input', { maxlength: '120', required: true, placeholder: 'Например: Тариф для организаций', 'aria-label': 'Название тарифа' })
      const aprice = h('input', { type: 'number', min: '0', max: '1000000', step: '1', value: '0', 'aria-label': 'Цена тарифа, ₽' })
      const adescr = h('input', { maxlength: '300', required: true, placeholder: 'Короткое описание на карточке', 'aria-label': 'Короткое описание' })
      const aitems = richEditor({ value: '', rows: 3, placeholder: 'Каждая строка — пункт на карточке.', ariaLabel: 'Пункты тарифа' })
      const abadge = h('input', { maxlength: '120', placeholder: 'Необязательная плашка на карточке', 'aria-label': 'Плашка' })
      const acolor = siteSelect({ options: colorOptions(), value: 'mint', ariaLabel: 'Цвет карточки' })
      const btn = h('button', { class: 'add-window', type: 'button', text: '+ Добавить новый тариф' })
      const cancel = () => { form.hidden = true; btn.hidden = false }
      const form = h('form', { class: 'card add-section-form', hidden: '' },
        h('h2', { text: 'Новый тариф' }),
        aerr,
        h('div', { class: 'tg-grid' },
          h('label', null, 'Название', atitle),
          h('label', null, 'Цена, ₽ (0 — «Бесплатно»)', aprice),
        ),
        h('div', { class: 'tg-grid' },
          h('label', null, 'Цвет карточки', acolor.el),
          h('label', null, 'Плашка (необязательно)', abadge),
        ),
        h('label', null, 'Короткое описание', adescr),
        h('label', null, 'Пункты — каждая строка пункт на карточке', aitems.el),
        h('div', { class: 'detail-actions' },
          h('button', { class: 'btn primary', type: 'submit', text: 'Создать тариф' }),
          h('button', { class: 'btn', type: 'button', text: 'Отмена', onclick: cancel }),
        ),
      )
      btn.addEventListener('click', () => { form.hidden = false; btn.hidden = true; atitle.focus() })
      form.addEventListener('submit', async (e) => {
        e.preventDefault()
        aerr.hidden = true
        try {
          const res = await api('/api/admin/tariffs', { method: 'POST', body: { title: atitle.value, price: Number(aprice.value), intro: adescr.value, items: aitems.getValue(), badge: abadge.value, color: acolor.value } })
          toast(`Тариф «${res.tariff.title}» добавлен — карточка уже на сайте`)
          await loadContent()
        } catch (ex) {
          if (ex.status === 401) return
          aerr.textContent = Object.values(ex.data?.fields || {})[0] || ex.message
          aerr.hidden = false
        }
      })
      return h('div', { class: 'add-tariff-bar' }, btn, form)
    }

    return h('div', { class: 'tg-wrap' },
      h('form', { class: 'card tg-intro', onsubmit: (e) => { e.preventDefault(); saveIntro() } },
        h('h3', { text: 'Текст раздела' }),
        h('p', { class: 'hint muted', text: 'Один блок на весь раздел: каждая строка — абзац, строка, начинающаяся с «- », — пункт списка. Выделите часть строки и примените оформление кнопками над полем.' }),
        err,
        text.el,
        h('div', { class: 'tg-photo-box' },
          h('p', { class: 'hint muted', text: tariffIntro.photo ? 'Текущее фото — загруженное, оно показывается в разделе вместо картинки сайта.' : 'Текущее фото — картинка из сборки сайта. Загрузите свою, чтобы заменить её.' }),
          preview,
          photoErr,
          h('div', { class: 'tg-photo-actions' },
            h('label', { class: 'btn' }, 'Заменить изображение…', file),
            tariffIntro.photo ? h('button', { class: 'btn small', type: 'button', text: 'Вернуть фото сайта', onclick: async () => {
              try { await api('/api/admin/tariff-intro', { method: 'PUT', body: { photo: null } }); toast('Вернулась картинка из сборки сайта'); await loadContent() } catch (ex) { fail(ex) }
            } }) : null,
          ),
        ),
        h('div', { class: 'detail-actions' },
          h('button', { class: 'btn primary', type: 'submit', text: 'Сохранить текст' }),
          h('button', { class: 'btn', type: 'button', text: 'Вернуть как было', title: 'Отменить правки: вернуть сохранённый текст', onclick: resetIntro }),
        ),
      ),
      // надпись «Тарифы» перед карточками и кнопка добавления — в едином стиле
      h('div', { class: 'tg-title' },
        h('h2', { text: 'Тарифы' }),
        h('span', { class: 'cc-key', text: 'карточки на сайте и цены, по которым принимаются заявки' }),
      ),
      addTariffBar(),
      ...tariffs.map((t) => tariffForm(t)),
    )
  }

  // ── вступление: блок перед «Родителям» (текст под афишей и рядом с фотографиями) ──
  const introCard = () => {
    const err = h('p', { class: 'error', role: 'alert', hidden: '' })
    const initialHero = intro.hero.join('\n')
    const initialPromo = intro.promo.join('\n')
    const hero = richEditor({ value: initialHero, rows: 9, placeholder: 'Каждая строка — абзац.', ariaLabel: 'Вступление под афишей', leadStars: true })
    const promo = richEditor({ value: initialPromo, rows: 3, ariaLabel: 'Текст рядом с фотографиями', leadStars: true })
    const reset = () => {
      hero.load(initialHero)
      promo.load(initialPromo)
      err.hidden = true
      toast('Правки отменены — блок вернулся к сохранённому')
    }
    const save = async (e) => {
      e.preventDefault()
      err.hidden = true
      try {
        await api('/api/admin/intro', { method: 'PUT', body: { hero: hero.getValue(), promo: promo.getValue() } })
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
      h('p', { class: 'hint muted', text: 'Это вступление под афишей в начале страницы и текст рядом с фотографиями. Выделите часть строки и примените жирный, курсив, шрифт или цвет кнопками над полем.' }),
      err,
      h('div', { class: 'in-grid' },
        h('label', null, 'Вступление под афишей', hero.el),
        h('label', null, 'Текст рядом с фотографиями', promo.el),
      ),
      h('div', { class: 'detail-actions' },
        h('button', { class: 'btn primary', type: 'submit', text: 'Сохранить' }),
        h('button', { class: 'btn', type: 'button', text: 'Вернуть как было', title: 'Отменить правки: вернуть сохранённый текст', onclick: reset }),
      ),
    )
  }

  // ── «Добавить раздел»: кнопка на всю ширину — такая же, как «+ Добавить» внутри разделов ──
  const addSectionBar = () => {
    const err = h('p', { class: 'error', role: 'alert', hidden: '' })
    const title = h('input', { maxlength: '120', required: true, placeholder: 'Например: Родительский клуб', 'aria-label': 'Название раздела' })
    const color = siteSelect({ options: colorOptions(), value: 'mint', ariaLabel: 'Цвет раздела' })
    const key = h('input', { maxlength: '32', placeholder: 'например: club (необязательно)', 'aria-label': 'Ключ раздела', autocapitalize: 'none', spellcheck: 'false' })
    const btn = h('button', { class: 'add-window add-section', type: 'button', text: '+ Добавить раздел' })
    const cancel = () => { form.hidden = true; btn.hidden = false }
    const form = h('form', { class: 'card add-section-form', hidden: '' },
      h('h2', { text: 'Новый раздел' }),
      h('p', { class: 'hint muted', text: 'Раздел появится на сайте после «Тарифов» и в меню — с папками окон внутри. Потом его можно перетащить на нужное место, скрыть, переименовать или удалить.' }),
      err,
      h('div', { class: 'as-grid' },
        h('label', null, 'Название', title),
        h('label', null, 'Цвет', color.el),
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
    // вернуть исходные пункты — «Вернуть как было»
    const reset = () => {
      lead.value = privacy.lead
      rows.replaceChildren(...list.map((s, i) => makeRow(s, i)))
      err.hidden = true
      toast('Правки отменены — политика вернулась к сохранённой')
    }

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
      h('div', { class: 'detail-actions' },
        h('button', { class: 'btn primary', type: 'submit', text: 'Сохранить политику' }),
        h('button', { class: 'btn', type: 'button', text: 'Вернуть как было', title: 'Отменить правки: вернуть сохранённую политику', onclick: reset }),
      ),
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

    // кнопка «свернуть/развернуть» — справа в шапке, круглая, с шевроном сайта
    const chevron = h('span', { class: 'pg-chevron', 'aria-hidden': 'true' }, chevronIcon())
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
    // без квадратика-свотча: он выглядел как неактивный чекбокс; цвет раздела виден на сайте и в окнах
    const head = h('div', { class: 'pg-head' },
      h('h2', { text: p.title }),
      h('span', { class: 'pg-key', text: p.custom ? `#${p.key} · свой` : `#${p.key}` }),
      deleted ? h('span', { class: 'pg-flag is-deleted', text: 'Удалён с сайта' }) : p.hidden ? h('span', { class: 'pg-flag', text: 'Скрыт с сайта' }) : null,
      ops,
      toggle,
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
          const sel = siteSelect({ options: colorOptions(), value: palette.find((x) => x.hex === p.hex)?.key || 'mint', ariaLabel: 'Цвет раздела' })
          const pop = h('span', { class: 'pg-color-pop' }, sel.el,
            h('button', { class: 'btn small primary', type: 'button', text: 'ОК', onclick: async () => {
              try { await api(`/api/admin/pages/${p.key}`, { method: 'PUT', body: { color: sel.value } }); toast(`Раздел «${p.title}» перекрашен`); await loadContent() } catch (ex) { fail(ex) }
            } }),
            h('button', { class: 'btn small', type: 'button', text: 'Отмена', onclick: () => pop.remove() }),
          )
          ops.append(pop)
          sel.el.querySelector('button').focus()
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
      const handle = h('span', { class: 'pg-drag', draggable: 'true', role: 'button', tabindex: '0', title: 'Перетащите, чтобы поменять разделы местами', 'aria-label': `Перетащить раздел «${p.title}» — или используйте кнопки ↑ и ↓` }, h('span', { class: 'pg-drag-grip', 'aria-hidden': 'true', text: '⠿' }))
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
