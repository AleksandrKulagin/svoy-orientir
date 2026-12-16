// Окно «Сайт был обновлен»: появляется на сайте, когда в панели администратора
// сохранили правки, пока страница открыта (сайт замечает это по метке updatedAt
// из GET /api/content-version — см. hooks/useSiteContent.js, опрос раз в 5 секунд).
// Тексты и картинки на открытой странице при этом не подменяются: правки видны после «Обновить страницу».
// Пока окно открыто — прокрутка сайта недоступна (страница заперта под оверлеем);
// фон затемнён и заблюрен, кнопка — в стилистике сайта (зелёная, как «Записаться»).
import { useEffect } from 'react'

export default function UpdateNotice() {
  // ── блокируем прокрутку страницы, пока окно открыто; при закрытии возвращаем как было ──
  useEffect(() => {
    const html = document.documentElement
    const body = document.body
    const was = [html.style.overflow, body.style.overflow]
    html.style.overflow = 'hidden'
    body.style.overflow = 'hidden'
    return () => { html.style.overflow = was[0]; body.style.overflow = was[1] }
  }, [])

  return (
    <div className="upd-overlay" role="dialog" aria-modal="true" aria-labelledby="upd-title" aria-describedby="upd-text">
      <div className="upd-card">
        <h3 id="upd-title">Сайт был обновлен</h3>
        <p id="upd-text">Приносим извинения за доставленные неудобства.</p>
        <button type="button" className="upd-btn" onClick={() => window.location.reload()}>Обновить страницу</button>
      </div>
    </div>
  )
}
