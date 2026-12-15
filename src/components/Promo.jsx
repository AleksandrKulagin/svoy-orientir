// Блок под главным экраном: два фото с переключателем и текст рядом с ними
// (правится в панели, приветственный блок: тексты и обе фотографии).
import { useState } from 'react'
import promo1 from '../assets/promo-1.webp'
import promo2 from '../assets/promo-2.webp'
import potencial from '../assets/potencial.webp'
import { renderLead } from '../rich.jsx'

export default function Promo({ promo, images = {} }) {
  const [alt, setAlt] = useState(false) // какое фото показано: false — первое, true — второе
  return (
    <section className="promo">
      <div className="promo-media">
        <img className={alt ? '' : 'on'} src={images.promo1 || promo1} width="900" height="600" alt="Мама сидит рядом с плачущим малышом и поддерживает его" aria-hidden={alt} />
        <img className={alt ? 'on' : ''} src={images.promo2 || promo2} width="900" height="600" alt="Малыш с радостью играет с цветными сенсорными материалами" aria-hidden={!alt} loading="lazy" decoding="async" />
      </div>
      <div className="promo-side">
        <div className="promo-top">
          <button type="button" className="switch" role="switch" aria-checked={alt} aria-label="Сменить изображение" onClick={() => setAlt(!alt)}>
            <span className="switch-knob" />
          </button>
          <img className="promo-arrow" src={potencial} alt="" aria-hidden="true" loading="lazy" decoding="async" />
        </div>
        <p className="promo-text">{promo.map((t, i) => <span key={i}>{renderLead(t, true)} </span>)}</p>
      </div>
    </section>
  )
}
