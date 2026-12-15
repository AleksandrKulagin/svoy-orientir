// Подвал: логотип (клик — наверх без перезагрузки), навигация, контакты и политика ПДн.
import logoScroll from '../assets/logo-scroll.webp'
import { FOOTER } from '../content.js'
import { HOME, PRIVACY_URL, DEFAULT_NAV } from '../data/constants.js'

export default function Footer({ nav = DEFAULT_NAV }) {
  return (
    <footer className="footer">
      <div className="f-inner">
        <div className="f-brand">
          <a className="logo-link f-logo-link" href={HOME} onClick={(e) => { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }) }} aria-label="«Свой ориентир» — на главную">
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
              <a key={id} href={`#${id}`}>{t}</a>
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
