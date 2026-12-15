import folderGreen from '../assets/folder-green.webp'
import folderCactus from '../assets/folder-cactus.webp'
import folderRed from '../assets/folder-red.webp'
import folderTiger from '../assets/folder-tiger.webp'
import folderVideo from '../assets/folder-video.webp'
import folderKid from '../assets/folder-kid.webp'
import folderToys from '../assets/folder-toys.webp'
import posterWide from '../assets/poster-wide.webp'
import poster from '../assets/poster.webp'
import promo1 from '../assets/promo-1.webp'
import promo2 from '../assets/promo-2.webp'
import kidsPhoto from '../assets/podruchny.webp'

const base = import.meta.env.BASE_URL || '/'

export const HOME = base
export const PRIVACY_URL = `${base}${base.endsWith('/') ? '' : '/'}privacy`

export const PAGE_COLORS = {
  parents: '#47743a',
  specialists: '#2d4b46',
  handy: '#6a1420',
  glossary: '#2d4b46',
  tariffs: '#1c6b62',
}

export function navFromPages(pages) {
  return (pages || []).map((page) => [page.key, page.title, page.color || PAGE_COLORS[page.key]])
}

export const DEFAULT_NAV = [
  ['parents', 'Родителям', PAGE_COLORS.parents],
  ['specialists', 'Специалистам', PAGE_COLORS.specialists],
  ['handy', 'Подручный', PAGE_COLORS.handy],
  ['glossary', 'Глоссарий', PAGE_COLORS.glossary],
  ['tariffs', 'Тарифы', PAGE_COLORS.tariffs],
]

export const FOLDER_BY_COLOR = {
  [PAGE_COLORS.parents]: folderCactus,
  [PAGE_COLORS.specialists]: folderGreen,
  [PAGE_COLORS.handy]: folderRed,
  [PAGE_COLORS.glossary]: folderGreen,
  [PAGE_COLORS.tariffs]: folderTiger,
  '#47743a': folderCactus,
  '#2d4b46': folderGreen,
  '#6a1420': folderRed,
  '#1c6b62': folderTiger,
}

export const FOLDER_IMG = {
  diag: folderGreen,
  cases: folderGreen,
  errors: folderCactus,
  myths: folderCactus,
  micro: folderRed,
  video: folderVideo,
  glossary: folderKid,
  handy: folderToys,
}

export const FOLDER_CLS = {
  video: 'folder-video',
}

export const TARIFF_LOOK = {
  intro: { img: folderGreen, cls: '' },
  full: { img: folderTiger, cls: '' },
  supervision: { img: folderRed, cls: '' },
}

export const KIDS_PHOTO = kidsPhoto

export const LETTERS = ['А', 'Б', 'В', 'Г', 'Д', 'Е', 'Ж', 'З', 'И', 'К', 'Л', 'М', 'Н', 'О', 'П', 'Р', 'С', 'Т', 'У', 'Ф', 'Х', 'Ц', 'Ч', 'Ш', 'Щ', 'Э', 'Ю', 'Я']

export const DEFAULT_TARIFF_CARDS = {
  intro: {
    title: 'Первый ориентир',
    color: '#2d4b46',
    price: 0,
    badge: '',
    intro: '',
    items: [],
  },
  full: {
    title: 'Полный ориентир',
    color: '#1c6b62',
    price: 799,
    badge: '',
    intro: '',
    items: [],
  },
  supervision: {
    title: 'Супервизионный ориентир специалисту',
    color: '#6a1420',
    price: 1299,
    badge: '',
    intro: '',
    items: [],
  },
}

export const DEFAULT_TARIFF_INTRO = {
  text: [],
  photo: KIDS_PHOTO,
}

export const DEFAULT_INTRO_TEXT = {
  hero: [],
  promo: [],
  sand: [],
  poster,
  posterWide,
  promo1,
  promo2,
}

export const DEFAULT_PRIVACY = {
  lead: '',
  sections: [],
}
