// Первый экран: афиша-обложка и вступление под ней (правится в панели,
// блок перед «Родителям»), рядом — плашка «Материалы сезона».
import poster from '../assets/poster.webp'
import posterWide from '../assets/poster-wide.webp'
import kidLabel from '../assets/kid-label.webp'
import { renderLead, splitAlign } from '../rich.jsx'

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
          {/* вступление правится в панели (приветственный блок); разметка — из редактора панели,
              выравнивание строки — обёрткой al-… всей строки */}
          {intro.hero.map((t, i) => {
            const [a, text] = splitAlign(t)
            return <p key={i} style={a ? { textAlign: a } : undefined}>{renderLead(text, true)}</p>
          })}
        </div>
        <div className="sand">
          <img className="kid-label" src={kidLabel} alt="" loading="lazy" decoding="async" />
          <span>{sand.map((t, i) => <span key={i}>{t}{i < sand.length - 1 ? <br /> : null}</span>)}</span>
        </div>
      </div>
    </section>
  )
}
