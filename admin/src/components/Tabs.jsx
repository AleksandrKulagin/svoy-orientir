// Вкладки панели: «Заявки», «Основной контент» и «Политика».
export const TABS = [
  { id: 'apps', label: 'Заявки' },
  { id: 'content', label: 'Основной контент' },
  { id: 'privacy', label: 'Политика обработки персональных данных' },
]

// вкладка по адресу страницы (#content, #privacy); всё остальное — «Заявки»
export const tabFromHash = () => (TABS.some((t) => t.id === location.hash.slice(1)) ? location.hash.slice(1) : 'apps')

export default function Tabs({ active, onSelect }) {
  return (
    <nav className="tabs" aria-label="Разделы панели">
      {TABS.map((t) => (
        <button key={t.id} className="tab" type="button" aria-selected={active === t.id} onClick={() => onSelect(t.id)}>{t.label}</button>
      ))}
    </nav>
  )
}
