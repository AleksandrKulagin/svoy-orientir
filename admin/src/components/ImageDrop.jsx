// Карточка картинки. Сама картинка — и есть зона загрузки:
//  • на ней всегда видна подсказка «Нажмите или перетащите файл»; клик (или Enter / пробел) открывает выбор файла;
//  • стоит начать тащить файл над страницей — все зоны подсвечиваются («Бросьте файл сюда»), а зона под курсором
//    сообщает «Отпустите, чтобы заменить» (подсветку страницы включает общий обработчик в main.jsx: класс is-filedrag);
//  • во время загрузки — «Загружаем…», после успеха — «Готово»; картинку можно и вставить из буфера (Ctrl+V);
//  • под картинкой — имя и размер загруженного файла и (у загруженной картинки) кнопка «Вернуть исходное».
//    Отдельной кнопки «Выбрать файл» нет: файл выбирают кликом по самой картинке.
// Карточка состоит из четырёх строк — заголовок, картинка, пояснения, кнопка; в сетке (admin.css) строки соседних карточек
// выравниваются между собой, поэтому картинки стоят на одной высоте, как бы ни переносились заголовки и подсказки.
// Родитель отвечает только за сохранение: onFile(file) → Promise (картинка сохраняется сразу), onReset() — вернуть
// картинку из сборки сайта.
import { useRef, useState } from 'react'
import { IMAGE_ACCEPT, checkImageFile } from '../media.js'

const UploadIcon = ({ size = 18 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
  </svg>
)

const kb = (bytes) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} МБ` : `${Math.max(1, Math.round(bytes / 1024))} КБ`)

export default function ImageDrop({ title, hint, size, src, custom, tag, resetLabel = 'Вернуть исходное', canReset, onFile, onReset }) {
  const inputRef = useRef(null)
  const timer = useRef(null)
  const [over, setOver] = useState(false)   // файл сейчас над этой карточкой
  const [busy, setBusy] = useState(false)   // идёт загрузка
  const [done, setDone] = useState(false)   // только что заменили — короткое «Готово»
  const [error, setError] = useState('')
  const [last, setLast] = useState(null)    // последний загруженный файл: { name, size }

  // над зоной можно ронять файл; ссылку или картинку с другого сайта тоже «принимаем» (чтобы браузер не ушёл по ней со страницы)
  // и вежливо объясняем, что нужен файл
  const types = (e) => [...(e.dataTransfer?.types || [])]
  const droppable = (e) => types(e).some((t) => t === 'Files' || t === 'text/uri-list')

  const take = async (file) => {
    setError(''); setDone(false)
    const problem = checkImageFile(file)
    if (problem) { setError(problem); return }
    setBusy(true)
    try {
      await onFile(file)
      setLast({ name: file.name || 'вставлено из буфера', size: file.size })
      setDone(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setDone(false), 2200)
    } catch (ex) {
      setError(ex?.message || 'Не удалось загрузить картинку')
    } finally {
      setBusy(false)
    }
  }

  const pick = () => { if (!busy) inputRef.current?.click() }

  const onDragOver = (e) => {
    if (!droppable(e)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    if (!over) setOver(true)
  }
  const onDragLeave = (e) => {
    // dragleave срабатывает и при переходе на вложенные элементы — гасим подсветку, только когда файл ушёл за карточку
    if (!e.currentTarget.contains(e.relatedTarget)) setOver(false)
  }
  const onDrop = (e) => {
    if (!droppable(e)) return
    e.preventDefault()
    setOver(false)
    const files = [...e.dataTransfer.files]
    if (!files.length) { setError('Перетащите файл с компьютера: картинку с другого сайта браузер передать не может — сохраните её и загрузите файлом.'); return }
    take(files.find((f) => f.type.startsWith('image/')) || files[0])
  }
  const onPaste = (e) => {
    const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/'))
    if (f) { e.preventDefault(); take(f) }
  }

  const reset = async () => {
    setError(''); setDone(false)
    setBusy(true)
    try { await onReset(); setLast(null) } catch (ex) { setError(ex?.message || 'Не удалось вернуть картинку') } finally { setBusy(false) }
  }

  const state = busy ? 'busy' : done ? 'done' : over ? 'over' : ''

  return (
    <div className={`imgdrop dz${state ? ` is-${state}` : ''}`} onDragEnter={onDragOver} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="imgdrop-head">
        <strong>{title}</strong>
        <span className={`imgdrop-tag${custom ? ' is-custom' : ''}`}>{tag ?? (custom ? 'Загружена' : 'Из сборки сайта')}</span>
      </div>

      <div
        className="imgdrop-zone"
        role="button"
        tabIndex={0}
        aria-label={`Заменить картинку «${title}»: нажмите, чтобы выбрать файл, или перетащите файл на картинку`}
        aria-busy={busy}
        onClick={pick}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick() } }}
        onPaste={onPaste}
      >
        <div className="imgdrop-pic"><img alt="" src={src} draggable={false} /></div>
        <span className="imgdrop-cta"><UploadIcon size={16} /> Нажмите или перетащите файл</span>
        <div className="imgdrop-veil" aria-hidden="true">
          <span className="v v-ready"><UploadIcon size={34} />Бросьте файл сюда</span>
          <span className="v v-over"><UploadIcon size={34} />Отпустите, чтобы заменить</span>
          <span className="v v-busy"><i className="imgdrop-spin" />Загружаем…</span>
          <span className="v v-done"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>Картинка заменена</span>
        </div>
      </div>

      <div className="imgdrop-info">
        {last && <p className="imgdrop-file" title={last.name}>Загружен файл: <b>{last.name}</b> ({kb(last.size)})</p>}
        <p className="hint muted imgdrop-hint">{hint}{size ? <> <span className="imgdrop-size">{size}</span></> : null} PNG, JPEG, WebP, GIF до 3 МБ.</p>
        {error && <p className="error imgdrop-error" role="alert">{error}</p>}
      </div>

      <div className="imgdrop-actions">
        {(canReset ?? custom) ? <button className="btn" type="button" disabled={busy} title={custom ? 'Вернуть картинку сайта; загруженный файл удаляется с сервера' : resetLabel} onClick={reset}>{resetLabel}</button> : null}
      </div>
      <input ref={inputRef} className="tg-file" type="file" accept={IMAGE_ACCEPT} tabIndex={-1} aria-hidden="true"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) take(f) }} />
    </div>
  )
}
