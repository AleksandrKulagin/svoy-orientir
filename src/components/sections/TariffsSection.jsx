// Раздел «Тарифы»: единый текст с фото (правится в панели), слайдер карточек
// с точками-страницами и папки окон-разделов под карточками.
import Tariff from '../Tariff.jsx'
import FolderGrid from '../FolderGrid.jsx'
import { useTariffSlider } from '../../hooks/useTariffSlider.js'
import { renderLead, renderBlocks } from '../../rich.jsx'
import { TARIFF_LOOK, FOLDER_BY_COLOR, KIDS_PHOTO } from '../../data/constants.js'
import folderGreen from '../../assets/folder-green.webp'

// Текст раздела: строки с маркерами «- », «— », «1. » становятся пунктами списков,
// остальное — абзацы; разметка — из редактора панели
function TariffIntroText({ text }) {
  return renderBlocks(text, { render: renderLead })
}

export default function TariffsSection({ page, wins, tariffCards, tariffIntro, openSection }) {
  const { trackRef, pages, slide, goSlide, onTrackScroll } = useTariffSlider(Object.keys(tariffCards).length)
  const onEnroll = (key) => openSection({ tariff: key })
  return (
    <section id="tariffs">
      <h2>{page.title}</h2>
      <div className="tariffs-intro">
        <div className="ti-text">
          <TariffIntroText text={tariffIntro.text} />
        </div>
        <img className="ti-photo" src={tariffIntro.photo || KIDS_PHOTO} width="800" height="603" loading="lazy" decoding="async" alt="Дети выполняют упражнения в комнате" />
      </div>
      <div className="tgrid" id="tariffs-card" ref={trackRef} onScroll={onTrackScroll}>
        {/* тарифы приходят с сервера: ключи могут быть любыми — зашитым соответствует свой
            рисунок папки, добавленным в панели — папка цвета карточки */}
        {Object.entries(tariffCards).map(([key, t]) => {
          const look = TARIFF_LOOK[key] || { img: FOLDER_BY_COLOR[t.color] || folderGreen }
          return <Tariff key={key} cls={look.cls || ''} img={look.img} icon={look.icon} name={t.title} color={t.color} price={t.price} badge={t.badge} intro={t.intro} items={t.items} onEnroll={() => onEnroll(key)} />
        })}
      </div>
      <div className="tdots" role="group" aria-label="Выбор тарифа">
        {pages.map((card, k) => (
          <button key={card} type="button"
            aria-label={pages.length === Object.keys(tariffCards).length ? `Тариф «${Object.values(tariffCards)[card]?.title}»` : `Тарифы, страница ${k + 1} из ${pages.length}`}
            aria-current={slide === k ? 'true' : undefined} onClick={() => goSlide(k)} />
        ))}
      </div>
      <FolderGrid wins={wins} pageColor={page.color} onOpen={(key) => openSection({ id: key })} />
    </section>
  )
}
