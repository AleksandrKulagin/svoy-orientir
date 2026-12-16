// Страница «Политика обработки персональных данных»: отдельного HTML-файла больше нет —
// страница рисует сам сайт из данных панели (GET /api/content → useSiteContent в App.jsx).
// Оформление — как у всего сайта: та же палитра, шрифты и скругления; строка с маркером
// («- », «— », «1. ») становится пунктом списка. Правки из панели видны после перезагрузки страницы,
// как и на остальных страницах сайта.
import { useEffect } from 'react'
import { HOME } from '../data/constants.js'
import { renderBlocks } from '../rich.jsx'

// абзацы пункта: строки с маркерами «- », «— », «1. » собираются в списки, остальные — обычные абзацы;
// разметка (жирный, курсив, цвет) — из редактора панели
function Paras({ lines }) {
  return <>{renderBlocks(lines)}</>
}

export default function PrivacyPage({ privacy }) {
  // у страницы своё название вкладки (в истории браузера и закладках она не должна называться так же, как главная)
  useEffect(() => {
    const before = document.title
    document.title = `Политика обработки персональных данных — ${before}`
    return () => { document.title = before }
  }, [])
  return (
    <div className="privacy-page">
      <a className="back-btn" href={HOME}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M19 12H5M11 5l-7 7 7 7"/></svg>
        <span>Вернуться на сайт</span>
      </a>
      <h1>Политика обработки персональных данных</h1>
      <p className="pp-updated">{privacy.lead}</p>
      <div className="pp-card">
        {privacy.sections.map((s, i) => (
          <section key={i}>
            <h2>{s.h}</h2>
            <Paras lines={s.p} />
          </section>
        ))}
      </div>
    </div>
  )
}
