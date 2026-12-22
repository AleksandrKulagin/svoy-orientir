// Одна карточка окна: добавление (section == null) или правка существующего окна-раздела.
// Название, цвет, раздел и текст; «Отменить изменения» гаснет, пока правок нет.
// Окна одного раздела меняются местами за ручку слева от заголовка (карточка едет за
// курсором — dragGhost.js; или шагают с клавиатуры). Бургер-меню — история и возврат.
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import SiteSelect from '../SiteSelect.jsx'
import RichEditor from '../RichEditor.jsx'
import ConfirmDialog from '../ConfirmDialog.jsx'
import BlockMenu from './BlockMenu.jsx'
import { Grip, chevronIcon, trashIcon } from '../icons.jsx'
import { startGhostDrag } from './dragGhost.js'

export default function WindowCard({ section, presetPage, pages, palette, sections, pageWindowKeys, applyWindowOrder, onSaved, onCancel, autoFocusTitle, dragStart, dragEnd, dragOver, dropWindow, dropMark }) {
  const toast = useToast()
  const isAdd = !section
  const isMicro = section?.key === 'micro'
  const isVideo = section?.key === 'video' // у окна «Видео» текст не используется — ролики правятся в блоке ниже
  const [title, setTitle] = useState(section?.title || '')
  // свёрнутое окно-подраздел — как свёрнутые видео и разделы; шапка остаётся, тело прячется
  const [collapsed, setCollapsed] = useState(false)
  const [color, setColor] = useState(palette.some((p) => p.key === section?.color) ? section.color : palette[0].key)
  // раздел, в котором живёт окно. Окно из удалённого раздела не переставляем: сначала раздел нужно восстановить
  const inActive = isAdd || pages.some((x) => x.key === section.page)
  const initialPage = pages.some((x) => x.key === section?.page)
    ? section.page
    : (presetPage && pages.some((x) => x.key === presetPage) ? presetPage : pages[0]?.key)
  const [page, setPage] = useState(initialPage)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const textRef = useRef(null)
  // исходное состояние — для «Отменить изменения»
  const initial = { title: section?.title || '', color, page: initialPage, text: section ? section.text.join('\n') : '' }

  // ── «Отменить изменения»: активна, только если что-то отличается от сохранённого ──
  const baseline = useRef(null) // текст при загрузке карточки (после преобразования разметки)
  const [tick, setTick] = useState(0)
  const [dirty, setDirty] = useState(false)
  useEffect(() => { if (!isAdd && !isVideo && baseline.current === null && textRef.current) baseline.current = textRef.current.getValue() }, [isAdd, isVideo])
  useEffect(() => {
    if (isAdd) return
    const textDirty = !isVideo && textRef.current?.getValue() !== baseline.current
    setDirty(title !== initial.title || color !== initial.color || page !== initial.page || textDirty)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, title, color, page, isAdd, isVideo])

  const reset = () => {
    setTitle(initial.title)
    setColor(initial.color)
    if (initialPage) setPage(initial.page)
    if (!isVideo) textRef.current?.load(initial.text)
    setError('')
    setTick((t) => t + 1)
    toast('Правки отменены — форма вернулась к сохранённому состоянию')
  }

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const body = { title, color }
      if (!isVideo) body.text = textRef.current.getValue()
      if (page) body.page = page
      if (isAdd) {
        const res = await api('/api/admin/content', { method: 'POST', body })
        const where = pages.find((p) => p.key === res.section.page)
        toast(`Окно «${res.section.title}» добавлено в раздел «${where?.title || res.section.page}» — папка появится на сайте`)
      } else {
        const res = await api(`/api/admin/content/${section.key}`, { method: 'PUT', body })
        toast(`Окно «${res.section.title}» сохранено`)
      }
      await onSaved()
    } catch (ex) {
      if (ex.status === 401) return
      setError(Object.values(ex.data?.fields || {}).join('. ') || ex.message)
    } finally {
      setBusy(false)
    }
  }

  // удаление — из всплывающего окна
  const remove = async () => {
    try {
      await api(`/api/admin/content/${section.key}`, { method: 'DELETE' })
      toast(`Окно «${section.title}» удалено с сайта`)
      await onSaved()
      return null
    } catch (ex) {
      if (ex.status === 401) return 'Сессия истекла — войдите снова'
      return Object.values(ex.data?.fields || {})[0] || ex.message
    }
  }

  // ── перетаскивание окна за ручку: карточка едет за курсором внутри своего раздела ──
  const cardRef = useRef(null)
  const keyMove = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    // с клавиатуры окно шагает вверх/вниз среди окон своего раздела
    const keys = [...(pageWindowKeys || [])]
    const i = keys.indexOf(section.key)
    const j = i + (e.shiftKey ? -1 : 1)
    if (i < 0 || j < 0 || j >= keys.length) return
    ;[keys[i], keys[j]] = [keys[j], keys[i]]
    applyWindowOrder(section.page, keys)
  }
  const isDropTarget = dropMark && dropMark.type === 'window' && dropMark.key === section.key

  return (
    <form
      ref={cardRef}
      className={`card content-card${isAdd ? ' add' : ''}${collapsed ? ' is-collapsed' : ''}${isDropTarget ? (dropMark.before ? ' drop-before' : ' drop-after') : ''}`}
      data-window-key={section?.key}
      style={isDropTarget && dropMark?.h ? { '--drop-gap': `${dropMark.h}px` } : undefined}
      onSubmit={save}
      onDragOver={dragOver && !isAdd ? (e) => dragOver('window', section.key, e) : undefined}
      onDrop={dropWindow && !isAdd ? (e) => { e.preventDefault(); dropWindow(section.key) } : undefined}
    >
      <div className="cc-head">
        {!isAdd && dragStart && (
          <span
            className="cc-drag"
            draggable
            role="button"
            tabIndex="0"
            title="Перетащите, чтобы поменять окна местами внутри раздела"
            aria-label={`Перетащить окно «${section.title}»`}
            onKeyDown={keyMove}
            onDragStart={(e) => {
              dragStart({ type: 'window', key: section.key, page: section.page, h: Math.round(Math.min(cardRef.current?.getBoundingClientRect().height || 0, 240)) })
              e.dataTransfer.effectAllowed = 'move'
              try { e.dataTransfer.setData('text/plain', section.key) } catch { /* ignore */ }
              startGhostDrag(e, cardRef.current) // взятая карточка едет за курсором
            }}
            onDragEnd={dragEnd}
          >
            <Grip cls="cc-drag-grip" />
          </span>
        )}
        {isAdd
          ? <h2>Новая папка</h2>
          : <h2 className="f-site">{section.title}<span className="cc-key">{`#${section.key}${section.builtin ? ' · зашитое' : ' · добавлено в панели'}`}</span></h2>}
        <span className="spacer" />
        {!isAdd && <BlockMenu blockKey={`window:${section.key}`} label={`окна «${section.title}»`} onSaved={onSaved} />}
        {!isAdd && (
          <button
            className="pg-toggle"
            type="button"
            title={collapsed ? 'Развернуть окно' : 'Свернуть окно'}
            aria-label={`Свернуть или развернуть окно «${section.title}»`}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((c) => !c)}
          >
            <span className={`pg-chevron${collapsed ? ' is-collapsed' : ''}`} aria-hidden="true">{chevronIcon()}</span>
          </button>
        )}
      </div>
      {/* свёрнутое окно прячет тело атрибутом hidden (не размонтировкой): набранный текст не теряется */}
      <div className="cc-body" hidden={!isAdd && collapsed}>
      <div className="cc-row">
        <label>Название
          <input className="fx-label" name="title" maxLength="120" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder={isAdd ? 'Например: Ответы на частые вопросы' : undefined} autoFocus={autoFocusTitle} />
        </label>
        <label>Цвет окна
          <SiteSelect options={palette.map((p) => ({ value: p.key, label: p.label, swatch: p.hex }))} value={color} ariaLabel="Цвет окна" onChange={setColor} />
        </label>
        {inActive && initialPage
          ? <label>Раздел
              <SiteSelect options={pages.map((p) => ({ value: p.key, label: p.title }))} value={page} ariaLabel="Раздел, в котором живёт окно" onChange={setPage} />
            </label>
          : <p className="hint muted">Раздел удалён с сайта — окно вернётся на место после его восстановления</p>}
      </div>
      {isVideo ? (
        <p className="hint muted">Окно показывает ролики из блока «Видео» под этой карточкой — текст здесь не используется. В карточке окна меняются только название и цвет.</p>
      ) : (
        <div className="field">
          <h3 className="field-label">{isMicro ? 'Диагностические блоки — задания и карточки' : 'Текст — каждая строка станет абзацем на сайте'}</h3>
          <RichEditor ref={textRef} lists fx="window" value={initial.text} rows={5} placeholder={isMicro ? 'Название пробы — «1. …», затем строки «Исходное положение: …», «Действие: …», «Отметьте: …».' : 'Строки идут подряд, как в поле. Пустая строка — пропуск между абзацами.'} ariaLabel="Текст окна" onInput={isAdd ? undefined : () => setTick((t) => t + 1)} />
        </div>
      )}
      {isMicro && <p className="hint muted">Строки складываются в колоду карточек: «Подготовьте: …» — инструменты, «1. Название» — новая проба, «Исходное положение: …» — красная карточка, «Действие: …» — зелёная, «Отметьте: …» — что наблюдать. Строки до первой пробы — заголовок. Без строк с пробами текст показывается как обычные абзацы.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="detail-actions">
        <button className="btn primary" type="submit" disabled={busy}>{isAdd ? 'Добавить окно' : 'Сохранить'}</button>
        {!isAdd && (
          <button className="btn" type="button" disabled={!dirty} title="Отменить правки: вернуть сохранённые значения" onClick={reset}>Отменить изменения</button>
        )}
        {isAdd && onCancel && <button className="btn" type="button" onClick={onCancel}>Отмена</button>}
        {section && !section.builtin && (
          <span className="spacer" />
        )}
        {/* удаление — как у видео: кнопка в правом нижнем углу карточки */}
        {section && !section.builtin && !confirming && (
          <button className="btn danger btn-delete" type="button" title="Удалить окно…" aria-label={`Удалить окно «${section.title}»`} onClick={() => setConfirming(true)}>
            {trashIcon()}
            <span>Удалить</span>
          </button>
        )}
        {section && section.builtin && <span className="muted cc-builtin">Зашитое на сайте окно: можно править, нельзя удалить</span>}
      </div>
      </div>
      {confirming && (
        <ConfirmDialog
          title={`Удалить окно «${section.title}»?`}
          message={`Окно «${section.title}» исчезнет с сайта безвозвратно. Заявки это не затрагивает.`}
          confirmLabel="Да, удалить"
          onConfirm={remove}
          onCancel={() => setConfirming(false)}
        />
      )}
    </form>
  )
}
