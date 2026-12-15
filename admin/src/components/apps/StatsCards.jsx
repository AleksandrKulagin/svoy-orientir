// Сводка: всего заявок и карточки по статусам. Клик по карточке фильтрует таблицу
// по статусу (повторный клик снимает фильтр). «Новые» подсвечены, когда они есть.
export default function StatsCards({ stats, statuses, activeStatus, onStatus }) {
  if (!stats) return null
  const card = (label, n, { status, attention, sub } = {}) => {
    const pressed = status !== undefined && activeStatus === status
    return (
      <button
        key={label}
        className={`stat${attention && n ? ' attention' : ''}`}
        type="button"
        aria-pressed={status === undefined ? null : String(pressed)}
        onClick={() => { if (status !== undefined) onStatus('status', pressed ? '' : status) }}
      >
        <span className="stat-n">{String(n)}</span>
        <span className="stat-l">{label}</span>
        {sub ? <span className="stat-sub">{sub}</span> : null}
      </button>
    )
  }
  return (
    <section className="stats" aria-label="Сводка">
      {card('Всего заявок', stats.total, { status: '', sub: `за сутки: ${stats.last24h} · за неделю: ${stats.last7d}` })}
      {statuses.map((st) => card(st.label, stats.byStatus[st.key] || 0, { status: st.key, attention: st.key === 'new' }))}
    </section>
  )
}
