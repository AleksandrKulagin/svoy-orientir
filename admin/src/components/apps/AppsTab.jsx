// Вкладка «Заявки»: сводка, поиск и фильтры, таблица, пагинация, карточка заявки.
// Раз в 45 секунд тихо подтягивает новое, пока вкладка открыта и карточка не редактируется.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, qs } from '../../api.js'
import { useToast } from '../../toast.jsx'
import StatsCards from './StatsCards.jsx'
import Toolbar from './Toolbar.jsx'
import ApplicationsTable from './ApplicationsTable.jsx'
import Pager from './Pager.jsx'
import ApplicationDialog from './ApplicationDialog.jsx'

export const PAGE_SIZE = 25
const REFRESH_MS = 45_000

export default function AppsTab({ statuses, tariffs }) {
  const toast = useToast()
  const [filters, setFilters] = useState({ q: '', status: '', tariff: '' })
  const [page, setPage] = useState(0)
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [stats, setStats] = useState(null)
  const [openId, setOpenId] = useState(null)
  const seenNew = useRef(null)      // сколько «новых» было при прошлой загрузке — чтобы заметить свежие заявки
  const dialogOpen = useRef(false)  // карточка заявки открыта — автоновление ждёт
  const viewRef = useRef(null)      // актуальные { filters, page } для таймера и обработчиков
  viewRef.current = { filters, page }

  const load = useCallback(async ({ quiet = false, filters: f = viewRef.current.filters, page: p = viewRef.current.page } = {}) => {
    try {
      const [list, st] = await Promise.all([
        api(`/api/admin/applications${qs({ ...f, limit: PAGE_SIZE, offset: p * PAGE_SIZE })}`),
        api('/api/admin/stats'),
      ])
      // выбрали страницу дальше, чем теперь есть заявок (после удаления или фильтра) — возвращаемся на последнюю
      if (!list.items.length && list.total > 0 && p > 0) {
        const last = Math.max(0, Math.ceil(list.total / PAGE_SIZE) - 1)
        viewRef.current = { filters: f, page: last }
        setPage(last)
        return load({ quiet, filters: f, page: last })
      }
      setItems(list.items)
      setTotal(list.total)
      setStats(st)
      const prevNew = seenNew.current
      seenNew.current = st.byStatus.new || 0
      if (quiet && prevNew !== null && seenNew.current > prevNew) toast(`Новых заявок: +${seenNew.current - prevNew}`)
    } catch (err) {
      if (err.status !== 401 && !quiet) toast(err.message, true)
    }
  }, [toast])

  // тихое автоновление: раз в 45 с и при возврате на вкладку
  useEffect(() => {
    const tick = () => { if (!document.hidden && !dialogOpen.current) load({ quiet: true }) }
    const t = setInterval(tick, REFRESH_MS)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [load])

  // первая загрузка списка при открытии панели
  useEffect(() => { load() }, [load])

  // заголовок вкладки: сколько новых заявок
  useEffect(() => {
    const n = stats?.byStatus.new || 0
    document.title = `${n ? `(${n}) ` : ''}Панель администратора — Свой ориентир`
  }, [stats])

  const setFilter = (key, value) => {
    const next = { filters: { ...filters, [key]: value }, page: 0 }
    viewRef.current = next
    setFilters(next.filters)
    setPage(0)
    load({ filters: next.filters, page: 0 })
  }
  const goPage = (p) => {
    viewRef.current = { filters, page: p }
    setPage(p)
    load({ page: p })
  }

  const openItem = openId == null ? null : items.find((x) => x.id === openId)

  return (
    <>
      <StatsCards stats={stats} statuses={statuses} activeStatus={filters.status} onStatus={setFilter} />
      <Toolbar filters={filters} tariffs={tariffs} onFilter={setFilter} onRefresh={() => load()} />
      <ApplicationsTable items={items} filtered={Boolean(filters.q || filters.status || filters.tariff)} tariffs={tariffs} statuses={statuses} onOpen={(id) => setOpenId(id)} />
      <Pager total={total} page={page} onPrev={() => goPage(Math.max(0, page - 1))} onNext={() => goPage(page + 1)} />
      {openItem && (
        <ApplicationDialog
          key={openItem.id}
          item={openItem}
          statuses={statuses}
          dialogOpenRef={dialogOpen}
          onClose={() => setOpenId(null)}
          onSaved={async () => { setOpenId(null); await load({ quiet: true }) }}
        />
      )}
    </>
  )
}
