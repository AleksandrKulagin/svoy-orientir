import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import './styles.css'
import Dialog from './Dialog.jsx'
import { COLORS, TARIFFS, priceText, FOOTER } from './content.js'
import EnrollDialog from './EnrollDialog.jsx'
import cursor from './assets/cursor.webp'
import touch from './assets/touch.webp'
import logo from './assets/logo.webp'
import logoScroll from './assets/logo-scroll.webp'
import poster from './assets/poster.webp'
import posterWide from './assets/poster-wide.webp'
import promo1 from './assets/promo-1.webp'
import promo2 from './assets/promo-2.webp'
import folderToys from './assets/folder-toys.webp'
import folderKid from './assets/folder-kid.webp'
import kidLabel from './assets/kid-label.webp'
import folderGreen from './assets/folder-green.webp'
import folderCactus from './assets/folder-cactus.webp'
import folderVideo from './assets/folder-video.webp'
import folderTiger from './assets/folder-tiger.webp'
import folderRed from './assets/folder-red.webp'
import potencial from './assets/potencial.webp'
import podruchny from './assets/podruchny.webp'
import podruchnyMobile from './assets/podruchny-mobile.webp'
import childHead from './assets/child-head.webp'
import kidsPhoto from './assets/kids.webp'

const LETTERS = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ'.split('')
// главная страница (учитывает base из Vite)
const HOME = import.meta.env.BASE_URL || '/'

const NAV = [['parents', 'Родителям', COLORS.green], ['handy', 'Подручный', COLORS.red], ['glossary', 'Глоссарий', COLORS.cactus], ['tariffs', 'Тарифы', COLORS.tiger]]


// ——— Подсказка «папки кликабельны» ————————————————————————————————————————
// Подсказка на всю страницу одна — второй курсор появиться не может.
// Цикл: курсор возникает из пустого места на папке, отчётливо нажимает,
// вдавливая папку, уходит в пустоту — и переходит к следующей папке; дойдя
// до конца, возвращается к первой и ходит по кругу, пока пользователь не
// кликнет на какую-нибудь папку — тогда подсказка гаснет до перезагрузки.
// Начинается цикл с папки, ближайшей к краю экрана: на десктопе — к верху,
// на сенсорных — к низу (папки въезжают в кадр снизу по мере прокрутки).
// Играет подсказка, только пока папка в кадре: цель уехала — курсор сразу
// переходит к следующей видимой; видимых папок нет — ждёт прокрутки и
// начинается заново с ближайшей к краю экрана.

const HINT_WAIT = 5000 // сколько ждём на папке, прежде чем перейти к следующей
const HINT_SEEN = 0.45 // папка «в кадре», когда видна хотя бы на 45% высоты

const hint = {
  folders: [],          // все папки страницы, держим в порядке DOM
  target: null,         // папка, на которой сейчас подсказка
  timer: 0,             // таймер перехода к следующей папке
  raf: 0,
  regRaf: 0,
  dead: false,          // какая-то папка открыта — подсказка выключена до перезагрузки
  bound: false,
}

const hintMotionOff = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

// папка «в кадре»: возвращает её rect, если видна хотя бы на HINT_SEEN высоты
function hintRect(el) {
  const r = el.getBoundingClientRect()
  if (r.height <= 0) return null
  const seen = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0)
  return seen >= r.height * HINT_SEEN ? r : null
}

function hintByDom(a, b) {
  const n = a.el.compareDocumentPosition(b.el)
  return n & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
}

// первая цель цикла: десктоп — папка ближе к верху экрана; сенсор — к низу
// (на телефоне папки въезжают в кадр снизу по мере прокрутки)
function hintFirst() {
  const touch = window.matchMedia('(hover: none), (pointer: coarse)').matches
  const rest = hint.folders
    .filter((f) => hintRect(f.el))
    .map((f) => ({ f, r: f.el.getBoundingClientRect() }))
  if (!rest.length) return null
  rest.sort((a, b) => {
    const d = touch ? b.r.bottom - a.r.bottom : a.r.top - b.r.top
    return d || hintByDom(a.f, b.f)
  })
  return rest[0].f
}

// следующая папка по кругу: после cur вниз по странице с заворотом на начало;
// других видимых нет — остаёмся на текущей, пока она сама в кадре
function hintNextAfter(cur) {
  const n = hint.folders.length
  const i = hint.folders.indexOf(cur)
  for (let k = 1; k < n; k++) {
    const f = hint.folders[(i + k) % n]
    if (hintRect(f.el)) return f
  }
  return hintRect(cur.el) ? cur : null
}

function hintHide() {
  if (hint.timer) { clearTimeout(hint.timer); hint.timer = 0 }
  if (hint.target) { hint.target.show(false); hint.target = null }
}

function hintStart(f) {
  hint.target = f
  f.show(true)
  hint.timer = setTimeout(() => {
    hint.timer = 0
    if (hint.target !== f) return
    hint.target = null
    f.show(false)
    hintAdvance(f)
  }, HINT_WAIT)
}

// к следующей видимой папке по кругу; видимых нет — ждём прокрутки
function hintAdvance(from) {
  if (hint.dead || hintMotionOff()) return
  const next = hintNextAfter(from)
  if (next) hintStart(next)
}

function hintSchedule() {
  if (hint.dead || hintMotionOff()) return
  if (hint.target) {
    if (hintRect(hint.target.el)) return // цель ещё в кадре — не перескакиваем
    // цель уехала из кадра — сразу к следующей видимой папке по кругу
    const f = hint.target
    hintHide()
    hintAdvance(f)
    return
  }
  const f = hintFirst() // начинаем с папки, ближайшей к краю экрана
  if (f) hintStart(f)
}

function hintOnScroll() {
  if (hint.raf) return
  hint.raf = requestAnimationFrame(() => { hint.raf = 0; hintSchedule() })
}

function hintRegister(e) {
  hint.folders.push(e)
  hint.folders.sort(hintByDom)
  if (!hint.bound) {
    hint.bound = true
    window.addEventListener('scroll', hintOnScroll, { passive: true })
    window.addEventListener('resize', hintOnScroll, { passive: true })
  }
  // решаем не сразу: в этом же кадре регистрируются и соседние папки —
  // иначе первая зарегистрированная получит подсказку раньше остальных
  if (!hint.regRaf) {
    hint.regRaf = requestAnimationFrame(() => {
      hint.regRaf = 0
      // папки могли уже быть в кадре — например, после перезагрузки посреди страницы
      hintSchedule()
    })
  }
}

function hintUnregister(e) {
  const i = hint.folders.indexOf(e)
  if (i >= 0) hint.folders.splice(i, 1)
  if (hint.target === e) hintHide()
  if (!hint.folders.length && hint.bound) {
    hint.bound = false
    window.removeEventListener('scroll', hintOnScroll)
    window.removeEventListener('resize', hintOnScroll)
    if (hint.raf) { cancelAnimationFrame(hint.raf); hint.raf = 0 }
    if (hint.regRaf) { cancelAnimationFrame(hint.regRaf); hint.regRaf = 0 }
  }
}

// какая-то папка открыта — подсказка выключается до перезагрузки страницы
function hintKill() {
  hint.dead = true
  hintHide()
}

// папка с подсказкой: анимированный курсор включается классом .play.
// Нажатие (настоящее и «нажатие» подсказки) отдаёт по папке круговой волной — .ripple в styles.css
let rippleId = 0

function Folder({ img, cls = '', deco, label, aria, onClick }) {
  const btnRef = useRef(null)
  const [playing, setPlaying] = useState(false)
  const [ripples, setRipples] = useState([])
  useEffect(() => {
    const el = btnRef.current
    if (!el) return undefined
    const e = { el, show: setPlaying }
    hintRegister(e)
    return () => hintUnregister(e)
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

function Tariff({ name, img, color, badge, intro, items, price, onEnroll, icon, cls = '' }) {
  return (
    <article className={`tariff${cls ? ` ${cls}` : ''}`} style={{ '--tc': color }}>
      {badge && <div className="t-badge">{badge}</div>}
      <div className="t-head">
        {img && <img className="bg" src={img} alt="" loading="lazy" decoding="async" />}
        {icon && <img className="t-icon" src={icon} alt="" loading="lazy" decoding="async" />}
        <h3 className="t-name">{name}</h3>
      </div>
      <div className="t-body">
        <p className="t-intro">{intro}</p>
        <ul className="t-list">{items.map((t) => <li key={t}>{t}</li>)}</ul>
        <div className="t-foot">
          <span className="t-price"><strong>{priceText(price)}</strong></span>
          <button type="button" className="t-btn" aria-haspopup="dialog" onClick={onEnroll}>Записаться</button>
        </div>
      </div>
    </article>
  )
}

function Footer() {
  return (
    <footer className="footer">
      <div className="f-inner">
        <div className="f-brand">
          <a className="logo-link f-logo-link" href={HOME} onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }) }} aria-label="«Свой ориентир» — на главную">
            <img className="logo f-logo-img" src={logoScroll} decoding="async" alt="" />
          </a>
          <p className="f-blurb">{FOOTER.blurb}</p>
        </div>
        <nav className="f-nav" aria-label="Разделы">
          <p>
            Разделы
          </p>
          <div className="nav-footer">
            {NAV.map(([id, t]) => (
            <a key={id} href={`#${id}`}>{t}</a>
          ))}
          </div>
        </nav>
        <div className="f-contact">
          <p>
            Контакты
          </p>
          <div className="f-contact-field">
            <a className="f-contact-link" href={`mailto:${FOOTER.email}`}>{FOOTER.email}</a>
            <a className="f-contact-link" href={`tel:${FOOTER.phone.replace('+', '%2B')}`}>{FOOTER.phone}</a>
          </div>
        </div>
      </div>
      <div className="f-bottom">
        <p>{FOOTER.copyright}</p>
      </div>
    </footer>
  )
}

export default function App() {
  const [open, setOpen] = useState(null)
  const [scrolled, setScrolled] = useState(false)
  const [showTop, setShowTop] = useState(false)
  const [promoAlt, setPromoAlt] = useState(false) // какое фото показано в блоке под главным: false — первое, true — второе
  const [activeId, setActiveId] = useState(null) // раздел, который сейчас на экране
  const trackRef = useRef(null)
  const [slide, setSlide] = useState(0)
  // слайдер тарифов: положение прокрутки для карточки — как она «встаёт» по прилипанию.
  // На телефоне (≤760px) карточка на экране одна и прилипает по центру — точка
  // ставит её в центр. На планшете и в узком окне (761–1020px) карточек на экране
  // две и прилипают они к левому краю — точка докатывает карточку до левого края
  // (у последней карточки это положение совпадает с парой «вторая + третья»)
  const slideLeft = (i) => {
    const el = trackRef.current
    const card = el.children[i]
    const left = getComputedStyle(card).scrollSnapAlign.includes('start')
      ? card.offsetLeft
      : card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2
    return Math.max(0, Math.min(left, el.scrollWidth - el.clientWidth))
  }
  // «Страницы» слайдера — точки под ним. У каждой страницы свой индекс первой карточки, которая
  // встаёт в это положение прокрутки: на телефоне страниц три (по карточке), на планшете две
  // (пары 1+2 и 2+3 — положения второй и третьей карточек совпадают, и третья точка никогда не
  // загоралась), от 1021px прокрутки нет — страница одна, а точки скрыты в CSS.
  const [pages, setPages] = useState([0, 1, 2])
  const getPages = () => {
    const el = trackRef.current
    if (!el) return [0]
    const starts = [], seen = []
    for (let i = 0; i < el.children.length; i++) {
      const left = Math.round(slideLeft(i))
      if (!seen.some((l) => Math.abs(l - left) < 2)) { seen.push(left); starts.push(i) }
    }
    return starts
  }
  const onTrackScroll = () => {
    const el = trackRef.current
    if (!el) return
    let best = 0, dist = Infinity
    getPages().forEach((card, k) => {
      const d = Math.abs(slideLeft(card) - el.scrollLeft)
      if (d < dist) { dist = d; best = k }
    })
    setSlide(best)
  }
  // число страниц зависит от ширины экрана — пересчитываем при загрузке и при каждом изменении размера
  useLayoutEffect(() => {
    const el = trackRef.current
    if (!el) return
    const sync = () => {
      const next = getPages()
      setPages((prev) => (prev.length === next.length && prev.every((v, k) => v === next[k]) ? prev : next))
      onTrackScroll()
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // клик по логотипу — на главную: в начало страницы без перезагрузки, меню закрывается, #раздел убирается из адреса
  const goHome = (e) => {
    e.preventDefault()
    setMenuOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search) } catch { /* ignore */ }
  }
  const goSlide = (k) => trackRef.current.scrollTo({ left: slideLeft(pages[k] ?? 0), behavior: 'smooth' })
  const [menuOpen, setMenuOpen] = useState(false)
  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false)
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [menuOpen])
  useEffect(() => { // на широком экране (от 851px) меню не нужно
    const mq = window.matchMedia('(min-width: 851px)')
    const on = () => mq.matches && setMenuOpen(false)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  useEffect(() => {
    let raf = 0
    const update = () => {
      raf = 0
      // гистерезис порога: включаем «scrolled» после 32px прокрутки, выключаем раньше 12px —
      // у самой границы класс не переключается туда-сюда и переход логотипов не дёргается
      setScrolled((s) => (s ? window.scrollY > 12 : window.scrollY > 32))
      setShowTop(window.scrollY > 700)
      const line = window.innerHeight * 0.4 // «линия чтения»: последний раздел, верх которого выше неё
      let cur = null
      for (const [id] of NAV) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= line) cur = id
      }
      setActiveId(cur)
    }
    // не чаще раза в кадр: при быстрой прокрутке шапка обновляется в такт с отрисовкой и не отстаёт
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => { cancelAnimationFrame(raf); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll) }
  }, [])
  const go = (id) => () => setOpen({ id })

  return (
    <div className="wrap">
      <header className={scrolled ? 'scrolled' : ''} style={activeId ? { '--accent': NAV.find(([id]) => id === activeId)[2] } : undefined}>
        <div className="hbar">
        <a className="logo-link" href={HOME} onClick={goHome} aria-label="Сезонный трек для родителей детей с ТМНР «Свой ориентир» — на главную">
            <img className="logo logo-full" src={logo} decoding="async" alt="" />
            <img className="logo logo-scroll" src={logoScroll} decoding="async" alt="" />
          </a>
        <nav>{NAV.map(([id, t]) => <a key={id} href={`#${id}`} aria-current={activeId === id ? 'true' : undefined}>{t}</a>)}</nav>
        <a className="cta" href="#tariffs-card">Записаться</a>
        <button type="button" className="burger" aria-label={menuOpen ? 'Закрыть меню' : 'Открыть меню'} aria-expanded={menuOpen} aria-controls="mobile-menu" onClick={() => setMenuOpen(!menuOpen)}>
          <span /><span /><span />
        </button>
        </div>
      </header>
      <div className="hspace" aria-hidden="true" />

      <div id="mobile-menu" className={`menu${menuOpen ? ' open' : ''}`}>
        <nav className="menu-links" aria-label="Разделы">
          {NAV.map(([id, t, c], i) => (
            <a key={id} href={`#${id}`} style={{ '--mc': c, '--i': i }} aria-current={activeId === id ? 'true' : undefined} onClick={() => setMenuOpen(false)}>{t}<span className="mt-arrow" aria-hidden="true">→</span></a>
          ))}
        </nav>
      </div>

      <section className="hero">
        <div className="cover">
          <picture>
            <source media="(max-width: 760px)" srcSet={posterWide} />
            <img src={poster} fetchpriority="high" decoding="async" alt="Сезонный трек для родителей детей с ТМНР «Свой ориентир»" />
          </picture>
        </div>
        <div className="side">
          <div className="intro">
            <p><span className="lead">Сезонный трек «Свой ориентир» </span>— это пространство поддержки и заботы для родителей детей с ТМНР.</p>
            <p>Мы знаем, сколько сил, времени и душевных ресурсов требует ежедневная забота о ребёнке. Когда большая часть ответственности лежит на ваших плечах, бывает непросто найти время для себя, справиться с тревогой и почувствовать поддержку.</p>
            <p>«Свой ориентир» поможет вам не оставаться один на один с переживаниями, найти понимание, внутреннюю опору и ресурсы, чтобы двигаться дальше.</p>
          </div>
          <div className="sand">
            <img className="kid-label" src={kidLabel} alt="" loading="lazy" decoding="async" />
            <span>МОЖНО ЧТО-ТО<br />ПРО РАЗДЕЛЫ</span>
          </div>
        </div>
      </section>

      <section className="promo">
        <div className="promo-media">
          <img className={promoAlt ? '' : 'on'} src={promo1} width="900" height="600" alt="Мама сидит рядом с плачущим малышом и поддерживает его" aria-hidden={promoAlt} />
          <img className={promoAlt ? 'on' : ''} src={promo2} width="900" height="600" alt="Малыш с радостью играет с цветными сенсорными материалами" aria-hidden={!promoAlt} loading="lazy" decoding="async" />
        </div>
        <div className="promo-side">
          <div className="promo-top">
            <button type="button" className="switch" role="switch" aria-checked={promoAlt} aria-label="Сменить изображение" onClick={() => setPromoAlt(!promoAlt)}>
              <span className="switch-knob" />
            </button>
            <img className="promo-arrow" src={potencial} alt="" aria-hidden="true" loading="lazy" decoding="async" />
          </div>
          <p className="promo-text">С помощью трека Вы найдете инструменты к развитию коммуникативного потенциала с Вашим ребенком. <span className="lead">Довольны будут все!</span></p>
        </div>
      </section>

      <section id="parents">
        <h2>Родителям</h2>
        <div className="fgrid toy-row">
          <Folder img={folderToys} cls="toys" label="Входной диагностический тест" onClick={go('diag')} />
          <Folder img={folderGreen} label="Клинические кейсы" onClick={go('cases')} />
        </div>
      </section>

      <section id="handy">
        <div className="handy-row">
          <div className="handy-left">
            <picture>
              <source media="(max-width: 760px)" srcSet={podruchnyMobile} />
              <img className="handy-title" src={podruchny} width="800" height="432" decoding="async" alt="Подручный — полезные материалы" />
            </picture>
            <div className="handy-note"><span className="hn">Полезные подсказки и видео на каждый день</span><span className="hn-ex" aria-hidden="true">!</span><span className="hn-ex" aria-hidden="true">!</span></div>
          </div>
          <Folder img={folderKid} cls="kid" label="Микрошаги к самостоятельности" onClick={go('micro')} />
          <Folder img={folderVideo} cls="vid" aria="Смотреть видео" onClick={go('video')} />
        </div>
      </section>

      <section id="glossary">
        <h2>
          Глоссарий{' '}
          <img className="cursor" src={cursor} alt="" />
        </h2>
        <div className="letters">
          {LETTERS.map((l) => (
            <button key={l} type="button" aria-haspopup="dialog" onClick={() => setOpen({ letter: l })}>{l}</button>
          ))}
        </div>
        <div className="fgrid">
          <Folder img={folderCactus} cls="cactus" label="Ошибки родителя в начале обучения" onClick={go('errors')} />
          <Folder img={folderCactus} cls="cactus" label="Мифы про неговорящих" onClick={go('myths')} />
        </div>
      </section>

      <section id="tariffs">
        <h2>Тарифы</h2>
        <div className="tariffs-intro">
          <div className="ti-text">
            <p>В треке «Свой ориентир» — не просто полезная информация, а поддержка: помощь в повседневных вопросах, готовые решения и уверенность в себе.</p>
            <p className="ti-h"><b>Что входит в трек:</b></p>
            <ul>
              <li><b>Практические разборы.</b> Реальные ситуации: разбираем сложные вопросы и ищем решения, применимые уже сегодня.</li>
              <li><b>Поддержка и общение.</b> Пространство, где можно задать вопрос, поделиться переживаниями и быть понятым без осуждения.</li>
              <li><b>Полезные материалы.</b> Памятки, чек-листы и инструкции, к которым можно вернуться в нужный момент.</li>
            </ul>
            <p><b>«Свой ориентир» — это выбор поддержки, которая нужна Вам сейчас.</b> Найдите комфортный формат и время для себя.</p>
          </div>
          <img className="ti-photo" src={kidsPhoto} width="800" height="603" loading="lazy" decoding="async" alt="Дети выполняют упражнения в комнате" />
        </div>
        <div className="tgrid" id="tariffs-card" ref={trackRef} onScroll={onTrackScroll}>
          <Tariff name="Первый ориентир" img={folderGreen} color="#19786f" price={0} onEnroll={() => setOpen({ tariff: 'intro' })}
            intro="Для первого знакомства с форматом трека"
            items={['Вводный модуль и базовые памятки платформы', 'Одна открытая онлайн-встреча с куратором и родителями', 'Общий чат сезона', 'Переход на тариф «Полный ориентир» в любой момент']} />
          <Tariff cls="full" name="Полный ориентир" img={folderTiger} color={COLORS.green} price={799} onEnroll={() => setOpen({ tariff: 'full' })} badge="Методический инструментарий в 🎁"
            intro="Для тех, кому важна поддержка на протяжении всего сезона"
            items={['Короткие видеоуроки, записи которых остаются у Вас', 'Шаблоны заявлений, памятки, чек-листы и пошаговые инструкции', 'Онлайн-встречи в малых группах: вопросы и разбор с куратором', 'Индивидуальный разбор Вашего вопроса с экспертом и практическими рекомендациями']} />
          <Tariff cls="supervision" img={folderRed} icon={childHead} name="Супервизионный ориентир специалисту" color={COLORS.red} price={799} onEnroll={() => setOpen({ tariff: 'supervision' })}
            intro="Формат для специалистов"
            items={['Супервизии по схожим темам по запросу (индивидуально-подгрупповая, 40 минут)']} />
        </div>
        <div className="tdots" role="group" aria-label="Выбор тарифа">
          {pages.map((card, k) => (
            <button key={card} type="button"
              aria-label={pages.length === Object.keys(TARIFFS).length ? `Тариф «${Object.values(TARIFFS)[card].title}»` : `Тарифы, страница ${k + 1} из ${pages.length}`}
              aria-current={slide === k ? 'true' : undefined} onClick={() => goSlide(k)} />
          ))}
        </div>
      </section>

      <button type="button" className={`totop${showTop ? ' show' : ''}`} aria-label="Наверх" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
        <span className="totop-label" aria-hidden="true">Наверх</span>
        <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>

      <Footer />

      {open && (open.tariff
        ? <EnrollDialog tariff={open.tariff} onClose={() => setOpen(null)} />
        : <Dialog data={open} onClose={() => setOpen(null)} />)}
    </div>
  )
}
