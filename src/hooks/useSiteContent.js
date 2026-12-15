// Контент сайта, который правится в админ-панели: окна-разделы, разделы страницы,
// глоссарий, тарифы, текст «Тарифов», блок перед «Родителям» и политика ПДн.
// Правки приходят с сервера (GET /api/content); без сервера (статичная версия)
// fetch не удаётся и молча остаёмся на зашитых значениях из content.js/constants.js.
//
// Кроме первой загрузки сайт раз в 5 секунд проверяет метку updatedAt — она меняется
// при каждом сохранении в панели. Метка стала другой — на сайте появляется окно
// «Сайт был обновлен. Приносим извинения за доставленные неудобства» (UpdateNotice.jsx).
import { useEffect, useState } from 'react'
import { SECTIONS, PAGES, TERMS, COLORS } from '../content.js'
import { DEFAULT_TARIFF_CARDS, DEFAULT_TARIFF_INTRO, DEFAULT_INTRO_TEXT, DEFAULT_PRIVACY, PAGE_COLORS } from '../data/constants.js'

const POLL_MS = 5_000 // как часто сайт замечает правки из панели: окно появляется максимум через 5 секунд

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
  const [siteUpdated, setSiteUpdated] = useState(false) // панель обновила сайт, пока он открыт

  useEffect(() => {
    let alive = true
    const seenUpdatedAt = { at: null } // метка на момент загрузки страницы
    const applied = { at: null }       // метка последнего применённого содержимого

    const load = () =>
      fetch(`${import.meta.env.BASE_URL || '/'}api/content`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((d) => {
          if (!alive || !d) return
          // Содержимое не менялось с прошлого опроса — не перерисовываем сайт зря. Раньше каждые 5 секунд все блоки
          // получали новые объекты, и у посетителя сбрасывалось выделение текста.
          const stamp = typeof d.updatedAt === 'number' && d.updatedAt > 0 ? d.updatedAt : null
          if (stamp !== null && stamp === applied.at) return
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
          // метка обновления: первую запоминаем, другая — панель обновила сайт
          if (typeof d.updatedAt === 'number' && d.updatedAt > 0) {
            if (seenUpdatedAt.at === null) seenUpdatedAt.at = d.updatedAt
            else if (d.updatedAt !== seenUpdatedAt.at) setSiteUpdated(true)
          }
          applied.at = stamp // запоминаем только после успешного разбора: при сбое следующий опрос попробует снова
        })
        .catch(() => {})

    load()
    // опрос живёт, пока страница открыта; в скрытой вкладке проверка откладывается до возврата
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, POLL_MS)
    return () => { alive = false; clearInterval(timer) }
  }, [])

  return { sections, sitePages, terms, tariffCards, tariffIntro, introText, privacy, siteUpdated }
}
