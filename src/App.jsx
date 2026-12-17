// Корневой компонент сайта — композиция: шапка, меню, первый экран, блок с фотографиями,
// разделы страницы, «Наверх», подвал, окна-диалоги и страница политики ПДн (/privacy).
// Вся вёрстка живёт в components/, логика данных и прокрутки — в hooks/, зашитые тексты
// и картинки — в data/constants.js.
import { useEffect, useState } from 'react'
import './styles.css'
import '../shared/video-player.css'
import Header from './components/Header.jsx'
import MobileMenu from './components/MobileMenu.jsx'
import Hero from './components/Hero.jsx'
import Promo from './components/Promo.jsx'
import SectionPage from './components/sections/SectionPage.jsx'
import ToTop from './components/ToTop.jsx'
import Footer, { FOOTER_SCROLL_KEY } from './components/Footer.jsx'
import Dialog from './components/dialogs/Dialog.jsx'
import EnrollDialog from './components/dialogs/EnrollDialog.jsx'
import UpdateNotice from './components/UpdateNotice.jsx'
import PrivacyPage from './components/PrivacyPage.jsx'
import { useSiteContent } from './hooks/useSiteContent.js'
import { useScrollSpy } from './hooks/useScrollSpy.js'
import { useMobileMenu } from './hooks/useMobileMenu.js'
import { navFromPages, HOME } from './data/constants.js'

// адрес без расширения, оканчивающийся на «/privacy» (с учётом base из Vite) — страница политики
const isPrivacyPath = () => {
  const base = import.meta.env.BASE_URL || '/'
  const path = window.location.pathname
  return path === `${base}privacy` || path === `${base}privacy/`
}

export default function App() {
  const [open, setOpen] = useState(null) // какое окно открыто: { id } | { letter } | { tariff }
  const [menuOpen, setMenuOpen] = useMobileMenu()

  // контент, правящийся в админ-панели (окна, разделы, глоссарий, тарифы, тексты, политика, видео)
  const { sections, sitePages, terms, tariffCards, tariffIntro, introText, privacy, videos, siteUpdated } = useSiteContent()
  const NAV = navFromPages(sitePages)
  const { scrolled, showTop, activeId } = useScrollSpy(NAV.map(([id]) => id))

  // Перешли в подвал политики и выбрали раздел: после загрузки главной прокручиваем к нему.
  // Сам якорь index.html убирает из адреса, чтобы страница всегда открывалась сверху.
  useEffect(() => {
    if (isPrivacyPath()) return undefined
    let id = ''
    try {
      id = sessionStorage.getItem(FOOTER_SCROLL_KEY) || ''
      if (id) sessionStorage.removeItem(FOOTER_SCROLL_KEY)
    } catch { /* ignore */ }
    if (!id) return undefined
    const raf = requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView()
    })
    return () => cancelAnimationFrame(raf)
  }, [])

  // страница политики ПДн: обычный адрес сайта, данные — те же, что и у остальных разделов;
  // правки из панели видны после перезагрузки страницы; пока страница открыта, о правках сообщит окно «Сайт был обновлен»
  if (isPrivacyPath()) {
    return (
      <div className="wrap">
        <PrivacyPage privacy={privacy} />
        <Footer nav={NAV} onHomePage={false} />
        {siteUpdated && <UpdateNotice />}
      </div>
    )
  }

  // клик по логотипу — на главную: в начало страницы без перезагрузки, меню закрывается, #раздел убирается из адреса
  const goHome = (e) => {
    e.preventDefault()
    setMenuOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
    try { window.history.replaceState(null, '', window.location.pathname + window.location.search) } catch { /* ignore */ }
  }

  const openSection = (payload) => setOpen(payload)
  // окна-разделы, живущие в разделе: порядок окон на сайте = порядок ключей в sections
  const winsOf = (pageKey) => Object.entries(sections).filter(([, s]) => s.page === pageKey)

  return (
    <div className="wrap">
      <Header
        nav={NAV}
        activeId={activeId}
        hasTariffs={sitePages.some((p) => p.key === 'tariffs')}
        menuOpen={menuOpen}
        onToggleMenu={() => setMenuOpen(!menuOpen)}
        onGoHome={goHome}
        scrolled={scrolled}
      />
      <div className="hspace" aria-hidden="true" />

      <MobileMenu open={menuOpen} nav={NAV} activeId={activeId} onNavigate={() => setMenuOpen(false)} />

      <Hero intro={introText} />
      <Promo promo={introText.promo} images={introText} />

      {/* порядок, названия и видимость разделов приходят с сервера; каждый раздел рисуется по-своему.
          Внутри разделов — окна-разделы: папки, которые открывают свои окна. */}
      {sitePages.map((p) => (
        <SectionPage
          key={p.key}
          page={p}
          wins={winsOf(p.key)}
          sections={sections}
          tariffCards={tariffCards}
          tariffIntro={tariffIntro}
          openSection={openSection}
        />
      ))}

      <ToTop show={showTop} />
      <Footer nav={NAV} />

      {open && (open.tariff
        ? <EnrollDialog tariff={open.tariff} tariffs={tariffCards} onClose={() => setOpen(null)} />
        : <Dialog data={open} sections={sections} terms={terms} videos={videos} onClose={() => setOpen(null)} />)}

      {/* панель обновила сайт, пока он открыт: заблюреное окно с кнопкой «Обновить страницу» */}
      {siteUpdated && <UpdateNotice />}
    </div>
  )
}
