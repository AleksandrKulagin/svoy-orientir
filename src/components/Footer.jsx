// Подвал: логотип (на главной клик — наверх без перезагрузки), навигация, контакты и политика ПДн.
// На других страницах (например, /privacy) ссылки ведут на главную: логотип — в начало,
// разделы — к нужному якорю.
import logoScroll from '../assets/logo-scroll.webp'
import { FOOTER } from '../content.js'
import { HOME, PRIVACY_URL, DEFAULT_NAV } from '../data/constants.js'

// Адрес раздела, к которому нужно прокрутить главную после перехода из подвала другой страницы.
// index.html перед отрисовкой убирает якорь из адреса, поэтому запоминаем цель в sessionStorage.
export const FOOTER_SCROLL_KEY = 'svoy-orientir:home-section'

export default function Footer({ nav = DEFAULT_NAV, onHomePage = true }) {
  const onLogoClick = onHomePage
    ? (e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }) }
    : undefined
  return (
    <footer className="footer">
      <div className="f-inner">
        <div className="f-brand">
          <a className="logo-link f-logo-link" href={HOME} onClick={onLogoClick} aria-label="«Свой ориентир» — на главную">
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
              <a
                key={id}
                href={onHomePage ? `#${id}` : `${HOME}#${id}`}
                onClick={onHomePage ? undefined : () => {
                  try { sessionStorage.setItem(FOOTER_SCROLL_KEY, id) } catch { /* ignore */ }
                }}
              >{t}</a>
            ))}
          </div>
        </nav>
        <div className="f-contact">
          <p>
            Контакты
          </p>
          <div className="f-contact-field">
            <a className="f-contact-link" href={`mailto:${FOOTER.email}`}>{FOOTER.emailLabel}</a>
            {/* соцсети: ссылка появится, как только в content.js (FOOTER.socialUrl) будет настоящий адрес.
                Пока там заглушка «#», её не показываем — иначе она ведёт на верх страницы и портит адрес */}
            {FOOTER.socialUrl && FOOTER.socialUrl !== '#' && <a className="f-contact-link" href={FOOTER.socialUrl}>{FOOTER.socialLabel}</a>}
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
