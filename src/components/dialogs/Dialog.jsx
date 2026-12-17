import { useEffect, useState } from 'react'
import FolderWindow from './FolderWindow.jsx'
import DiagnosticDeck from './DiagnosticDeck.jsx'
import VideoPlayer, { fmt } from './VideoPlayer.jsx'
import { SECTIONS, TERMS, VIDEOS, GLOSSARY_COLOR } from '../../content.js'
import { renderBlocks } from '../../rich.jsx'
import { parseDiagnostics } from '../../../shared/diagnostics.js'

const Play = ({ size }) => (
  <svg className="play-ico" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
    <path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z" />
  </svg>
)
const VideoIcon = () => (
  <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true">
    <path fill="currentColor" fillRule="evenodd" d="M6 5h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Zm4.2 3.6v6.8a.5.5 0 0 0 .76.43l5.4-3.4a.5.5 0 0 0 0-.86l-5.4-3.4a.5.5 0 0 0-.76.43Z" />
  </svg>
)
const GridIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z" /></svg>
)
const ListIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
)

function VideoView({ videos = VIDEOS }) {
  const [i, setI] = useState(0)
  const [dur, setDur] = useState({}) // src → «m:ss», читается из файла
  const [bad, setBad] = useState({}) // src → true, если файл не открылся
  const [ratio, setRatio] = useState({}) // src → ширина/высота кадра (для вертикальных видео)
  useEffect(() => {
    if (i >= videos.length) setI(0)
  }, [videos.length, i])
  useEffect(() => {
    const probes = videos.filter((x) => x.src).map((x) => {
      const el = document.createElement('video')
      el.preload = 'metadata'
      el.onloadedmetadata = () => {
        setDur((d) => ({ ...d, [x.src]: fmt(el.duration) }))
        if (el.videoWidth && el.videoHeight) setRatio((r) => ({ ...r, [x.src]: el.videoWidth / el.videoHeight }))
      }
      el.onerror = () => setBad((b) => ({ ...b, [x.src]: true }))
      el.src = x.src
      return el
    })
    return () => probes.forEach((el) => { el.onloadedmetadata = el.onerror = null; el.removeAttribute('src'); el.load() })
  }, [videos])
  const [view, setView] = useState('icons') // icons | table
  const v = videos[i] || videos[0]
  const [desc, setDesc] = useState('') // текст описания: из панели приходит готовым текстом, из public/videos — адресом .txt
  const [openDesc, setOpenDesc] = useState(false)
  useEffect(() => {
    setDesc('')
    setOpenDesc(false)
    const raw = v?.desc || ''
    if (!raw) return
    // из панели описание приходит готовым текстом; адресом .txt оно бывает только у запасного списка из public/videos
    if (!/^(?:\/|https?:\/\/).*\.txt(?:[?#].*)?$/i.test(raw)) { setDesc(raw.trim()); return }
    let alive = true
    fetch(raw)
      .then((r) => (r.ok ? r.text() : ''))
      .then((t) => { if (alive) setDesc(t.trim()) })
      .catch(() => {})
    return () => { alive = false }
  }, [v?.id, v?.src, v?.desc])
  if (!v) {
    return (
      <div className="video-view">
        <div className="vv-main">
          <p className="now">Видео</p>
          <div className="vv-stage"><div className="player"><div className="player-empty"><Play size={84} /><span>Видео скоро появится</span></div></div></div>
        </div>
      </div>
    )
  }
  return (
    <div className="video-view">
      <div className="vv-main" style={ratio[v.src] ? { '--r': ratio[v.src] } : undefined}>
        <p className="now">{v.title}</p>
        <div className="vv-stage">
        <div className="player">
          {v.embed ? (
            <iframe src={v.embed} title={v.title} allow="fullscreen; picture-in-picture" allowFullScreen />
          ) : v.src && !bad[v.src] ? (
            <VideoPlayer key={v.src} src={v.src} poster={v.poster || undefined} onError={() => setBad((b) => ({ ...b, [v.src]: true }))} />
          ) : (
            <div className="player-empty"><Play size={84} /><span>Видео скоро появится</span></div>
          )}
        </div>
        </div>
        <div className={`vv-desc${openDesc ? ' open' : ''}`}>
          <button type="button" className="vv-desc-head" aria-expanded={openDesc} aria-controls="video-desc" onClick={() => setOpenDesc((o) => !o)}>
            <span>Описание к видео</span>
            <span className="vv-desc-btn" aria-hidden="true">
              <svg viewBox="0 0 16 16" width="18" height="18"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
          </button>
          <div id="video-desc" className="vv-desc-body" hidden={!openDesc}>{desc || <span className="vv-desc-soon">Описание скоро появится.</span>}</div>
        </div>
      </div>
      <div className="vv-side">
        <div className="vv-head">
          <span>Список видео</span>
          <div className="seg" role="group" aria-label="Вид списка">
            <button type="button" aria-pressed={view === 'icons'} onClick={() => setView('icons')}><GridIcon />Значки</button>
            <button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}><ListIcon />Таблица</button>
          </div>
        </div>
        <ul className={`playlist ${view}`}>
          {view === 'table' && (
            <li className="pl-head" aria-hidden="true"><span>№</span><span /><span>Название</span><span><span className="pl-head-long">Продолжительность</span><span className="pl-head-short">Время</span></span></li>
          )}
          {videos.map((x, n) => (
            <li key={n}>
              <button type="button" aria-current={n === i} onClick={() => setI(n)}>
                {view === 'table' && <span className="pl-num">{n + 1}</span>}
                <span className="pl-ico"><VideoIcon /></span>
                <span className="pl-title">{x.title}</span>
                <span className="pl-time">{x.duration || dur[x.src] || '—'}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

// sections — окна разделов, terms — термины глоссария: правки из админ-панели приходят
// с сервера (App.jsx подгружает) или зашитые defaults. Цвет окна — уже hex.
// Для «video» текст не используется: окно показывает список видеофайлов.
export default function Dialog({ data, sections = SECTIONS, terms: glossary = TERMS, videos = VIDEOS, onClose }) {
  if (data.id === 'video') {
    const v = sections.video || SECTIONS.video
    return (
      <FolderWindow title={v.title} color={v.color} panelClass="dark" onClose={onClose}>
        <VideoView videos={videos} />
      </FolderWindow>
    )
  }

  const isLetter = Boolean(data.letter)
  const section = sections[data.id] || SECTIONS[data.id]
  const terms = isLetter ? glossary[data.letter] || [] : []
  if (!isLetter && !section) return null // раздел удалён из панели, пока окно было закрыто

  // «Микрошаги к самостоятельности»: строки-пробы превращаются в колоду карточек
  // (красная — исходное положение, зелёная — действие). Обычный текст показывается как раньше.
  const diagnostics = !isLetter && data.id === 'micro' ? parseDiagnostics(section.text) : null
  if (diagnostics?.tasks.length) {
    return (
      <FolderWindow title={section.title} color={section.color} panelClass="diag-panel" onClose={onClose}>
        <DiagnosticDeck text={section.text} />
      </FolderWindow>
    )
  }

  const body = isLetter ? (
    terms.length ? (
      <dl>{terms.map((t, i) => <div key={`${i}-${t.term}`}><dt>{t.term}</dt><dd>{t.text}</dd></div>)}</dl>
    ) : (
      <p className="soon">Термины на букву «{data.letter}» скоро появятся.</p>
    )
  ) : (
    // текст окна правится в панели редактором: разметка <b>, <i>, шрифт и цвет видна на сайте;
    // строки с маркерами «- », «— », «1. » собираются в списки
    renderBlocks(section.text)
  )

  return (
    <FolderWindow title={isLetter ? 'Глоссарий' : section.title} color={isLetter ? GLOSSARY_COLOR : section.color}
      panelClass={isLetter ? 'letter' : ''} onClose={onClose}>
      {isLetter ? (
        <div className="letter-view">
          <div className="letter-side"><div className="letter3d" aria-hidden="true">{data.letter}</div></div>
          <div className="content"><span className="sr">Буква {data.letter}</span>{body}</div>
        </div>
      ) : (
        <div className="content">{body}</div>
      )}
    </FolderWindow>
  )
}
