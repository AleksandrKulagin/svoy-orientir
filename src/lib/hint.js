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
//
// Модуль-одиночка: состояние живёт здесь, а компонент Folder только
// регистрируется и получает включение/выключение подсказки.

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

// Folder вызывает при монтаже: подписывает папку на подсказку
export function hintRegister(e) {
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

export function hintUnregister(e) {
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
export function hintKill() {
  hint.dead = true
  hintHide()
}
