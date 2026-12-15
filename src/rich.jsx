// Разметка текста из редактора панели администратора.
// Панель хранит компактные теги: <b>, <i> и <span class="ff-…"> (шрифт) / <span class="tc-…"> (цвет).
// Здесь они превращаются обратно в элементы, а историческая разметка «**жирный**» из прежних
// текстов тоже работает: во вступлении она подсвечивается цветом (как .lead), в остальном — жирным.
// Чужие теги сюда попасть не могут: сервер при сохранении вырезает всё, кроме разрешённого набора.

const RICH_TOKEN = /(<\/?b>|<\/?strong>|<\/?i>|<\/?em>|<\/?span>|<span class="(?:ff-main|ff-accent|tc-ink|tc-mint|tc-green|tc-cactus|tc-red|tc-tiger)">)/g

let richSeq = 0

// line — строка текста; lead — «**…**» во вступлении подсвечивается цветом, в остальных местах — жирным
export function renderRich(line, { lead = false } = {}) {
  const tokens = String(line ?? '').split(RICH_TOKEN)
  const out = []
  const marks = [] // открытые span-классы (ff-… / tc-…), в порядке вложенности
  let bold = 0
  let italic = 0

  const openMarks = () => marks.filter((c) => c.startsWith('ff-'))[0] || null
  const colorMark = () => marks.filter((c) => c.startsWith('tc-'))[0] || null

  // текст → элементы с текущим оформлением
  const pushText = (text, starred) => {
    let node = text
    const key = `r${richSeq++}`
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
    if (token === '</span>') { marks.pop(); continue }
    // обычный текст: «**жирный**» из прежних текстов тоже превращается в оформление
    const parts = token.split('**')
    parts.forEach((part, j) => { if (part) pushText(part, j % 2 === 1) })
  }
  return out
}
