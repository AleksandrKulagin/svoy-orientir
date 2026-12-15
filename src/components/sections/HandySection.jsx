// Раздел «Подручный»: особая вёрстка — слева картинка с подписью, справа две папки.
// Если окон в разделе больше двух, остальные встают обычной сеткой ниже.
import { FolderItem } from '../FolderGrid.jsx'
import FolderGrid from '../FolderGrid.jsx'
import podruchny from '../../assets/podruchny.webp'
import podruchnyMobile from '../../assets/podruchny-mobile.webp'

export default function HandySection({ page, wins, openSection }) {
  const onOpen = (key) => openSection({ id: key })
  const row = wins.slice(0, 2)
  const below = wins.slice(2)
  return (
    <section id="handy">
      <div className="handy-row">
        <div className="handy-left">
          <picture>
            <source media="(max-width: 760px)" srcSet={podruchnyMobile} />
            <img className="handy-title" src={podruchny} width="800" height="432" decoding="async" alt="Подручный — полезные материалы" />
          </picture>
          <div className="handy-note"><span className="hn">Короткие подсказки, памятки и видео на каждый день — можно смотреть, читать, слушать и обсуждать</span></div>
        </div>
        {row.map(([key, s]) => <FolderItem key={key} winKey={key} section={s} pageColor={page.color} onOpen={onOpen} />)}
      </div>
      <FolderGrid wins={below} pageColor={page.color} cls="handy-extra" onOpen={onOpen} />
    </section>
  )
}
