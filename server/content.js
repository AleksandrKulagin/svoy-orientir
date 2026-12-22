// Контент сайта: окна разделов внутри разделов страницы, термины глоссария, тарифы,
// вступление (блок перед «Родителям») и политика обработки персональных данных.
// Всё хранится в data/content.json одним файлом: данных немного, а переписывание
// целиком атомарно (tmp + rename) — файл не может оказаться наполовину записанным.
// При первом запуске файл создаётся из значений по умолчанию — ровно тех, что зашиты
// в сайт (src/content.js), поэтому без правки из панели ничего не меняется.
// Статичная версия сайта без сервера (например, GitHub Pages) пользуется зашитыми
// значениями: fetch /api/content не удаётся — сайт не ломается.
import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { MICRO_DIAGNOSTICS_LINES, parseDiagnostics } from '../shared/diagnostics.js'
import { listKind } from '../shared/lists.js'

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
  micro: { title: 'Микрошаги к самостоятельности', color: 'red', text: [...MICRO_DIAGNOSTICS_LINES], page: 'handy' },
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
  // единый текст раздела: обычные строки — абзацы, строки с «- » — пункты списка, пустая
  // строка — пропуск между абзацами (панель редактирует всё одним полем; «**жирный**» тоже работает)
  text: [
    'В треке «Свой ориентир» — не просто полезная информация, а поддержка: помощь в повседневных вопросах, готовые решения и уверенность в себе.',
    '',
    '**Что входит в трек:**',
    '',
    '- **Практические разборы.** Реальные ситуации: разбираем сложные вопросы и ищем решения, применимые уже сегодня.',
    '- **Поддержка и общение.** Пространство, где можно задать вопрос, поделиться переживаниями и быть понятым без осуждения.',
    '- **Полезные материалы.** Памятки, чек-листы и инструкции, к которым можно вернуться в нужный момент.',
    '',
    '**«Свой ориентир» — это выбор поддержки, которая нужна Вам сейчас.** Найдите комфортный формат и время для себя.',
  ],
  photo: null,
}

// Блок перед разделом «Родителям» — «Приветственный блок»: вступление под афишей,
// текст рядом с фотографиями, плашка «Материалы сезона» и четыре картинки.
// Часть строки между ** ** выделяется на сайте: цветом во вступлении, жирным в тарифах.
// Картинки: null — зашитая в сборку сайта; '/api/media/имя.расширение' — загруженная из панели.
const INTRO_MEDIA = ['poster', 'posterWide', 'promo1', 'promo2'] // поле ↔ имя картинки в media
const INTRO_MEDIA_NAME = { poster: 'poster', posterWide: 'poster-wide', promo1: 'promo-1', promo2: 'promo-2' }
const DEFAULT_INTRO = {
  hero: [
    '**Сезонный трек «Свой ориентир»** — это пространство поддержки и заботы для родителей детей с ТМНР.',
    '',
    'Мы знаем, сколько сил, времени и душевных ресурсов требует ежедневная забота о ребёнке. Когда большая часть ответственности лежит на ваших плечах, бывает непросто найти время для себя, справиться с тревогой и почувствовать поддержку.',
    '',
    '«Свой ориентир» поможет вам не оставаться один на один с переживаниями, найти понимание, внутреннюю опору и ресурсы, чтобы двигаться дальше.',
  ],
  promo: [
    'С помощью трека Вы найдете инструменты к развитию коммуникативного потенциала с Вашим ребенком. **Довольны будут все!**',
  ],
  sand: ['МАТЕРИАЛЫ СЕЗОНА ДЛЯ РОДИТЕЛЕЙ,', 'СПЕЦИАЛИСТОВ И ПОДРУЧНЫЙ'],
  poster: null, posterWide: null, promo1: null, promo2: null,
}

// Политика обработки персональных данных: строка-подзаголовок и пронумерованные
// пункты. Абзац, начинающийся с «- », на странице становится пунктом списка.
export const DEFAULT_PRIVACY = {
  lead: 'Проект «Свой ориентир» — сезонный трек для родителей детей с ТМНР',
  sections: [
    { h: '1. Общие положения', p: ['Настоящая Политика описывает, как оператор обрабатывает персональные данные посетителей сайта «Свой ориентир» в соответствии с Федеральным законом от 27.07.2006 № 152-ФЗ «О персональных данных».'] },
    { h: '2. Какие данные мы получаем', p: ['- имя, которое вы указываете в форме записи;', '- адрес электронной почты для связи с вами;', '- комментарий к заявке, если вы его оставили;', '- выбранный тариф.', '', 'Мы не собираем данные детей и не запрашиваем больше информации, чем нужно для связи с вами.'] },
    { h: '3. Цели обработки', p: ['Данные используются только для того, чтобы связаться с вами по вашей заявке, ответить на вопросы и организовать участие в треке. IP-адреса не хранятся.'] },
    { h: '4. Правовые основания', p: ['Обработка проводится с вашего согласия, которое вы даёте, отправляя форму записи (п. 1 ч. 1 ст. 6 Закона № 152-ФЗ).'] },
    { h: '5. Хранение и защита', p: ['Заявки хранятся в защищённом виде и используются только оператором. Данные не передаются третьим лицам, за исключением случаев, предусмотренных законодательством РФ.'] },
    { h: '6. Срок хранения', p: ['Данные хранятся до достижения целей обработки или до отзыва согласия. Вы можете запросить удаление своих данных в любой момент.'] },
    { h: '7. Ваши права', p: ['Вы вправе получить информацию об обработке ваших данных, потребовать их уточнения, блокировки или удаления, а также отозвать согласие на обработку. Для этого напишите нам — обращение рассматривается в срок не более 30 дней.'] },
    { h: '8. Контакты оператора', p: ['По всем вопросам обработки персональных данных: info@svoj-orientir.ru.'] },
  ],
}

// Ключи, занятые сайтом: id разделов страницы, особое окно видео и служебные адреса.
// Новый раздел или окно не может их занять — иначе сломается адресация.
export const RESERVED = ['video', 'parents', 'specialists', 'handy', 'glossary', 'tariffs', 'extra', 'api', 'admin', 'privacy', 'media']

// Картинки панели и сайта: загружаемые из панели. tariffs-photo — фото в «Тарифах»;
// poster, poster-wide, promo-1, promo-2 — афиша (широкая и для телефонов) и два фото
// рядом с текстом в приветственном блоке.
export const MEDIA_NAMES = ['tariffs-photo', 'poster', 'poster-wide', 'promo-1', 'promo-2']
const MEDIA_FILE_RE = /^[a-z0-9-]{1,40}\.(png|jpe?g|webp|gif)$/
export const MEDIA_MAX_BYTES = 3 * 1024 * 1024
// обложки видео лежат в data/media под именем video-<id>.<расширение>
const VIDEO_POSTER_NAME_RE = /^video-[a-z0-9][a-z0-9-]{0,30}$/

// Видео сайта: список хранится в content.json, файлы из панели — в data/videos,
// обложки — в data/media. Старые видео из public/videos при первом запуске
// подхватываются в список (их можно редактировать и удалять из панели).
export const VIDEO_MAX_BYTES = 500 * 1024 * 1024
export const VIDEO_DESC_MAX = 5000
const VIDEO_TYPES = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/x-m4v', ogv: 'video/ogg' }
const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv)$/i
const VIDEO_FILE_RE = /^[a-z0-9][a-z0-9-]{0,30}\.(mp4|webm|mov|m4v|ogv)$/
const VIDEO_ID_RE = /^[a-z0-9][a-z0-9-]{0,30}$/
const STATIC_POSTER_RE = /\.(jpe?g|png|webp|avif|gif)$/i
const VIDEO_MIME_EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-m4v': 'm4v', 'video/m4v': 'm4v', 'video/ogg': 'ogv', 'video/ogv': 'ogv' }
const RU_VIDEO_COLLATOR = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' })
const nfcKey = (s) => String(s).normalize('NFC').toLowerCase()
const videoIdForFile = (file) => `v-${crypto.createHash('sha1').update(String(file)).digest('hex').slice(0, 10)}`

const TITLE_MAX = 120
const PARA_MAX = 2000 // как комментарий в заявке
const PARA_COUNT_MAX = 40
const KEY_RE = /^[a-z][a-z0-9-]{1,31}$/

const control = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
const oneLine = (s) => s.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()

// ───────── разметка текста из редактора панели ─────────
// В текстовых полях панель хранит разметку мини-редактора: <b>, <i>, <span class="…">
// с классом шрифта (ff-*), цвета текста (tc-*) или выравнивания абзаца (al-* — обёртка
// всей строки: левый/центр/правый/по ширине; al-left панель не сохраняет — левый край
// и так вид по умолчанию на сайте), и <br> — мягкий перенос строки внутри абзаца
// (Shift+Enter в редакторе; на сайте он остаётся тем же переносом, а не новым абзацем).
// Эти же теги разрешены при сохранении: любой другой «похожий на тег» фрагмент вырезается целиком,
// остальной текст остаётся как есть — исполнить чужой HTML на сайте нельзя, а «<» в обычном тексте
// («5 < 10») не теряется.
const RICH_SPAN = /^<span class="(?:ff-main|ff-accent|tc-ink|tc-mint|tc-green|tc-cactus|tc-red|tc-tiger|al-left|al-center|al-right|al-justify)">$/
const TAG_LIKE = /<\/?[a-zA-Z][^<>]{0,300}>/g
const RICH_BR = /^<br\s*\/?>$/
function cleanRich(s) {
  return String(s ?? '').replace(TAG_LIKE, (m) => (m === '<b>' || m === '</b>' || m === '<i>' || m === '</i>' || m === '<strong>' || m === '</strong>' || m === '<em>' || m === '</em>' || m === '<span>' || m === '</span>' || RICH_BR.test(m) || RICH_SPAN.test(m) ? m : ''))
}
const cleanRichAll = (arr) => (Array.isArray(arr) ? arr.map(cleanRich) : arr)

// Описание видео: обычный текст, переносы строк сохраняются (на сайте пробелы и так схлопываются CSS)
const cleanVideoDesc = (s) => String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(control, '').replace(/[ \t]+\n/g, '\n').trim()

// Расширение загружаемого видео: сначала по имени файла, затем по MIME-типу
const videoExtFrom = (filename, mime) => {
  const byName = /\.(mp4|webm|mov|m4v|ogv)$/i.exec(String(filename || ''))
  if (byName) return byName[1].toLowerCase()
  const type = String(mime || '').toLowerCase().split(';')[0].trim()
  return VIDEO_MIME_EXT[type] || null
}

// Видео из папки сборки (public/videos или dist/videos): файл видео + одноимённые
// обложка и .txt с описанием. Используется как исходный список, пока панель его не меняла.
export function scanStaticVideos(folder) {
  if (!folder) return []
  let files
  try { files = fs.readdirSync(folder) } catch { return [] }
  const posters = new Map(files.filter((f) => STATIC_POSTER_RE.test(f)).map((f) => [nfcKey(f.replace(STATIC_POSTER_RE, '')), f]))
  const texts = new Map(files.filter((f) => /\.txt$/i.test(f)).map((f) => [nfcKey(f.replace(/\.txt$/i, '')), f]))
  return files
    .filter((f) => !f.startsWith('.') && VIDEO_EXT_RE.test(f))
    .sort(RU_VIDEO_COLLATOR.compare)
    .map((file) => {
      const name = file.replace(VIDEO_EXT_RE, '').normalize('NFC')
      const poster = posters.get(nfcKey(name)) || null
      const textFile = texts.get(nfcKey(name)) || null
      let desc = ''
      if (textFile) {
        try { desc = cleanVideoDesc(fs.readFileSync(path.join(folder, textFile), 'utf8')).slice(0, VIDEO_DESC_MAX) } catch { desc = '' }
      }
      return {
        id: videoIdForFile(file),
        title: oneLine(name).slice(0, TITLE_MAX) || 'Видео',
        src: `/videos/${encodeURIComponent(file)}`,
        poster: poster ? `/videos/${encodeURIComponent(poster)}` : null,
        desc,
      }
    })
}

// Текст разбивается на строки: каждая строка — строка текста, как в поле редактора
// панели. Пустая строка (Enter дважды в поле) — видимый на сайте пропуск между
// абзацами: пустые строки ВНУТРИ текста сохраняются, по краям — убираются.
// Строка без текста (пустая, из одних <br> или из одних тегов разметки) — тоже пустая.
const hasText = (line) => Boolean(line.replace(/<[^<>]*>/g, '').trim())
const trimEmpty = (lines) => {
  while (lines.length && !lines[0]) lines.shift()
  while (lines.length && !lines[lines.length - 1]) lines.pop()
  return lines
}
const toParagraphs = (value, { max = PARA_MAX, count = PARA_COUNT_MAX, allowEmpty = false } = {}) => {
  if (typeof value !== 'string') return null
  const all = value.normalize('NFC').replace(/\r\n?/g, '\n').replace(control, '')
    .split('\n').map((p) => (hasText(p) ? p.trim() : ''))
  trimEmpty(all)
  const paras = all.filter(Boolean)
  if (!paras.length && !allowEmpty) return null
  if (paras.length > count) return null // пустые строки в лимит не входят: текста в них нет
  if (paras.some((p) => p.length > max)) return null
  return all
}

// Массив строк из файла (content.json): та же нормализация — пустые строки внутри
// сохраняются, строки без текста считаются пустыми, по краям пустые убираются.
const toLinesFromArray = (arr, max) => {
  if (!Array.isArray(arr)) return null
  const all = trimEmpty(arr.filter((x) => typeof x === 'string').map((x) => (hasText(x) ? oneLine(x).slice(0, max) : '')))
  return all
}

// Старые тексты (до появления пустых строк) набирались по правилу «строка = абзац»,
// и на сайте между любыми двумя строками был отступ. Чтобы после обновления вид сайта
// не изменился, вставляем пустые строки туда, где отступы были: между строками, которые
// не являются соседними пунктами одного списка (пункты одного списка и раньше шли без
// отступа). Текст, в котором пустые строки уже есть, не трогаем — это новый формат.
const AL_WRAP_RE = /^<span class="al-(?:left|center|right|justify)">([\s\S]*)<\/span>$/
const migrateRichLines = (lines) => {
  if (!Array.isArray(lines) || !lines.length || lines.some((l) => l === '')) return lines
  const kindOf = (line) => { const m = AL_WRAP_RE.exec(line); return listKind(m ? m[1] : line) } // обёртку выравнивания снимаем: сайт ищет маркер внутри неё
  const out = []
  let prevList = null
  for (const line of lines) {
    const li = kindOf(line)
    if (out.length && !(li && prevList && li.kind === prevList.kind)) out.push('')
    out.push(line)
    prevList = li
  }
  return out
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

export function createContentStore(dir, { log = (level, msg) => console[level === 'error' ? 'error' : 'warn'](msg), staticVideosDir = null } = {}) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, 'content.json')
  const mediaDir = path.join(dir, 'media')
  const videoDir = path.join(dir, 'videos')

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
  let videos = scanStaticVideos(staticVideosDir) // старые видео из сборки; панель может загрузить свои
  let updatedAt = 0 // метка последнего сохранения в панели: сайт по ней показывает окно «Сайт был обновлен»
  let fileRead = false // content.json прочитан без ошибок (не отсутствовал и не был повреждён)
  let richFmt = 1 // fmt файла: 1 — старые тексты без пустых строк, 2 — пустые строки между абзацами

  // адрес картинки из файла: принимаем и полный '/api/media/имя.webp' (так его пишет панель), и голое имя;
  // если самого файла картинки на диске уже нет — null (сайт покажет зашитую)
  const savedMediaUrl = (value) => {
    const name = String(value || '').replace(/^\/api\/media\//, '')
    return MEDIA_FILE_RE.test(name) && fs.existsSync(path.join(mediaDir, name)) ? `/api/media/${name}` : null
  }

  // статичная ссылка из папки сборки (/videos/…): только имя файла без слэшей и «..»
  const staticVideoUrl = (value, extRe) => {
    if (typeof value !== 'string' || !value.startsWith('/videos/')) return null
    const raw = value.slice('/videos/'.length)
    if (!raw || raw.includes('/') || raw.includes('\\') || raw.includes('..')) return null
    let name
    try { name = decodeURIComponent(raw) } catch { return null }
    if (name.startsWith('.') || !extRe.test(name)) return null
    if (staticVideosDir && !fs.existsSync(path.join(staticVideosDir, name))) return null
    return `/videos/${encodeURIComponent(name)}`
  }

  const savedVideoUrl = (value) => {
    const s = String(value || '')
    if (s.startsWith('/api/videos/')) {
      const name = s.slice('/api/videos/'.length)
      return VIDEO_FILE_RE.test(name) && fs.existsSync(path.join(videoDir, name)) ? `/api/videos/${name}` : null
    }
    return staticVideoUrl(s, VIDEO_EXT_RE)
  }

  const savedVideoPoster = (id, value) => {
    if (typeof value !== 'string' || !value) return null
    if (value.startsWith('/api/media/')) {
      const name = value.slice('/api/media/'.length)
      const re = new RegExp(`^video-${id}\\.(png|jpe?g|webp|gif)$`)
      return re.test(name) && fs.existsSync(path.join(mediaDir, name)) ? `/api/media/${name}` : null
    }
    return staticVideoUrl(value, STATIC_POSTER_RE)
  }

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
        const text = toLinesFromArray(value.text, PARA_MAX) || []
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
        const richParas = (v, max) => toLinesFromArray(v, max) || []
        if (t.listTitle !== undefined || t.list !== undefined || t.outro !== undefined) {
          // старый формат (вступление + заголовок списка + список + заключение отдельными полями):
          // собираем их в единый текст — заголовок становится жирной строкой, пункты — строками с «- »
          const merged = [...(paras(t.text, 1000) || DEFAULT_TARIFF_INTRO.text)]
          const lt = typeof t.listTitle === 'string' ? oneLine(t.listTitle).slice(0, TITLE_MAX) : ''
          if (lt) merged.push(`<b>${lt}</b>`)
          for (const item of paras(t.list, 500) || []) merged.push(`- ${item}`)
          merged.push(...(paras(t.outro, 1000) || []))
          tariffIntro = { text: merged.length ? merged : structuredClone(DEFAULT_TARIFF_INTRO.text), photo: savedMediaUrl(t.photo) }
        } else {
          tariffIntro = {
            text: richParas(t.text, 1000).length ? richParas(t.text, 1000) : tariffIntro.text,
            photo: savedMediaUrl(t.photo),
          }
        }
      }

      // ── вступление и политика ──
      // hero и promo — тексты редактора (пустые строки внутри сохраняются),
      // sand — короткие строки плашки (каждая строка — строка плашки, без пропусков)
      const introParas = (v) => toLinesFromArray(v, PARA_MAX)
      const introPlain = (v) => { const all = Array.isArray(v) ? v.filter((x) => typeof x === 'string').map((x) => oneLine(x).slice(0, PARA_MAX)).filter(Boolean) : null; return all }
      if (data.intro && typeof data.intro === 'object' && !Array.isArray(data.intro)) {
        intro = {
          ...intro,
          hero: introParas(data.intro.hero) || intro.hero,
          promo: introParas(data.intro.promo) || intro.promo,
          sand: introPlain(data.intro.sand) || intro.sand,
        }
        for (const field of INTRO_MEDIA) {
          const url = typeof data.intro[field] === 'string' ? data.intro[field] : null
          if (!url) continue
          const name = url.replace(/^\/api\/media\//, '')
          if (MEDIA_FILE_RE.test(name) && fs.existsSync(path.join(dir, 'media', name))) intro[field] = url
        }
      }
      if (data.privacy && typeof data.privacy === 'object' && !Array.isArray(data.privacy) && Array.isArray(data.privacy.sections)) {
        const loaded2 = data.privacy.sections
          .filter((s) => s && typeof s === 'object' && !Array.isArray(s))
          .map((s) => ({ h: typeof s.h === 'string' ? oneLine(s.h).slice(0, TITLE_MAX) : '', p: toLinesFromArray(s.p, PARA_MAX) || [] }))
          .filter((s) => s.h && s.p.length)
          .slice(0, 30)
        if (loaded2.length) privacy = { lead: typeof data.privacy.lead === 'string' ? oneLine(data.privacy.lead).slice(0, 200) : privacy.lead, sections: loaded2 }
      }
      // ── видео ──
      if (Array.isArray(data.videos)) {
        const next = []
        const seen = new Set()
        for (const v of data.videos) {
          if (!v || typeof v !== 'object' || Array.isArray(v)) continue
          const id = typeof v.id === 'string' && VIDEO_ID_RE.test(v.id) && !seen.has(v.id) ? v.id : null
          if (!id) continue
          const src = savedVideoUrl(v.src)
          if (!src) continue
          const title = typeof v.title === 'string' && oneLine(v.title) ? oneLine(v.title).slice(0, TITLE_MAX) : 'Видео'
          seen.add(id)
          next.push({
            id, title, src,
            poster: savedVideoPoster(id, v.poster),
            desc: cleanVideoDesc(v.desc).slice(0, VIDEO_DESC_MAX),
          })
        }
        videos = next
      }
      if (typeof data.updatedAt === 'number' && data.updatedAt > 0) updatedAt = data.updatedAt
      fileRead = true
      richFmt = Number(data.fmt) || 1
    } catch (err) {
      // Файл не читается (например, правили вручную и сломали запятую). Работаем со значениями по умолчанию, но первая же
      // правка в панели перезапишет файл — поэтому сначала откладываем копию рядом, чтобы тексты можно было спасти.
      const backup = `${file}.broken-${new Date().toISOString().replace(/[:.]/g, '-')}`
      try { fs.copyFileSync(file, backup); log('error', `${file} не удалось прочитать (${err.message}). Копия сохранена: ${backup}. Сайт работает на значениях по умолчанию.`) }
      catch { log('error', `${file} не удалось прочитать (${err.message}), и копию сделать не вышло. Сайт работает на значениях по умолчанию.`) }
    }
  }

  const isBuiltin = (key) => Object.prototype.hasOwnProperty.call(DEFAULTS, key)
  const pageKeys = () => new Set(pages.map((p) => p.key))
  const allPageKeys = () => new Set([...pages.map((p) => p.key), ...Object.keys(deletedPages)])

  // ───────── история изменений блоков ─────────
  // Каждое сохранение блока (окно, раздел страницы, тариф, текст «Тарифов»,
  // приветственный блок, политика, буква глоссария) пишет снимок в data/history.json:
  // ключ блока → [{ ts, action, data }]. Панель показывает историю и умеет вернуть
  // оригинал: у зашитых блоков — заводские значения, у своих — состояние при создании.
  const historyFile = path.join(dir, 'history.json')
  let history = {}
  try {
    if (fs.existsSync(historyFile)) {
      const raw = JSON.parse(fs.readFileSync(historyFile, 'utf8'))
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) history = raw
    }
  } catch { /* повреждённый файл истории — начинаем с пустой */ }
  const HISTORY_MAX = 40 // снимков на блок — история не растёт бесконечно
  let historyPending = Promise.resolve()
  const saveHistory = async () => {
    const tmp = `${historyFile}.tmp`
    await fsp.writeFile(tmp, JSON.stringify(history, null, 2) + '\n', { mode: 0o600 })
    await fsp.rename(tmp, historyFile)
  }
  const scheduleHistorySave = () => {
    const run = historyPending.catch(() => {}).then(saveHistory)
    historyPending = run.catch(() => {})
    return run
  }
  // снимок блока в историю: action — create | save | remove | restore | original
  function record(key, action, data) {
    const list = Array.isArray(history[key]) ? history[key] : []
    const last = list.length ? list[list.length - 1].ts : 0
    list.push({ ts: Math.max(Date.now(), last + 1), action, data })
    history[key] = list.length > HISTORY_MAX ? list.slice(-HISTORY_MAX) : list
    scheduleHistorySave()
  }

  // текущее состояние блока — снимок для истории (вид его данных совпадает с тем, что пишут методы сохранения)
  function snapshotBlock(blockKey) {
    const kind = blockKey.split(':')[0]
    if (kind === 'intro') return structuredClone(intro)
    if (kind === 'privacy') return structuredClone(privacy)
    if (kind === 'tariff-intro') return { text: [...tariffIntro.text], photo: tariffIntro.photo }
    if (kind === 'terms') { const l = blockKey.slice(6); return { terms: structuredClone(terms[l] || []) } }
    if (kind === 'window') { const s = sections[blockKey.slice(7)]; return s ? structuredClone(s) : null }
    if (kind === 'tariff') { const t = tariffs[blockKey.slice(7)]; return t ? structuredClone(t) : null }
    if (kind === 'page') {
      const p = pages.find((x) => x.key === blockKey.slice(5))
      return p ? { title: p.title, hidden: p.hidden === true, color: p.color } : null
    }
    return null
  }

  // первый снимок «до правки»: чтобы самую первую правку тоже можно было откатить
  function ensurePreHistory(key) {
    if ((history[key] || []).length) return
    const snap = snapshotBlock(key)
    if (snap) record(key, 'save', snap)
  }

  // запись в очередь строго по очереди; сбой записи доходит до вызвавшего (API ответит ошибкой),
  // но цепочку не рвёт — следующая правка всё равно попытается записаться
  let pending = Promise.resolve()
  const save = async () => {
    const tmp = `${file}.tmp`
    await fsp.writeFile(tmp, JSON.stringify({ sections, pages, deletedPages, terms, tariffs, tariffIntro, intro, privacy, videos, updatedAt, fmt: 2 }, null, 2) + '\n', { mode: 0o600 })
    await fsp.rename(tmp, file)
  }
  const scheduleSave = () => {
    updatedAt = Date.now() // каждая правка панели — новая метка; сайт замечает её опросом и предлагает обновить страницу
    const run = pending.catch(() => {}).then(save)
    pending = run.catch(() => {})
    return run
  }
  // для тестов: дождаться, когда все запланированные записи дойдут до диска
  const flush = () => Promise.all([pending, historyPending]).catch(() => {})

  // ───────── разовая миграция старых текстов: пустые строки между абзацами ─────────
  // Старые тексты (fmt 1) набирались по правилу «строка = абзац с отступом». Чтобы вид сайта
  // после обновления не изменился, вставляем пустые строки туда, где отступы были, и сразу
  // записываем файл в новом формате (fmt 2). Тексты с пустыми строками и без файла на диске —
  // не трогаем: в первом случае миграция не нужна, во втором достаточно памяти (файл запишется
  // первой же правкой из панели).
  if (richFmt < 2) {
    // окна с диагностическими пробами (колода карточек) не мигрируем: карточки и так без отступов,
    // а пустые строки разбор проб игнорирует — они были бы только шумом в поле редактора
    for (const s of Object.values(sections)) if (!parseDiagnostics(s.text).tasks.length) s.text = migrateRichLines(s.text)
    tariffIntro.text = migrateRichLines(tariffIntro.text)
    intro.hero = migrateRichLines(intro.hero)
    // promo не мигрируем: раньше его строки печатались одним абзацем (без отступов),
    // и в поле редактора они всегда были строками — новый вид и так совпадает с полем
    for (const s of privacy.sections) s.p = migrateRichLines(s.p)
    if (fileRead) scheduleSave().catch(() => {}) // файл перезаписывается в новом формате один раз
  }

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
  const publicIntro = () => ({ hero: [...intro.hero], promo: [...intro.promo], sand: [...intro.sand], poster: intro.poster, posterWide: intro.posterWide, promo1: intro.promo1, promo2: intro.promo2 })
  const privacyDoc = () => ({ lead: privacy.lead, sections: privacy.sections.map((s) => ({ h: s.h, p: [...s.p] })) })

  const listVideos = () => videos.map((v) => ({ id: v.id, title: v.title, src: v.src, poster: v.poster, desc: v.desc, managed: v.src.startsWith('/api/videos/') }))
  const publicVideos = () => videos.map((v) => ({ id: v.id, title: v.title, src: v.src, poster: v.poster, desc: v.desc }))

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
      if (!paras) errors.text = `Текст нужен не пустой: до ${PARA_COUNT_MAX} строк по ${PARA_MAX} символов (пустая строка — пропуск между абзацами)`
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
    record(`window:${key}`, 'create', { ...structuredClone(sections[key]) })
    return { ok: true, section: list().find((s) => s.key === key) }
  }

  async function update(key, body) {
    if (!sections[key]) return { ok: false, notFound: true }
    const checked = validate(body, { partial: true })
    if (!checked.ok) return checked
    if (!Object.keys(checked.value).length) return { ok: false, errors: { _: 'Нечего менять: передайте title, color, text и/или page' } }
    ensurePreHistory(`window:${key}`)
    Object.assign(sections[key], checked.value)
    await scheduleSave()
    record(`window:${key}`, 'save', { ...structuredClone(sections[key]) })
    return { ok: true, section: list().find((s) => s.key === key) }
  }

  async function remove(key) {
    if (!sections[key]) return { ok: false, notFound: true }
    if (isBuiltin(key)) return { ok: false, errors: { _: 'Зашитые окна удалять нельзя: на сайте к ним привязаны папки. Добавленные в панели — можно.' } }
    const snapshot = { ...structuredClone(sections[key]) }
    delete sections[key]
    await scheduleSave()
    record(`window:${key}`, 'remove', snapshot) // в истории остался снимок — окно можно вернуть из истории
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
    ensurePreHistory(`terms:${letter}`)
    if (checked.value.length) terms[letter] = checked.value
    else delete terms[letter]
    await scheduleSave()
    record(`terms:${letter}`, 'save', { terms: structuredClone(terms[letter] || []) })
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
    ensurePreHistory(`tariff:${key}`)
    Object.assign(tariffs[key], checked.value)
    await scheduleSave()
    record(`tariff:${key}`, 'save', { ...structuredClone(tariffs[key]) })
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
    record(`tariff:${key}`, 'create', { ...structuredClone(tariffs[key]) })
    return { ok: true, tariff: { key, ...tariffs[key] } }
  }

  async function removeTariff(key) {
    if (!tariffs[key]) return { notFound: true }
    if (Object.keys(tariffs).length <= 1) return { ok: false, errors: { _: 'Должен остаться хотя бы один тариф — сначала добавьте другой' } }
    const snapshot = { ...structuredClone(tariffs[key]) }
    delete tariffs[key]
    await scheduleSave()
    record(`tariff:${key}`, 'remove', snapshot) // снимок в истории: тариф можно вернуть из истории
    return { ok: true }
  }

  // purge: true — картинку убрали в панели, файл удаляется с диска (адреса картинок постоянные и угадываемые,
  // «убрана с сайта» не должно означать «осталась доступной по ссылке»). Откат из истории файлы не трогает.
  async function updateTariffIntro(body, { purge = true } = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }
    const errors = {}
    const out = {}
    if (body.text !== undefined) {
      // единый текст: абзацы и пункты списка «- …» в одном поле
      const paras = toParagraphs(body.text, { max: 1000, count: 40 })
      if (!paras) errors.text = 'Текст — до 40 строк по 1000 символов (строка с «- » — пункт списка, пустая строка — пропуск между абзацами)'
      else out.text = cleanRichAll(paras)
    }
    if (body.photo !== undefined) {
      if (body.photo === null || body.photo === '') out.photo = null
      else if (typeof body.photo === 'string' && /^\/api\/media\/tariffs-photo\.(png|jpe?g|webp|gif)$/.test(body.photo) && mediaExists(body.photo)) out.photo = body.photo
      else errors.photo = 'Сначала загрузите картинку кнопкой «Заменить изображение»'
    }
    if (Object.keys(errors).length) return { ok: false, errors }
    if (!Object.keys(out).length) return { ok: false, errors: { _: 'Нечего менять: передайте text и/или photo' } }
    ensurePreHistory('tariff-intro')
    const hadPhoto = Boolean(tariffIntro.photo)
    Object.assign(tariffIntro, out)
    await scheduleSave()
    record('tariff-intro', 'save', { text: [...tariffIntro.text], photo: tariffIntro.photo })
    if (purge && hadPhoto && out.photo === null) await removeMedia('tariffs-photo')
    return { ok: true, tariffIntro: publicTariffIntro() }
  }

  // ───────── вступление («Приветственный блок») ─────────

  async function updateIntro(body, { purge = true } = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }
    const errors = {}
    const out = {}
    for (const field of ['hero', 'promo']) {
      if (body[field] === undefined) continue
      const paras = toParagraphs(body[field], { max: PARA_MAX, count: 10 })
      if (!paras) errors[field] = 'Нужен непустой текст: до 10 строк по 2000 символов (пустая строка — пропуск между абзацами)'
      else out[field] = cleanRichAll(paras)
    }
    if (body.sand !== undefined) {
      // плашка «Материалы сезона» рядом с вступлением: 1–3 короткие строки
      const paras = toParagraphs(body.sand, { max: 120, count: 3, allowEmpty: true })
      if (paras === null) errors.sand = 'Плашка — до 3 строк по 120 символов (каждая строка — строка плашки)'
      else out.sand = cleanRichAll(paras) // на сайте плашка показывается простым текстом — разметку не храним
    }
    for (const field of INTRO_MEDIA) {
      if (body[field] === undefined) continue
      if (body[field] === null || body[field] === '') { out[field] = null; continue }
      const name = String(body[field]).replace(/^\/api\/media\//, '')
      const mediaName = INTRO_MEDIA_NAME[field]
      if (typeof body[field] === 'string' && new RegExp(`^/api/media/${mediaName}\\.(png|jpe?g|webp|gif)$`).test(String(body[field])) && mediaExists(body[field])) out[field] = body[field]
      else errors[field] = 'Сначала загрузите картинку кнопкой «Заменить изображение»'
    }
    if (Object.keys(errors).length) return { ok: false, errors }
    if (!Object.keys(out).length) return { ok: false, errors: { _: 'Нечего менять: передайте hero, promo, sand и/или картинки' } }
    ensurePreHistory('intro')
    const hadImage = Object.fromEntries(INTRO_MEDIA.map((f) => [f, Boolean(intro[f])]))
    Object.assign(intro, out)
    await scheduleSave()
    record('intro', 'save', structuredClone(intro))
    if (purge) for (const f of INTRO_MEDIA) if (hadImage[f] && out[f] === null) await removeMedia(INTRO_MEDIA_NAME[f])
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
          loaded.push({ h: h.slice(0, TITLE_MAX), p: cleanRichAll(p) }) // абзацы политики — с той же разметкой, что и остальные тексты (жирный, курсив, цвет)
        }
        if (loaded.length > 30) errors.sections = 'Не больше 30 пунктов'
        if (!errors.sections && loaded.length) out.sections = loaded
      }
    }
    if (Object.keys(errors).length) return { ok: false, errors }
    if (!Object.keys(out).length) return { ok: false, errors: { _: 'Нечего менять: передайте lead и/или sections' } }
    ensurePreHistory('privacy')
    Object.assign(privacy, out)
    await scheduleSave()
    record('privacy', 'save', structuredClone(privacy))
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
    const posterVideoId = VIDEO_POSTER_NAME_RE.test(String(name || '')) ? String(name).slice('video-'.length) : null
    const known = MEDIA_NAMES.includes(name) || (posterVideoId && videos.some((v) => v.id === posterVideoId))
    if (!known) return { ok: false, errors: { name: 'Такую картинку панель не хранит' } }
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
    if (!MEDIA_NAMES.includes(name) && !VIDEO_POSTER_NAME_RE.test(String(name || ''))) return { ok: false, errors: { name: 'Такой картинки нет' } }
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
      if (s.isFile()) return { file: wanted, size: s.size, mtimeMs: s.mtimeMs, type: MEDIA_TYPES[path.extname(name).slice(1)] || 'application/octet-stream', mtime: s.mtime }
    } catch { return null }
    return null
  }

  // ───────── видео: загрузка файлов, обложки, описания и порядок ─────────

  const videoView = (v) => ({ ...v, managed: v.src.startsWith('/api/videos/') })
  const findVideo = (id) => videos.find((v) => v.id === id)
  const newVideoId = () => {
    for (;;) {
      const id = `v-${crypto.randomBytes(5).toString('hex')}`
      if (!videos.some((v) => v.id === id)) return id
    }
  }

  // поток тела запроса (сам видеофайл, без base64) пишем во временный файл, следя за размером
  async function receiveVideo(source, ext) {
    if (!ext) return { ok: false, errors: { file: 'Нужен видеофайл: MP4, WebM, MOV, M4V или OGV' } }
    fs.mkdirSync(videoDir, { recursive: true, mode: 0o700 })
    const tmp = path.join(videoDir, `.upload-${crypto.randomBytes(6).toString('hex')}.tmp`)
    let handle = null
    let size = 0
    try {
      handle = await fsp.open(tmp, 'w', 0o600)
      for await (const chunk of source) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += buf.length
        if (size > VIDEO_MAX_BYTES) {
          await handle.close(); handle = null
          await fsp.rm(tmp, { force: true })
          return { ok: false, errors: { file: `Видео слишком большое (не больше ${Math.round(VIDEO_MAX_BYTES / 1024 / 1024)} МБ)` } }
        }
        await handle.write(buf)
      }
      await handle.close(); handle = null
      if (!size) {
        await fsp.rm(tmp, { force: true })
        return { ok: false, errors: { file: 'Файл видео пустой' } }
      }
      return { ok: true, tmp, size }
    } catch (err) {
      if (handle) await handle.close().catch(() => {})
      await fsp.rm(tmp, { force: true }).catch(() => {})
      throw err
    }
  }

  // загрузка нового видео: id и имя файла в data/videos придумывает сервер
  async function addVideo(source, { filename, mime } = {}) {
    const ext = videoExtFrom(filename, mime)
    const rec = await receiveVideo(source, ext)
    if (!rec.ok) return rec
    const id = newVideoId()
    const fileName = `${id}.${ext}`
    try {
      await fsp.rename(rec.tmp, path.join(videoDir, fileName))
    } catch (err) {
      await fsp.rm(rec.tmp, { force: true }).catch(() => {})
      throw err
    }
    const base = String(filename || '').replace(/\.[^./\\]+$/, '')
    const item = { id, title: oneLine(base).slice(0, TITLE_MAX) || 'Видео', src: `/api/videos/${fileName}`, poster: null, desc: '' }
    videos.push(item)
    await scheduleSave()
    return { ok: true, video: videoView(item), size: rec.size }
  }

  // замена файла у существующего видео: id, название, обложка и описание остаются
  async function replaceVideo(id, source, { filename, mime } = {}) {
    const item = findVideo(id)
    if (!item) return { notFound: true }
    const ext = videoExtFrom(filename, mime)
    const rec = await receiveVideo(source, ext)
    if (!rec.ok) return rec
    const fileName = `${id}.${ext}`
    try {
      for (const f of await fsp.readdir(videoDir)) {
        if (f.startsWith(`${id}.`)) await fsp.rm(path.join(videoDir, f), { force: true })
      }
      await fsp.rename(rec.tmp, path.join(videoDir, fileName))
    } catch (err) {
      await fsp.rm(rec.tmp, { force: true }).catch(() => {})
      throw err
    }
    item.src = `/api/videos/${fileName}`
    await scheduleSave()
    return { ok: true, video: videoView(item), size: rec.size }
  }

  async function updateVideo(id, body) {
    const item = findVideo(id)
    if (!item) return { notFound: true }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }
    const out = {}
    const errors = {}
    if (body.title !== undefined) {
      const title = typeof body.title === 'string' ? oneLine(body.title) : ''
      if (!title) errors.title = 'Укажите название'
      else if (title.length > TITLE_MAX) errors.title = `Название слишком длинное (не больше ${TITLE_MAX} символов)`
      else out.title = title
    }
    if (body.desc !== undefined) {
      if (typeof body.desc !== 'string') errors.desc = 'Описание — это текст'
      else {
        const desc = cleanVideoDesc(body.desc)
        if (desc.length > VIDEO_DESC_MAX) errors.desc = `Описание слишком длинное (не больше ${VIDEO_DESC_MAX} символов)`
        else out.desc = desc
      }
    }
    if (!Object.keys(out).length && !Object.keys(errors).length) errors._ = 'Нечего менять: передайте title и/или desc'
    if (Object.keys(errors).length) return { ok: false, errors }
    Object.assign(item, out)
    await scheduleSave()
    return { ok: true, video: videoView(item) }
  }

  // обложка видео хранится в data/media как video-<id>.<расширение>
  async function setVideoPoster(id, dataUrl) {
    const item = findVideo(id)
    if (!item) return { notFound: true }
    const r = await saveMedia(`video-${id}`, dataUrl)
    if (!r.ok) return r
    item.poster = r.url
    await scheduleSave()
    return { ok: true, url: r.url, video: videoView(item) }
  }

  async function removeVideoPoster(id) {
    const item = findVideo(id)
    if (!item) return { notFound: true }
    await removeMedia(`video-${id}`)
    item.poster = null
    await scheduleSave()
    return { ok: true, video: videoView(item) }
  }

  async function removeVideo(id) {
    const at = videos.findIndex((v) => v.id === id)
    if (at < 0) return { notFound: true }
    const [item] = videos.splice(at, 1)
    await removeMedia(`video-${id}`)
    if (item.src.startsWith('/api/videos/')) {
      const name = item.src.slice('/api/videos/'.length)
      if (VIDEO_FILE_RE.test(name) && !videos.some((v) => v.src === item.src)) await fsp.rm(path.join(videoDir, name), { force: true })
    }
    await scheduleSave()
    return { ok: true }
  }

  async function reorderVideos(body) {
    const order = Array.isArray(body?.order) ? body.order : null
    const current = videos.map((v) => v.id)
    const ok = order && order.length === current.length && new Set(order).size === order.length
      && order.every((id) => typeof id === 'string' && current.includes(id))
    if (!ok) return { ok: false, errors: { order: 'Передайте полный порядок всех видео — каждое по одному разу' } }
    videos = order.map((id) => findVideo(id))
    await scheduleSave()
    return { ok: true, videos: listVideos() }
  }

  // отдача видео из data/videos: имя проверено по маске — за пределы videoDir выйти нельзя
  function videoFile(name) {
    if (!VIDEO_FILE_RE.test(name)) return null
    const wanted = path.join(videoDir, name)
    if (!wanted.startsWith(videoDir + path.sep)) return null
    try {
      const s = fs.statSync(wanted)
      if (s.isFile()) return { file: wanted, size: s.size, mtimeMs: s.mtimeMs, type: VIDEO_TYPES[path.extname(name).slice(1)] || 'application/octet-stream', mtime: s.mtime }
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
    ensurePreHistory(`page:${key}`)
    Object.assign(p, out)
    await scheduleSave()
    record(`page:${key}`, 'save', { title: p.title, hidden: p.hidden === true, color: p.color })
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
    const created = pages.find((x) => x.key === key)
    record(`page:${key}`, 'create', { title: created.title, hidden: false, color: created.color })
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

  // ───────── порядок тарифов ─────────

  // смена порядка карточек тарифов: панель присылает полный список ключей
  // после перетаскивания; порядок ключей объекта = порядок карточек на сайте
  async function reorderTariffs(body) {
    const order = Array.isArray(body?.order) ? body.order : null
    const current = Object.keys(tariffs)
    const ok = order && order.length === current.length && new Set(order).size === order.length
      && order.every((k) => typeof k === 'string' && current.includes(k))
    if (!ok) return { ok: false, errors: { order: 'Передайте порядок всех тарифов — каждый по одному разу' } }
    tariffs = Object.fromEntries(order.map((k) => [k, tariffs[k]]))
    await scheduleSave()
    return { ok: true }
  }

  // ───────── история: просмотр, восстановление версии и оригинала ─────────

  const BLOCK_RE = /^(intro|privacy|tariff-intro|tariff:[a-z][a-z0-9-]{1,40}|page:[a-z][a-z0-9-]{1,40}|window:[a-z][a-z0-9-]{1,40}|terms:.{1,3})$/

  // список версий блока (новые сверху); data отдаём целиком — панель показывает краткий предпросмотр
  function historyOf(blockKey) {
    if (!BLOCK_RE.test(blockKey)) return { ok: false, errors: { key: 'Неизвестный блок' } }
    const versions = [...(history[blockKey] || [])].reverse().map((v) => ({ ts: v.ts, action: v.action, data: v.data }))
    return { ok: true, key: blockKey, versions }
  }

  // применение снимка блока: каждый тип блока — своим сохраняющим методом.
  // Возвращает строку с ошибкой или null (успех)
  async function applyBlock(blockKey, data) {
    const kind = blockKey.split(':')[0]
    try {
      if (kind === 'intro') {
        const body = {}
        for (const f of ['hero', 'promo', 'sand']) if (data[f] !== undefined) body[f] = Array.isArray(data[f]) ? data[f].join('\n') : data[f]
        for (const f of INTRO_MEDIA) {
          if (data[f] === undefined) continue
          if (data[f] === null || data[f] === '') body[f] = null // в той версии картинка была зашитая
          else if (mediaExists(data[f])) body[f] = data[f]       // файла уже нет — оставляем как сейчас, не валим откат
        }
        const r = await updateIntro(body, { purge: false })
        if (!r.ok) throw new Error(Object.values(r.errors || {})[0] || 'Не удалось применить')
        return null
      }
      if (kind === 'privacy') {
        const r = await updatePrivacy(data)
        if (!r.ok) throw new Error(Object.values(r.errors || {})[0] || 'Не удалось применить')
        return null
      }
      if (kind === 'tariff-intro') {
        // фото могло не пережить замену картинки — не валимся, применяем без него
        const body = { text: Array.isArray(data.text) ? data.text.join('\n') : data.text }
        if (data.photo === null || data.photo === '') body.photo = null // в той версии фото было зашитое
        else if (data.photo && mediaExists(data.photo)) body.photo = data.photo
        const r = await updateTariffIntro(body, { purge: false })
        if (!r.ok) throw new Error(Object.values(r.errors || {})[0] || 'Не удалось применить')
        return null
      }
      if (kind === 'terms') {
        const letter = blockKey.slice(6)
        const r = await updateTerms(letter, { terms: data?.terms || [] })
        if (!r.ok) throw new Error(Object.values(r.errors || {})[0] || 'Не удалось применить')
        return null
      }
      if (kind === 'window') {
        const key = blockKey.slice(7)
        const body = { title: data.title, color: data.color, text: (data.text || []).join('\n') }
        if (data.page && pageKeys().has(data.page)) body.page = data.page // раздел могли удалить — окно применяем без него
        if (sections[key]) {
          const r = await update(key, body)
          if (!r.ok) throw new Error(Object.values(r.errors || {})[0] || 'Не удалось применить')
        } else {
          const r = await create({ ...body, key }) // окно было удалено — возвращаем его
          if (!r.ok) throw new Error(Object.values(r.errors || {})[0] || 'Не удалось применить')
        }
        return null
      }
      if (kind === 'tariff') {
        const key = blockKey.slice(7)
        const body = { title: data.title, price: data.price, intro: data.intro, items: (data.items || []).join('\n'), badge: data.badge || '', color: data.color }
        if (tariffs[key]) {
          const r = await updateTariff(key, body)
          if (!r.ok) throw new Error(Object.values(r.errors || {})[0] || 'Не удалось применить')
        } else {
          const r = await createTariff({ ...body, key }) // тариф был удалён — возвращаем его
          if (!r.ok) throw new Error(Object.values(r.errors || {})[0] || 'Не удалось применить')
        }
        return null
      }
      if (kind === 'page') {
        const key = blockKey.slice(5)
        if (!pages.find((x) => x.key === key) && deletedPages[key]) await restorePage(key) // раздел был удалён — сначала возвращаем
        const body = {}
        if (typeof data.title === 'string' && data.title) body.title = data.title
        if (typeof data.hidden === 'boolean') body.hidden = data.hidden
        if (data.color && !isBuiltinPage(key) && COLOR_KEYS.includes(data.color)) body.color = data.color // у зашитых цвет — часть оформления сайта
        const r = await updatePage(key, body)
        if (r.notFound) throw new Error('Раздел не найден')
        if (!r.ok) throw new Error(Object.values(r.errors || {})[0] || 'Не удалось применить')
        return null
      }
      throw new Error('Неизвестный блок')
    } catch (ex) {
      return ex.message || 'Не удалось применить'
    }
  }

  // восстановление конкретной версии из истории
  async function restoreVersion(blockKey, ts) {
    if (!BLOCK_RE.test(blockKey)) return { ok: false, errors: { key: 'Неизвестный блок' } }
    const list = history[blockKey] || []
    const snap = list.find((v) => v.ts === ts)
    if (!snap) return { ok: false, errors: { ts: 'Эта версия не сохранилась — история обновилась' } }
    const err = await applyBlock(blockKey, structuredClone(snap.data))
    if (err) return { ok: false, errors: { _: err } }
    record(blockKey, 'restore', structuredClone(snap.data))
    return { ok: true }
  }

  // восстановление оригинала: у зашитых блоков — заводские значения,
  // у своих — состояние при создании (самый ранний снимок в истории)
  async function restoreOriginal(blockKey) {
    if (!BLOCK_RE.test(blockKey)) return { ok: false, errors: { key: 'Неизвестный блок' } }
    const kind = blockKey.split(':')[0]
    let data = null
    if (blockKey === 'intro') data = structuredClone(DEFAULT_INTRO)
    else if (blockKey === 'privacy') data = structuredClone(DEFAULT_PRIVACY)
    else if (blockKey === 'tariff-intro') data = structuredClone({ ...DEFAULT_TARIFF_INTRO, photo: null })
    else if (kind === 'terms') {
      const letter = blockKey.slice(6)
      data = { terms: structuredClone(DEFAULT_TERMS[letter] || []) }
    } else if (kind === 'window') {
      const key = blockKey.slice(7)
      data = DEFAULTS[key] ? structuredClone(DEFAULTS[key]) : null
    } else if (kind === 'tariff') {
      const key = blockKey.slice(7)
      data = DEFAULT_TARIFFS[key] ? structuredClone({ ...DEFAULT_TARIFFS[key], hidden: false }) : null
    } else if (kind === 'page') {
      const key = blockKey.slice(5)
      data = isBuiltinPage(key) ? { title: DEFAULT_TITLES[key], hidden: false, color: PAGE_COLOR[key] } : null
    }
    if (!data) {
      // свой блок: оригинал = состояние при создании
      const first = (history[blockKey] || []).find((v) => v.action === 'create') || (history[blockKey] || [])[0]
      if (!first) return { ok: false, errors: { _: 'История пуста: у этого блока не сохранилось исходного состояния' } }
      data = structuredClone(first.data)
    }
    const err = await applyBlock(blockKey, data)
    if (err) return { ok: false, errors: { _: err } }
    record(blockKey, 'original', data)
    return { ok: true }
  }

  return {
    file, palette: () => PALETTE.map((p) => ({ ...p })), letters: () => LETTERS.split(''),
    list, pageList, deletedList, publicPages, publicAll, publicTerms, listTariffs, publicTariffs, publicTariffIntro, publicIntro, privacyDoc,
    listVideos, publicVideos,
    findTariff, create, update, remove, updateTerms, updateTariff, createTariff, removeTariff, updateTariffIntro, updateIntro, updatePrivacy,
    saveMedia, removeMedia, mediaFile,
    addVideo, replaceVideo, updateVideo, removeVideo, setVideoPoster, removeVideoPoster, reorderVideos, videoFile,
    reorderPages, reorderSections, updatePage, createPage, removePage, restorePage, flush,
    reorderTariffs, historyOf, restoreVersion, restoreOriginal,
    updatedAt: () => updatedAt,
  }
}
