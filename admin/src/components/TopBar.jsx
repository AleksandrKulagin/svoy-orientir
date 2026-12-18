// Шапка панели: название, ссылка на сайт, кто вошёл и кнопка «Выйти».
export default function TopBar({ user, onLogout }) {
  return (
    <header className="top">
      <div className="brand">
        <h1>Панель администратора</h1>
        <span className="muted">«Свой ориентир»</span>
      </div>
      <nav className="top-nav">
        <a className="link" href="/" target="_blank" rel="noopener"><span className="long">Открыть сайт</span><span className="short">На сайт</span></a>
        <span className="muted" id="whoami">{user}</span>
        <button className="btn" type="button" onClick={onLogout}>Выйти</button>
      </nav>
    </header>
  )
}
