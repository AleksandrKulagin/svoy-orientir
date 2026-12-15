// Списки в текстах сайта: пункт — строка с маркером в начале. Один разбор для сайта (src/rich.jsx)
// и редактора панели (admin/src/components/RichEditor.jsx), чтобы они понимали маркеры одинаково.
//   «- » или «• » — точки (так было всегда: «- » рисовался точкой),
//   «— » или «– » — тире,
//   «1. » или «1) » — цифры.
// После маркера — обычный или неразрывный пробел (редактор ставит неразрывный, чтобы браузер его не «схлопывал»).
export const MARKER_RE = /^(?:[-•—–][ \u00a0]|(\d{1,3})[.)][ \u00a0])/

// { kind: 'dot' | 'dash' | 'num', text, n? } для строки-пункта; null — обычная строка
export function listKind(line) {
  const m = MARKER_RE.exec(String(line ?? ''))
  if (!m) return null
  const text = line.slice(m[0].length)
  if (m[1]) return { kind: 'num', text, n: Number(m[1]) }
  return { kind: /^[—–]/.test(m[0]) ? 'dash' : 'dot', text }
}
