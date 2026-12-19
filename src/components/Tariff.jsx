// Карточка тарифа: папка-шапка с названием, описание, пункты, цена и кнопка «Записаться».
// Цвет карточки задаётся переменной --tc; рисунок папки и класс приходят из TARIFF_LOOK.
import { renderRich, splitAlign } from '../rich.jsx'
import { priceText } from '../content.js'

export default function Tariff({ name, img, color, badge, intro, items, price, onEnroll, icon, cls = '' }) {
  // описание — одна строка с разметкой редактора; пункты — каждая строка пункт.
  // Выравнивание строки из панели (обёртка al-… всей строки) — в text-align абзаца/пункта
  const [introAlign, introText] = splitAlign(intro)
  return (
    <article className={`tariff${cls ? ` ${cls}` : ''}`} style={{ '--tc': color }}>
      {badge && <div className="t-badge">{badge}</div>}
      <div className="t-head">
        {img && <img className="bg" src={img} alt="" loading="lazy" decoding="async" />}
        {icon && <img className="t-icon" src={icon} alt="" loading="lazy" decoding="async" />}
        <h3 className="t-name">{name}</h3>
      </div>
      <div className="t-body">
        <p className="t-intro" style={introAlign ? { textAlign: introAlign } : undefined}>{renderRich(introText)}</p>
        <ul className="t-list">{items.map((t, i) => {
          const [a, text] = splitAlign(t)
          return <li key={i} style={a ? { textAlign: a } : undefined}>{renderRich(text)}</li>
        })}</ul>
        <div className="t-foot">
          <span className="t-price"><strong>{priceText(price)}</strong></span>
          <button type="button" className="t-btn" aria-haspopup="dialog" onClick={onEnroll}>Записаться</button>
        </div>
      </div>
    </article>
  )
}
