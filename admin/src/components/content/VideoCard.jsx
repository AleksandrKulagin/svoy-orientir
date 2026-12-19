// Карточка видео в панели: предпросмотр и замена файла, обложка (ImageDrop),
// название и описание к видео, удаление из окна «Видео» на сайте.
// Порядок карточек — перетаскиванием за ручку или шагом с клавиатуры (Enter / Shift+Enter).
import { useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import ImageDrop from '../ImageDrop.jsx'
import ConfirmDialog from '../ConfirmDialog.jsx'
import { uploadVideoPoster, removeVideoPoster, errorText } from '../../media.js'
import { uploadVideo, videoErrorText, VIDEO_ACCEPT, formatSize } from '../../videos.js'
import { Grip, chevronIcon, trashIcon } from '../icons.jsx'
import { startGhostDrag } from './dragGhost.js'
import VideoPlayer from '../../../../shared/VideoPlayer.jsx'

// заглушка вместо обложки: та же рамка, что у картинки, чтобы карточка не «прыгала»
const NO_POSTER = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="320" height="180" fill="#e9e4d8"/>'
  + '<path d="M148 68v44l38-22z" fill="#6b7b76"/><text x="160" y="140" text-anchor="middle" font-family="sans-serif" font-size="15" fill="#6b7b76">Нет обложки</text></svg>',
)

export default function VideoCard({ video, onUpdated, onDeleted, keyMove, dragStart, dragEnd, dragOver, dropVideo, dropMark }) {
  const toast = useToast()
  const [title, setTitle] = useState(video.title)
  const [desc, setDesc] = useState(video.desc || '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [posterStamp, setPosterStamp] = useState(() => Date.now())
  const [fileStamp, setFileStamp] = useState(0) // меняется после замены файла: адрес тот же, а плееру нужен новый запрос
  const [ratio, setRatio] = useState(0) // ширина/высота кадра — рамка плеера, как на сайте
  const [fileProgress, setFileProgress] = useState(null) // { loaded, total } — идёт замена видеофайла
  const [fileError, setFileError] = useState('')
  const fileRef = useRef(null)

  const dirty = title !== video.title || desc !== (video.desc || '')
  const reset = () => {
    setTitle(video.title)
    setDesc(video.desc || '')
    setError('')
  }

  const save = async (e) => {
    e.preventDefault()
    if (!dirty) return
    setError('')
    setSaving(true)
    try {
      const res = await api(`/api/admin/videos/${video.id}`, { method: 'PUT', body: { title, desc } })
      onUpdated(res.video)
      setTitle(res.video.title)
      setDesc(res.video.desc || '')
      toast(`Видео «${res.video.title}» сохранено`)
    } catch (ex) {
      if (ex.status !== 401) setError(Object.values(ex.data?.fields || {}).join('. ') || ex.message)
    } finally {
      setSaving(false)
    }
  }

  // обложка сохраняется сразу (ImageDrop ждёт onFile и показывает «Готово»)
  const uploadPoster = async (file) => {
    try {
      const res = await uploadVideoPoster(video.id, file)
      onUpdated(res.video)
      setPosterStamp(Date.now())
      toast(`Обложка видео «${res.video.title}» заменена`)
    } catch (ex) {
      if (ex.status === 401) throw ex
      throw new Error(errorText(ex))
    }
  }
  const resetPoster = async () => {
    try {
      const res = await removeVideoPoster(video.id)
      onUpdated(res.video)
      toast('Обложка видео убрана')
    } catch (ex) {
      if (ex.status === 401) throw ex
      throw new Error(errorText(ex))
    }
  }

  const replaceFile = async (file) => {
    if (!file) return
    setFileError('')
    setFileProgress({ loaded: 0, total: file.size || 0 })
    try {
      const res = await uploadVideo(file, {
        id: video.id,
        onProgress: (loaded, total) => setFileProgress({ loaded, total: total || file.size || 0 }),
      })
      onUpdated(res.video)
      setRatio(0)
      setFileStamp(Date.now())
      toast(`Видеофайл «${res.video.title}» заменён`)
    } catch (ex) {
      if (ex.status !== 401) setFileError(videoErrorText(ex))
    } finally {
      setFileProgress(null)
    }
  }

  const remove = async () => {
    try {
      await api(`/api/admin/videos/${video.id}`, { method: 'DELETE' })
      toast(`Видео «${video.title}» удалено`)
      onDeleted(video.id)
      return null
    } catch (ex) {
      if (ex.status === 401) return 'Сессия истекла — войдите снова'
      return Object.values(ex.data?.fields || {})[0] || ex.message
    }
  }

  const cardRef = useRef(null)
  const keyStep = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    keyMove?.(video.id, e.shiftKey ? 'up' : 'down')
  }
  const isDropTarget = dropMark && dropMark.key === video.id

  const hasUploadedPoster = Boolean(video.poster && video.poster.startsWith('/api/media/'))
  const posterSrc = video.poster
    ? `${video.poster}${hasUploadedPoster ? `?v=${posterStamp}` : ''}`
    : NO_POSTER
  const posterTag = video.poster ? (hasUploadedPoster ? 'Загружена' : 'Из сборки сайта') : 'Нет обложки'
  const previewSrc = `${video.src}${video.managed && fileStamp ? `?v=${fileStamp}` : ''}`
  const filePct = fileProgress?.total ? Math.min(100, Math.round((fileProgress.loaded / fileProgress.total) * 100)) : 0

  return (
    <form
      ref={cardRef}
      className={`card vid-card${collapsed ? ' is-collapsed' : ''}${isDropTarget ? (dropMark.before ? ' drop-before' : ' drop-after') : ''}`}
      data-video-id={video.id}
      style={isDropTarget && dropMark?.h ? { '--drop-gap': `${dropMark.h}px` } : undefined}
      onSubmit={save}
      onDragOver={dragOver ? (e) => dragOver(video.id, e) : undefined}
      onDrop={dropVideo ? (e) => { e.preventDefault(); dropVideo(video.id) } : undefined}
    >
      <div className="tg-head">
        <span
          className="cc-drag"
          draggable
          role="button"
          tabIndex="0"
          title="Перетащите, чтобы поменять видео местами"
          aria-label={`Перетащить видео «${video.title}» — или используйте Enter на ручке`}
          onKeyDown={keyStep}
          onDragStart={(e) => {
            dragStart?.({ type: 'video', key: video.id, h: Math.round(Math.min(cardRef.current?.getBoundingClientRect().height || 0, 240)) })
            e.dataTransfer.effectAllowed = 'move'
            try { e.dataTransfer.setData('text/plain', video.id) } catch { /* ignore */ }
            startGhostDrag(e, cardRef.current)
          }}
          onDragEnd={dragEnd}
        >
          <Grip cls="cc-drag-grip" />
        </span>
        <h3>{video.title}</h3>
        <span className="cc-key">{video.managed ? 'загружено в панели' : 'из сборки сайта'}</span>
        <span className="tg-ops">
          <button
            className="pg-toggle"
            type="button"
            title={collapsed ? 'Развернуть видео' : 'Свернуть видео'}
            aria-label={`Свернуть или развернуть видео «${video.title}»`}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed((c) => !c)}
          >
            <span className={`pg-chevron${collapsed ? ' is-collapsed' : ''}`} aria-hidden="true">{chevronIcon()}</span>
          </button>
        </span>
      </div>

      {/* свёрнутое видео прячет тело атрибутом hidden (не размонтировкой): набранные название и описание не теряются */}
      <div className="vid-body" hidden={collapsed}>
      <div className="vid-grid">
        <div className="vid-preview-box">
          <div className="vid-player" style={ratio ? { '--r': ratio } : undefined}>
            <VideoPlayer
              key={previewSrc}
              src={previewSrc}
              poster={video.poster ? posterSrc : undefined}
              onRatio={setRatio}
            />
          </div>
          <div className="vid-file-row">
            <button
              className="btn"
              type="button"
              disabled={Boolean(fileProgress)}
              title="Загрузить другой файл вместо этого ролика — название, обложка и описание останутся"
              onClick={() => fileRef.current?.click()}
            >{fileProgress ? 'Загружаем…' : 'Заменить видеофайл'}</button>
            <input
              ref={fileRef}
              className="tg-file"
              type="file"
              accept={VIDEO_ACCEPT}
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) replaceFile(f) }}
            />
          </div>
          {fileProgress && (
            <div className="vid-progress" role="status">
              <div className="vid-progress-bar"><span style={{ width: `${filePct}%` }} /></div>
              <span className="hint muted">Загружаем… {filePct}%{fileProgress.total ? ` (${formatSize(fileProgress.loaded)} из ${formatSize(fileProgress.total)})` : ''}</span>
            </div>
          )}
          {fileError && <p className="error" role="alert">{fileError}</p>}
        </div>

        <div className="imgdrop-grid imgdrop-one">
          <ImageDrop
            title="Обложка видео"
            hint="Показывается в плеере до запуска ролика и в списке видео."
            src={posterSrc}
            custom={hasUploadedPoster}
            tag={posterTag}
            resetLabel="Убрать обложку"
            canReset={Boolean(video.poster)}
            onFile={uploadPoster}
            onReset={resetPoster}
          />
        </div>
      </div>

      <label>Название
        <input
          value={title}
          maxLength={120}
          required
          aria-label={`Название видео «${video.title}»`}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label>Описание к видео
        <textarea
          className="vid-desc"
          value={desc}
          maxLength={5000}
          rows={4}
          placeholder="Текст, который откроется в блоке «Описание к видео» на сайте. Можно оставить пустым."
          aria-label={`Описание видео «${video.title}»`}
          onChange={(e) => setDesc(e.target.value)}
        />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="detail-actions">
        <button className="btn primary" type="submit" disabled={saving || !dirty}>{saving ? 'Сохраняем…' : 'Сохранить'}</button>
        <button className="btn" type="button" disabled={!dirty || saving} title="Отменить правки: вернуть сохранённые название и описание" onClick={reset}>Отменить изменения</button>
        <span className="spacer" />
        {!confirming && (
          <button className="btn danger btn-delete" type="button" title="Удалить видео" aria-label={`Удалить видео «${video.title}»`} onClick={() => setConfirming(true)}>
            {trashIcon()}
            <span>Удалить</span>
          </button>
        )}
      </div>
      </div>

      {confirming && (
        <ConfirmDialog
          title={`Удалить видео «${video.title}»?`}
          message={video.managed
            ? `Видео «${video.title}» исчезнет из окна «Видео» на сайте, а загруженный файл и обложка будут удалены с сервера.`
            : `Видео «${video.title}» исчезнет из окна «Видео» на сайте. Исходный файл в папке сборки останется на месте.`}
          confirmLabel="Да, удалить"
          onConfirm={remove}
          onCancel={() => setConfirming(false)}
        />
      )}
    </form>
  )
}
