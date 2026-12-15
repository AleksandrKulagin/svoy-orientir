// Всплывающие уведомления панели: один контекст на всё приложение.
// toast('Текст') — обычное, toast('Текст', true) — об ошибке (красное).
import { createContext, useCallback, useContext, useRef, useState } from 'react'

const ToastContext = createContext(() => {})
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }) {
  const [toastState, setToastState] = useState({ text: '', bad: false, hidden: true })
  const timer = useRef(0)

  const toast = useCallback((text, bad = false) => {
    setToastState({ text, bad, hidden: false })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setToastState((s) => ({ ...s, hidden: true })), 3500)
  }, [])

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div id="toast" className={`toast${toastState.bad ? ' bad' : ''}`} role="status" aria-live="polite" hidden={toastState.hidden}>{toastState.text}</div>
    </ToastContext.Provider>
  )
}
