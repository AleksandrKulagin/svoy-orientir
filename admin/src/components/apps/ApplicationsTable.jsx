// Таблица заявок. Всё, что пришло из заявок (имена, контакты, комментарии),
// выводится как текст — чужой HTML из формы выполниться не может.
const fmtDate = (iso) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

const contactHref = (contact) => (contact.includes('@') ? `mailto:${contact}` : `tel:${(contact.trim().startsWith('+') ? '+' : '') + contact.replace(/\D/g, '')}`)

export default function ApplicationsTable({ items, filtered, tariffs, statuses, onOpen }) {
  const statusLabel = (key) => statuses.find((s) => s.key === key)?.label || key
  return (
    <section className="card table-card">
      <table>
        {/* ширины колонок закреплены: «Заметка» и остальные не прыгают при смене содержимого */}
        <colgroup>
          <col className="c-num" />
          <col className="c-date" />
          <col className="c-name" />
          <col className="c-contact" />
          <col className="c-tariff" />
          <col className="c-status" />
          <col className="c-note" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">№</th>
            <th scope="col">Дата</th>
            <th scope="col">Имя</th>
            <th scope="col">Контакт</th>
            <th scope="col">Тариф</th>
            <th scope="col">Статус</th>
            <th scope="col">Заметка</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it) => (
            <tr key={it.id} className={it.status === 'new' ? 'is-new' : ''} tabIndex="0" onClick={() => onOpen(it.id)} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(it.id) }}>
              <td className="num" data-label="№">{String(it.id)}</td>
              <td className="date" data-label="Дата">{fmtDate(it.createdAt)}</td>
              <td className="name" data-label="Имя">{it.name}</td>
              <td data-label="Контакт">
                <a className="contact" href={contactHref(it.contact)} onClick={(e) => e.stopPropagation()}>{it.contact}</a>
              </td>
              <td data-label="Тариф"><TariffChip item={it} tariffs={tariffs} /></td>
              {/* статус — просто цветная плашка: менять статус можно в карточке заявки */}
              <td data-label="Статус"><span className={`status-pill s-${it.status}`}>{statusLabel(it.status)}</span></td>
              <td className="note" data-label="Заметка">{it.note ? <span className="clip">{it.note}</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="empty muted" hidden={items.length > 0}>
        {filtered ? 'Ничего не найдено. Измените поиск или фильтры.' : 'Заявок пока нет. Как только кто-то запишется через сайт, заявка появится здесь.'}
      </p>
    </section>
  )
}

// чип тарифа, покрашенный в цвет тарифа из панели (hex приходит в сессии)
function TariffChip({ item, tariffs }) {
  const t = tariffs.find((x) => (item.tariff?.key && x.key === item.tariff.key) || (item.tariff?.title && x.title === item.tariff.title))
  return <span className="tariff-chip f-site" style={t?.hex ? { '--tc': t.hex } : undefined}>{item.tariff?.title || '—'}</span>
}
