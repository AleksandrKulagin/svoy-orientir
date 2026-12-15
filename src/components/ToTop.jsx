// Кнопка «Наверх»: появляется после 700px прокрутки (showTop из useScrollSpy).
export default function ToTop({ show }) {
  return (
    <button type="button" className={`totop${show ? ' show' : ''}`} aria-label="Наверх" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
      <span className="totop-label" aria-hidden="true">Наверх</span>
      <svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><path d="M8 13V3M3.5 7.5L8 3l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
  )
}
