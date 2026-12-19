// Группа-раздел: шапка с операциями, окна внутри; deleted — ждёт восстановления.
// Операции: скрыть/показать (глаз), порядок — перетаскиванием за ручку (карточка едет
// за курсором — dragGhost.js) или шагом с клавиатуры, переименовать (карандаш),
// перекрасить (свой раздел), удалить с восстановлением. Бургер-меню — история и возврат.
import { Fragment, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import { chevronIcon, eyeIcon, pencilIcon, trashIcon, Grip } from '../icons.jsx'
import SiteSelect from '../SiteSelect.jsx'
import ConfirmDialog from '../ConfirmDialog.jsx'
import WindowCard from './WindowCard.jsx'
import GlossaryEditor from './GlossaryEditor.jsx'
import TariffsBody from './TariffsBody.jsx'
import VideosBody from './VideosBody.jsx'
import BlockMenu from './BlockMenu.jsx'
import { startGhostDrag } from './dragGhost.js'
import { readCollapsed, writeCollapsed } from './collapsed.js'

// подсказки к разделам, у которых есть особенности
const HANDY_HINT = 'Заголовок «Подручный» на странице нарисован картинкой — переименование меняет пункт меню, а не сам заголовок.'

// значок «?» в поле названия: подсказка открывается наведением мыши, нажатием или с клавиатуры
function HelpMark({ text }) {
  const [hover, setHover] = useState(false)
  const [pinned, setPinned] = useState(false)
  const close = () => { setHover(false); setPinned(false) }
  const open = hover || pinned
  return (
    <span className="pg-help" onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(true) }} onPointerLeave={() => setHover(false)}>
      <button
        type="button"
        className="pg-help-btn"
        aria-label="Подсказка о заголовке раздела"
        aria-describedby="pg-help-text"
        aria-expanded={open}
        onClick={(e) => { e.currentTarget.focus(); setPinned((v) => !v) }}
        onBlur={close}
        onKeyDown={(e) => { if (e.key === 'Escape') close() }}
      >?</button>
      <span className="pg-help-pop" role="tooltip" id="pg-help-text" hidden={!open}>{text}</span>
    </span>
  )
}

const PAGE_NOTES = {
  glossary: 'Ниже — весь алфавит сайта: наполните термины по каждой букве. Термины покажутся в окнах букв на сайте.',
  tariffs: 'Ниже — текст и карточки тарифов. Окна-разделы, если они уже есть, встанут под карточками.',
}

export default function PageGroup({ page, pages, palette, sections, content, deleted = false, onSaved, dragStart, dragEnd, dragOver, dropPage, dropWindow, dropMark, winOrder, applyPageOrder, applyWindowOrder }) {
  const toast = useToast()
  const [collapsed, setCollapsed] = useState(() => (deleted ? false : readCollapsed().has(page.key)))
  const [renaming, setRenaming] = useState(false)
  const [renameValue, setRenameValue] = useState(page.title)
  // развёрнутый раздел на время перетаскивания сворачивается (анимацией) — компактнее едет за курсором;
  // сохранённое состояние свёрнутости при этом не трогаем
  const [dragCollapse, setDragCollapse] = useState(false)
  const [colorPop, setColorPop] = useState(false)
  const [colorPick, setColorPick] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [showAdd, setShowAdd] = useState(false)

  const colorOptions = palette.map((p) => ({ value: p.key, label: p.label, swatch: p.hex }))

  const fail = (ex) => { if (ex.status !== 401) toast(Object.values(ex.data?.fields || {})[0] || ex.message, true) }

  // окна раздела: на время анимации перестановки — оптимистичный порядок
  const overrideKeys = winOrder?.[page.key]
  const windows = overrideKeys
    ? overrideKeys.map((k) => sections.find((s) => s.key === k)).filter(Boolean)
    : sections.filter((s) => s.page === page.key)
  const windowKeys = windows.map((s) => s.key)

  const i = pages.findIndex((x) => x.key === page.key)

  const toggle = () => {
    const next = !collapsed
    setCollapsed(next)
    const set = readCollapsed()
    if (next) set.add(page.key); else set.delete(page.key)
    writeCollapsed(set)
  }

  const movePage = async (dir) => {
    const order = pages.map((p) => p.key)
    const at = order.indexOf(page.key)
    const to = at + (typeof dir === 'number' ? dir : dir === 'up' ? -1 : 1)
    if (at < 0 || to < 0 || to >= order.length) return
    ;[order[at], order[to]] = [order[to], order[at]]
    await applyPageOrder(order)
  }

  const setHidden = async (hidden) => {
    try {
      await api(`/api/admin/pages/${page.key}`, { method: 'PUT', body: { hidden } })
      toast(hidden ? `Раздел «${page.title}» скрыт с сайта` : `Раздел «${page.title}» снова виден на сайте`)
      await onSaved()
    } catch (ex) { fail(ex) }
  }

  const restore = async () => {
    try {
      await api(`/api/admin/pages/${page.key}/restore`, { method: 'POST' })
      toast(`Раздел «${page.title}» восстановлен на сайте`)
      await onSaved()
    } catch (ex) { fail(ex) }
  }

  const rename = async (title) => {
    if (!title) return
    try {
      await api(`/api/admin/pages/${page.key}`, { method: 'PUT', body: { title } })
      toast(`Раздел переименован: «${title}»`)
      setRenaming(false)
      await onSaved()
    } catch (ex) { fail(ex) }
  }

  const paint = async (color) => {
    try {
      await api(`/api/admin/pages/${page.key}`, { method: 'PUT', body: { color } })
      toast(`Раздел «${page.title}» перекрашен`)
      setColorPop(false)
      await onSaved()
    } catch (ex) { fail(ex) }
  }

  // удаление — из всплывающего окна; строка-ошибка вернётся в окно, успех — undefined
  const remove = async () => {
    try {
      await api(`/api/admin/pages/${page.key}`, { method: 'DELETE' })
      toast(`Раздел «${page.title}» удалён с сайта — восстановить можно внизу страницы`)
      await onSaved()
      return null
    } catch (ex) {
      if (ex.status === 401) return 'Сессия истекла — войдите снова'
      return Object.values(ex.data?.fields || {})[0] || ex.message
    }
  }

  // ── перетаскивание раздела за ручку в шапке (или шаг вверх/вниз с клавиатуры) ──
  // сам раздел-карточка едет за курсором в пределах списка разделов — startGhostDrag
  const rootRef = useRef(null)
  const gripKey = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    movePage(e.shiftKey ? -1 : 1)
  }
  const isDropTarget = dropMark && dropMark.type === 'page' && dropMark.key === page.key
  const dropCls = isDropTarget ? (dropMark.before ? ' drop-before' : ' drop-after') : ''

  // в глоссарии и тарифах новые блоки не добавляют: в глоссарии — термины по буквам,
  // в тарифах — только карточки тарифов
  const canAddWindows = !deleted && page.key !== 'glossary' && page.key !== 'tariffs'

  // ── шапка группы: при переименовании заголовок заменяется полем ввода того же размера,
  //    поэтому высота шапки не меняется. «Сохранить/Отмена» стоят рядом с полем, а не на месте
  //    кнопок-операций: после закрытия переименования кнопки не «мерцают» под курсором ──
  const head = (
    <div className="pg-head">
      <span
        className="pg-drag"
        draggable={!renaming}
        role="button"
        tabIndex="0"
        title="Перетащите, чтобы поменять разделы местами"
        aria-label={`Перетащить раздел «${page.title}» — или используйте Enter на ручке`}
        onKeyDown={gripKey}
        onDragStart={(e) => {
          // развёрнутый раздел сворачивается — взятая карточка едет компактной; просвет у цели
          // совпадает с высотой свёрнутой карточки (шапка + рамка)
          const willCollapse = !collapsed && !deleted
          const h = willCollapse
            ? Math.round((rootRef.current?.querySelector('.pg-head')?.getBoundingClientRect().height || 62) + 2)
            : Math.round(Math.min(rootRef.current?.getBoundingClientRect().height || 0, 240))
          dragStart({ type: 'page', key: page.key, h })
          if (willCollapse) setDragCollapse(true)
          e.dataTransfer.effectAllowed = 'move'
          try { e.dataTransfer.setData('text/plain', page.key) } catch { /* ignore */ }
          startGhostDrag(e, rootRef.current) // взятый раздел едет за курсором в пределах вкладки
        }}
        onDragEnd={() => { dragEnd(); setDragCollapse(false) }}
      >
        <Grip cls="pg-drag-grip" />
      </span>
      {renaming ? (
        <span className={`pg-field pg-field-rename${page.key === 'handy' ? ' has-help' : ''}`}>
          <input
            className="pg-title-input"
            name="title"
            maxLength="120"
            value={renameValue}
            aria-label="Название раздела"
            autoFocus
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); rename(renameValue.trim()) }
              if (e.key === 'Escape') { setRenaming(false); setRenameValue(page.title) }
            }}
          />
          {page.key === 'handy' && <HelpMark text={HANDY_HINT} />}
        </span>
      ) : (
        <h2>{page.title}</h2>
      )}
      {renaming && (
        <>
          <button className="btn small primary pg-rename-btn" type="button" disabled={!renameValue.trim()} onClick={() => rename(renameValue.trim())}>Сохранить</button>
          <button className="btn small pg-rename-btn" type="button" onClick={() => { setRenaming(false); setRenameValue(page.title) }}>Отмена</button>
          {/* поле и кнопки — слева, рядом друг с другом; остальное место — до правого края:
              кнопки не появляются на месте глаза/карандаша и не «мерцают» под курсором */}
          <span className="spacer" />
        </>
      )}
      {!renaming && <span className="pg-key">{page.custom ? `#${page.key} · свой` : `#${page.key}`}</span>}
      {deleted ? <span className="pg-flag is-deleted">Удалён с сайта</span> : page.hidden ? <span className="pg-flag">Скрыт с сайта</span> : null}
      {!renaming && (
        <div className="pg-ops">
          {deleted ? (
            <button className="btn small" type="button" title="Раздел снова появится на сайте со своими окнами" onClick={restore}>Восстановить на сайт</button>
          ) : (
            <>
              <button
                className={`pg-ico${page.hidden ? ' is-off' : ''}`}
                type="button"
                title={page.hidden ? 'Вернуть раздел на сайт' : 'Скрыть раздел с сайта'}
                aria-label={page.hidden ? `Вернуть раздел «${page.title}» на сайт` : `Скрыть раздел «${page.title}» с сайта`}
                aria-pressed={page.hidden}
                onClick={() => setHidden(!page.hidden)}
              >{eyeIcon(page.hidden)}</button>
              <button
                className="pg-ico"
                type="button"
                title="Переименовать раздел"
                aria-label={`Переименовать раздел «${page.title}»`}
                onClick={() => { setRenameValue(page.title); setRenaming(true) }}
              >{pencilIcon()}</button>
              {page.custom && (
                <button className="btn small" type="button" title="Перекрасить значок и пункт меню" onClick={() => setColorPop(true)}>Цвет</button>
              )}
              <button className="btn-icon small danger" type="button" title="Удалить раздел…" aria-label={`Удалить раздел «${page.title}»`} onClick={() => setConfirming(true)}>{trashIcon()}</button>
              <BlockMenu blockKey={`page:${page.key}`} label={`раздела «${page.title}»`} onSaved={onSaved} />
            </>
          )}
          {colorPop && (
            <span className="pg-color-pop">
              <SiteSelect options={colorOptions} value={colorPick || palette.find((x) => x.hex === page.hex)?.key || 'mint'} ariaLabel="Цвет раздела" onChange={setColorPick} />
              <button className="btn small primary" type="button" onClick={() => paint(colorPick || 'mint')}>ОК</button>
              <button className="btn small" type="button" onClick={() => setColorPop(false)}>Отмена</button>
            </span>
          )}
        </div>
      )}
      <button
        className="pg-toggle"
        type="button"
        title={collapsed ? 'Развернуть раздел' : 'Свернуть раздел'}
        aria-label={`Свернуть или развернуть раздел «${page.title}»`}
        aria-expanded={!collapsed}
        onClick={toggle}
      >
        <span className={`pg-chevron${collapsed ? ' is-collapsed' : ''}`} aria-hidden="true">{chevronIcon()}</span>
      </button>
    </div>
  )

  // ── тело раздела: «шевроном» сворачивается целиком (hidden); при ПЕРЕТАСКИВАНИИ развёрнутый
  //    раздел сворачивается анимацией: .pg-body переводит строку сетки 1fr → 0fr, внутренний
  //    слой .pg-windows обрезает содержимое, подложка .pg-win-in хранит отступы и фон ──
  const body = (
    <div className="pg-body" hidden={collapsed}>
      <div
        className="pg-windows"
        onDragOver={(e) => {
          if (dropMark?.type !== 'window') return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }}
        onDrop={(e) => {
          if (dropMark?.type !== 'window') return
          e.preventDefault()
          dropWindow(dropMark.key)
        }}
      >
        <div className="pg-win-in">
          {page.key === 'glossary' && !deleted && <GlossaryEditor letters={content.letters} terms={content.terms} onSaved={onSaved} />}
          {page.key === 'tariffs' && !deleted && <TariffsBody tariffIntro={content.tariffIntro} tariffs={content.tariffs} palette={palette} onSaved={onSaved} />}
          {/* в «Тарифах» окна-разделы стоят отдельно от карточек тарифов — отделяем их подзаголовком,
              только если такие окна уже есть (новые блоки после тарифов не добавляются) */}
          {page.key === 'tariffs' && !deleted && windows.length > 0 && (
            <div className="pg-subtitle">
              <h3>Окна-разделы</h3>
              <span className="cc-key">папки, которые встанут на сайт под карточками тарифов</span>
            </div>
          )}
          {windows.map((s) => (
            <Fragment key={s.key}>
              <WindowCard
                section={s}
                pages={pages}
                palette={palette}
                sections={sections}
                pageWindowKeys={windowKeys}
                applyWindowOrder={applyWindowOrder}
                onSaved={onSaved}
                dragStart={dragStart}
                dragEnd={dragEnd}
                dragOver={dragOver}
                dropWindow={dropWindow}
                dropMark={dropMark}
              />
              {/* «Видео» — особое окно: под карточкой окна список роликов с загрузкой и описаниями */}
              {s.key === 'video' && !deleted && <VideosBody videos={content.videos || []} />}
            </Fragment>
          ))}
          {!windows.length && !PAGE_NOTES[page.key] && page.key !== 'glossary' && page.key !== 'tariffs' && (
            <p className="hint muted pg-empty">В этом разделе окон-разделов нет — добавьте первым кнопкой «+ Добавить».</p>
          )}
          {windows.length && PAGE_NOTES[page.key] ? <p className="hint muted pg-empty">{PAGE_NOTES[page.key]}</p> : null}
          {canAddWindows && !showAdd && (
            <button className="add-window" type="button" onClick={() => setShowAdd(true)}>+ Добавить папку</button>
          )}
          {canAddWindows && showAdd && (
            <WindowCard
              section={null}
              presetPage={page.key}
              pages={pages}
              palette={palette}
              sections={sections}
              onSaved={onSaved}
              onCancel={() => setShowAdd(false)}
              autoFocusTitle
            />
          )}
        </div>
      </div>
    </div>
  )

  return (
    <section
      ref={rootRef}
      className={`pgroup${page.hidden && !deleted ? ' is-hidden' : ''}${deleted ? ' is-deleted' : ''}${collapsed && !deleted ? ' is-collapsed' : ''}${dragCollapse ? ' is-drag-collapsed' : ''}${dropCls}`}
      data-page-key={page.key}
      style={isDropTarget && dropMark?.h ? { '--drop-gap': `${dropMark.h}px` } : undefined}
      onDragOver={(e) => dragOver('page', page.key, e)}
      onDrop={(e) => { e.preventDefault(); dropPage(page.key) }}
    >
      {head}
      {confirming && (
        <ConfirmDialog
          title={`Удалить раздел «${page.title}»?`}
          message={`Раздел «${page.title}» исчезнет с сайта: пункт меню, заголовок и папки. Окна-разделы внутри сохранятся в панели — раздел можно будет восстановить.`}
          confirmLabel="Да, удалить с сайта"
          onConfirm={remove}
          onCancel={() => setConfirming(false)}
        />
      )}
      {body}
    </section>
  )
}
