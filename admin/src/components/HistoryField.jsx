// Кнопки «Отменить» / «Вернуть» и обёртка для обычных полей ввода.
import { useEffect, useRef, useState } from 'react'
import { createHistory, historyKey, isTyping } from './history.js'

const arrow = (flip) => (
  <svg viewBox="0 0 20 20" width="17" height="17" aria-hidden="true" style={flip ? { transform: 'scaleX(-1)' } : undefined}>
    <path d="M7 4L3 8l4 4M3 8h9a5 5 0 0 1 0 10H9" transform="translate(0 -1)" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

export function HistoryButtons({ canUndo, canRedo, onStep, className = 'hf-btn' }) {
  const button = (dir, label, keys, enabled) => (
    <button className={className} type="button" title={`${label} (${keys})`} aria-label={label} disabled={!enabled} onMouseDown={(e) => e.preventDefault()} onClick={() => onStep(dir)}>
      {arrow(dir === 'redo')}
    </button>
  )
  return <>{button('undo', 'Отменить', 'Ctrl+Z', canUndo)}{button('redo', 'Вернуть', 'Ctrl+Y', canRedo)}</>
}

// children — одно управляемое поле (input или textarea), value и onValue — его значение и установка
export default function HistoryField({ value, onValue, children }) {
  const hist = useRef(null)
  hist.current ||= createHistory(value)
  const typing = useRef(false)
  const box = useRef(null)
  const stepRef = useRef(null)
  const [, redraw] = useState(0)

  useEffect(() => {
    if (value !== hist.current.current()) { hist.current.push(value, typing.current); redraw((n) => n + 1) }
    typing.current = false
  }, [value])

  const step = (dir) => {
    onValue(hist.current[dir]())
    redraw((n) => n + 1)
    box.current.querySelector('input, textarea').focus()
  }
  stepRef.current = step

  // «Отменить» из контекстного меню и жесты телефона идут мимо клавиатуры
  useEffect(() => {
    const el = box.current
    const onBefore = (e) => {
      if (e.inputType !== 'historyUndo' && e.inputType !== 'historyRedo') return
      e.preventDefault()
      stepRef.current(e.inputType === 'historyUndo' ? 'undo' : 'redo')
    }
    el.addEventListener('beforeinput', onBefore)
    return () => el.removeEventListener('beforeinput', onBefore)
  }, [])

  return (
    <div
      ref={box}
      className="hf"
      onInput={(e) => { typing.current = isTyping(e.nativeEvent) }}
      onKeyDown={(e) => { const dir = historyKey(e); if (dir) { e.preventDefault(); step(dir) } }}
    >
      {children}
      <span className="hf-btns">
        <HistoryButtons canUndo={hist.current.canUndo()} canRedo={hist.current.canRedo()} onStep={step} />
      </span>
    </div>
  )
}
