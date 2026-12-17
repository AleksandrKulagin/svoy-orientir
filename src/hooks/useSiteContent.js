// Контент сайта, который правится в админ-панели: окна-разделы, разделы страницы,
// глоссарий, тарифы, текст «Тарифов», блок перед «Родителям» и политика ПДн.
// Правки приходят с сервера (GET /api/content); без сервера (статичная версия)
// fetch не удаётся и молча остаёмся на зашитых значениях из content.js/constants.js.
//
// Содержимое загружается один раз — при открытии страницы. Правки из панели посетитель видит только после
// перезагрузки страницы: тексты и картинки на открытой странице сами не подменяются. Чтобы он знал, что страница
// устарела, раз в 5 секунд сайт спрашивает только метку updatedAt (GET /api/content-version — несколько байт);
// метка сменилась — появляется окно «Сайт был обновлен» с кнопкой «Обновить страницу» (UpdateNotice.jsx).
import { useEffect, useState } from 'react'
import { SECTIONS, PAGES, TERMS, COLORS, VIDEOS } from '../content.js'
import { DEFAULT_TARIFF_CARDS, DEFAULT_TARIFF_INTRO, DEFAULT_INTRO_TEXT, DEFAULT_PRIVACY, PAGE_COLORS } from '../data/constants.js'

const POLL_MS = 5_000 // как часто открытая страница проверяет, не менялось ли содержимое в панели

export function useSiteContent() {
  const [sections, setSections] = useState(SECTIONS)
  // разделы страницы: порядок, названия, цвета и видимость тоже настраиваются в панели;
  // сервер отдаёт только видимые разделы — скрытые и удалённые на сайт не приходят
  const [sitePages, setSitePages] = useState(PAGES)
  const [terms, setTerms] = useState(TERMS)
  const [tariffCards, setTariffCards] = useState(DEFAULT_TARIFF_CARDS)
  const [tariffIntro, setTariffIntro] = useState(DEFAULT_TARIFF_INTRO)
  const [introText, setIntroText] = useState(DEFAULT_INTRO_TEXT)
  const [privacy, setPrivacy] = useState(DEFAULT_PRIVACY)
  const [videos, setVideos] = useState(VIDEOS) // запасной список — видео из public/videos (virtual:videos)
  const [siteUpdated, setSiteUpdated] = useState(false) // панель обновила сайт, пока страница открыта

  useEffect(() => {
    let alive = true
    let timer = null
    const base = import.meta.env.BASE_URL || '/'
    const loaded = { at: null } // метка updatedAt на момент загрузки страницы

    // Только метка, содержимое страницы НЕ трогаем: метка сменилась — показываем окно и больше не спрашиваем.
    // В скрытой вкладке проверка откладывается до возвращения.
    const check = () => {
      if (document.visibilityState !== 'visible') return
      fetch(`${base}api/content-version`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!alive || !d || typeof d.updatedAt !== 'number' || d.updatedAt === loaded.at) return
          setSiteUpdated(true)
          clearInterval(timer)
        })
        .catch(() => {})
    }

    const load = () =>
      fetch(`${base}api/content`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d) => {
          if (!alive || !d) return
          if (d?.sections && typeof d.sections === 'object') {
            // Порядок окон задаётся в панели (перетаскиванием) — берём его с сервера. Раньше «{...SECTIONS, ...d.sections}»
            // оставляла зашитые окна на старых местах. Зашитые окна, которых сервер не прислал, дописываем в конец.
            const merged = { ...d.sections }
            for (const [k, v] of Object.entries(SECTIONS)) if (!(k in merged)) merged[k] = v
            setSections(merged)
          }
          if (Array.isArray(d?.pages)) {
            // свои разделы из панели приходят с ключами вида my-section: пропускаем всё непохожее
            setSitePages(d.pages
              .filter((p) => p && /^[a-z][a-z0-9-]{1,31}$/.test(p.key) && typeof p.title === 'string' && p.title.trim())
              .map((p) => ({ key: p.key, title: p.title, color: p.color || PAGE_COLORS[p.key] })))
          }
          if (d?.terms && typeof d.terms === 'object' && !Array.isArray(d.terms)) setTerms({ ...d.terms }) // сервер — источник правды: удалённый в панели термин не должен возвращаться из зашитого списка
          if (d?.tariffs && typeof d.tariffs === 'object' && !Array.isArray(d.tariffs)) {
            // панель умеет добавлять и удалять тарифы: ключи могут быть любыми — берём все,
            // что похожи на ключ; если сервер прислал хоть один валидный тариф — заменяем список целиком.
            // Пустой список от сервера (все тарифы скрыты в панели) тоже принимаем: иначе остались бы зашитые карточки со старыми ценами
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
            if (Object.keys(next).length || Object.keys(d.tariffs).length === 0) setTariffCards(next)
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
            for (const key of ['hero', 'promo', 'sand']) if (Array.isArray(d.intro[key])) it[key] = d.intro[key].filter((x) => typeof x === 'string')
            for (const key of ['poster', 'posterWide', 'promo1', 'promo2']) if (typeof d.intro[key] === 'string' && d.intro[key]) it[key] = d.intro[key]
            setIntroText(it)
          }
          if (d?.privacy && typeof d.privacy === 'object' && !Array.isArray(d.privacy)) {
            // политика ПДн: подзаголовок и пункты (заголовок + абзацы) — правятся в панели,
            // страница /privacy рисуется из этих данных
            const pv = { lead: DEFAULT_PRIVACY.lead, sections: DEFAULT_PRIVACY.sections }
            if (typeof d.privacy.lead === 'string' && d.privacy.lead) pv.lead = d.privacy.lead
            if (Array.isArray(d.privacy.sections) && d.privacy.sections.length) {
              pv.sections = d.privacy.sections
                .filter((s) => s && typeof s === 'object' && typeof s.h === 'string')
                .map((s) => ({ h: s.h, p: Array.isArray(s.p) ? s.p.filter((x) => typeof x === 'string') : [] }))
            }
            setPrivacy(pv)
          }
          if (Array.isArray(d?.videos)) {
            // список видео правится в панели (загрузка файлов, обложки, описания, порядок).
            // Пустой список от сервера тоже принимаем: все ролики удалили — останется заглушка.
            const next = []
            for (const v of d.videos) {
              if (!v || typeof v !== 'object' || typeof v.src !== 'string' || !v.src) continue
              if (!/^(\/|https?:\/\/)/.test(v.src)) continue
              next.push({
                id: typeof v.id === 'string' ? v.id : undefined,
                title: typeof v.title === 'string' && v.title.trim() ? v.title.trim() : 'Видео',
                duration: '',
                src: v.src,
                poster: typeof v.poster === 'string' ? v.poster : '',
                desc: typeof v.desc === 'string' ? v.desc : '', // готовый текст описания (не адрес .txt)
                embed: '',
              })
            }
            setVideos(next)
          }
          // сервер отвечает — запоминаем метку и начинаем следить за правками (без сервера, на статичной версии, следить не за чем)
          loaded.at = typeof d.updatedAt === 'number' ? d.updatedAt : 0
          timer = setInterval(check, POLL_MS)
        })
        .catch(() => {})

    load()
    return () => { alive = false; clearInterval(timer) }
  }, [])

  return { sections, sitePages, terms, tariffCards, tariffIntro, introText, privacy, videos, siteUpdated }
}
