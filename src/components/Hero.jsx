// Первый экран: афиша-обложка и вступление под ней (правится в панели,
// блок перед «Родителям»), рядом — плашка «Материалы сезона».
import poster from '../assets/poster.webp'
import posterWide from '../assets/poster-wide.webp'
import kidLabel from '../assets/kid-label.webp'
import { renderLead, renderBlocks } from '../rich.jsx'

export default function Hero({ intro }) {
  // плашка «Материалы сезона»: строки из панели, каждая — строка плашки
  const sand = (intro.sand || []).length ? intro.sand : ['МАТЕРИАЛЫ СЕЗОНА ДЛЯ РОДИТЕЛЕЙ,', 'СПЕЦИАЛИСТОВ И ПОДРУЧНЫЙ']
  return (
    <section className="hero">
      <div className="cover">
        <picture>
          <source media="(max-width: 760px)" srcSet={intro.posterWide || posterWide} />
          <img src={intro.poster || poster} fetchpriority="high" decoding="async" alt="Сезонный трек для родителей детей с ТМНР «Свой ориентир»" />
        </picture>
      </div>
      <div className="side">
        <div className="intro">
          {/* вступление правится в панели (приветственный блок); разметка — из редактора панели.
              Строки рисуются как в поле редактора: строка — строка, пустая строка — пропуск
              между абзацами, строки с маркером — списки (renderBlocks) */}
          {renderBlocks(intro.hero, { render: renderLead, keyPrefix: 'hero' })}
        </div>
        <div className="sand">
          <img className="kid-label" src={kidLabel} alt="" loading="lazy" decoding="async" />
          <span>{sand.map((t, i) => <span key={i}>{t}{i < sand.length - 1 ? <br /> : null}</span>)}</span>
        </div>
      </div>
    </section>
  )
}
