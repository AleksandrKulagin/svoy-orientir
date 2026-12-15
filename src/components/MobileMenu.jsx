// Мобильное меню: папки-разделы со своими цветами (свой цвет пункта — у раздела).
import { DEFAULT_NAV } from '../data/constants.js'

export default function MobileMenu({ open, nav = DEFAULT_NAV, activeId, onNavigate }) {
  return (
    <div id="mobile-menu" className={`menu${open ? ' open' : ''}`}>
      <nav className="menu-links" aria-label="Разделы">
        {nav.map(([id, t, c], i) => (
          <a key={id} href={`#${id}`} style={{ '--mc': c, '--i': i }} aria-current={activeId === id ? 'true' : undefined} onClick={onNavigate}>{t}<span className="mt-arrow" aria-hidden="true">→</span></a>
        ))}
      </nav>
    </div>
  )
}
