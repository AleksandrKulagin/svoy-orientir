// Цвета папок (окно берёт цвет той папки, которую открыли)
import { MICRO_DIAGNOSTICS_LINES } from '../shared/diagnostics.js'

export const COLORS = { green: '#2d4b46', cactus: '#47743a', red: '#6a1420', tiger: '#1c6b62' }
export const GLOSSARY_COLOR = COLORS.green

const SOON = 'Материалы раздела готовятся — скоро они появятся здесь.'

// Тексты окон — заполняйте здесь. page — раздел страницы, в котором лежит окно
// (переносится в панели); окно открывается папкой своего раздела
export const SECTIONS = {
  diag: { title: 'Входной диагностический тест', color: COLORS.green, text: [SOON], page: 'specialists' },
  cases: { title: 'Клинические кейсы', color: COLORS.green, text: [SOON], page: 'specialists' },
  errors: { title: 'Ошибки родителя в начале обучения', color: COLORS.cactus, text: [SOON], page: 'parents' },
  myths: { title: 'Мифы про неговорящих', color: COLORS.cactus, text: [SOON], page: 'parents' },
  micro: { title: 'Микрошаги к самостоятельности', color: COLORS.red, text: [...MICRO_DIAGNOSTICS_LINES], page: 'handy' },
  video: { title: 'Видео', color: COLORS.red, text: ['Видеоматериалы скоро появятся здесь.'], page: 'handy' },
}

// Термины по буквам: { Т: [{ term: 'ТМНР', text: '…' }] }
export const TERMS = {
  Т: [{ term: 'ТМНР', text: 'Тяжёлые и множественные нарушения развития.' }],
}

// Разделы страницы: порядок блоков на сайте, названия в меню и фирменные цвета.
// Панель администратора может менять их местами, скрывать, переименовывать,
// удалять и добавлять свои — сайт подхватывает настройки с сервера (GET /api/content);
// без сервера работает этот список. Окна, добавленные в панели, живут внутри
// любого раздела — у каждого раздела внизу есть кнопка «+ Добавить».
export const PAGES = [
  { key: 'parents', title: 'Родителям', color: COLORS.cactus },
  { key: 'specialists', title: 'Специалистам', color: COLORS.green },
  { key: 'handy', title: 'Подручный', color: COLORS.red },
  { key: 'glossary', title: 'Глоссарий', color: COLORS.green },
  { key: 'tariffs', title: 'Тарифы', color: COLORS.tiger },
]

export const TARIFFS = {
  intro: { title: 'Первый ориентир', color: COLORS.green, price: 0 },
  full: { title: 'Полный ориентир', color: COLORS.tiger, price: 799 },
  supervision: { title: 'Супервизионный ориентир специалисту', color: COLORS.red, price: 1299 },
}

// Подвал страницы: логотип, навигация и контакты. Тексты и ссылки — здесь, чтобы их было легко менять.
export const FOOTER = {
  blurb: 'Сезонный трек для родителей детей с ТМНР',
  email: 'info@svoj-orientir.ru',
  emailLabel: 'Электронная почта',
  // TODO: поставьте сюда ссылку на соцсети (Telegram, VK и т.п.) — пока ведёт на верх страницы
  socialUrl: '#',
  socialLabel: 'Социальные сети',
  privacy: 'Политика обработки персональных данных',
  copyright: '© 2026 «Свой ориентир». Сезонный трек для родителей детей с ТМНР.',
}

// Видео раздела. Список собирается АВТОМАТИЧЕСКИ из папки public/videos (см. vite-plugin-videos.js):
// каждый mp4/webm/mov-файл становится видео, а картинка с тем же именем — его постером.
import videoFiles from 'virtual:videos'

// Красивые названия для файлов (ключ — имя файла без расширения). Для остальных файлов название = имя файла.
const TITLES = {

}

// Видео по ссылке (YouTube, RuTube, VK): { title: 'Название', embed: 'https://…' } — добавляются после файлов.
const EMBEDS = []

const fileUrl = (name) => encodeURI(`${import.meta.env.BASE_URL || '/'}videos/${name}`)

export const VIDEOS = [
  ...videoFiles.map((v) => ({ title: TITLES[v.name] || v.name, duration: '', src: fileUrl(v.file), poster: v.poster ? fileUrl(v.poster) : '', desc: v.desc ? fileUrl(v.desc) : '', embed: '' })),
  ...EMBEDS.map((v) => ({ duration: '', src: '', poster: '', desc: '', ...v })),
]

// Подпись цены: 0 показываем как «Бесплатно»
export const priceText = (p) => (p === 0 ? 'Бесплатно' : `${p} ₽`)
