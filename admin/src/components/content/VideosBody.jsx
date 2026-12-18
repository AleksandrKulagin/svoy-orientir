// Блок «Видео» в панели: загрузка новых роликов и список карточек с обложкой,
// заменой файла и описанием. Карточки переставляются перетаскиванием за ручку
// (карточка едет за курсором — dragGhost.js) или шагом с клавиатуры (Enter / Shift+Enter).
import { useLayoutEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import VideoCard from './VideoCard.jsx'
import { uploadVideo, videoErrorText, VIDEO_ACCEPT, formatSize } from '../../videos.js'

export default function VideosBody({ videos: initialVideos = [] }) {
  const toast = useToast()
  const [videos, setVideos] = useState(initialVideos)
  const [uploading, setUploading] = useState(null) // { name, loaded, total }
  const [addError, setAddError] = useState('')
  const addRef = useRef(null)

  const updateOne = (updated) => setVideos((list) => list.map((v) => (v.id === updated.id ? updated : v)))
  const removeOne = (id) => setVideos((list) => list.filter((v) => v.id !== id))

  const add = async (file) => {
    if (!file) return
    setAddError('')
    setUploading({ name: file.name || 'видео', loaded: 0, total: file.size || 0 })
    try {
      const res = await uploadVideo(file, {
        onProgress: (loaded, total) => setUploading({ name: file.name || 'видео', loaded, total: total || file.size || 0 }),
      })
      setVideos((list) => [...list, res.video])
      toast(`Видео «${res.video.title}» загружено — оно уже в окне «Видео» на сайте`)
    } catch (ex) {
      if (ex.status !== 401) setAddError(videoErrorText(ex))
    } finally {
      setUploading(null)
    }
  }

  // ── порядок карточек: перетаскивание и FLIP-анимация, как у тарифов ──
  const cardsRef = useRef(null)
  const flipPending = useRef(null)
  const [flipTick, setFlipTick] = useState(0)
  const dragRef = useRef(null)
  const [dropMark, setDropMark] = useState(null)

  useLayoutEffect(() => {
    const rects = flipPending.current
    if (!rects || !cardsRef.current) return
    flipPending.current = null
    cardsRef.current.querySelectorAll('[data-video-id]').forEach((el) => {
      const prev = rects.get(el.getAttribute('data-video-id'))
      if (!prev) return
      const now = el.getBoundingClientRect()
      const dy = prev.top - now.top
      if (Math.abs(dy) < 1) return
      el.style.transition = 'none'
      el.style.transform = `translateY(${dy}px)`
      void el.getBoundingClientRect()
      el.style.transition = 'transform .3s cubic-bezier(.2,.7,.3,1)'
      el.style.transform = ''
      const clean = () => { el.style.transition = ''; el.style.transform = '' }
      el.addEventListener('transitionend', clean, { once: true })
      setTimeout(clean, 450)
    })
  }, [flipTick])

  const applyOrder = async (order) => {
    const prev = videos
    const next = order.map((id) => prev.find((v) => v.id === id)).filter(Boolean)
    const rects = new Map()
    cardsRef.current?.querySelectorAll('[data-video-id]').forEach((el) => rects.set(el.getAttribute('data-video-id'), el.getBoundingClientRect()))
    flipPending.current = rects
    setVideos(next)
    setFlipTick((t) => t + 1)
    try {
      const res = await api('/api/admin/videos-order', { method: 'PUT', body: { order } })
      if (Array.isArray(res?.videos)) setVideos(res.videos)
      toast('Порядок видео сохранён')
    } catch (ex) {
      setVideos(prev)
      if (ex.status !== 401) toast(Object.values(ex.data?.fields || {})[0] || ex.message, true)
    }
  }

  const dragStart = (info) => { dragRef.current = info }
  const dragEnd = () => { dragRef.current = null; setDropMark(null) }
  const dragOver = (key, e) => {
    const drag = dragRef.current
    if (!drag || drag.type !== 'video' || drag.key === key) return
    const r = e.currentTarget.getBoundingClientRect()
    const before = (e.clientY - r.top) < r.height / 2
    // место не меняется (было n и останется n, а не n±1) — линию и просвет не показываем
    const ids = videos.map((v) => v.id)
    const cur = ids.indexOf(drag.key)
    const at = ids.filter((id) => id !== drag.key).indexOf(key)
    if ((before ? at : at + 1) === cur) {
      if (dropMark) setDropMark(null)
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDropMark({ key, before, h: drag.h || 0 }) // h — высота взятой карточки: столько места освобождается рядом
  }
  const dropVideo = async (targetKey) => {
    const drag = dragRef.current
    if (!drag || drag.type !== 'video' || drag.key === targetKey) return
    dragRef.current = null
    const before = dropMark?.before
    setDropMark(null)
    const cur = videos.map((v) => v.id).indexOf(drag.key)
    const ids = videos.map((v) => v.id).filter((id) => id !== drag.key)
    const at = ids.indexOf(targetKey)
    if (at < 0) return
    ids.splice(before ? at : at + 1, 0, drag.key)
    if (ids.indexOf(drag.key) === cur) return // место не изменилось — ничего не сохраняем
    await applyOrder(ids)
  }
  const keyMove = (id, dir) => {
    const ids = videos.map((v) => v.id)
    const i = ids.indexOf(id)
    const j = i + (dir === 'up' ? -1 : 1)
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    applyOrder(ids)
  }

  const pct = uploading?.total ? Math.min(100, Math.round((uploading.loaded / uploading.total) * 100)) : 0

  return (
    <div className="vid-wrap">
      <div className="card vid-add">
        <h3>Видео в окне «Видео»</h3>
        <p className="hint muted">Загрузите ролик с компьютера — он сразу появится на сайте. Здесь же меняются обложка, название и описание.</p>
        {uploading && (
          <div className="vid-progress" role="status">
            <div className="vid-progress-bar"><span style={{ width: `${pct}%` }} /></div>
            <span className="hint muted">
              Загружаем «{uploading.name}» — {pct}%{uploading.total ? ` (${formatSize(uploading.loaded)} из ${formatSize(uploading.total)})` : ''}
            </span>
          </div>
        )}
        {addError && <p className="error" role="alert">{addError}</p>}
        <p className="hint muted">Форматы MP4, WebM, MOV, M4V и OGV — до 500 МБ. Порядок карточек — перетаскиванием за ручку или клавишами Enter / Shift+Enter.</p>
      </div>

      {/* кнопка добавления — отдельной строкой ниже, как «+ Добавить» в других разделах */}
      <button className="add-window" type="button" disabled={Boolean(uploading)} onClick={() => addRef.current?.click()}>
        {uploading ? 'Загружаем…' : '+ Добавить видео'}
      </button>
      <input
        ref={addRef}
        className="tg-file"
        type="file"
        accept={VIDEO_ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) add(f) }}
      />

      {!videos.length && <p className="hint muted pg-empty">Видео пока нет — добавьте первое кнопкой «+ Добавить видео».</p>}

      <div
        className="vid-cards"
        ref={cardsRef}
        onDragOver={(e) => {
          if (!dropMark) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }}
        onDrop={(e) => {
          if (!dropMark) return
          e.preventDefault()
          dropVideo(dropMark.key)
        }}
      >
        {videos.map((v) => (
          <VideoCard
            key={v.id}
            video={v}
            onUpdated={updateOne}
            onDeleted={removeOne}
            keyMove={keyMove}
            dragStart={dragStart}
            dragEnd={dragEnd}
            dragOver={dragOver}
            dropVideo={dropVideo}
            dropMark={dropMark}
          />
        ))}
      </div>
    </div>
  )
}
