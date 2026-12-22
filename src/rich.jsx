// Разметка текста из редактора панели администратора.
// Панель хранит компактные теги: <b>, <i>, <span class="ff-…"> (шрифт) / <span class="tc-…">
// (цвет) и <br> — мягкий перенос строки внутри абзаца (Shift+Enter в панели): он остаётся
// тем же переносом на сайте — текст переносится между панелью и сайтом без изменений.
// Выравнивание абзаца хранится обёрткой всей строки: <span class="al-left|al-center|
// al-right|al-justify">…</span> — здесь она снимается и превращается в text-align абзаца
// или пункта списка. Чужие теги сюда попасть не могут: сервер при сохранении вырезает
// всё, кроме разрешённого набора.
import { listKind } from '../shared/lists.js'

const RICH_TOKEN = /(<\/?b>|<\/?strong>|<\/?i>|<\/?em>|<\/?span>|<span class="(?:ff-main|ff-accent|tc-ink|tc-mint|tc-green|tc-cactus|tc-red|tc-tiger|al-left|al-center|al-right|al-justify)">|<br\s*\/?>)/g

// line — строка текста; lead — «**…**» во вступлении подсвечивается цветом, в остальных местах — жирным
export function renderRich(line, { lead = false } = {}) {
  const tokens = String(line ?? '').split(RICH_TOKEN)
  const out = []
  let seq = 0 // ключи — только в пределах одной строки: общий счётчик менял бы их при каждой отрисовке, и React пересоздавал бы узлы
  const marks = [] // открытые span-классы (ff-… / tc-…), в порядке вложенности
  let bold = 0
  let italic = 0

  const openMarks = () => marks.filter((c) => c.startsWith('ff-'))[0] || null
  const colorMark = () => marks.filter((c) => c.startsWith('tc-'))[0] || null

  // текст → элементы с текущим оформлением
  const pushText = (text, starred) => {
    let node = text
    const key = `r${seq++}`
    if (starred) node = lead ? <span className="lead" key={`s${key}`}>{node}</span> : <b key={`s${key}`}>{node}</b>
    if (colorMark()) node = <span className={colorMark()} key={`c${key}`}>{node}</span>
    if (openMarks()) node = <span className={openMarks()} key={`f${key}`}>{node}</span>
    if (italic) node = <i key={`i${key}`}>{node}</i>
    if (bold) node = <b key={`b${key}`}>{node}</b>
    out.push(node)
  }

  for (const token of tokens) {
    if (!token) continue
    if (token === '<b>' || token === '<strong>') { bold += 1; continue }
    if (token === '</b>' || token === '</strong>') { bold = Math.max(0, bold - 1); continue }
    if (token === '<i>' || token === '<em>') { italic += 1; continue }
    if (token === '</i>' || token === '</em>') { italic = Math.max(0, italic - 1); continue }
    if (/^<br\s*\/?>$/.test(token)) { out.push(<br key={`br${seq++}`} />); continue } // мягкий перенос строки
    const spanOpen = /^<span class="((?:ff|tc|al)-[a-z-]+)">$/.exec(token)
    if (spanOpen) { marks.push(spanOpen[1]); continue } // al-… — выравнивание строки: снаружи, не здесь
    if (token === '<span>') { marks.push(''); continue } // сервер пропускает и «пустой» span — просто не оформляет
    if (token === '</span>') { marks.pop(); continue }
    // обычный текст: «**жирный**» из прежних текстов тоже превращается в оформление
    const parts = token.split('**')
    parts.forEach((part, j) => { if (part) pushText(part, j % 2 === 1) })
  }
  return out
}

// короткая запись для абзацев, где «**…**» всегда подсвечивается цветом (вступление, промо-блок)
export function renderLead(line, lead = true) {
  return renderRich(line, { lead })
}

// ───── Выравнивание абзаца ─────
// Обёртка всей строки из панели: <span class="al-…">…</span> — снимаем её здесь,
// а выравнивание применяем к абзацу/пункту списка (text-align). Обёртка не всей строки
// (такое бывает только при ручной правке файла) на выравнивание не влияет — renderRich
// пропускает al-… метки без оформления.
const AL_WRAP = /^<span class="al-(left|center|right|justify)">([\s\S]*)<\/span>$/
export function splitAlign(line) {
  const m = AL_WRAP.exec(String(line ?? ''))
  return m ? [m[1], m[2]] : [null, line]
}
// выравнивание для style абзаца: пустое — не задавать (вид по умолчанию, левый край)
const alignStyle = (a) => (a ? { textAlign: a } : undefined)

// ───── Списки ─────
// Строка-пункт начинается с маркера (его вставляют кнопки редактора в панели); разбор маркеров — shared/lists.js:
//   «- » или «• » — точки, «— » или «– » — тире, «1. » или «1) » — цифры (нумерация идёт с числа в первой строке списка).
// Подряд идущие пункты одного вида собираются в один список, остальные строки — обычные абзацы.

// lines — массив строк; render — как рисовать содержимое строки (renderRich / renderLead).
// Пустая строка ('' — Enter дважды в панели) — видимый пропуск между абзацами (p.rl-gap):
// как в поле редактора — строки идут подряд без отступов, а пустая строка даёт пустую строку.
export function renderBlocks(lines, { render = renderRich, keyPrefix = 'b' } = {}) {
  const nodes = []
  let group = null
  const flush = () => {
    if (!group) return
    const k = `${keyPrefix}-l${nodes.length}`
    const items = group.items.map(({ a, text }, i) => (
      <li key={i} style={alignStyle(a)}>{render(text)}</li>
    ))
    nodes.push(group.kind === 'num'
      ? <ol key={k} className="rl rl-num" style={{ counterReset: `rl ${group.start - 1}` }}>{items}</ol>
      : <ul key={k} className={`rl rl-${group.kind}`}>{items}</ul>)
    group = null
  }
  lines.forEach((line, i) => {
    const [a, text] = splitAlign(line)
    if (!text) { flush(); nodes.push(<p key={`${keyPrefix}-g${i}`} className="rl-gap" aria-hidden="true" />); return } // пустая строка — пропуск между абзацами
    const li = listKind(text)
    if (!li) { flush(); nodes.push(<p key={`${keyPrefix}-p${i}`} className="rl-p" style={alignStyle(a)}>{render(text)}</p>); return }
    if (!group || group.kind !== li.kind) { flush(); group = { kind: li.kind, items: [], start: li.n || 1 } }
    // в пункт уходит текст без маркера и обёртки — а выравнивание (a) едет с ним:
    // у пункта оно тоже применяется (к <li>), как у абзаца к <p>
    group.items.push({ a, text: li.text })
  })
  flush()
  return nodes
}
