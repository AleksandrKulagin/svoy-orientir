// Контент сайта: окна разделов внутри разделов страницы, термины глоссария, тарифы,
// вступление (блок перед «Родителям») и политика обработки персональных данных.
// Всё хранится в data/content.json одним файлом: данных немного, а переписывание
// целиком атомарно (tmp + rename) — файл не может оказаться наполовину записанным.
// При первом запуске файл создаётся из значений по умолчанию — ровно тех, что зашиты
// в сайт (src/content.js), поэтому без правки из панели ничего не меняется.
// Статичная версия сайта без сервера (например, GitHub Pages) пользуется зашитыми
// значениями: fetch /api/content не удаётся — сайт не ломается.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

// Палитра: тёмные цвета сайта, на которых белый текст читается. Ключи хранятся
// в файле; hex видит сайт. Значками палитры красят окна, разделы и тарифы.
export const PALETTE = [
  { key: 'green',   label: 'Зелёный',    hex: '#2d4b46' },
  { key: 'cactus',  label: 'Кактусовый', hex: '#47743a' },
  { key: 'red',     label: 'Бордовый',   hex: '#6a1420' },
  { key: 'tiger',   label: 'Тигровый',   hex: '#1c6b62' },
  { key: 'mint',    label: 'Мятный',     hex: '#19786f' },
  { key: 'emerald', label: 'Изумрудный', hex: '#1c7a6a' },
]

const HEX_OF = Object.fromEntries(PALETTE.map((p) => [p.key, p.hex]))
const COLOR_KEYS = Object.keys(HEX_OF)
const colorOf = (key) => (COLOR_KEYS.includes(key) ? key : 'green')

// Алфавит глоссария — тот же, что на сайте (src/App.jsx): без Ё, Й, Ъ, Ы, Ь.
export const LETTERS = 'АБВГДЕЖЗИКЛМНОПРСТУФХЦЧШЩЭЮЯ'

// Разделы страницы — крупные блоки сайта с пунктом в меню. Пять зашитых:
// «Родителям», «Специалистам», «Подручный», «Глоссарий», «Тарифы». Свои разделы
// добавляются кнопкой «Добавить раздел» в панели. Порядок массива = порядок на
// сайте; разделы можно менять местами (в панели — перетаскиванием), скрывать,
// переименовывать и удалять (удалённые ждут восстановления внизу вкладки).
const DEFAULT_TITLES = {
  parents: 'Родителям',
  specialists: 'Специалистам',
  handy: 'Подручный',
  glossary: 'Глоссарий',
  tariffs: 'Тарифы',
}
const PAGE_KEYS = Object.keys(DEFAULT_TITLES)
const isBuiltinPage = (key) => Object.prototype.hasOwnProperty.call(DEFAULT_TITLES, key)

// Фирменный цвет каждого зашитого раздела (значок в панели, пункт меню на сайте)
const PAGE_COLOR = { parents: 'cactus', specialists: 'green', handy: 'red', glossary: 'emerald', tariffs: 'tiger' }

// Каким окнам какой раздел принадлежит по умолчанию: «Ошибки родителя» и «Мифы» —
// в «Родителям», «Тест» и «Кейсы» — в «Специалистам», «Микрошаги» и «Видео» — в «Подручный».
// Окна можно переносить между разделами в панели; свои окна добавляются в раздел,
// у которого нажали «+ Добавить».
const WINDOW_PAGE = { errors: 'parents', myths: 'parents', diag: 'specialists', cases: 'specialists', micro: 'handy', video: 'handy' }

const SOON = 'Материалы раздела готовятся — скоро они появятся здесь.'

// Окна по умолчанию — зеркальная копия src/content.js. Их можно править из панели,
// но нельзя удалять: на странице к ним привязаны папки (а «video» — окно с плеером).
const DEFAULTS = {
  errors: { title: 'Ошибки родителя в начале обучения', color: 'cactus', text: [SOON], page: 'parents' },
  myths: { title: 'Мифы про неговорящих', color: 'cactus', text: [SOON], page: 'parents' },
  diag: { title: 'Входной диагностический тест', color: 'green', text: [SOON], page: 'specialists' },
  cases: { title: 'Клинические кейсы', color: 'green', text: [SOON], page: 'specialists' },
  micro: { title: 'Микрошаги к самостоятельности', color: 'red', text: [SOON], page: 'handy' },
  video: { title: 'Видео', color: 'red', text: ['Видеоматериалы скоро появятся здесь.'], page: 'handy' },
}

// Термины глоссария по буквам: { БУКВА: [{ term, text }] } — как в src/content.js.
const DEFAULT_TERMS = {
  Т: [{ term: 'ТМНР', text: 'Тяжёлые и множественные нарушения развития.' }],
}

// Тарифы: карточки на сайте и цены, по которым сервер принимает заявки.
// Ключи трёх зашитых (intro, full, supervision) фиксированы — у них свой рисунок папки.
// Панель умеет добавлять новые тарифы (ключ создаётся из названия), удалять и скрывать
// их (hidden) — на сайте показываются только видимые.
const DEFAULT_TARIFFS = {
  intro: {
    title: 'Первый ориентир', price: 0, color: 'mint', badge: '',
    intro: 'Для первого знакомства с форматом трека',
    items: ['Вводный модуль и базовые памятки платформы', 'Одна открытая онлайн-встреча с куратором и родителями', 'Общий чат сезона', 'Переход на тариф «Полный ориентир» в любой момент'],
  },
  full: {
    title: 'Полный ориентир', price: 799, color: 'green', badge: 'Методический инструментарий в 🎁',
    intro: 'Для тех, кому важна поддержка на протяжении всего сезона',
    items: ['Короткие видеоуроки, записи которых остаются у Вас', 'Шаблоны заявлений, памятки, чек-листы и пошаговые инструкции', 'Онлайн-встречи в малых группах: вопросы и разбор с куратором', 'Индивидуальный разбор Вашего вопроса с экспертом и практическими рекомендациями'],
  },
  supervision: {
    title: 'Супервизионный ориентир специалисту', price: 1299, color: 'red', badge: '',
    intro: 'Формат для специалистов',
    items: ['Супервизии по схожим темам по запросу (индивидуально-подгрупповая, 40 минут)'],
  },
}
const TARIFF_BUILTIN = Object.keys(DEFAULT_TARIFFS)
const TARIFF_KEY_RE = /^[a-z][a-z0-9-]{1,39}$/

// Текст в разделе «Тарифы» до карточек — единый блок: обычные строки — абзацы,
// строки, начинающиеся с «- », — пункты списка. photo — картинка рядом с текстом:
// null — та, что зашита в сайт; '/api/media/tariffs-photo.webp' — загруженная из панели.
const DEFAULT_TARIFF_INTRO = {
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

// Блок перед разделом «Родителям»: вступление под афишей и текст рядом с фотографиями.
// Часть строки между ** ** выделяется на сайте: цветом во вступлении, жирным в тарифах.
const DEFAULT_INTRO = {
  hero: [
    '**Сезонный трек «Свой ориентир»** — это пространство поддержки и заботы для родителей детей с ТМНР.',
    'Мы знаем, сколько сил, времени и душевных ресурсов требует ежедневная забота о ребёнке. Когда большая часть ответственности лежит на ваших плечах, бывает непросто найти время для себя, справиться с тревогой и почувствовать поддержку.',
    '«Свой ориентир» поможет вам не оставаться один на один с переживаниями, найти понимание, внутреннюю опору и ресурсы, чтобы двигаться дальше.',
  ],
  promo: [
    'С помощью трека Вы найдете инструменты к развитию коммуникативного потенциала с Вашим ребенком. **Довольны будут все!**',
  ],
}

// Политика обработки персональных данных: строка-подзаголовок и пронумерованные
// пункты. Абзац, начинающийся с «- », на странице становится пунктом списка.
export const DEFAULT_PRIVACY = {
  lead: 'Проект «Свой ориентир» — сезонный трек для родителей детей с ТМНР',
  sections: [
    { h: '1. Общие положения', p: ['Настоящая Политика описывает, как оператор обрабатывает персональные данные посетителей сайта «Свой ориентир» в соответствии с Федеральным законом от 27.07.2006 № 152-ФЗ «О персональных данных».'] },
    { h: '2. Какие данные мы получаем', p: ['- имя, которое вы указываете в форме записи;', '- адрес электронной почты для связи с вами;', '- комментарий к заявке, если вы его оставили;', '- выбранный тариф и согласие на обработку данных.', 'Мы не собираем данные детей и не запрашиваем больше информации, чем нужно для связи с вами.'] },
    { h: '3. Цели обработки', p: ['Данные используются только для того, чтобы связаться с вами по вашей заявке, ответить на вопросы и организовать участие в треке. IP-адреса не хранятся.'] },
    { h: '4. Правовые основания', p: ['Обработка проводится с вашего согласия, которое вы даёте, отмечая соответствующее поле в форме записи (п. 1 ч. 1 ст. 6 Закона № 152-ФЗ).'] },
    { h: '5. Хранение и защита', p: ['Заявки хранятся в защищённом виде и используются только оператором. Данные не передаются третьим лицам, за исключением случаев, предусмотренных законодательством РФ.'] },
    { h: '6. Срок хранения', p: ['Данные хранятся до достижения целей обработки или до отзыва согласия. Вы можете запросить удаление своих данных в любой момент.'] },
    { h: '7. Ваши права', p: ['Вы вправе получить информацию об обработке ваших данных, потребовать их уточнения, блокировки или удаления, а также отозвать согласие на обработку. Для этого напишите нам — обращение рассматривается в срок не более 30 дней.'] },
    { h: '8. Контакты оператора', p: ['По всем вопросам обработки персональных данных: info@svoj-orientir.ru.'] },
  ],
}

// Ключи, занятые сайтом: id разделов страницы, особое окно видео и служебные адреса.
// Новый раздел или окно не может их занять — иначе сломается адресация.
export const RESERVED = ['video', 'parents', 'specialists', 'handy', 'glossary', 'tariffs', 'extra', 'api', 'admin', 'privacy', 'media']

// Картинки панели и сайта: единственная загружаемая — фото в «Тарифах».
export const MEDIA_NAMES = ['tariffs-photo']
const MEDIA_FILE_RE = /^[a-z0-9-]{1,40}\.(png|jpe?g|webp|gif)$/
export const MEDIA_MAX_BYTES = 3 * 1024 * 1024

const TITLE_MAX = 120
const PARA_MAX = 2000 // как комментарий в заявке
const PARA_COUNT_MAX = 40
const KEY_RE = /^[a-z][a-z0-9-]{1,31}$/

const control = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
const oneLine = (s) => s.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()

// ───────── разметка текста из редактора панели ─────────
// В текстовых полях панель хранит разметку мини-редактора: <b>, <i> и <span class="…">
// с классом шрифта (ff-*) или цвета текста (tc-*). Эти же теги разрешены при сохранении:
// любой другой «похожий на тег» фрагмент вырезается целиком, остальной текст остаётся как есть —
// исполнить чужой HTML на сайте нельзя, а «<» в обычном тексте («5 < 10») не теряется.
const RICH_SPAN = /^<span class="(?:ff-main|ff-accent|tc-ink|tc-mint|tc-green|tc-cactus|tc-red|tc-tiger)">$/
const TAG_LIKE = /<\/?[a-zA-Z][^<>]{0,300}>/g
function cleanRich(s) {
  return String(s ?? '').replace(TAG_LIKE, (m) => (m === '<b>' || m === '</b>' || m === '<i>' || m === '</i>' || m === '<strong>' || m === '</strong>' || m === '<em>' || m === '</em>' || m === '<span>' || m === '</span>' || RICH_SPAN.test(m) ? m : ''))
}
const cleanRichAll = (arr) => (Array.isArray(arr) ? arr.map(cleanRich) : arr)

// Текст разбивается на абзацы: каждая строка — абзац (в панели так и печатается).
const toParagraphs = (value, { max = PARA_MAX, count = PARA_COUNT_MAX, allowEmpty = false } = {}) => {
  if (typeof value !== 'string') return null
  const paras = value.normalize('NFC').replace(/\r\n?/g, '\n').replace(control, '')
    .split('\n').map((p) => p.trim()).filter(Boolean)
  if (!paras.length && !allowEmpty) return null
  if (paras.length > count) return null
  if (paras.some((p) => p.length > max)) return null
  return paras
}

// Список коротких строк (пункты «что входит в трек», пункты тарифа)
const toLines = (value, { max = 500, count = 20, allowEmpty = false } = {}) => {
  if (typeof value !== 'string') return null
  const lines = value.normalize('NFC').replace(/\r\n?/g, '\n').replace(control, '')
    .split('\n').map((p) => oneLine(p)).filter(Boolean)
  if (!lines.length && !allowEmpty) return null
  if (lines.length > count) return null
  if (lines.some((p) => p.length > max)) return null
  return lines
}

// Ключ из русского названия: «Клинические кейсы» → «klinicheskie-keysy».
// Если в названии нет букв (например, только цифры) — нейтральный «razdel».
const RU = { а:'a', б:'b', в:'v', г:'g', д:'d', е:'e', ё:'e', ж:'zh', з:'z', и:'i', й:'y', к:'k', л:'l', м:'m', н:'n', о:'o', п:'p', р:'r', с:'s', т:'t', у:'u', ф:'f', х:'h', ц:'c', ч:'ch', ш:'sh', щ:'sch', ъ:'', ы:'y', ь:'', э:'e', ю:'yu', я:'ya' }
function slugFrom(title) {
  const s = oneLine(title).toLowerCase().split('').map((ch) => RU[ch] ?? ch).join('')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/g, '')
  return /^[a-z]/.test(s) ? s : 'razdel'
}

export function createContentStore(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, 'content.json')
  const mediaDir = path.join(dir, 'media')

  // sections: ключ → { title, color, text, page }. Порядок ключей = порядок окон в разделе.
  // pages: порядок и настройки разделов страницы; deletedPages: удалённые — ждут восстановления.
  // terms: термины глоссария по буквам; tariffs и tariffIntro: раздел «Тарифы»;
  // intro: блок перед «Родителям»; privacy: политика обработки персональных данных.
  let sections = structuredClone(DEFAULTS)
  let pages = PAGE_KEYS.map((key) => ({ key, title: DEFAULT_TITLES[key], hidden: false, color: PAGE_COLOR[key], custom: false }))
  let deletedPages = {} // key → { title, color, custom }
  let terms = structuredClone(DEFAULT_TERMS)
  let tariffs = structuredClone(DEFAULT_TARIFFS)
  let tariffIntro = structuredClone(DEFAULT_TARIFF_INTRO)
  let intro = structuredClone(DEFAULT_INTRO)
  let privacy = structuredClone(DEFAULT_PRIVACY)

  if (fs.existsSync(file)) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))

      // ── разделы страницы ──
      const loadPage = (p, seen, active) => {
        if (!p || typeof p !== 'object' || Array.isArray(p) || seen.has(p.key) || typeof p.key !== 'string' || !KEY_RE.test(p.key)) return
        const title = typeof p.title === 'string' ? oneLine(p.title) : ''
        seen.add(p.key)
        active.push({
          key: p.key,
          title: title ? title.slice(0, TITLE_MAX) : (DEFAULT_TITLES[p.key] || 'Раздел'),
          hidden: p.hidden === true,
          color: COLOR_KEYS.includes(p.color) ? p.color : (PAGE_COLOR[p.key] || 'mint'),
          custom: !isBuiltinPage(p.key), // «extra» из старых файлов тоже становится обычным разделом
        })
      }
      if (Array.isArray(data.pages)) {
        const seen = new Set()
        const active = []
        for (const p of data.pages) loadPage(p, seen, active)
        if (seen.size) {
          pages = active
          // раздела нет в списке — он удалён из панели; название и цвет храним рядом,
          // чтобы восстановление не потеряло переименование
          const saved = data.deletedPages && typeof data.deletedPages === 'object' && !Array.isArray(data.deletedPages) ? data.deletedPages : {}
          const next = {}
          for (const [key, value] of Object.entries(saved)) {
            if (typeof key !== 'string' || !KEY_RE.test(key) || !value || typeof value !== 'object') continue
            const title = typeof value.title === 'string' ? oneLine(value.title) : ''
            next[key] = { title: title ? title.slice(0, TITLE_MAX) : 'Раздел', color: COLOR_KEYS.includes(value.color) ? value.color : (PAGE_COLOR[key] || 'mint'), custom: !isBuiltinPage(key) }
          }
          for (const key of PAGE_KEYS) if (!seen.has(key)) next[key] = next[key] || { title: DEFAULT_TITLES[key], color: PAGE_COLOR[key], custom: false }
          deletedPages = next
        }
      }

      // ── окна разделов ──
      const raw = data.sections && typeof data.sections === 'object' && !Array.isArray(data.sections) ? data.sections : {}
      const knownPages = new Set([...pages.map((p) => p.key), ...Object.keys(deletedPages)])
      const loaded = {}
      for (const [key, value] of Object.entries(raw)) {
        if (!KEY_RE.test(key) || !value || typeof value !== 'object') continue
        const title = typeof value.title === 'string' ? value.title : ''
        const text = Array.isArray(value.text) ? value.text.filter((x) => typeof x === 'string' && x) : []
        if (!title || !text.length) continue
        let page = typeof value.page === 'string' && knownPages.has(value.page) ? value.page : WINDOW_PAGE[key]
        if (!knownPages.has(page)) page = pages[0]?.key // повреждённый файл: окно не должно потеряться
        loaded[key] = { title, color: colorOf(value.color), text, page }
      }
      // зашитые окна всегда существуют: файл могли повредить или отредактировать вручную
      sections = Object.fromEntries([
        ...Object.keys(DEFAULTS).map((k) => [k, loaded[k] ? { ...loaded[k] } : structuredClone(DEFAULTS[k])]),
        ...Object.entries(loaded).filter(([k]) => !DEFAULTS[k]),
      ])
      // окно из повреждённого файла без раздела уходит в первый раздел, а не исчезает
      for (const s of Object.values(sections)) if (!s.page || !knownPages.has(s.page)) s.page = pages[0]?.key || 'parents'

      // ── термины глоссария ──
      if (data.terms && typeof data.terms === 'object' && !Array.isArray(data.terms)) {
        const next = {}
        for (const [letter, list] of Object.entries(data.terms)) {
          if (!LETTERS.includes(letter) || !Array.isArray(list)) continue
          const items = list
            .filter((t) => t && typeof t === 'object' && !Array.isArray(t))
            .map((t) => ({ term: typeof t.term === 'string' ? oneLine(t.term).slice(0, TITLE_MAX) : '', text: typeof t.text === 'string' ? oneLine(t.text).slice(0, PARA_MAX) : '' }))
            .filter((t) => t.term && t.text)
            .slice(0, 100)
          if (items.length) next[letter] = items
        }
        terms = next
      }

      // ── тарифы и текст раздела «Тарифы» ──
      if (data.tariffs && typeof data.tariffs === 'object' && !Array.isArray(data.tariffs)) {
        const loaded = {}
        for (const [key, t] of Object.entries(data.tariffs)) {
          if (!TARIFF_KEY_RE.test(key) || !t || typeof t !== 'object' || Array.isArray(t)) continue
          const base = DEFAULT_TARIFFS[key] || { title: 'Тариф', price: 0, color: 'mint', badge: '', intro: 'Для нового тарифа', items: ['Пункт тарифа'] }
          const title = typeof t.title === 'string' && oneLine(t.title) ? oneLine(t.title).slice(0, TITLE_MAX) : base.title
          const price = Number.isInteger(t.price) && t.price >= 0 && t.price <= 1_000_000 ? t.price : base.price
          const color = COLOR_KEYS.includes(t.color) ? t.color : base.color
          const badge = typeof t.badge === 'string' ? oneLine(t.badge).slice(0, TITLE_MAX) : base.badge
          const intro = typeof t.intro === 'string' && oneLine(t.intro) ? oneLine(t.intro).slice(0, 300) : base.intro
          let items = Array.isArray(t.items)
            ? t.items.filter((x) => typeof x === 'string').map((x) => oneLine(x).slice(0, 500)).filter(Boolean).slice(0, 20)
            : base.items
          if (!items.length) items = base.items
          loaded[key] = { title, price, color, badge, intro, items, hidden: t.hidden === true }
        }
        if (Object.keys(loaded).length) tariffs = loaded // отсутствие ключа в файле = тариф удалён в панели
      }
      if (data.tariffIntro && typeof data.tariffIntro === 'object' && !Array.isArray(data.tariffIntro)) {
        const t = data.tariffIntro
        const paras = (v, max) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => oneLine(x).slice(0, max)).filter(Boolean) : null)
        if (t.listTitle !== undefined || t.list !== undefined || t.outro !== undefined) {
          // старый формат (вступление + заголовок списка + список + заключение отдельными полями):
          // собираем их в единый текст — заголовок становится жирной строкой, пункты — строками с «- »
          const merged = [...(paras(t.text, 1000) || DEFAULT_TARIFF_INTRO.text)]
          const lt = typeof t.listTitle === 'string' ? oneLine(t.listTitle).slice(0, TITLE_MAX) : ''
          if (lt) merged.push(`<b>${lt}</b>`)
          for (const item of paras(t.list, 500) || []) merged.push(`- ${item}`)
          merged.push(...(paras(t.outro, 1000) || []))
          tariffIntro = { text: merged.length ? merged : structuredClone(DEFAULT_TARIFF_INTRO.text), photo: MEDIA_FILE_RE.test(String(t.photo || '')) ? `/api/media/${t.photo}` : null }
        } else {
          tariffIntro = {
            text: paras(t.text, 1000) || tariffIntro.text,
            photo: MEDIA_FILE_RE.test(String(t.photo || '')) ? `/api/media/${t.photo}` : null,
          }
        }
      }

      // ── вступление и политика ──
      const introParas = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => oneLine(x).slice(0, PARA_MAX)).filter(Boolean) : null)
      if (data.intro && typeof data.intro === 'object' && !Array.isArray(data.intro)) {
        intro = { hero: introParas(data.intro.hero) || intro.hero, promo: introParas(data.intro.promo) || intro.promo }
      }
      if (data.privacy && typeof data.privacy === 'object' && !Array.isArray(data.privacy) && Array.isArray(data.privacy.sections)) {
        const loaded2 = data.privacy.sections
          .filter((s) => s && typeof s === 'object' && !Array.isArray(s))
          .map((s) => ({ h: typeof s.h === 'string' ? oneLine(s.h).slice(0, TITLE_MAX) : '', p: Array.isArray(s.p) ? s.p.filter((x) => typeof x === 'string').map((x) => oneLine(x).slice(0, PARA_MAX)).filter(Boolean) : [] }))
          .filter((s) => s.h && s.p.length)
          .slice(0, 30)
        if (loaded2.length) privacy = { lead: typeof data.privacy.lead === 'string' ? oneLine(data.privacy.lead).slice(0, 200) : privacy.lead, sections: loaded2 }
      }
    } catch { /* повреждённый файл — работаем со значениями по умолчанию и перезапишем при первой правке */ }
  }

  const isBuiltin = (key) => Object.prototype.hasOwnProperty.call(DEFAULTS, key)
  const pageKeys = () => new Set(pages.map((p) => p.key))
  const allPageKeys = () => new Set([...pages.map((p) => p.key), ...Object.keys(deletedPages)])

  // запись в очередь строго по очереди; сбой записи доходит до вызвавшего (API ответит ошибкой),
  // но цепочку не рвёт — следующая правка всё равно попытается записаться
  let pending = Promise.resolve()
  const save = async () => {
    const tmp = `${file}.tmp`
    await fsp.writeFile(tmp, JSON.stringify({ sections, pages, deletedPages, terms, tariffs, tariffIntro, intro, privacy }, null, 2) + '\n', { mode: 0o600 })
    await fsp.rename(tmp, file)
  }
  const scheduleSave = () => {
    const run = pending.catch(() => {}).then(save)
    pending = run.catch(() => {})
    return run
  }
  // для тестов: дождаться, когда все запланированные записи дойдут до диска
  const flush = () => pending.catch(() => {}).then(() => {})

  // ───────── наружу: данные для панели и для сайта ─────────

  // окна: с пометкой «зашитое», палитрой и разделом, в котором окно живёт
  const list = () => Object.entries(sections).map(([key, s]) => ({ key, title: s.title, color: s.color, hex: HEX_OF[s.color], text: [...s.text], builtin: isBuiltin(key), page: s.page }))

  // разделы страницы: порядок, названия, скрытость, цвет значка
  const pageList = () => pages.map((p) => ({ key: p.key, title: p.title, hidden: p.hidden === true, hex: HEX_OF[p.color], custom: p.custom === true, deletable: true }))

  // удалённые разделы — панель рисует их отдельной полосой с кнопкой «Восстановить»
  const deletedList = () => Object.entries(deletedPages).map(([key, p]) => ({ key, title: p.title, hex: HEX_OF[p.color], custom: p.custom === true }))

  // наружу — для сайта: видимые разделы в порядке страницы (скрытые и удалённые не отдаются)
  const publicPages = () => pages.filter((p) => !p.hidden).map((p) => ({ key: p.key, title: p.title, color: HEX_OF[p.color] }))

  // наружу — для сайта: окна с их разделом; цвет сразу в hex
  const publicAll = () => Object.fromEntries(Object.entries(sections).map(([key, s]) => [key, { title: s.title, color: HEX_OF[s.color], text: [...s.text], page: s.page }]))

  const publicTerms = () => Object.fromEntries(Object.entries(terms).map(([l, items]) => [l, items.map((t) => ({ ...t }))]))
  const listTariffs = () => Object.entries(tariffs).map(([key, t]) => ({ key, ...t, builtin: TARIFF_BUILTIN.includes(key) }))
  const publicTariffs = () => Object.fromEntries(listTariffs().filter((t) => !t.hidden).map(({ key, hidden, builtin, ...t }) => [key, { ...t, color: HEX_OF[t.color] }]))
  const publicTariffIntro = () => ({ ...tariffIntro, text: [...tariffIntro.text] })
  const publicIntro = () => ({ hero: [...intro.hero], promo: [...intro.promo] })
  const privacyDoc = () => ({ lead: privacy.lead, sections: privacy.sections.map((s) => ({ h: s.h, p: [...s.p] })) })

  // тариф в заявке: ключом ('full') или названием ('Полный ориентир') — по текущим
  // ценам из панели, а не из заявки: страница в браузере может быть устаревшей
  const norm = (s) => String(s ?? '').normalize('NFC').trim().toLowerCase()
  function findTariff(value) {
    if (typeof value !== 'string' || !value.trim()) return null
    const v = norm(value)
    for (const [key, t] of Object.entries(tariffs)) {
      if (norm(key) === v || norm(t.title) === v) return { key, title: t.title, price: t.price }
    }
    return null
  }

  // ───────── проверка полей окон ─────────

  function validate(body, { partial = false } = {}) {
    const errors = {}
    const out = {}
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }

    if (body.title !== undefined || !partial) {
      const title = typeof body.title === 'string' ? oneLine(body.title) : ''
      if (!title) errors.title = 'Укажите название'
      else if (title.length > TITLE_MAX) errors.title = `Название слишком длинное (не больше ${TITLE_MAX} символов)`
      else out.title = title
    }
    if (body.color !== undefined || !partial) {
      if (!COLOR_KEYS.includes(body.color)) errors.color = 'Выберите цвет из палитры'
      else out.color = body.color
    }
    if (body.text !== undefined || !partial) {
      const paras = toParagraphs(body.text)
      if (!paras) errors.text = `Текст нужен не пустой: до ${PARA_COUNT_MAX} абзацев по ${PARA_MAX} символов (каждая строка — абзац)`
      else out.text = cleanRichAll(paras)
    }
    if (body.page !== undefined) {
      if (!pageKeys().has(body.page)) errors.page = 'Такого раздела на сайте нет — выберите раздел из списка'
      else out.page = body.page
    }
    return { ok: !Object.keys(errors).length, errors, value: out }
  }

  // добавление окна. key и page необязательны: без key создаётся из названия,
  // без page окно попадает в первый раздел страницы. Явно указанный ключ должен
  // быть свободен и не занят сайтом; автоматический из названия сам обходит
  // занятые суффиксом -2, -3…
  async function create(body) {
    const checked = validate(body)
    if (!checked.ok) return checked
    const rawKey = String(body.key ?? '').trim().toLowerCase()
    const explicit = /^[a-z][a-z0-9-]{1,31}$/.test(rawKey)
    if (explicit && (RESERVED.includes(rawKey) || allPageKeys().has(rawKey) || sections[rawKey])) return { ok: false, errors: { key: 'Этот ключ занят сайтом — выберите другой' } }
    const base = explicit ? rawKey : slugFrom(checked.value.title)
    let key = base
    for (let n = 2; sections[key] || RESERVED.includes(key) || allPageKeys().has(key); n++) key = `${base}-${n}`
    sections[key] = { title: checked.value.title, color: checked.value.color, text: checked.value.text, page: checked.value.page || pages[0]?.key || 'parents' }
    await scheduleSave()
    return { ok: true, section: list().find((s) => s.key === key) }
  }

  async function update(key, body) {
    if (!sections[key]) return { ok: false, notFound: true }
    const checked = validate(body, { partial: true })
    if (!checked.ok) return checked
    if (!Object.keys(checked.value).length) return { ok: false, errors: { _: 'Нечего менять: передайте title, color, text и/или page' } }
    Object.assign(sections[key], checked.value)
    await scheduleSave()
    return { ok: true, section: list().find((s) => s.key === key) }
  }

  async function remove(key) {
    if (!sections[key]) return { ok: false, notFound: true }
    if (isBuiltin(key)) return { ok: false, errors: { _: 'Зашитые окна удалять нельзя: на сайте к ним привязаны папки. Добавленные в панели — можно.' } }
    delete sections[key]
    await scheduleSave()
    return { ok: true }
  }

  // ───────── термины глоссария ─────────

  function validateTerms(list2) {
    if (!Array.isArray(list2)) return { ok: false, errors: { terms: 'Передайте список терминов' } }
    const out = []
    for (const t of list2) {
      if (!t || typeof t !== 'object' || Array.isArray(t)) return { ok: false, errors: { terms: 'Каждый термин — объект с полями term и text' } }
      const term = typeof t.term === 'string' ? oneLine(t.term) : ''
      const text = typeof t.text === 'string' ? oneLine(t.text) : ''
      if (!term || !text) return { ok: false, errors: { terms: 'У каждого термина нужны название и определение' } }
      if (term.length > TITLE_MAX) return { ok: false, errors: { terms: `Название термина — не больше ${TITLE_MAX} символов` } }
      if (text.length > PARA_MAX) return { ok: false, errors: { terms: `Определение — не больше ${PARA_MAX} символов` } }
      out.push({ term, text })
    }
    if (out.length > 100) return { ok: false, errors: { terms: 'Не больше 100 терминов на букву' } }
    return { ok: true, value: out }
  }

  async function updateTerms(letter, body) {
    if (!LETTERS.includes(letter)) return { notFound: true }
    const checked = validateTerms(body?.terms)
    if (!checked.ok) return checked
    if (checked.value.length) terms[letter] = checked.value
    else delete terms[letter]
    await scheduleSave()
    return { ok: true, terms: terms[letter] || [] }
  }

  // ───────── тарифы ─────────

  // проверка полей карточки тарифа. partial — можно передать подмножество полей;
  // requireAll — при добавлении название, описание и пункты обязательны
  function validateTariff(body, { partial = false } = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }
    const errors = {}
    const out = {}
    if (body.title !== undefined || !partial) {
      const title = typeof body.title === 'string' ? oneLine(body.title) : ''
      if (!title) errors.title = 'Укажите название тарифа'
      else if (title.length > TITLE_MAX) errors.title = `Название слишком длинное (не больше ${TITLE_MAX} символов)`
      else out.title = title
    }
    if (body.price !== undefined || !partial) {
      if (!Number.isInteger(body.price) || body.price < 0 || body.price > 1_000_000) errors.price = 'Цена — целое число от 0 до 1 000 000'
      else out.price = body.price
    }
    if (body.intro !== undefined || !partial) {
      const t = typeof body.intro === 'string' ? oneLine(body.intro) : ''
      if (!t) errors.intro = 'Укажите короткое описание тарифа'
      else if (t.length > 300) errors.intro = 'Описание — не больше 300 символов'
      else out.intro = t
    }
    if (body.items !== undefined || !partial) {
      const items = toLines(body.items)
      if (!items) errors.items = 'Пункты нужны не пустые: до 20 строк по 500 символов (каждая строка — пункт)'
      else out.items = cleanRichAll(items)
    }
    if (body.badge !== undefined) {
      if (typeof body.badge !== 'string') errors.badge = 'Плашка — это текст'
      else out.badge = oneLine(body.badge).slice(0, TITLE_MAX)
    }
    if (body.color !== undefined || !partial) {
      if (!COLOR_KEYS.includes(body.color)) errors.color = 'Выберите цвет из палитры'
      else out.color = body.color
    }
    if (body.hidden !== undefined) {
      if (typeof body.hidden !== 'boolean') errors.hidden = 'Скрытие — это true или false'
      else out.hidden = body.hidden
    }
    return { ok: !Object.keys(errors).length, errors, value: out }
  }

  async function updateTariff(key, body) {
    if (!tariffs[key]) return { notFound: true }
    const checked = validateTariff(body, { partial: true })
    if (!checked.ok) return checked
    if (!Object.keys(checked.value).length) return { ok: false, errors: { _: 'Нечего менять: передайте title, price, intro, items, badge, color и/или hidden' } }
    Object.assign(tariffs[key], checked.value)
    await scheduleSave()
    return { ok: true, tariff: { key, ...tariffs[key] } }
  }

  // добавление тарифа: ключ создаётся из названия (админ может задать и свой).
  // Ключ должен быть свободен среди тарифов; совпадение с зашитым ключом возвращает
  // карточке её особый рисунок папки — это допустимо
  async function createTariff(body) {
    const checked = validateTariff(body)
    if (!checked.ok) return checked
    const rawKey = String(body.key ?? '').trim().toLowerCase()
    const explicit = TARIFF_KEY_RE.test(rawKey)
    if (rawKey && !explicit) return { ok: false, errors: { key: 'Ключ — латиница, цифры и дефис, начинается с буквы' } }
    if (explicit && RESERVED.includes(rawKey)) return { ok: false, errors: { key: 'Этот ключ занят сайтом — выберите другой' } }
    const base = explicit ? rawKey : slugFrom(checked.value.title)
    let key = base
    for (let n = 2; tariffs[key] || RESERVED.includes(key); n++) key = `${base}-${n}`
    tariffs[key] = { ...checked.value, hidden: false }
    await scheduleSave()
    return { ok: true, tariff: { key, ...tariffs[key] } }
  }

  async function removeTariff(key) {
    if (!tariffs[key]) return { notFound: true }
    if (Object.keys(tariffs).length <= 1) return { ok: false, errors: { _: 'Должен остаться хотя бы один тариф — сначала добавьте другой' } }
    delete tariffs[key]
    await scheduleSave()
    return { ok: true }
  }

  async function updateTariffIntro(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }
    const errors = {}
    const out = {}
    if (body.text !== undefined) {
      // единый текст: абзацы и пункты списка «- …» в одном поле
      const paras = toParagraphs(body.text, { max: 1000, count: 40 })
      if (!paras) errors.text = 'Текст — до 40 строк по 1000 символов (каждая строка — абзац или пункт списка)'
      else out.text = cleanRichAll(paras)
    }
    if (body.photo !== undefined) {
      if (body.photo === null || body.photo === '') out.photo = null
      else if (typeof body.photo === 'string' && /^\/api\/media\/tariffs-photo\.(png|jpe?g|webp|gif)$/.test(body.photo) && mediaExists(body.photo)) out.photo = body.photo
      else errors.photo = 'Сначала загрузите картинку кнопкой «Заменить изображение»'
    }
    if (Object.keys(errors).length) return { ok: false, errors }
    if (!Object.keys(out).length) return { ok: false, errors: { _: 'Нечего менять: передайте text и/или photo' } }
    Object.assign(tariffIntro, out)
    await scheduleSave()
    return { ok: true, tariffIntro: publicTariffIntro() }
  }

  // ───────── вступление (блок перед «Родителям») ─────────

  async function updateIntro(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }
    const errors = {}
    const out = {}
    for (const field of ['hero', 'promo']) {
      if (body[field] === undefined) continue
      const paras = toParagraphs(body[field], { max: PARA_MAX, count: 10 })
      if (!paras) errors[field] = 'Нужен непустой текст: до 10 абзацев по 2000 символов (каждая строка — абзац)'
      else out[field] = cleanRichAll(paras)
    }
    if (Object.keys(errors).length) return { ok: false, errors }
    if (!Object.keys(out).length) return { ok: false, errors: { _: 'Нечего менять: передайте hero и/или promo' } }
    Object.assign(intro, out)
    await scheduleSave()
    return { ok: true, intro: publicIntro() }
  }

  // ───────── политика обработки персональных данных ─────────

  async function updatePrivacy(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }
    const errors = {}
    const out = {}
    if (body.lead !== undefined) {
      if (typeof body.lead !== 'string') errors.lead = 'Подзаголовок — текст'
      else out.lead = oneLine(body.lead).slice(0, 200)
    }
    if (body.sections !== undefined) {
      if (!Array.isArray(body.sections)) errors.sections = 'Передайте список пунктов политики'
      else {
        const loaded = []
        for (const s of body.sections) {
          if (!s || typeof s !== 'object' || Array.isArray(s)) { errors.sections = 'Каждый пункт — заголовок и абзацы'; break }
          const h = typeof s.h === 'string' ? oneLine(s.h) : ''
          const p = toParagraphs(Array.isArray(s.p) ? s.p.join('\n') : s.p, { max: PARA_MAX, count: 20 })
          if (!h || !p) { errors.sections = 'У каждого пункта нужны заголовок и хотя бы один абзац'; break }
          loaded.push({ h: h.slice(0, TITLE_MAX), p })
        }
        if (loaded.length > 30) errors.sections = 'Не больше 30 пунктов'
        if (!errors.sections && loaded.length) out.sections = loaded
      }
    }
    if (Object.keys(errors).length) return { ok: false, errors }
    if (!Object.keys(out).length) return { ok: false, errors: { _: 'Нечего менять: передайте lead и/или sections' } }
    Object.assign(privacy, out)
    await scheduleSave()
    return { ok: true, privacy: privacyDoc() }
  }

  // ───────── картинки панели ─────────

  const MEDIA_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }

  function mediaExists(url) {
    const name = String(url || '').replace(/^\/api\/media\//, '')
    if (!MEDIA_FILE_RE.test(name)) return false
    return fs.existsSync(path.join(mediaDir, name))
  }

  // сохраняет картинку под фиксированным именем (например «tariffs-photo»):
  // старый файл этого имени удаляется, адрес остаётся прежним
  async function saveMedia(name, dataUrl) {
    if (!MEDIA_NAMES.includes(name)) return { ok: false, errors: { name: 'Такую картинку панель не хранит' } }
    const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(String(dataUrl || ''))
    if (!m) return { ok: false, errors: { dataUrl: 'Нужна картинка PNG, JPEG, WebP или GIF' } }
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1]
    const buf = Buffer.from(m[2], 'base64')
    if (!buf.length) return { ok: false, errors: { dataUrl: 'Картинка пустая' } }
    if (buf.length > MEDIA_MAX_BYTES) return { ok: false, errors: { dataUrl: `Картинка слишком большая (не больше ${Math.round(MEDIA_MAX_BYTES / 1024 / 1024)} МБ)` } }
    fs.mkdirSync(mediaDir, { recursive: true, mode: 0o700 })
    for (const f of await fsp.readdir(mediaDir)) if (f.startsWith(`${name}.`)) await fsp.rm(path.join(mediaDir, f), { force: true })
    const fileName = `${name}.${ext}`
    await fsp.writeFile(path.join(mediaDir, fileName), buf, { mode: 0o600 })
    return { ok: true, url: `/api/media/${fileName}` }
  }

  async function removeMedia(name) {
    if (!MEDIA_NAMES.includes(name)) return { ok: false, errors: { name: 'Такой картинки нет' } }
    fs.mkdirSync(mediaDir, { recursive: true, mode: 0o700 })
    for (const f of await fsp.readdir(mediaDir)) if (f.startsWith(`${name}.`)) await fsp.rm(path.join(mediaDir, f), { force: true })
    return { ok: true }
  }

  // отдача картинки: имя проверено по маске — за пределы mediaDir выйти нельзя
  function mediaFile(name) {
    if (!MEDIA_FILE_RE.test(name)) return null
    const wanted = path.join(mediaDir, name)
    if (!wanted.startsWith(mediaDir + path.sep)) return null
    try {
      const s = fs.statSync(wanted)
      if (s.isFile()) return { file: wanted, size: s.size, type: MEDIA_TYPES[path.extname(name).slice(1)] || 'application/octet-stream', mtime: s.mtime }
    } catch { return null }
    return null
  }

  // ───────── разделы страницы ─────────

  // порядок окон-разделов на сайте = порядок ключей в объекте sections. Панель присылает
  // полный список ключей после перетаскивания окна; пересобираем объект в новом порядке.
  async function reorderSections(body) {
    const order = Array.isArray(body?.order) ? body.order : null
    const current = Object.keys(sections)
    const ok = order && order.length === current.length && new Set(order).size === order.length
      && order.every((k) => typeof k === 'string' && current.includes(k))
    if (!ok) return { ok: false, errors: { order: 'Передайте полный порядок всех окон — каждое по одному разу' } }
    sections = Object.fromEntries(order.map((k) => [k, sections[k]]))
    await scheduleSave()
    return { ok: true }
  }

  // смена порядка: панель присылает новый порядок целиком (после перетаскивания или кнопок ↑↓)
  async function reorderPages(body) {
    const order = Array.isArray(body?.order) ? body.order : null
    const current = pages.map((p) => p.key)
    const ok = order && order.length === current.length && new Set(order).size === order.length
      && order.every((k) => typeof k === 'string' && current.includes(k))
    if (!ok) return { ok: false, errors: { order: 'Передайте порядок всех разделов страницы — каждый по одному разу' } }
    pages = order.map((key) => pages.find((p) => p.key === key))
    await scheduleSave()
    return { ok: true, pages: pageList() }
  }

  // переименование, скрытие/показ и цвет (только у своих разделов)
  async function updatePage(key, body) {
    const p = pages.find((x) => x.key === key)
    if (!p) return { notFound: true }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }
    const out = {}
    const errors = {}
    if (body.title !== undefined) {
      const title = typeof body.title === 'string' ? oneLine(body.title) : ''
      if (!title) errors.title = 'Укажите название'
      else if (title.length > TITLE_MAX) errors.title = `Название слишком длинное (не больше ${TITLE_MAX} символов)`
      else out.title = title
    }
    if (body.hidden !== undefined) {
      if (typeof body.hidden !== 'boolean') errors.hidden = 'Скрытость — это true или false'
      else out.hidden = body.hidden
    }
    if (body.color !== undefined) {
      if (!p.custom) errors.color = 'Цвет зашитых разделов менять нельзя — он часть оформления сайта'
      else if (!COLOR_KEYS.includes(body.color)) errors.color = 'Выберите цвет из палитры'
      else out.color = body.color
    }
    if (!Object.keys(out).length && !Object.keys(errors).length) errors._ = 'Нечего менять: передайте title, hidden и/или color'
    if (Object.keys(errors).length) return { ok: false, errors }
    Object.assign(p, out)
    await scheduleSave()
    return { ok: true, page: pageList().find((x) => x.key === key) }
  }

  // добавление раздела: кнопка «Добавить раздел» в панели. key необязателен:
  // без него создаётся из названия. Свои разделы можно переименовывать,
  // перекрашивать, перетаскивать, скрывать и удалять, как зашитые.
  async function createPage(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }
    const title = typeof body.title === 'string' ? oneLine(body.title) : ''
    const errors = {}
    if (!title) errors.title = 'Укажите название раздела'
    else if (title.length > TITLE_MAX) errors.title = `Название слишком длинное (не больше ${TITLE_MAX} символов)`
    if (body.color !== undefined && !COLOR_KEYS.includes(body.color)) errors.color = 'Выберите цвет из палитры'
    if (Object.keys(errors).length) return { ok: false, errors }

    const rawKey = String(body.key ?? '').trim().toLowerCase()
    const explicit = /^[a-z][a-z0-9-]{1,31}$/.test(rawKey)
    if (rawKey && !explicit) return { ok: false, errors: { key: 'Ключ — латиница, цифры и дефис, начинается с буквы' } }
    if (explicit && (RESERVED.includes(rawKey) || allPageKeys().has(rawKey) || sections[rawKey])) return { ok: false, errors: { key: 'Этот ключ занят сайтом — выберите другой' } }
    const base = explicit ? rawKey : slugFrom(title)
    let key = base
    for (let n = 2; allPageKeys().has(key) || RESERVED.includes(key) || sections[key]; n++) key = `${base}-${n}`

    pages.push({ key, title, hidden: false, color: COLOR_KEYS.includes(body.color) ? body.color : 'mint', custom: true })
    await scheduleSave()
    return { ok: true, page: pageList().find((x) => x.key === key) }
  }

  // удаление раздела с сайта: окна остаются в панели, раздел можно восстановить
  async function removePage(key) {
    const i = pages.findIndex((x) => x.key === key)
    if (i < 0) return { notFound: true }
    const [p] = pages.splice(i, 1)
    deletedPages[key] = { title: p.title, color: p.color, custom: p.custom === true } // переименование и цвет переживут удаление
    await scheduleSave()
    return { ok: true }
  }

  // восстановление: зашитый раздел возвращается на своё место в стандартном порядке,
  // свой — в конец списка
  async function restorePage(key) {
    if (!deletedPages[key]) return { notFound: true }
    const saved = deletedPages[key]
    const entry = { key, title: saved.title, hidden: false, color: saved.color, custom: saved.custom === true }
    delete deletedPages[key]
    if (isBuiltinPage(key)) {
      const at = pages.findIndex((x) => PAGE_KEYS.indexOf(x.key) > PAGE_KEYS.indexOf(key))
      pages.splice(at < 0 ? pages.length : at, 0, entry)
    } else {
      pages.push(entry)
    }
    await scheduleSave()
    return { ok: true, page: pageList().find((x) => x.key === key) }
  }

  return {
    file, palette: () => PALETTE.map((p) => ({ ...p })), letters: () => LETTERS.split(''),
    list, pageList, deletedList, publicPages, publicAll, publicTerms, listTariffs, publicTariffs, publicTariffIntro, publicIntro, privacyDoc,
    findTariff, create, update, remove, updateTerms, updateTariff, createTariff, removeTariff, updateTariffIntro, updateIntro, updatePrivacy,
    saveMedia, removeMedia, mediaFile,
    reorderPages, reorderSections, updatePage, createPage, removePage, restorePage, flush,
  }
}
