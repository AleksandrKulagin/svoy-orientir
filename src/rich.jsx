// Разметка текста из редактора панели администратора.
// Панель хранит компактные теги: <b>, <i> и <span class="ff-…"> (шрифт) / <span class="tc-…"> (цвет).
// Здесь они превращаются обратно в элементы, а историческая разметка «**жирный**» из прежних
// текстов тоже работает: во вступлении она подсвечивается цветом (как .lead), в остальном — жирным.
// Чужие теги сюда попасть не могут: сервер при сохранении вырезает всё, кроме разрешённого набора.
import { listKind } from '../shared/lists.js'

const RICH_TOKEN = /(<\/?b>|<\/?strong>|<\/?i>|<\/?em>|<\/?span>|<span class="(?:ff-main|ff-accent|tc-ink|tc-mint|tc-green|tc-cactus|tc-red|tc-tiger)">)/g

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
    const spanOpen = /^<span class="((?:ff|tc)-[a-z]+)">$/.exec(token)
    if (spanOpen) { marks.push(spanOpen[1]); continue }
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

// ───── Списки ─────
// Строка-пункт начинается с маркера (его вставляют кнопки редактора в панели); разбор маркеров — shared/lists.js:
//   «- » или «• » — точки, «— » или «– » — тире, «1. » или «1) » — цифры (нумерация идёт с числа в первой строке списка).
// Подряд идущие пункты одного вида собираются в один список, остальные строки — обычные абзацы.

// lines — массив строк; render — как рисовать содержимое строки (renderRich / renderLead)
export function renderBlocks(lines, { render = renderRich, keyPrefix = 'b' } = {}) {
  const nodes = []
  let group = null
  const flush = () => {
    if (!group) return
    const k = `${keyPrefix}-l${nodes.length}`
    const items = group.items.map((t, i) => <li key={i}>{render(t)}</li>)
    nodes.push(group.kind === 'num'
      ? <ol key={k} className="rl rl-num" style={{ counterReset: `rl ${group.start - 1}` }}>{items}</ol>
      : <ul key={k} className={`rl rl-${group.kind}`}>{items}</ul>)
    group = null
  }
  lines.forEach((line, i) => {
    const li = listKind(line)
    if (!li) { flush(); nodes.push(<p key={`${keyPrefix}-p${i}`}>{render(line)}</p>); return }
    if (!group || group.kind !== li.kind) { flush(); group = { kind: li.kind, items: [], start: li.n || 1 } }
    group.items.push(li.text)
  })
  flush()
  return nodes
}
