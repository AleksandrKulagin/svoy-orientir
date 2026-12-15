// Всплывающее подтверждение удаления: открывается поверх карточки, Esc и клик
// по затемнению отменяют. onConfirm возвращает строку с ошибкой — или ничего (успех).
import { useEffect, useRef, useState } from 'react'

export default function ConfirmDialog({ title, message, confirmLabel = 'Да, удалить', onConfirm, onCancel }) {
  const ref = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { ref.current?.showModal() }, [])

  const run = async () => {
    setBusy(true)
    setError('')
    const err = await onConfirm()
    setBusy(false)
    if (err) { setError(err); return }
    ref.current?.close()
  }

  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby="confirm-title"
      onClick={(e) => { if (e.target === ref.current && !busy) ref.current?.close() }} // клик по затемнению
      onClose={onCancel}
    >
      <h2 id="confirm-title">{title}</h2>
      <p>{message}</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="detail-actions">
        <button className="btn danger" type="button" disabled={busy} autoFocus onClick={run}>{confirmLabel}</button>
        <button className="btn" type="button" disabled={busy} onClick={() => ref.current?.close()}>Отмена</button>
      </div>
    </dialog>
  )
}
