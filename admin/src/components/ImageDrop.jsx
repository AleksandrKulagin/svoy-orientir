// Карточка картинки: превью, перетаскивание файла прямо на карточку (drag and drop),
// выбор файла кнопкой и возврат исходной картинки сайта.
// Родитель отвечает только за загрузку: onFile(file) → Promise (картинка сохраняется сразу),
// onReset() — вернуть картинку из сборки сайта.
import { useRef, useState } from 'react'
import { IMAGE_ACCEPT, checkImageFile } from '../media.js'

export default function ImageDrop({ title, hint, size, src, custom, onFile, onReset, previewClass = '' }) {
  const inputRef = useRef(null)
  const [over, setOver] = useState(false)   // файл сейчас над карточкой
  const [busy, setBusy] = useState(false)   // идёт загрузка
  const [error, setError] = useState('')

  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files')

  const take = async (file) => {
    setError('')
    const problem = checkImageFile(file)
    if (problem) { setError(problem); return }
    setBusy(true)
    try { await onFile(file) } catch (ex) { setError(ex?.message || 'Не удалось загрузить картинку') } finally { setBusy(false) }
  }

  const onDragOver = (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!over) setOver(true)
  }
  const onDragLeave = (e) => {
    // dragleave срабатывает и при переходе на вложенные элементы — гасим подсветку, только когда файл ушёл за карточку
    if (!e.currentTarget.contains(e.relatedTarget)) setOver(false)
  }
  const onDrop = (e) => {
    if (!hasFiles(e)) return
    e.preventDefault()
    setOver(false)
    const files = [...e.dataTransfer.files]
    take(files.find((f) => f.type.startsWith('image/')) || files[0])
  }

  const reset = async () => {
    setError('')
    setBusy(true)
    try { await onReset() } catch (ex) { setError(ex?.message || 'Не удалось вернуть картинку') } finally { setBusy(false) }
  }

  return (
    <div className={`imgdrop dz${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`} onDragEnter={onDragOver} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="imgdrop-head">
        <strong>{title}</strong>
        <span className={`imgdrop-tag${custom ? ' is-custom' : ''}`}>{custom ? 'Загружена' : 'Из сборки сайта'}</span>
      </div>
      <div className={`imgdrop-preview ${previewClass}`}>
        <img alt={title} src={src} />
        <div className="imgdrop-veil" aria-hidden="true">
          <span>{busy ? 'Загружаем…' : 'Отпустите файл, чтобы заменить картинку'}</span>
        </div>
      </div>
      <p className="hint muted imgdrop-hint">{hint}{size ? <> <span className="imgdrop-size">{size}</span></> : null}</p>
      <div className="imgdrop-actions">
        {/* настоящая кнопка (а не label к скрытому полю): до неё доходит Tab, нажимается Enter и пробелом */}
        <button className="btn btn-file" type="button" disabled={busy} aria-label={`Выбрать файл для картинки: ${title}`} onClick={() => inputRef.current?.click()}>{busy ? 'Загружаем…' : 'Выбрать файл…'}</button>
        <input ref={inputRef} className="tg-file" type="file" accept={IMAGE_ACCEPT} tabIndex={-1} aria-hidden="true"
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) take(f) }} />
        {custom ? <button className="btn small" type="button" disabled={busy} title="Вернуть картинку сайта; загруженный файл удаляется с сервера" onClick={reset}>Вернуть исходное</button> : null}
      </div>
      <p className="imgdrop-drop muted" aria-hidden="true">или перетащите файл сюда (PNG, JPEG, WebP, GIF, до 3 МБ)</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
