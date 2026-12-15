import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import './styles.css'
import Dialog from './Dialog.jsx'
import { COLORS, priceText, FOOTER, SECTIONS, PAGES, TERMS } from './content.js'
import { renderRich } from './rich.jsx'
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
// фото раздела «Тарифы» по умолчанию лежит в public/ (не хэшируется сборкой): панель показывает его же как «текущее»
const kidsPhoto = `${import.meta.env.BASE_URL}kids.webp`

const LETTERS = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ'.split('')
// главная страница (учитывает base из Vite)
const HOME = import.meta.env.BASE_URL || '/'

// цвета пунктов — цвета своих разделов: кактус «Родителям», зелёный «Специалистам»
// и глоссария, бордовый «Подручный», тигровый «Тарифы». Порядок, названия и видимость
// разделов страницы настраиваются в админ-панели (PAGES в content.js — значения без сервера)
const PAGE_COLORS = { parents: COLORS.cactus, specialists: COLORS.green, handy: COLORS.red, glossary: COLORS.green, tariffs: COLORS.tiger }
const DEFAULT_NAV = [['parents', 'Родителям', COLORS.cactus], ['specialists', 'Специалистам', COLORS.green], ['handy', 'Подручный', COLORS.red], ['glossary', 'Глоссарий', COLORS.green], ['tariffs', 'Тарифы', COLORS.tiger]]

// страница политики обработки персональных данных (лежит в public/; сервер отдаёт
// её с текстом, который правится в панели)
const PRIVACY_URL = `${import.meta.env.BASE_URL}privacy.html`

// папки зашитых окон — у каждой свой рисунок. Окна, добавленные в панели,
// берут папку цвета своего раздела
const FOLDER_IMG = { errors: folderCactus, myths: folderCactus, diag: folderToys, cases: folderGreen, micro: folderKid, video: folderVideo }
const FOLDER_CLS = { diag: 'toys', micro: 'kid', video: 'vid' }
const FOLDER_BY_COLOR = { [COLORS.cactus]: folderCactus, [COLORS.green]: folderGreen, [COLORS.red]: folderRed, [COLORS.tiger]: folderTiger, '#19786f': folderGreen, '#1c7a6a': folderGreen }

// внешний вид карточек тарифов: рисунок папки и класс — у каждой свой, а название,
// цену и описание панель правит; правки приходят с сервера
const TARIFF_LOOK = {
  intro: { img: folderGreen },
  full: { img: folderTiger, cls: 'full' },
  supervision: { img: folderRed, cls: 'supervision', icon: childHead },
}
// зашитые карточки тарифов и текст раздела «Тарифы» — зеркальная копия server/content.js;
// работают без сервера, с сервером — как отправная точка правок из панели.
// Ключи могут быть любыми: панель умеет добавлять и удалять тарифы, зашитым (intro,
// full, supervision) соответствует свой рисунок папки (TARIFF_LOOK), остальным —
// папка цвета карточки (FOLDER_BY_COLOR)
const DEFAULT_TARIFF_CARDS = {
  intro: { title: 'Первый ориентир', color: '#19786f', price: 0, badge: '', intro: 'Для первого знакомства с форматом трека', items: ['Вводный модуль и базовые памятки платформы', 'Одна открытая онлайн-встреча с куратором и родителями', 'Общий чат сезона', 'Переход на тариф «Полный ориентир» в любой момент'] },
  full: { title: 'Полный ориентир', color: COLORS.green, price: 799, badge: 'Методический инструментарий в 🎁', intro: 'Для тех, кому важна поддержка на протяжении всего сезона', items: ['Короткие видеоуроки, записи которых остаются у Вас', 'Шаблоны заявлений, памятки, чек-листы и пошаговые инструкции', 'Онлайн-встречи в малых группах: вопросы и разбор с куратором', 'Индивидуальный разбор Вашего вопроса с экспертом и практическими рекомендациями'] },
  supervision: { title: 'Супервизионный ориентир специалисту', color: COLORS.red, price: 1299, badge: '', intro: 'Формат для специалистов', items: ['Супервизии по схожим темам по запросу (индивидуально-подгрупповая, 40 минут)'] },
}
const DEFAULT_TARIFF_INTRO = {
  // единый текст раздела: обычные строки — абзацы, строки с «- » — пункты списка
  // (панель редактирует всё одним полем; «**жирный**» тоже работает)
  text: [
    'В треке «Свой ориентир» — не просто полезная информация, а поддержка: помощь в повседневных вопросах, готовые решения и уверенность в себе.',
    '**Что входит в трек:**',
    '- **Практические разборы.** Реальные ситуации: разбираем сложные вопросы и ищем решения, применимые уже сегодня.',
    '- **Поддержка и общение.** Пространство, где можно задать вопрос, поделиться переживаниями и быть понятым без осуждения.',
    '- **Полезные материалы.** Памятки, чек-листы и инструкции, к которым можно вернуться в нужный момент.',
    '**«Свой ориентир» — это выбор поддержки, которая нужна Вам сейчас.** Найдите комфортный формат и время для себя.',
  ],
  photo: null,
}
// блок перед «Родителям»: вступление под афишей и текст рядом с фотографиями
const DEFAULT_INTRO_TEXT = {
  hero: [
    '**Сезонный трек «Свой ориентир»** — это пространство поддержки и заботы для родителей детей с ТМНР.',
    'Мы знаем, сколько сил, времени и душевных ресурсов требует ежедневная забота о ребёнке. Когда большая часть ответственности лежит на ваших плечах, бывает непросто найти время для себя, справиться с тревогой и почувствовать поддержку.',
    '«Свой ориентир» поможет вам не оставаться один на один с переживаниями, найти понимание, внутреннюю опору и ресурсы, чтобы двигаться дальше.',
  ],
  promo: ['С помощью трека Вы найдете инструменты к развитию коммуникативного потенциала с Вашим ребенком. **Довольны будут все!**'],
}

// текст из панели теперь размечается прямо в редакторе панели: <b>, <i>, шрифт и цвет —
// renderRich (rich.jsx) превращает разметку в элементы; «**жирный**» из прежних текстов тоже работает
const withLead = (line, lead = false) => renderRich(line, { lead })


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
        <p className="t-intro">{renderRich(intro)}</p>
        <ul className="t-list">{items.map((t, i) => <li key={i}>{renderRich(t)}</li>)}</ul>
        <div className="t-foot">
          <span className="t-price"><strong>{priceText(price)}</strong></span>
          <button type="button" className="t-btn" aria-haspopup="dialog" onClick={onEnroll}>Записаться</button>
        </div>
      </div>
    </article>
  )
}

function Footer({ nav = DEFAULT_NAV }) {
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
            {nav.map(([id, t]) => (
            <a key={id} href={`#${id}`}>{t}</a>
          ))}
          </div>
        </nav>
        <div className="f-contact">
          <p>
            Контакты
          </p>
          <div className="f-contact-field">
            <a className="f-contact-link" href={`mailto:${FOOTER.email}`}>{FOOTER.emailLabel}</a>
            {/* соцсети — пока заглушка: впишите адрес сообщества в content.js (FOOTER.socialUrl) */}
            <a className="f-contact-link" href={FOOTER.socialUrl}>{FOOTER.socialLabel}</a>
          </div>
        </div>
      </div>
      <div className="f-bottom">
        <p>{FOOTER.copyright}</p>
        <a className="f-privacy" href={PRIVACY_URL}>{FOOTER.privacy}</a>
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
  const navRef = useRef(null)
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
  // окна разделов: правки из админ-панели приходят с сервера; без сервера (статичная версия)
  // сайт работает на зашитых текстах — fetch не удаётся и молча остаёмся на defaults
  const [sections, setSections] = useState(SECTIONS)
  // разделы страницы: порядок, названия, цвета и видимость тоже настраиваются в панели;
  // сервер отдаёт только видимые разделы — скрытые и удалённые на сайт не приходят
  const [sitePages, setSitePages] = useState(PAGES)
  // термины глоссария, карточки тарифов, текст «Тарифов» и блок перед «Родителям» —
  // всё это тоже правится в панели и приходит с сервера
  const [terms, setTerms] = useState(TERMS)
  const [tariffCards, setTariffCards] = useState(DEFAULT_TARIFF_CARDS)
  const [tariffIntro, setTariffIntro] = useState(DEFAULT_TARIFF_INTRO)
  const [introText, setIntroText] = useState(DEFAULT_INTRO_TEXT)
  // меню навигации: разделы страницы со своими цветами — цвет пункта = цвет раздела
  const NAV = sitePages.map((p) => [p.key, p.title, p.color || PAGE_COLORS[p.key]])
  useEffect(() => {
    let alive = true
    fetch(`${HOME}api/content`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => {
        if (!alive) return
        if (d?.sections && typeof d.sections === 'object') setSections({ ...SECTIONS, ...d.sections })
        if (Array.isArray(d?.pages)) {
          // свои разделы из панели приходят с ключами вида my-section: пропускаем всё непохожее
          setSitePages(d.pages
            .filter((p) => p && /^[a-z][a-z0-9-]{1,31}$/.test(p.key) && typeof p.title === 'string' && p.title.trim())
            .map((p) => ({ key: p.key, title: p.title, color: p.color || PAGE_COLORS[p.key] })))
        }
        if (d?.terms && typeof d.terms === 'object' && !Array.isArray(d.terms)) setTerms({ ...TERMS, ...d.terms })
        if (d?.tariffs && typeof d.tariffs === 'object' && !Array.isArray(d.tariffs)) {
          // панель умеет добавлять и удалять тарифы: ключи могут быть любыми — берём все,
          // что похожи на ключ; если сервер прислал хоть один валидный тариф — заменяем список целиком
          const next = {}
          for (const [key, t] of Object.entries(d.tariffs)) {
            if (!/^[a-z][a-z0-9-]{1,39}$/.test(key) || !t || typeof t !== 'object') continue
            const base = DEFAULT_TARIFF_CARDS[key] || { title: 'Тариф', color: COLORS.green, price: 0, badge: '', intro: '', items: [] }
            next[key] = {
              title: typeof t.title === 'string' && t.title.trim() ? t.title : base.title,
              color: typeof t.color === 'string' ? t.color : base.color,
              price: Number.isFinite(t.price) ? t.price : base.price,
              intro: typeof t.intro === 'string' ? t.intro : base.intro,
              items: Array.isArray(t.items) && t.items.length ? t.items : base.items,
              badge: typeof t.badge === 'string' ? t.badge : '',
            }
          }
          if (Object.keys(next).length) setTariffCards(next)
        }
        if (d?.tariffIntro && typeof d.tariffIntro === 'object' && !Array.isArray(d.tariffIntro)) {
          // единый текст раздела: абзацы и пункты списка «- …» в одном поле
          const ti = { ...DEFAULT_TARIFF_INTRO }
          if (Array.isArray(d.tariffIntro.text) && d.tariffIntro.text.some((x) => typeof x === 'string' && x.trim())) {
            ti.text = d.tariffIntro.text.filter((x) => typeof x === 'string')
          }
          if (typeof d.tariffIntro.photo === 'string' && d.tariffIntro.photo) ti.photo = d.tariffIntro.photo
          setTariffIntro(ti)
        }
        if (d?.intro && typeof d.intro === 'object' && !Array.isArray(d.intro)) {
          const it = { ...DEFAULT_INTRO_TEXT }
          for (const key of ['hero', 'promo']) if (Array.isArray(d.intro[key])) it[key] = d.intro[key].filter((x) => typeof x === 'string')
          setIntroText(it)
        }
      })
      .catch(() => {})
    return () => { alive = false }
  }, [])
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
  // Меню-строка в ландшафте телефона: разделы, не поместившиеся между логотипом
  // и кнопкой «Записаться», прячет градиентная маска по краям (styles.css), а при
  // смене активного раздела полоса плавно докатывается, чтобы текущий пункт встал
  // по центру. На широких экранах полоса не прокручивается — центрер выключается сам.
  useEffect(() => {
    const nav = navRef.current
    if (!nav) return undefined
    const still = () =>
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const center = (smooth) => {
      const max = nav.scrollWidth - nav.clientWidth
      if (max <= 0) return // всё помещается — двигать нечего
      if (!activeId) {
        // выше первого раздела — строка возвращается к началу
        nav.scrollTo({ left: 0, behavior: smooth && !still() ? 'smooth' : 'auto' })
        return
      }
      const link = nav.querySelector(`a[href="#${activeId}"]`)
      if (!link) return
      const strip = nav.getBoundingClientRect()
      const box = link.getBoundingClientRect()
      const left = nav.scrollLeft + (box.left + box.width / 2 - (strip.left + nav.clientWidth / 2))
      nav.scrollTo({ left: Math.max(0, Math.min(Math.round(left), max)), behavior: smooth && !still() ? 'smooth' : 'auto' })
    }
    center(true)
    // при повороте экрана и изменении размера возвращаем активный пункт на место без анимации
    const onResize = () => center(false)
    window.addEventListener('resize', onResize, { passive: true })
    return () => window.removeEventListener('resize', onResize)
  }, [activeId])
  const go = (id) => () => setOpen({ id })

  return (
    <div className="wrap">
      <header className={scrolled ? 'scrolled' : ''} style={activeId ? { '--accent': NAV.find(([id]) => id === activeId)[2] } : undefined}>
        <div className="hbar">
        <a className="logo-link" href={HOME} onClick={goHome} aria-label="Сезонный трек для родителей детей с ТМНР «Свой ориентир» — на главную">
            <img className="logo logo-full" src={logo} decoding="async" alt="" />
            <img className="logo logo-scroll" src={logoScroll} decoding="async" alt="" />
          </a>
        <nav ref={navRef}>{NAV.map(([id, t]) => <a key={id} href={`#${id}`} aria-current={activeId === id ? 'true' : undefined}>{t}</a>)}</nav>
        {/* «Записаться» ведёт к тарифам: если панель скрыла или удалила раздел — кнопка не показывается */}
        {sitePages.some((p) => p.key === 'tariffs') && <a className="cta" href="#tariffs-card">Записаться</a>}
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
            {/* вступление правится в панели (блок перед «Родителям»); разметка — из редактора панели */}
            {introText.hero.map((t, i) => <p key={i}>{withLead(t, true)}</p>)}
          </div>
          <div className="sand">
            <img className="kid-label" src={kidLabel} alt="" loading="lazy" decoding="async" />
            <span>МАТЕРИАЛЫ СЕЗОНА ДЛЯ РОДИТЕЛЕЙ,<br />СПЕЦИАЛИСТОВ И ПОДРУЧНЫЙ</span>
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
          <p className="promo-text">{introText.promo.map((t, i) => <span key={i}>{withLead(t, true)} </span>)}</p>
        </div>
      </section>

      {/* порядок, названия и видимость разделов приходят с сервера; каждый раздел рисуется по-своему.
          Внутри разделов — окна-разделы: папки, которые открывают свои окна. Список окон
          раздела приходит с сервера (окна можно переносить между разделами в панели). */}
      {sitePages.map((p) => {
        const wins = Object.entries(sections).filter(([, s]) => s.page === p.key)
        const pageColor = p.color || PAGE_COLORS[p.key]
        const imgOf = (key) => FOLDER_IMG[key] || FOLDER_BY_COLOR[pageColor] || folderGreen
        const folder = ([key, s]) => (
          <Folder key={key} img={imgOf(key)} cls={FOLDER_CLS[key] || ''}
            label={key === 'video' ? undefined : s.title}
            aria={key === 'video' ? (s.title || 'Смотреть видео') : undefined}
            onClick={go(key)} />
        )
        if (p.key === 'parents') return (
          <section id="parents" key={p.key}>
            <h2>{p.title}</h2>
            {wins.length > 0 && <div className="fgrid">{wins.map(folder)}</div>}
          </section>
        )
        if (p.key === 'specialists') return (
          <section id="specialists" key={p.key}>
            <h2>{p.title}</h2>
            {wins.length > 0 && <div className="fgrid toy-row">{wins.map(folder)}</div>}
          </section>
        )
        if (p.key === 'handy') {
          // у «Подручного» особая вёрстка: слева картинка с подписью, справа — две папки.
          // Если окон в разделе больше двух, остальные встают обычной сеткой ниже
          const row = wins.slice(0, 2)
          const below = wins.slice(2)
          return (
            <section id="handy" key={p.key}>
              <div className="handy-row">
                <div className="handy-left">
                  <picture>
                    <source media="(max-width: 760px)" srcSet={podruchnyMobile} />
                    <img className="handy-title" src={podruchny} width="800" height="432" decoding="async" alt="Подручный — полезные материалы" />
                  </picture>
                  <div className="handy-note"><span className="hn">Короткие подсказки, памятки и видео на каждый день — можно смотреть, читать, слушать и обсуждать</span></div>
                </div>
                {row.map(folder)}
              </div>
              {below.length > 0 && <div className="fgrid handy-extra">{below.map(folder)}</div>}
            </section>
          )
        }
        if (p.key === 'glossary') return (
          <section id="glossary" key={p.key}>
            <h2>
              {p.title}{' '}
              <img className="cursor" src={cursor} alt="" />
            </h2>
            <div className="letters">
              {LETTERS.map((l) => (
                <button key={l} type="button" aria-haspopup="dialog" onClick={() => setOpen({ letter: l })}>{l}</button>
              ))}
            </div>
            {wins.length > 0 && <div className="fgrid">{wins.map(folder)}</div>}
          </section>
        )
        if (p.key === 'tariffs') return (
          <section id="tariffs" key={p.key}>
            <h2>{p.title}</h2>
            {/* текст раздела, фото и карточки тарифов правятся в панели; разметка — из редактора панели.
                Строки, начинающиеся с «- », становятся пунктами списка */}
            <div className="tariffs-intro">
              <div className="ti-text">
                {(() => {
                  const nodes = []
                  let list = []
                  const flush = (k) => {
                    if (!list.length) return
                    nodes.push(<ul key={`ul${k}`}>{list.map((t, i) => <li key={i}>{withLead(t)}</li>)}</ul>)
                    list = []
                  }
                  tariffIntro.text.forEach((line, i) => {
                    if (/^- /.test(line)) { list.push(line.slice(2)); return }
                    flush(i)
                    nodes.push(<p key={`p${i}`}>{withLead(line)}</p>)
                  })
                  flush(999)
                  return nodes
                })()}
              </div>
              <img className="ti-photo" src={tariffIntro.photo || kidsPhoto} width="800" height="603" loading="lazy" decoding="async" alt="Дети выполняют упражнения в комнате" />
            </div>
            <div className="tgrid" id="tariffs-card" ref={trackRef} onScroll={onTrackScroll}>
              {/* тарифы приходят с сервера: ключи могут быть любыми — зашитым соответствует свой
                  рисунок папки, добавленным в панели — папка цвета карточки */}
              {Object.entries(tariffCards).map(([key, t]) => {
                const look = TARIFF_LOOK[key] || { img: FOLDER_BY_COLOR[t.color] || folderGreen }
                return <Tariff key={key} cls={look.cls || ''} img={look.img} icon={look.icon} name={t.title} color={t.color} price={t.price} badge={t.badge} intro={t.intro} items={t.items} onEnroll={() => setOpen({ tariff: key })} />
              })}
            </div>
            <div className="tdots" role="group" aria-label="Выбор тарифа">
              {pages.map((card, k) => (
                <button key={card} type="button"
                  aria-label={pages.length === Object.keys(tariffCards).length ? `Тариф «${Object.values(tariffCards)[card].title}»` : `Тарифы, страница ${k + 1} из ${pages.length}`}
                  aria-current={slide === k ? 'true' : undefined} onClick={() => goSlide(k)} />
              ))}
            </div>
            {wins.length > 0 && <div className="fgrid">{wins.map(folder)}</div>}
          </section>
        )
        // свой раздел, добавленный в панели: заголовок и папки его окон
        return (
          <section id={p.key} key={p.key}>
            <h2>{p.title}</h2>
            {wins.length > 0 && <div className="fgrid">{wins.map(folder)}</div>}
          </section>
        )
      })}

      <button type="button" className={`totop${showTop ? ' show' : ''}`} aria-label="Наверх" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
        <span className="totop-label" aria-hidden="true">Наверх</span>
        <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>

      <Footer nav={NAV} />

      {open && (open.tariff
        ? <EnrollDialog tariff={open.tariff} tariffs={tariffCards} onClose={() => setOpen(null)} />
        : <Dialog data={open} sections={sections} terms={terms} onClose={() => setOpen(null)} />)}
    </div>
  )
}
