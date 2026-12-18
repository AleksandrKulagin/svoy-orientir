// Мини-редактор текста: жирный, курсив, шрифт, цвет и списки (точки, тире, цифры) — прямо в поле, без «**».
// Разметка хранится компактными тегами <b>, <i> и <span class="ff-…|tc-…"> — ровно тот
// набор, который сервер разрешает при сохранении. Списки — строки с маркером в начале («- », «— », «1. »):
// кнопки над полем добавляют и снимают маркер у выделенных строк, а сайт собирает строки в списки.
// Поле — contenteditable под императивным управлением (React в его содержимое не вмешивается):
// снаружи доступны getValue() и load(text) через ref, значение читается при сохранении формы.
import { MARKER_RE, listKind } from '../../../shared/lists.js'
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import SiteSelect from './SiteSelect.jsx'
import { HistoryButtons } from './HistoryField.jsx'
import { createHistory, historyKey, isTyping } from './history.js'

export const RICH_FONTS = [
  { value: '', label: 'Обычный' },
  { value: 'ff-accent', label: 'Акцентный' },
]
export const RICH_COLORS = [
  { value: 'tc-ink', label: 'Основной', swatch: '#343a36' },
  { value: 'tc-mint', label: 'Зелёный акцент', swatch: '#19786f' },
]

// историческая разметка «**жирный**» из прежних текстов: при загрузке в редактор превращается в настоящее жирное
const STARS_RE = /\*\*(.+?)\*\*/g

// разрешённые теги при загрузке: всё остальное — просто текст
const RICH_TOKEN = /(<\/?b>|<\/?strong>|<\/?i>|<\/?em>|<\/?span>|<span class="(?:ff-main|ff-accent|tc-ink|tc-mint|tc-green|tc-cactus|tc-red|tc-tiger)">)/

// ── списки: маркер в начале строки ──
// «- » — точки (так всегда было), «— » — тире, «1. » — цифры. Тот же набор разбирает сайт (src/rich.jsx)
// разбор маркеров — общий с сайтом (shared/lists.js)
const markerKind = (text) => listKind(text)?.kind || null
const LIST_BUTTONS = [
  { kind: 'dot', title: 'Список с точками', icon: <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><g fill="currentColor"><circle cx="3.5" cy="5" r="1.6" /><circle cx="3.5" cy="10" r="1.6" /><circle cx="3.5" cy="15" r="1.6" /></g><path d="M8 5h9M8 10h9M8 15h9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" fill="none" /></svg> },
  { kind: 'dash', title: 'Список с тире', icon: <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M1.8 5h3.4M1.8 10h3.4M1.8 15h3.4M8 5h9M8 10h9M8 15h9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" fill="none" /></svg> },
  { kind: 'num', title: 'Нумерованный список (цифры)', icon: <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><g fill="currentColor" fontSize="6.4" fontWeight="700" fontFamily="inherit"><text x="0.6" y="6.6">1</text><text x="0.6" y="11.6">2</text><text x="0.6" y="16.6">3</text></g><path d="M8 5h9M8 10h9M8 15h9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" fill="none" /></svg> },
]

const RichEditor = forwardRef(function RichEditor({ value = '', rows = 4, placeholder = '', ariaLabel = 'Текст', leadStars = false, lists = false, fx = '', onInput }, ref) {
  const areaRef = useRef(null)
  const savedRange = useRef(null) // последнее выделение внутри поля

  const area = () => areaRef.current

  // ── своя история правок: кнопки и списки меняют разметку напрямую, и браузерный Ctrl+Z этого не видит ──
  const hist = useRef(null)
  const quiet = useRef(false) // идёт составное действие — записать его одним шагом в конце
  const latest = useRef({})
  const [can, setCan] = useState({ undo: false, redo: false })
  const syncHistory = () => setCan({ undo: hist.current.canUndo(), redo: hist.current.canRedo() })

  // снимок содержимого — копии узлов (без строк с разметкой)
  const copyOf = (node) => {
    const box = document.createElement('div')
    box.append(...[...node.childNodes].map((n) => n.cloneNode(true)))
    box.normalize()
    return box
  }
  const unchanged = (state) => state.box.isEqualNode(copyOf(area()))

  // позиция курсора = [номер строки, номер символа в ней]: переживает замену разметки
  const pointOf = (node, offset) => {
    if (node === area()) return [offset, 0]
    let top = node
    while (top.parentNode !== area()) top = top.parentNode
    const r = document.createRange()
    r.selectNodeContents(top)
    r.setEnd(node, offset)
    return [[...area().childNodes].indexOf(top), r.toString().length]
  }
  const nodeAt = ([line, ch]) => {
    const top = area().childNodes[line]
    if (!top) return [area(), area().childNodes.length]
    if (top.nodeType === Node.TEXT_NODE) return [top, Math.min(ch, top.length)]
    const w = document.createTreeWalker(top, NodeFilter.SHOW_TEXT)
    let left = ch
    for (let n = w.nextNode(); n; n = w.nextNode()) { if (left <= n.length) return [n, left]; left -= n.length }
    return [top, 0]
  }
  const getSel = () => {
    const r = currentSel()
    return r ? [pointOf(r.startContainer, r.startOffset), pointOf(r.endContainer, r.endOffset)] : null
  }
  const setSel = (points) => {
    if (!points) return
    const r = document.createRange()
    r.setStart(...nodeAt(points[0]))
    r.setEnd(...nodeAt(points[1]))
    const sel = document.getSelection()
    sel.removeAllRanges(); sel.addRange(r)
  }
  // запомнить, где стоял курсор перед правкой: туда он вернётся после «Отменить»
  const markSel = () => {
    const state = hist.current?.current()
    const points = getSel()
    if (state && points && unchanged(state)) state.sel = points
  }
  const markEmpty = () => area().classList.toggle('is-empty', !area().textContent && area().querySelectorAll('div').length <= 1)

  // браузер оставляет после себя то, что не сохранится: <font>, стили, текст мимо строк
  const tidy = () => {
    const a = area()
    const stray = () => [...a.querySelectorAll('font, u, span:not([class])')]
    const loose = [...a.childNodes].some((n) => n.nodeName !== 'DIV')
    a.querySelectorAll('[style]').forEach((el) => el.removeAttribute('style'))
    if (!loose && !stray().length) return
    const points = getSel()
    for (const el of stray().reverse()) el.replaceWith(...el.childNodes)
    if (a.childNodes.length) normalizeBlocks()
    setSel(points)
  }

  // любая правка заканчивается здесь: порядок в разметке, шаг истории, сигнал форме
  const commit = (typing = false, composing = false) => {
    if (!composing) tidy()
    markEmpty()
    if (!unchanged(hist.current.current())) { hist.current.push({ box: copyOf(area()), sel: getSel() }, typing); syncHistory() }
    onInput?.({})
    syncBtns()
  }

  const step = (dir) => {
    if (!(dir === 'undo' ? hist.current.canUndo() : hist.current.canRedo())) return
    const state = hist.current[dir]()
    area().replaceChildren(...copyOf(state.box).childNodes)
    area().focus()
    setSel(state.sel)
    savedRange.current = null
    markEmpty()
    syncHistory()
    syncBtns()
    onInput?.({})
  }
  latest.current = { step, markSel }

  useEffect(() => {
    const el = area()
    const onBefore = (e) => {
      if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); latest.current.step(e.inputType === 'historyUndo' ? 'undo' : 'redo') }
      else if (e.inputType.startsWith('format') && !/^format(Bold|Italic)$/.test(e.inputType)) e.preventDefault() // подчёркивание и т.п. не сохраняется
      else latest.current.markSel()
    }
    el.addEventListener('beforeinput', onBefore)
    return () => el.removeEventListener('beforeinput', onBefore)
  }, [])

  // ── подсветка кнопок «Ж» и «К»: когда выделение целиком стоит на жирном/курсивном тексте,
  // кнопка выделена (как выделение в текстовых редакторах) — видно, что уже применено.
  // Состояние считаем из разметки поля (теги <b>/<i>), а не через document.queryCommandState:
  // после обычного клика в поле он бывает «включён» без жирного текста, и кнопка зажигалась зря.
  const [boldOn, setBoldOn] = useState(false)
  const [italicOn, setItalicOn] = useState(false)
  // есть ли среди предков узла нужный тег (поиск не выше поля)
  const tagged = (el, stop, names) => {
    for (let e = el; e && e !== stop; e = e.parentElement) if (names.includes(e.tagName)) return true
    return false
  }
  const richState = (r) => {
    if (!r) return [false, false]
    if (r.collapsed) {
      // caret: «куда попадёт текст» — элемент, на котором стоит курсор
      const sc = r.startContainer
      const el = sc.nodeType === Node.ELEMENT_NODE ? (sc.childNodes[r.startOffset] || sc) : sc.parentElement
      return [tagged(el, area(), ['B', 'STRONG']), tagged(el, area(), ['I', 'EM'])]
    }
    // несхлопнутое выделение: жирным/курсивным считается, только если весь выделенный
    // текст лежит в <b>/<i>. Проверяем настоящие текстовые узлы поля, пересекающие выделение:
    // cloneContents здесь не годится — для выделения внутри одного <b> он теряет обёртку
    const walker = document.createTreeWalker(area(), NodeFilter.SHOW_TEXT)
    let any = false
    let allB = true
    let allI = true
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!r.intersectsNode(n)) continue
      any = true
      if (allB && !tagged(n.parentElement, area(), ['B', 'STRONG'])) allB = false
      if (allI && !tagged(n.parentElement, area(), ['I', 'EM'])) allI = false
      if (!allB && !allI) break
    }
    return any ? [allB, allI] : [false, false]
  }
  const syncBtns = () => {
    const r = currentSel()
    if (!r) { setBoldOn(false); setItalicOn(false); return } // курсор вне поля — кнопки не выделены
    const [b, i] = richState(r)
    setBoldOn(b)
    setItalicOn(i)
  }
  useEffect(() => {
    const onSel = () => syncBtns()
    document.addEventListener('selectionchange', onSel)
    return () => document.removeEventListener('selectionchange', onSel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── выделение: кнопки над полем забирают фокус, а выделение нужно вернуть,
  // чтобы действие применилось к тому, что администратор выделил ──
  const currentSel = () => {
    if (!area()) return null // поле уже снято с экрана, а слушатель selectionchange ещё висит — проверять нечего
    const sel = document.getSelection()
    if (!sel.rangeCount) return null
    const r = sel.getRangeAt(0)
    return area().contains(r.commonAncestorContainer) ? r : null
  }
  const rememberSel = () => { const r = currentSel(); if (r) savedRange.current = r.cloneRange() }
  const restoreSel = () => {
    const sel = document.getSelection()
    if (!currentSel() && savedRange.current) { try { sel.removeAllRanges(); sel.addRange(savedRange.current) } catch { /* ignore */ } }
    return sel
  }
  const exec = (cmd) => { area().focus(); restoreSel(); markSel(); document.execCommand(cmd, false, null); savedRange.current = null; syncBtns() }

  // Обернуть выделение в span-обёртки (classes — от внешней к внутренней). Выделение из нескольких строк оборачиваем
  // построчно: одна обёртка поверх нескольких <div> склеила бы строки при сохранении. Возвращает обёрнутые span-ы.
  // убрать пустые inline-оболочки (<b></b>, <span class="…"></span>), которые остаются на краях после вырезания выделения
  const pruneEmpty = (block) => {
    for (const el of [...block.querySelectorAll('b, i, strong, em, span')].reverse()) if (!el.textContent && !el.querySelector('br')) el.remove()
  }
  const wrapRange = (range, classes, { plain = false } = {}) => {
    const wrapped = []
    for (const block of [...area().children].filter((b) => range.intersectsNode(b))) {
      const r = document.createRange()
      r.selectNodeContents(block)
      if (block.contains(range.startContainer)) r.setStart(range.startContainer, range.startOffset)
      if (block.contains(range.endContainer)) r.setEnd(range.endContainer, range.endOffset)
      if (r.collapsed) continue
      let outer = null, inner = null
      for (const cls of classes) {
        const sp = document.createElement('span')
        sp.className = cls
        if (inner) inner.append(sp); else outer = sp
        inner = sp
      }
      const frag = r.extractContents()
      // plain — сброс оформления: жирный, курсив и прежние шрифт с цветом внутри фрагмента заменяем их текстом
      if (plain) for (const el of [...frag.querySelectorAll('b, i, strong, em, span, u, font')]) el.replaceWith(...el.childNodes)
      else {
        // новый шрифт или цвет вытесняет прежний внутри выделения, иначе прежний «побеждал» бы
        const same = new RegExp(`^(?:${classes.map((c) => c.slice(0, 2)).join('|')})-`)
        for (const el of [...frag.querySelectorAll('span')].reverse()) if (same.test(el.className)) el.replaceWith(...el.childNodes)
      }
      inner.append(frag)
      r.insertNode(outer)
      pruneEmpty(block)
      wrapped.push(outer)
    }
    return wrapped
  }
  const selectWrapped = (sel, wrapped) => {
    if (!wrapped.length) return
    const r2 = document.createRange()
    r2.setStartBefore(wrapped[0]); r2.setEndAfter(wrapped[wrapped.length - 1])
    sel.removeAllRanges(); sel.addRange(r2)
  }

  // обернуть выделение в span с классом (шрифт или цвет); без выделения — вставить слово «текст» под формат
  const wrapSpan = (cls) => {
    area().focus()
    const sel = restoreSel()
    const range = currentSel()
    savedRange.current = null
    if (!range || !sel) return
    markSel()
    try {
      if (range.collapsed) {
        const span = document.createElement('span')
        span.className = cls
        span.textContent = 'текст'
        range.insertNode(span)
        const r2 = document.createRange()
        r2.selectNodeContents(span)
        sel.removeAllRanges()
        sel.addRange(r2)
      } else {
        selectWrapped(sel, wrapRange(range, [cls]))
      }
    } catch { /* выделение не внутри поля — ничего не делаем */ }
    commit()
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
    area().focus()
    const sel = restoreSel()
    const range = currentSel()
    savedRange.current = null
    if (!range || !sel) return
    markSel()
    if (range.collapsed) { unwrapRichIn(area(), which); commit(); return }
    const targets = [...area().querySelectorAll('span')].filter((sp) => which.test(sp.className.trim()) && range.intersectsNode(sp))
    for (const sp of targets) {
      const parent = sp.parentNode
      if (!parent) continue
      while (sp.firstChild) parent.insertBefore(sp.firstChild, sp)
      sp.remove()
    }
    area().normalize()
    commit()
  }

  // «✕ Убрать оформление»: снимает жирный и курсив, а шрифт и цвет выделенного текста СБРАСЫВАЕТ к основным
  // (--font-main и --ink). Сброс явный — обёртками ff-main и tc-ink: в «акцентных» полях основной шрифт не
  // является шрифтом по умолчанию, и простое снятие обёрток вернуло бы Balsamiq, а не Tilda. Без выделения — всё поле.
  const clearFmt = () => {
    area().focus()
    const sel = restoreSel()
    savedRange.current = null
    if (!sel) return
    markSel()
    normalizeBlocks()
    let range = currentSel()
    if (!range || range.collapsed) {
      range = document.createRange()
      range.selectNodeContents(area())
      sel.removeAllRanges(); sel.addRange(range)
    }
    try { selectWrapped(sel, wrapRange(range, ['ff-main', 'tc-ink'], { plain: true })) } catch (err) { console.error('clearFmt', err) }
    commit()
  }

  // ── списки ──
  // строки поля — прямые дочерние <div>; «голые» узлы (бывает после удаления всего текста) заворачиваем в строку
  const normalizeBlocks = () => {
    const a = area()
    let run = null
    for (const n of [...a.childNodes]) {
      if (n.nodeType === Node.ELEMENT_NODE && n.tagName === 'DIV') { run = null; continue }
      if (n.nodeType === Node.TEXT_NODE && !n.textContent.trim() && !run) { n.remove(); continue }
      if (!run) { run = document.createElement('div'); a.insertBefore(run, n) }
      run.append(n)
    }
    if (!a.children.length) { const d = document.createElement('div'); d.append(document.createElement('br')); a.append(d) }
  }
  const blockOf = (node) => { let n = node; while (n && n.parentNode !== area()) n = n.parentNode; return n && n.nodeType === Node.ELEMENT_NODE ? n : null }
  // убрать первые len символов строки (маркер), не трогая теги: идём по текстовым узлам
  const dropLeading = (block, len) => {
    const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    let left = len
    for (let n = w.nextNode(); n && left > 0; n = w.nextNode()) {
      const cut = Math.min(left, n.data.length)
      n.data = n.data.slice(cut)
      left -= cut
    }
  }
  const putMarker = (block, text) => {
    const m = MARKER_RE.exec(block.textContent)
    if (m) dropLeading(block, m[0].length)
    block.insertBefore(document.createTextNode(text), block.firstChild) // перед всеми тегами — маркер не попадёт под жирный
    block.normalize()
    fixFiller(block)
  }
  // подряд идущие «цифровые» строки получают номера 1, 2, 3… (с числа первой строки): в поле видно ту же нумерацию, что на сайте
  const renumber = () => {
    let n = 0
    for (const b of area().children) {
      const m = MARKER_RE.exec(b.textContent)
      if (m && m[1]) {
        n = n ? n + 1 : Number(m[1])
        if (Number(m[1]) !== n) { dropLeading(b, m[0].length); b.insertBefore(document.createTextNode(`${n}.\u00a0`), b.firstChild); b.normalize() }
      } else n = 0
    }
  }
  // маркер, который вставляет скрипт, — с неразрывным пробелом: обычный пробел в конце строки браузер «схлопывает»
  // и стирает при наборе следующего символа (получалось «4.Текст»). При сохранении пробелы приводятся к обычным
  const NB = '\u00a0'
  const markerText = (kind, n = 1) => (kind === 'dot' ? `-${NB}` : kind === 'dash' ? `—${NB}` : `${n}.${NB}`)
  // пустой строке нужна заглушка <br>, иначе она схлопнется; в строке с текстом заглушка мешает набору — убираем
  const fixFiller = (block) => {
    const hasText = block.textContent.length > 0
    block.querySelectorAll(':scope > br').forEach((br) => { if (hasText) br.remove() })
    if (!hasText && !block.querySelector('br')) block.append(document.createElement('br'))
  }
  const placeCaretAtEnd = (block) => {
    const sel = document.getSelection(); const r = document.createRange()
    r.selectNodeContents(block); r.collapse(false); sel.removeAllRanges(); sel.addRange(r)
  }
  const changed = () => commit()

  // кнопка списка: у выделенных строк — поставить маркер этого вида; если все уже такие — снять
  const applyList = (kind) => {
    area().focus()
    restoreSel()
    markSel()
    normalizeBlocks()
    const r = currentSel()
    savedRange.current = null
    if (!r) return
    const blocks = [...area().children].filter((b) => r.intersectsNode(b))
    if (!blocks.length) return
    const wasCollapsed = r.collapsed
    const allSame = blocks.every((b) => markerKind(b.textContent) === kind)
    blocks.forEach((b, i) => {
      if (allSame) { const m = MARKER_RE.exec(b.textContent); if (m) { dropLeading(b, m[0].length); b.normalize(); fixFiller(b) } }
      else putMarker(b, markerText(kind, i + 1))
    })
    renumber()
    // курсор в одной строке — остаётся в её конце; выделение нескольких строк сохраняем, чтобы можно было сразу сменить вид списка
    const last = blocks[blocks.length - 1]
    if (wasCollapsed) placeCaretAtEnd(last)
    else {
      const sel = document.getSelection(); const rr = document.createRange()
      rr.setStart(blocks[0], 0); rr.setEnd(last, last.childNodes.length)
      sel.removeAllRanges(); sel.addRange(rr)
    }
    changed()
  }

  // Enter в пункте списка: следующий пункт сразу с маркером; Enter в пустом пункте — выход из списка
  const onEnter = (e) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
    const r = currentSel()
    if (!r || !r.collapsed) return
    const block = blockOf(r.startContainer)
    const m = block && MARKER_RE.exec(block.textContent)
    if (!m) return
    e.preventDefault()
    markSel()
    if (block.textContent.length === m[0].length) { // пустой пункт: убираем маркер
      dropLeading(block, m[0].length); block.normalize(); fixFiller(block); placeCaretAtEnd(block)
    } else {
      quiet.current = true
      document.execCommand('insertParagraph')
      quiet.current = false
      const nb = blockOf(document.getSelection().anchorNode)
      if (nb && nb !== block) {
        const kind = markerKind(block.textContent)
        putMarker(nb, markerText(kind, m[1] ? Number(m[1]) + 1 : 1))
        placeCaretAtEnd(nb)
        if (nb.textContent.length > MARKER_RE.exec(nb.textContent)[0].length) { // текст уехал в новый пункт — курсор в начало текста
          const sel = document.getSelection(); const w = document.createTreeWalker(nb, NodeFilter.SHOW_TEXT); const first = w.nextNode()
          if (first) { const rr = document.createRange(); rr.setStart(first, Math.min(first.data.length, MARKER_RE.exec(nb.textContent)[0].length)); rr.collapse(true); sel.removeAllRanges(); sel.addRange(rr) }
        }
      }
    }
    renumber()
    changed()
  }

  // «Акцентный» оборачивает выделение в ff-accent, «Обычный» — снимает шрифт с выделения
  const applyFont = (v) => { if (v) wrapSpan(v); else unwrapSelection(/^ff-/) }

  // ── загрузка текста в поле: разрешённые теги → видимое оформление, остальное — текст ──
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

  const load = (text, fresh = false) => {
    const el = area()
    el.replaceChildren()
    const lines = String(text).split('\n')
    for (const line of lines) {
      const block = document.createElement('div')
      putLine(line, block)
      el.append(block)
    }
    if (!el.children.length) el.append(document.createElement('div'))
    // строка с <br> в конце, чтобы пустое поле не схлопывалось и Enter работал предсказуемо
    if (!el.lastChild.childNodes.length) el.lastChild.append(document.createElement('br'))
    markEmpty()
    // при появлении поля история начинается заново; «Отменить изменения» — обычный шаг, его тоже можно отменить
    const state = { box: copyOf(el), sel: null }
    if (fresh) hist.current = createHistory(state)
    else if (!unchanged(hist.current.current())) hist.current.push(state)
    syncHistory()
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
    // маркер списка, оказавшийся внутри тега («<b>- пункт</b>»), переносим перед тегами: сайт ищет его в начале строки
    const hoist = (line) => {
      const m = /^((?:<(?!\/)[^>]*>)+)([-•—–] |\d{1,3}[.)] )/.exec(line)
      return m ? m[2] + m[1] + line.slice(m[0].length) : line
    }
    const lines = [...area().childNodes].map((block) => (block.nodeType === Node.TEXT_NODE ? block.textContent.replace(/\u00a0/g, ' ') : serializeInline(block))).join('\n').split('\n').map((l) => hoist(l.trim()).trim())
      .filter((l) => l && !/^(?:[-•—–]|\d{1,3}[.)])$/.test(l)) // строка из одного маркера — пустой пункт, не текст
    return lines.join('\n')
  }

  useImperativeHandle(ref, () => ({ getValue, load }))

  // начальное значение — один раз при монтаже; дальше поле живёт своей жизнью
  useEffect(() => { load(value, true) /* eslint-disable-line react-hooks/exhaustive-deps */ }, [])

  return (
    <div className="rte">
      <div className="rte-bar" role="toolbar" aria-label="Оформление текста">
        <HistoryButtons className="rte-btn" canUndo={can.undo} canRedo={can.redo} onStep={step} />
        <span className="rte-sep" />
        <button className={`rte-btn${boldOn ? ' is-on' : ''}`} type="button" title="Жирный (Ctrl+B)" aria-label="Жирный" aria-pressed={boldOn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('bold')}><b>Ж</b></button>
        <button className={`rte-btn${italicOn ? ' is-on' : ''}`} type="button" title="Курсив (Ctrl+I)" aria-label="Курсив" aria-pressed={italicOn} onMouseDown={(e) => e.preventDefault()} onClick={() => exec('italic')}><i>К</i></button>
        {lists && <span className="rte-sep" />}
        {lists && LIST_BUTTONS.map((b) => (
          <button key={b.kind} className="rte-btn rte-list" type="button" title={b.title} aria-label={b.title} onMouseDown={(e) => e.preventDefault()} onClick={() => applyList(b.kind)}>{b.icon}</button>
        ))}
        <span className="rte-sep" />
        <SiteSelect options={RICH_FONTS} value="" ariaLabel="Шрифт" className="ss-mini" onChange={applyFont} />
        <SiteSelect options={RICH_COLORS} value="tc-ink" ariaLabel="Цвет текста" className="ss-mini" onChange={(v) => wrapSpan(v)} />
        <span className="rte-sep" />
        <button className="rte-btn rte-clear" type="button" title="Убрать оформление: снять жирный и курсив, вернуть основной шрифт и цвет текста (выделенному фрагменту, а без выделения — всему полю)" onMouseDown={(e) => e.preventDefault()} onClick={clearFmt}><span className="rte-clear-x" aria-hidden="true">✕</span> Убрать оформление</button>
      </div>
      <div
        ref={areaRef}
        className={`rte-area${fx ? ` fx-${fx}` : ''}`}
        contentEditable="true"
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        data-placeholder={placeholder}
        style={{ minHeight: `${Math.max(2, rows) * 26 + 12}px` }}
        onBlur={rememberSel}
        onKeyUp={(e) => { rememberSel(e); syncBtns() }}
        onMouseUp={rememberSel}
        onInput={(e) => { if (!quiet.current) commit(isTyping(e.nativeEvent), e.nativeEvent.isComposing) }}
        onPaste={(e) => {
          // ── вставка только простым текстом: чужая разметка из буфера не ломает поле ──
          e.preventDefault()
          const text = String(e.clipboardData?.getData('text/plain') || '')
          markSel()
          quiet.current = true
          document.execCommand('insertText', false, text.replace(/\r\n?/g, '\n'))
          quiet.current = false
          commit() // вставка — отдельный шаг истории
        }}
        onKeyDown={(e) => {
          if (lists && e.key === 'Enter') onEnter(e)
          const dir = historyKey(e)
          if (dir) { e.preventDefault(); step(dir) }
          if ((e.ctrlKey || e.metaKey) && e.code === 'KeyB') { e.preventDefault(); exec('bold') }
          if ((e.ctrlKey || e.metaKey) && e.code === 'KeyI') { e.preventDefault(); exec('italic') }
        }}
      />
    </div>
  )
})

export default RichEditor
