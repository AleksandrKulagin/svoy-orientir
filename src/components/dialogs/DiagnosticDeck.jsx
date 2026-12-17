// Диагностические блоки «Микрошаги к самостоятельности»: колода карточек-проб.
// У каждой пробы две обычные прямоугольные карточки: бордовая — «Исходное положение»,
// зелёная — «Действие». Карточки плавно «сдаются» из колоды (как перетасованная колода),
// а кнопки листают пробы и перетасовывают колоду заново.
import { useEffect, useMemo, useRef, useState } from 'react'
import { parseDiagnostics } from '../../../shared/diagnostics.js'

const shuffleIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M3 7h3c4.5 0 7.5 10 12 10h3" />
    <path d="M3 17h3c1.4 0 2.6-.9 3.8-2.2M14.2 7.2C15.3 7.1 16.1 7 17 7h4" />
    <path d="m18 4 3 3-3 3M18 14l3 3-3 3" />
  </svg>
)

function shuffled(n, avoidFirst) {
  const arr = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  // колода не должна «перетасоваться» в ту же верхнюю карту
  if (n > 1 && arr[0] === avoidFirst) {
    const j = 1 + Math.floor(Math.random() * (n - 1))
    ;[arr[0], arr[j]] = [arr[j], arr[0]]
  }
  return arr
}

export default function DiagnosticDeck({ text }) {
  const data = useMemo(() => parseDiagnostics(text), [text])
  const tasks = data.tasks
  const signature = tasks.map((t) => `${t.n}\u0001${t.title}\u0001${t.position}\u0001${t.action}\u0001${t.note}`).join('\u0002')

  const [order, setOrder] = useState(() => tasks.map((_, i) => i))
  const [pos, setPos] = useState(0)
  const [dealKey, setDealKey] = useState(0)
  const [shuffling, setShuffling] = useState(false)
  const timer = useRef(0)
  const reduced = useRef(false)
  const lastSignature = useRef(signature)
  const scrollRef = useRef(null)
  const rootRef = useRef(null)

  useEffect(() => {
    reduced.current = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false
    return () => clearTimeout(timer.current)
  }, [])

  // новая проба всегда открывается с начала: заголовок и первая карточка на месте.
  // На десктопе прокручивается внутренняя область под шапкой, на мобильном —
  // всё окно целиком, поэтому сбрасываем прокрутку у обоих контейнеров.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0
    if (rootRef.current) rootRef.current.scrollTop = 0
  }, [dealKey])

  // В панели могли поменять текст, пока окно открыто (после перезагрузки данные придут другие):
  // новая колода начинается с первой пробы.
  useEffect(() => {
    if (lastSignature.current === signature) return
    lastSignature.current = signature
    clearTimeout(timer.current)
    setOrder(tasks.map((_, i) => i))
    setPos(0)
    setShuffling(false)
    setDealKey((k) => k + 1)
  }, [signature, tasks])

  if (!tasks.length) return null

  const at = Math.min(pos, order.length - 1)
  const task = tasks[order[at] ?? 0] || tasks[0]
  const stackCount = tasks.length
  // в колоде по карточке на каждую пробу; при листании вперёд верхняя карточка
  // уходит влево, а при листании назад возвращается обратно
  const stackCards = tasks.map((_, i) => {
    const top = i === stackCount - 1
    let dx = 0
    let dy = 4
    let dr = 0
    if (!top) {
      if (i === 0) {
        dx = -9
        dy = 0
        dr = -9
      } else if (i === 1) {
        dx = 9
        dy = 0
        dr = 9
      } else {
        const k = i - 2
        const side = k % 2 === 0 ? -1 : 1
        dx = side * 4
        dy = 1 + (k % 2)
        dr = side * 4
      }
    }
    // верхняя карточка колоды — текущая проба, под ней следующие по порядку колоды
    const cardTask = tasks[order[stackCount - 1 - i]]
    const classes = [top && 'is-top', i >= stackCount - at && 'is-dealt'].filter(Boolean).join(' ')
    return (
      <span
        key={i}
        className={classes}
        style={{ '--dx': `${dx}px`, '--dy': `${dy}px`, '--dr': `${dr}deg`, zIndex: i + 1 }}
      >
        {cardTask?.n}
      </span>
    )
  })

  const go = (delta) => {
    if (shuffling) return
    const next = at + delta
    if (next < 0 || next >= order.length) return
    setPos(next)
    setDealKey((k) => k + 1)
  }

  const shuffle = () => {
    if (shuffling || order.length < 2) return
    const finish = () => {
      setOrder(shuffled(tasks.length, order[at]))
      setPos(0)
      setDealKey((k) => k + 1)
      setShuffling(false)
    }
    if (reduced.current) { finish(); return }
    setShuffling(true)
    timer.current = setTimeout(() => { timer.current = 0; finish() }, 520)
  }

  return (
    <div ref={rootRef} className={`diag${shuffling ? ' is-shuffling' : ''}`} aria-busy={shuffling || undefined}>
      <p className="sr" role="status" aria-live="polite">{`Проба ${at + 1} из ${order.length}: ${task.title}`}</p>

      <div className="diag-head">
        <div className="diag-heading">
          {data.kicker && <p className="diag-kicker">{data.kicker}</p>}
          {data.title && <h4 className="diag-title">{data.title}</h4>}
        </div>
        <div className="diag-counter" aria-hidden="true">
          <span>Проба</span>
          <strong>{at + 1}</strong>
          <span>из {order.length}</span>
        </div>
      </div>

      <div className="diag-scroll" ref={scrollRef}>
        {(data.prep || data.notes.length > 0) && (
          <div className="diag-intro">
            {data.prep && (
              <p className="diag-prep">
                <span className="diag-prep-label">Подготовьте</span>
                <span className="diag-prep-text">{data.prep}</span>
              </p>
            )}
            {data.notes.map((note, i) => <p className="diag-ref" key={i}>{note}</p>)}
          </div>
        )}

        <div className="diag-stage">
          <div className="diag-top">
            <div className="diag-stack" aria-hidden="true">{stackCards}</div>
            <div className="diag-task" key={`task-${dealKey}`}>
              <h5 className="diag-task-title">{task.title}</h5>
            </div>
          </div>

          <div className="diag-cards" key={`cards-${dealKey}`}>
            <article className="diag-card diag-card--pos">
              <p className="diag-card-label">Исходное положение</p>
              <p className="diag-card-text">{task.position}</p>
            </article>
            <article className="diag-card diag-card--act">
              <p className="diag-card-label">Действие</p>
              <p className="diag-card-text">{task.action}</p>
            </article>
          </div>

          {task.note && (
            <div className="diag-observe" key={`observe-${dealKey}`}>
              <span className="diag-observe-label">Отметьте</span>
              <p>{task.note}</p>
            </div>
          )}
        </div>

      </div>

      {/* элементы управления всегда прижаты к низу папки: они вне прокручиваемой
          области, поэтому видны при любой длине текста и на любой высоте окна */}
      <div className="diag-foot">
        <div className="diag-controls">
          <button type="button" className="diag-btn diag-btn--prev" onClick={() => go(-1)} disabled={shuffling || at === 0}>
            <span aria-hidden="true">←</span> Назад
          </button>
          <button type="button" className="diag-btn diag-btn--shuffle" onClick={shuffle} disabled={shuffling || order.length < 2}>
            {shuffleIcon()} {shuffling ? 'Перетасовываем…' : 'Перетасовать колоду'}
          </button>
          <button type="button" className="diag-btn diag-btn--next" onClick={() => go(1)} disabled={shuffling || at >= order.length - 1}>
            Вперёд <span aria-hidden="true">→</span>
          </button>
        </div>

        {order.length > 1 && (
          <div className="diag-progress" aria-hidden="true">
            {order.map((_, i) => <span key={i} className={i === at ? 'is-on' : ''} />)}
          </div>
        )}
      </div>
    </div>
  )
}
