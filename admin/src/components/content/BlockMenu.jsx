// Бургер-меню блока: два пункта — «История изменений» (список версий с датами,
// любую можно вернуть) и «Восстановить оригинал» (заводские значения у зашитых
// блоков, состояние при создании — у своих). Ставится в шапку каждой карточки.
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import ConfirmDialog from '../ConfirmDialog.jsx'
import { burgerIcon, historyIcon, revertIcon } from '../icons.jsx'

// подписи действий в истории
const ACTION_LABEL = {
  create: 'Создание блока',
  save: 'Сохранение правки',
  remove: 'Блок удалён',
  restore: 'Возвращено из истории',
  original: 'Возвращён оригинал',
}

// краткий предпросмотр версии по типу блока
function previewOf(blockKey, data) {
  if (!data) return ''
  const kind = blockKey.split(':')[0]
  if (kind === 'intro') return data.hero?.[0] || ''
  if (kind === 'privacy') return data.lead || ''
  if (kind === 'tariff-intro') return data.text?.[0] || ''
  if (kind === 'terms') return `${data.terms?.length || 0} терм. — ${data.terms?.[0]?.term || ''}`
  if (kind === 'window') return [data.title, data.text?.[0]].filter(Boolean).join(' — ')
  if (kind === 'tariff') return `${data.title} — ${data.price === 0 ? 'Бесплатно' : `${data.price} ₽`}`
  if (kind === 'page') return data.title || ''
  return ''
}

export default function BlockMenu({ blockKey, label = 'этого блока', onSaved }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)          // открыт ли дропдаун меню
  const [loading, setLoading] = useState(false)    // история грузится
  const [versions, setVersions] = useState(null)   // список версий (null — окно закрыто)
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const rootRef = useRef(null)
  const dialogRef = useRef(null)

  // клик мимо и Esc закрывают дропдаун
  useEffect(() => {
    if (!open) return
    const away = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc) }
  }, [open])

  useEffect(() => { if (versions !== null && dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal() }, [versions])

  const fail = (ex) => { if (ex.status !== 401) toast(Object.values(ex.data?.fields || {})[0] || ex.message, true) }

  const showHistory = async () => {
    setOpen(false)
    setLoading(true)
    setVersions([])
    try {
      const res = await api(`/api/admin/history/${encodeURIComponent(blockKey)}`)
      setVersions(res.versions || [])
    } catch (ex) {
      closeHistory()
      fail(ex)
    } finally {
      setLoading(false)
    }
  }

  const closeHistory = () => { setVersions(null); setLoading(false) }

  // вернуться к версии из истории; ts=null — оригинал
  const restore = async (ts) => {
    setBusy(true)
    try {
      if (ts === null) await api(`/api/admin/history/${encodeURIComponent(blockKey)}/restore-original`, { method: 'POST', body: {} })
      else await api(`/api/admin/history/${encodeURIComponent(blockKey)}/restore`, { method: 'POST', body: { ts } })
      toast(ts === null ? `Оригинал ${label} возвращён` : `Версия ${label} восстановлена`)
      setConfirming(false)
      dialogRef.current?.close()
      closeHistory()
      await onSaved?.()
    } catch (ex) {
      fail(ex)
    } finally {
      setBusy(false)
    }
  }

  const latestTs = versions?.length ? versions[0].ts : null

  return (
    <span className="bm-wrap" ref={rootRef}>
      <button
        className="bm-btn"
        type="button"
        aria-label="Меню блока: история изменений и восстановление оригинала"
        aria-haspopup="menu"
        aria-expanded={open}
        title="История изменений и восстановление оригинала"
        onClick={() => setOpen((v) => !v)}
      >
        {burgerIcon()}
      </button>
      {open && (
        <span className="bm-pop" role="menu">
          <button className="bm-item" type="button" role="menuitem" onClick={showHistory}>
            {historyIcon()}
            <span>История изменений</span>
          </button>
          <button className="bm-item" type="button" role="menuitem" onClick={() => { setOpen(false); setConfirming(true) }}>
            {revertIcon()}
            <span>Восстановить оригинал</span>
          </button>
        </span>
      )}

      {versions !== null && (
        <dialog
          className="hist-dialog"
          ref={dialogRef}
          aria-labelledby="hist-title"
          onClick={(e) => { if (e.target === dialogRef.current) dialogRef.current.close() }} // клик по затемнению
          onClose={closeHistory}
        >
          <h2 id="hist-title">История изменений</h2>
          <p className="hint muted">Каждое сохранение {label} попадает в историю, новые сверху. Любую версию можно вернуть — текущая сохранится в истории тоже.</p>
          {loading ? (
            <p className="hist-empty muted">Загрузка…</p>
          ) : versions.length ? (
            <div className="hist-list">
              {versions.map((v) => (
                <div key={v.ts} className="hist-item">
                  <div className="hist-meta">
                    <span className="hist-when">{new Date(v.ts).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="hist-action">{ACTION_LABEL[v.action] || v.action}</span>
                    {v.ts === latestTs && <span className="pg-flag">Текущая версия</span>}
                  </div>
                  <p className="hist-preview">{previewOf(blockKey, v.data) || '—'}</p>
                  <button className="btn small" type="button" disabled={busy || v.ts === latestTs} title={v.ts === latestTs ? 'Это уже текущая версия' : 'Вернуть блок к этой версии'} onClick={() => restore(v.ts)}>Восстановить</button>
                </div>
              ))}
            </div>
          ) : (
            <p className="hist-empty muted">История пока пуста: сохраните блок, и версия появится здесь.</p>
          )}
          <div className="detail-actions">
            <button className="btn primary" type="button" onClick={() => dialogRef.current?.close()}>Закрыть</button>
          </div>
        </dialog>
      )}

      {confirming && (
        <ConfirmDialog
          title="Восстановить оригинал?"
          message={`Блок вернётся к исходному состоянию: у зашитых блоков — заводские тексты и настройки, у добавленных в панели — то, что было при создании. Текущие правки сохранятся в истории.`}
          confirmLabel="Да, восстановить оригинал"
          onConfirm={() => restore(null)}
          onCancel={() => setConfirming(false)}
        />
      )}
    </span>
  )
}
