// Папка-окно: кнопка, открывающая окно раздела. По клику — круговая волна от точки
// нажатия (.ripple в styles.css), волны обрезаются по контуру папки (маска — её же картинка).
// Папка регистрируется в подсказке «папки кликабельны» (lib/hint.js).
import { useEffect, useRef, useState } from 'react'
import { hintRegister, hintUnregister, hintKill } from '../lib/hint.js'
import { onFolderEffectsClear } from '../lib/folderFx.js'
import cursor from '../assets/cursor.webp'
import touch from '../assets/touch.webp'

let rippleId = 0

export default function Folder({ img, cls = '', deco, label, aria, onClick }) {
  const btnRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [ripples, setRipples] = useState([])
  useEffect(() => {
    const el = btnRef.current
    if (!el) return undefined
    const e = { el, show: setPlaying }
    hintRegister(e)
    // закрываем окно — убираем и волну клика, и подсказку с этой папки
    const offClear = onFolderEffectsClear(() => { setRipples([]); setPlaying(false) })
    return () => { offClear(); hintUnregister(e) }
  }, [])
  const handleClick = (ev) => {
    // клик по папке — пользователь понял подсказку: гасим её до перезагрузки
    hintKill()
    // волна от точки клика (в % от размера папки — не зависит от hover-увеличения);
    // нажатие с клавиатуры не имеет координат (detail === 0) — волна от центра
    const r = ev.currentTarget.getBoundingClientRect()
    const x = ev.detail === 0 || !r.width ? 50 : ((ev.clientX - r.left) / r.width) * 100
    const y = ev.detail === 0 || !r.height ? 50 : ((ev.clientY - r.top) / r.height) * 100
    setRipples((list) => [...list.slice(-2), { id: ++rippleId, x, y }])
    if (onClick) onClick(ev)
  }
  return (
    <button ref={btnRef} type="button" className={`folder${cls ? ` ${cls}` : ''}${playing ? ' play' : ''}`} onClick={handleClick} aria-label={aria}>
      {deco}
      <img className="bg" src={img} alt="" loading="lazy" decoding="async" />
      {/* волны обрезаются по контуру папки: маска — её же картинка */}
      <span className="ripples" aria-hidden="true" style={{ '--mask': `url(${img})` }}>
        <span className="ripple ripple-hint" />
        {ripples.map((r) => (
          <span
            key={r.id}
            className="ripple"
            style={{ left: `${r.x}%`, top: `${r.y}%` }}
            onAnimationEnd={(ev) => {
              if (ev.animationName === 'ripple-echo') setRipples((list) => list.filter((i) => i.id !== r.id))
            }}
          />
        ))}
      </span>
      {label && <span className="label">{label}</span>}
      <span className="hint" aria-hidden="true" onAnimationEnd={() => setPlaying(false)}>
        {/* курсор для мыши и палец для сенсора — переключаются в CSS */}
        <img className="hint-cursor" src={cursor} alt="" />
        <img className="hint-finger" src={touch} alt="" />
      </span>
    </button>
  )
}
