// «Добавить раздел»: кнопка на всю ширину — такая же, как «+ Добавить» внутри разделов.
// Раздел появится на сайте после «Тарифов»; дальше его можно перетащить, скрыть,
// переименовать или удалить.
import { useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import SiteSelect from '../SiteSelect.jsx'

export default function AddSectionBar({ palette, onSaved }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [color, setColor] = useState('mint')
  const [key, setKey] = useState('')
  const [error, setError] = useState('')

  const create = async (e) => {
    e.preventDefault()
    setError('')
    try {
      const body = { title, color }
      if (key.trim()) body.key = key.trim().toLowerCase()
      const res = await api('/api/admin/pages', { method: 'POST', body })
      toast(`Раздел «${res.page.title}» создан — перетащите его на нужное место`)
      await onSaved()
    } catch (ex) {
      if (ex.status === 401) return
      setError(Object.values(ex.data?.fields || {})[0] || ex.message)
    }
  }

  return (
    <div className="add-section-bar">
      {!open && <button className="add-window add-section" type="button" onClick={() => setOpen(true)}>+ Добавить новый раздел</button>}
      {open && (
        <form className="card add-section-form" onSubmit={create}>
          <h2>Новый раздел</h2>
          <p className="hint muted">Раздел появится на сайте после «Тарифов» и в меню — с папками окон внутри. Потом его можно перетащить на нужное место, скрыть, переименовать или удалить.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="as-grid">
            <label>Название
              <input maxLength="120" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: Родительский клуб" aria-label="Название раздела" autoFocus />
            </label>
            <label>Цвет
              <SiteSelect options={palette.map((p) => ({ value: p.key, label: p.label, swatch: p.hex }))} value={color} ariaLabel="Цвет раздела" onChange={setColor} />
            </label>
            <label>Ключ (адрес)
              <input maxLength="32" value={key} onChange={(e) => setKey(e.target.value)} placeholder="например: club (необязательно)" aria-label="Ключ раздела" autoCapitalize="none" spellCheck="false" />
            </label>
          </div>
          <div className="detail-actions">
            <button className="btn primary" type="submit">Создать раздел</button>
            <button className="btn" type="button" onClick={() => setOpen(false)}>Отмена</button>
          </div>
        </form>
      )}
    </div>
  )
}
