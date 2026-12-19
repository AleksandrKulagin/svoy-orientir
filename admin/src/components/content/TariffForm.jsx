// Карточка тарифа в панели: название, цена, описание, пункты, плашка и цвет;
// «глаз» скрывает тариф с сайта, удаление — из всплывающего окна (последний тариф
// сервер не даст удалить). «Отменить изменения» гаснет, пока правок нет.
// Порядок — перетаскиванием за ручку (карточка едет за курсором — dragGhost.js)
// или шагом с клавиатуры; бургер-меню — история изменений и возврат оригинала.
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import { readPrice, PRICE_HINT } from './priceValue.js'
import RichEditor from '../RichEditor.jsx'
import SiteSelect from '../SiteSelect.jsx'
import ConfirmDialog from '../ConfirmDialog.jsx'
import BlockMenu from './BlockMenu.jsx'
import { chevronIcon, eyeIcon, trashIcon, Grip } from '../icons.jsx'
import { startGhostDrag } from './dragGhost.js'

export default function TariffForm({ tariff, palette, onSaved, keyMove, dragStart, dragEnd, dragOver, dropTariff, dropMark }) {
  const toast = useToast()
  const [title, setTitle] = useState(tariff.title)
  // свёрнутый тариф-подраздел — как свёрнутые видео, окна и разделы; тело прячется, шапка остаётся
  const [collapsed, setCollapsed] = useState(false)
  const [price, setPrice] = useState(String(tariff.price))
  const [descr, setDescr] = useState(tariff.intro)
  const [badge, setBadge] = useState(tariff.badge || '')
  const [color, setColor] = useState(palette.some((p) => p.key === tariff.color) ? tariff.color : 'green')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const itemsRef = useRef(null)
  // исходное состояние — для «Отменить изменения»
  const initial = { title: tariff.title, price: String(tariff.price), intro: tariff.intro, items: tariff.items.join('\n'), badge: tariff.badge || '', color }

  // ── «Отменить изменения»: активна, только если что-то отличается от сохранённого ──
  const baseline = useRef(null)
  const [tick, setTick] = useState(0)
  const [dirty, setDirty] = useState(false)
  useEffect(() => { if (baseline.current === null && itemsRef.current) baseline.current = itemsRef.current.getValue() }, [])
  useEffect(() => {
    setDirty(title !== initial.title || price !== initial.price || descr !== initial.intro || badge !== initial.badge || color !== initial.color || itemsRef.current.getValue() !== baseline.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, title, price, descr, badge, color])

  const reset = () => {
    setTitle(initial.title)
    setPrice(initial.price)
    setDescr(initial.intro)
    setBadge(initial.badge)
    setColor(initial.color)
    itemsRef.current?.load(initial.items)
    setTick((t) => t + 1)
    toast('Правки отменены — тариф вернулся к сохранённому')
  }

  const save = async () => {
    const priceValue = readPrice(price)
    if (priceValue === null) { toast(PRICE_HINT, true); return }
    setBusy(true)
    try {
      await api(`/api/admin/tariffs/${tariff.key}`, { method: 'PUT', body: { title, price: priceValue, intro: descr, items: itemsRef.current.getValue(), badge, color } })
      toast(`Тариф «${title.trim() || tariff.title}» сохранён`)
      await onSaved()
    } catch (ex) {
      if (ex.status !== 401) toast(Object.values(ex.data?.fields || {}).join('. ') || ex.message, true)
    } finally {
      setBusy(false)
    }
  }

  // глаз: скрыть тариф с сайта (карточка и выбор в форме записи пропадают) или вернуть
  const isHidden = tariff.hidden === true
  const toggleHidden = async () => {
    try {
      await api(`/api/admin/tariffs/${tariff.key}`, { method: 'PUT', body: { hidden: !isHidden } })
      toast(isHidden ? `Тариф «${tariff.title}» снова на сайте` : `Тариф «${tariff.title}» скрыт с сайта`)
      await onSaved()
    } catch (ex) {
      if (ex.status !== 401) toast(Object.values(ex.data?.fields || {}).join('. ') || ex.message, true)
    }
  }

  // удаление — из всплывающего окна
  const remove = async () => {
    try {
      await api(`/api/admin/tariffs/${tariff.key}`, { method: 'DELETE' })
      toast(`Тариф «${tariff.title}» удалён с сайта`)
      await onSaved()
      return null
    } catch (ex) {
      if (ex.status === 401) return 'Сессия истекла — войдите снова'
      return Object.values(ex.data?.fields || {})[0] || ex.message
    }
  }

  // ── перетаскивание карточки тарифа за ручку: карточка едет за курсором ──
  const cardRef = useRef(null)
  const keyStep = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    keyMove?.(tariff.key, e.shiftKey ? 'up' : 'down')
  }
  const isDropTarget = dropMark && dropMark.key === tariff.key

  return (
    <form
      ref={cardRef}
      className={`card tg-tariff${isHidden ? ' is-hidden' : ''}${collapsed ? ' is-collapsed' : ''}${isDropTarget ? (dropMark.before ? ' drop-before' : ' drop-after') : ''}`}
      data-tariff-key={tariff.key}
      style={isDropTarget && dropMark?.h ? { '--drop-gap': `${dropMark.h}px` } : undefined}
      onSubmit={(e) => { e.preventDefault(); save() }}
      onDragOver={dragOver ? (e) => dragOver(tariff.key, e) : undefined}
      onDrop={dropTariff ? (e) => { e.preventDefault(); dropTariff(tariff.key) } : undefined}
    >
      <div className="tg-head">
        <span
          className="cc-drag"
          draggable
          role="button"
          tabIndex="0"
          title="Перетащите, чтобы поменять тарифы местами"
          aria-label={`Перетащить тариф «${tariff.title}» — или используйте Enter на ручке`}
          onKeyDown={keyStep}
          onDragStart={(e) => {
            dragStart({ type: 'tariff', key: tariff.key, h: Math.round(Math.min(cardRef.current?.getBoundingClientRect().height || 0, 240)) })
            e.dataTransfer.effectAllowed = 'move'
            try { e.dataTransfer.setData('text/plain', tariff.key) } catch { /* ignore */ }
            startGhostDrag(e, cardRef.current) // взятая карточка едет за курсором
          }}
          onDragEnd={dragEnd}
        >
          <Grip cls="cc-drag-grip" />
        </span>
        <h3>Тариф «{tariff.title}»</h3>
        <span className="cc-key">{`#${tariff.key}${tariff.builtin ? ' · зашитый' : ''}`}</span>
        {isHidden ? <span className="pg-flag">Скрыт с сайта</span> : null}
        <span className="tg-ops">
          <button
            className={`tg-eye${isHidden ? ' is-off' : ''}`}
            type="button"
            title={isHidden ? 'Вернуть тариф на сайт' : 'Скрыть тариф с сайта'}
            aria-label={isHidden ? `Вернуть тариф «${tariff.title}» на сайт` : `Скрыть тариф «${tariff.title}» с сайта`}
            onClick={toggleHidden}
          >
            {eyeIcon(isHidden)}
          </button>
          <BlockMenu blockKey={`tariff:${tariff.key}`} label={`тарифа «${tariff.title}»`} onSaved={onSaved} />
          <button
            className="pg-toggle"
            type="button"
            title={collapsed ? 'Развернуть тариф' : 'Свернуть тариф'}
            aria-label={`Свернуть или развернуть тариф «${tariff.title}»`}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((c) => !c)}
          >
            <span className={`pg-chevron${collapsed ? ' is-collapsed' : ''}`} aria-hidden="true">{chevronIcon()}</span>
          </button>
        </span>
      </div>
      {/* свёрнутый тариф прячет тело атрибутом hidden (не размонтировкой): набранный текст не теряется */}
      <div className="tg-body" hidden={collapsed}>
      <div className="tg-grid">
        <label>Название
          <input className="fx-name" value={title} maxLength="120" required aria-label="Название тарифа" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>Цена, ₽ (0 — «Бесплатно»)
          <input type="number" min="0" max="1000000" step="1" value={price} aria-label="Цена тарифа, ₽" onChange={(e) => setPrice(e.target.value)} />
        </label>
      </div>
      <label>Короткое описание
        <input className="fx-tintro" value={descr} maxLength="300" aria-label="Короткое описание" onChange={(e) => setDescr(e.target.value)} />
      </label>
      <div className="field">
        <span className="field-label">Пункты — каждая строка пункт на карточке</span>
        <RichEditor ref={itemsRef} fx="items" value={initial.items} rows={4} placeholder="Каждая строка — пункт." ariaLabel="Пункты тарифа" onInput={() => setTick((t) => t + 1)} />
      </div>
      <div className="tg-grid">
        <label>Плашка (необязательно)
          <input className="fx-badge" value={badge} maxLength="120" placeholder="Необязательная плашка на карточке" aria-label="Плашка" onChange={(e) => setBadge(e.target.value)} />
        </label>
        <label>Цвет карточки
          <SiteSelect options={palette.map((p) => ({ value: p.key, label: p.label, swatch: p.hex }))} value={color} ariaLabel="Цвет карточки" onChange={setColor} />
        </label>
      </div>
      <div className="detail-actions">
        <button className="btn primary" type="submit" disabled={busy}>Сохранить тариф</button>
        <button className="btn" type="button" disabled={!dirty} title="Отменить правки: вернуть сохранённые значения" onClick={reset}>Отменить изменения</button>
        <span className="spacer" />
        {/* удаление — как у видео: кнопка в правом нижнем углу карточки */}
        {!confirming && (
          <button className="btn danger btn-delete" type="button" title="Удалить тариф…" aria-label={`Удалить тариф «${tariff.title}»`} onClick={() => setConfirming(true)}>
            {trashIcon()}
            <span>Удалить</span>
          </button>
        )}
      </div>
      </div>
      {confirming && (
        <ConfirmDialog
          title={`Удалить тариф «${tariff.title}»?`}
          message={`Тариф «${tariff.title}» исчезнет с сайта и из формы записи безвозвратно. Заявки это не затрагивает.`}
          confirmLabel="Да, удалить"
          onConfirm={remove}
          onCancel={() => setConfirming(false)}
        />
      )}
    </form>
  )
}
