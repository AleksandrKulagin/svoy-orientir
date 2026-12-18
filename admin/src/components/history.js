// История правок одного поля — для кнопок «Отменить» и «Вернуть».
export function createHistory(first, { limit = 200, pause = 800 } = {}) {
  let stack = [first]
  let i = 0
  let typedAt = 0
  return {
    current: () => stack[i],
    // typing — набор по буквам: нажатия, идущие подряд без паузы, склеиваются в один шаг
    push(state, typing = false) {
      const now = Date.now()
      const merge = typing && i > 0 && i === stack.length - 1 && now - typedAt < pause
      stack.length = merge ? i : i + 1
      stack.push(state)
      if (stack.length > limit) stack.shift()
      i = stack.length - 1
      typedAt = typing ? now : 0
    },
    undo() { typedAt = 0; if (i > 0) i -= 1; return stack[i] },
    redo() { typedAt = 0; if (i < stack.length - 1) i += 1; return stack[i] },
    canUndo: () => i > 0,
    canRedo: () => i < stack.length - 1,
  }
}

// e.code, а не e.key: сочетания работают и в русской раскладке
export function historyKey(e) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null
  if (e.code === 'KeyZ') return e.shiftKey ? 'redo' : 'undo'
  return e.code === 'KeyY' && !e.shiftKey ? 'redo' : null
}

export const isTyping = (ev) => (/^(insertText|insertCompositionText)$/.test(ev.inputType) && ev.data !== ' ') || String(ev.inputType).startsWith('delete')
