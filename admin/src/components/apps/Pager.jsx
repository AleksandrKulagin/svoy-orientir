// Пагинация таблицы: диапазон показанных заявок и кнопки «Назад/Вперёд».
import { PAGE_SIZE } from './AppsTab.jsx'

export default function Pager({ total, page, onPrev, onNext }) {
  const from = total ? page * PAGE_SIZE + 1 : 0
  const to = Math.min(total, (page + 1) * PAGE_SIZE)
  return (
    <footer className="pager">
      <span className="muted">{total ? `${from}–${to} из ${total}` : ''}</span>
      <span className="pager-buttons">
        <button className="btn" type="button" disabled={page === 0} onClick={onPrev}>← Назад</button>
        <button className="btn" type="button" disabled={to >= total} onClick={onNext}>Вперёд →</button>
      </span>
    </footer>
  )
}
