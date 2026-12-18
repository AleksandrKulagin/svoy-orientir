// Вкладка «Основной контент»: приветственный блок, разделы страницы и их окна (политика — на своей вкладке). Данные грузятся при первом
// открытии вкладки; после каждой удачной правки перезагружаются целиком (revision
// пересоздаёт формы — как прежняя полная перерисовка вкладки).
// Перетаскивание общее для всей вкладки: dragRef хранит, что тащат, dropMark — где подсветка.
// Перестановка анимируется (FLIP): до смены порядка запоминаем позиции карточек,
// после перерисовки плавно «доезжаем» до новых мест; порядок на время анимации —
// оптимистичный (pageOrder / winOrder), после ответа сервера — данные с сервера.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import IntroCard from './IntroCard.jsx'
import AddSectionBar from './AddSectionBar.jsx'
import PageGroup from './PageGroup.jsx'

const FLIP_MS = 320 // чуть больше длительности анимации в CSS — чтобы успела доиграть до перерисовки

export default function ContentTab({ visible }) {
  const toast = useToast()
  const [content, setContent] = useState(null)
  const [revision, setRevision] = useState(0)
  const loaded = useRef(false)

  // ── перетаскивание: маркеры «до/после» на группах ──
  const dragRef = useRef(null)                   // { type: 'page'|'window', key, page }
  const [dropMark, setDropMark] = useState(null) // { type, key, before }

  // ── анимация перестановки (FLIP) ──
  const groupsRef = useRef(null)      // обёртка списка разделов — контейнер для поиска карточек
  const flipPending = useRef(null)    // { attr, container, rects } — позиции до перестановки
  const [flipTick, setFlipTick] = useState(0)
  const [pageOrder, setPageOrder] = useState(null) // оптимистичный порядок разделов (ключи)
  const [winOrder, setWinOrder] = useState({})     // { pageKey: [ключи окон] }

  const loadContent = useCallback(async () => {
    try {
      const data = await api('/api/admin/content')
      loaded.current = true
      setContent(data)
      setRevision((r) => r + 1)
      setPageOrder(null)
      setWinOrder({})
    } catch (err) {
      if (err.status !== 401) toast(err.message, true)
    }
  }, [toast])

  // первый раз — при открытии вкладки, дальше — после правок
  useEffect(() => { if (visible && !loaded.current) loadContent() }, [visible, loadContent])

  // после перерисовки с новым порядком — плавно доезжаем из старых позиций в новые
  useLayoutEffect(() => {
    const pending = flipPending.current
    if (!pending) return
    flipPending.current = null
    pending.container.querySelectorAll(`[${pending.attr}]`).forEach((el) => {
      const prev = pending.rects.get(el.getAttribute(pending.attr))
      if (!prev) return
      const now = el.getBoundingClientRect()
      const dy = prev.top - now.top
      if (Math.abs(dy) < 1) return
      el.style.transition = 'none'
      el.style.transform = `translateY(${dy}px)`
      void el.getBoundingClientRect() // фиксируем стартовую позицию
      el.style.transition = 'transform .3s cubic-bezier(.2,.7,.3,1)'
      el.style.transform = ''
      const clean = () => { el.style.transition = ''; el.style.transform = '' }
      el.addEventListener('transitionend', clean, { once: true })
      setTimeout(clean, 450)
    })
  }, [flipTick])

  const captureFlip = (attr, container) => {
    const rects = new Map()
    container.querySelectorAll(`[${attr}]`).forEach((el) => rects.set(el.getAttribute(attr), el.getBoundingClientRect()))
    flipPending.current = { attr, container, rects }
  }

  // новый порядок разделов: анимация + сохранение; данные перезагружаем, когда анимация доиграла
  const applyPageOrder = async (order) => {
    if (groupsRef.current) captureFlip('data-page-key', groupsRef.current)
    setPageOrder(order)
    setFlipTick((t) => t + 1)
    try {
      await api('/api/admin/pages', { method: 'PUT', body: { order } })
      toast('Порядок разделов сохранён')
      await new Promise((ok) => setTimeout(ok, FLIP_MS))
      await loadContent()
    } catch (ex) { fail(ex); await loadContent() }
  }

  // новый порядок окон внутри раздела: ключи страницы переставляются на своих местах
  // в общем порядке sections — сервер пересобирает список атомарно
  const applyWindowOrder = async (pageKey, pageKeys) => {
    const set = new Set(pageKeys)
    const queue = [...pageKeys]
    const order = content.sections.map((s) => (set.has(s.key) ? queue.shift() : s.key))
    const container = groupsRef.current?.querySelector(`[data-page-key="${pageKey}"] .pg-windows`)
    if (container) captureFlip('data-window-key', container)
    setWinOrder((prev) => ({ ...prev, [pageKey]: pageKeys }))
    setFlipTick((t) => t + 1)
    try {
      await api('/api/admin/sections-order', { method: 'PUT', body: { order } })
      toast('Порядок окон сохранён')
      await new Promise((ok) => setTimeout(ok, FLIP_MS))
      await loadContent()
    } catch (ex) { fail(ex); await loadContent() }
  }

  if (!visible || !content) return null

  const { palette, sections, pages, deletedPages } = content
  const derivedPages = pageOrder ? pageOrder.map((k) => pages.find((p) => p.key === k)).filter(Boolean) : pages

  const clearDropMark = () => setDropMark(null)
  const dragStart = (info) => { dragRef.current = info }
  const dragEnd = () => { dragRef.current = null; clearDropMark() }
  const dragOver = (type, key, e) => {
    const drag = dragRef.current
    if (!drag || drag.type !== type || drag.key === key) return
    let keys // порядок, относительно которого считается место блока
    if (type === 'window') {
      // окна меняются местами только внутри своего раздела
      const target = sections.find((s) => s.key === key)
      if (!target || target.page !== drag.page) return
      keys = winOrder[drag.page] || sections.filter((s) => s.page === drag.page).map((s) => s.key)
    } else {
      keys = derivedPages.map((p) => p.key)
    }
    const r = e.currentTarget.getBoundingClientRect()
    const before = (e.clientY - r.top) < r.height / 2
    // место не меняется (было n и останется n, а не n±1) — линию и просвет не показываем
    const cur = keys.indexOf(drag.key)
    const at = keys.filter((k) => k !== drag.key).indexOf(key)
    if ((before ? at : at + 1) === cur) {
      if (dropMark) setDropMark(null)
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDropMark({ type, key, before, h: drag.h || 0 }) // h — высота взятого блока: столько места освобождается рядом
  }

  const dropWindow = async (targetKey) => {
    const drag = dragRef.current
    if (!drag || drag.type !== 'window') return // чужой тип (например, раздел) обрабатывает свой обработчик выше по дереву
    dragRef.current = null
    const before = dropMark?.before
    clearDropMark()
    const currentKeys = winOrder[drag.page] || sections.filter((s) => s.page === drag.page).map((s) => s.key)
    const cur = currentKeys.indexOf(drag.key)
    const keys = currentKeys.filter((k) => k !== drag.key)
    const at = keys.indexOf(targetKey)
    if (at < 0) return
    keys.splice(before ? at : at + 1, 0, drag.key)
    if (keys.indexOf(drag.key) === cur) return // место не изменилось — ничего не сохраняем
    await applyWindowOrder(drag.page, keys)
  }

  const dropPage = async (targetKey) => {
    const drag = dragRef.current
    if (!drag || drag.type !== 'page') return
    dragRef.current = null
    const before = dropMark?.before
    clearDropMark()
    const cur = derivedPages.map((p) => p.key).indexOf(drag.key)
    const order = derivedPages.map((p) => p.key).filter((k) => k !== drag.key)
    const at = order.indexOf(targetKey)
    if (at < 0) return
    order.splice(before ? at : at + 1, 0, drag.key)
    if (order.indexOf(drag.key) === cur) return // место не изменилось — ничего не сохраняем
    await applyPageOrder(order)
  }

  const fail = (ex) => { if (ex.status !== 401) toast(Object.values(ex.data?.fields || {})[0] || ex.message, true) }

  return (
    <>
      <p className="content-lead muted">Разделы страницы можно перетаскивать, сворачивать, скрывать, переименовывать и удалять. Можно добавлять свои разделы. Внутри разделов — папки: их заголовок, цвет и содержание. Правки видны на сайте после перезагрузки страницы.</p>
      <IntroCard key={`intro-${revision}`} intro={content.intro} onSaved={loadContent} />
      <AddSectionBar key={`addsec-${revision}`} palette={palette} onSaved={loadContent} />
      <div
        className="pg-groups"
        ref={groupsRef}
        onDragOver={(e) => {
          if (dropMark?.type !== 'page') return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }}
        onDrop={(e) => {
          if (dropMark?.type !== 'page') return
          e.preventDefault()
          dropPage(dropMark.key)
        }}
      >
        {derivedPages.map((p) => (
          <PageGroup
            key={`${p.key}-${revision}`}
            page={p}
            pages={derivedPages}
            palette={palette}
            sections={sections}
            content={content}
            onSaved={loadContent}
            winOrder={winOrder}
            applyPageOrder={applyPageOrder}
            applyWindowOrder={applyWindowOrder}
            dragStart={dragStart}
            dragEnd={dragEnd}
            dragOver={dragOver}
            dropPage={dropPage}
            dropWindow={dropWindow}
            dropMark={dropMark}
          />
        ))}
        {deletedPages.length ? (
          <>
            <h2 className="pg-deleted-title">Удалённые разделы</h2>
            <p className="content-lead muted">Эти разделы не показаны на сайте. Окна внутри сохранены — восстановите раздел, и всё вернётся на свои места.</p>
            {deletedPages.map((p) => (
              <PageGroup
                key={`${p.key}-${revision}`}
                page={p}
                pages={derivedPages}
                palette={palette}
                sections={sections}
                content={content}
                deleted
                onSaved={loadContent}
                winOrder={winOrder}
                applyPageOrder={applyPageOrder}
                applyWindowOrder={applyWindowOrder}
                dragStart={dragStart}
                dragEnd={dragEnd}
                dragOver={dragOver}
                dropPage={dropPage}
                dropWindow={dropWindow}
                dropMark={dropMark}
              />
            ))}
          </>
        ) : null}
      </div>
    </>
  )
}
