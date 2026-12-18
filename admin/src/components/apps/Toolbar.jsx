// Поиск, фильтр по тарифу, «Обновить» и «Скачать CSV».
// Поиск применяется с задержкой 300 мс — после того, как печатание закончилось.
import { useEffect, useRef, useState } from 'react'
import SiteSelect from '../SiteSelect.jsx'
import { qs } from '../../api.js'

export default function Toolbar({ filters, tariffs, onFilter, onRefresh }) {
  const [q, setQ] = useState(filters.q)
  const timer = useRef(0)

  // значение из props (после смены фильтра извне) синхронизируется в поле
  useEffect(() => { setQ(filters.q) }, [filters.q])

  useEffect(() => () => clearTimeout(timer.current), [])

  const onInput = (value) => {
    setQ(value)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => onFilter('q', value.trim()), 300)
  }

  return (
    <section className="toolbar" aria-label="Поиск и фильтры">
      <input type="search" placeholder="Поиск: имя, e-mail, № заявки" aria-label="Поиск" maxLength="200" value={q} onChange={(e) => onInput(e.target.value)} />
      <SiteSelect
        options={[{ value: '', label: 'Все тарифы' }, ...tariffs.map((t) => ({ value: t.key, label: t.title, className: 'f-site' }))]}
        value={filters.tariff}
        ariaLabel="Фильтр по тарифу"
        className="ss-filter"
        onChange={(v) => onFilter('tariff', v)}
      />
      <button className="btn" type="button" onClick={onRefresh}>Обновить</button>
      <a className="btn" href={`/api/admin/applications.csv${qs({ q: filters.q, status: filters.status, tariff: filters.tariff })}`} download>Скачать CSV</a>
    </section>
  )
}
