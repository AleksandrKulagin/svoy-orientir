// Шапка сайта: логотип, строка разделов, кнопка «Записаться» и бургер мобильного меню.
// Цвет активного раздела (--accent) подкрашивает шапку; в ландшафте телефона строка
// разделов, если не помещается, докатывается так, чтобы текущий пункт встал по центру.
import { useEffect, useRef } from 'react'
import logo from '../assets/logo.webp'
import logoScroll from '../assets/logo-scroll.webp'
import { HOME } from '../data/constants.js'

export default function Header({ nav, activeId, hasTariffs, menuOpen, onToggleMenu, onGoHome, scrolled }) {
  const navRef = useRef(null)
  const active = nav.find(([id]) => id === activeId)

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

  return (
    <header className={scrolled ? 'scrolled' : ''} style={active ? { '--accent': active[2] } : undefined}>
      <div className="hbar">
        <a className="logo-link" href={HOME} onClick={onGoHome} aria-label="Сезонный трек для родителей детей с ТМНР «Свой ориентир» — на главную">
          <img className="logo logo-full" src={logo} decoding="async" alt="" />
          <img className="logo logo-scroll" src={logoScroll} decoding="async" alt="" />
        </a>
        <nav ref={navRef}>{nav.map(([id, t]) => <a key={id} href={`#${id}`} aria-current={activeId === id ? 'true' : undefined}>{t}</a>)}</nav>
        {/* «Записаться» ведёт к тарифам: если панель скрыла или удалила раздел — кнопка не показывается */}
        {hasTariffs && <a className="cta" href="#tariffs-card">Записаться</a>}
        <button type="button" className="burger" aria-label={menuOpen ? 'Закрыть меню' : 'Открыть меню'} aria-expanded={menuOpen} aria-controls="mobile-menu" onClick={onToggleMenu}>
          <span /><span /><span />
        </button>
      </div>
    </header>
  )
}
