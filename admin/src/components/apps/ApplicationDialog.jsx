// Карточка заявки (нативный <dialog>): сведения, статус, заметка, удаление через
// всплывающее подтверждение. Клик по затемнению и Esc закрывают карточку; пока она
// открыта, автоновление не мешает.
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import SiteSelect from '../SiteSelect.jsx'
import ConfirmDialog from '../ConfirmDialog.jsx'
import { trashIcon } from '../icons.jsx'
import { priceText } from './priceText.js'

const fmtDate = (iso) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const contactHref = (contact) => (contact.includes('@') ? `mailto:${contact}` : `tel:${(contact.trim().startsWith('+') ? '+' : '') + contact.replace(/\D/g, '')}`)

export default function ApplicationDialog({ item, statuses, dialogOpenRef, onClose, onSaved }) {
  const toast = useToast()
  const ref = useRef(null)
  const [status, setStatus] = useState(item.status)
  const [note, setNote] = useState(item.note || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    const dlg = ref.current
    dialogOpenRef.current = true
    dlg.showModal()
    return () => { dialogOpenRef.current = false }
  }, [dialogOpenRef])

  const close = () => ref.current?.close()

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api(`/api/admin/applications/${item.id}`, { method: 'PATCH', body: { status, note } })
      toast(`Заявка №${item.id} сохранена`)
      onSaved()
    } catch (err) {
      if (err.status === 401) return
      setError(err.data?.fields ? Object.values(err.data.fields).join('. ') : err.message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setError('')
    try {
      await api(`/api/admin/applications/${item.id}`, { method: 'DELETE' })
      toast(`Заявка №${item.id} удалена`)
      onSaved()
      return null
    } catch (err) {
      if (err.status === 401) return 'Сессия истекла — войдите снова'
      return err.message
    }
  }

  const row = (label, content) => (
    <div>
      <dt>{label}</dt>
      <dd>{content}</dd>
    </div>
  )

  return (
    <dialog
      ref={ref}
      aria-labelledby="d-title"
      onClick={(e) => { if (e.target === ref.current) close() }} // клик по затемнению
      onClose={onClose}
    >
      <form className="detail" onSubmit={save}>
        <div className="detail-head">
          <h2 id="d-title">Заявка №{item.id}</h2>
          <button className="icon-btn" type="button" aria-label="Закрыть" onClick={close}>×</button>
        </div>
        <dl className="fields">
          {row('Получена', fmtDate(item.createdAt))}
          {row('Тариф', item.tariff?.title || '—')}
          {row('Цена', priceText(item.price))}
          {row('Имя', item.name)}
          {row('Контакт', <a className="contact" href={contactHref(item.contact)}>{item.contact}</a>)}
          {row('Комментарий', <div className="comment-box">{item.comment || '—'}</div>)}
          {item.updatedAt ? row('Изменена', fmtDate(item.updatedAt)) : null}
        </dl>
        <label>Статус
          <SiteSelect
            options={statuses.map((s) => ({ value: s.key, label: s.label }))}
            value={status}
            ariaLabel="Статус заявки"
            className="ss-status"
            onChange={setStatus}
          />
        </label>
        <label>Заметка (видна только вам)
          <textarea name="note" rows="4" maxLength="2000" placeholder="Например: созвонились, ждём оплату" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="detail-actions">
          <button className="btn primary" type="submit" disabled={busy}>Сохранить</button>
          <span className="spacer" />
          {!confirming && (
            <button className="btn danger btn-delete" type="button" title="Удалить заявку" aria-label={`Удалить заявку №${item.id}`} onClick={() => setConfirming(true)}>
              {trashIcon()}
              <span>Удалить</span>
            </button>
          )}
        </div>
        {confirming && (
          <ConfirmDialog
            title={`Удалить заявку №${item.id}?`}
            message={`Заявка №${item.id} будет удалена безвозвратно вместе с контактами и заметкой. Это нужно, например, если человек просит удалить его данные.`}
            confirmLabel="Да, удалить насовсем"
            onConfirm={remove}
            onCancel={() => setConfirming(false)}
          />
        )}
      </form>
    </dialog>
  )
}
