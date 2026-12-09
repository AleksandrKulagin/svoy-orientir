// Хранилище заявок: файл data/applications.jsonl, одна строка = одно событие.
//   • строка-заявка  {"id":12,"createdAt":…,"name":…}           — новая заявка (так её пишет форма);
//   • строка-правка  {"op":"patch","id":12,"set":{…},"at":…}    — смена статуса или заметки из админ-панели;
//   • строка-метка   {"op":"meta","nextId":13}                  — после удаления: следующий номер не откатывается назад.
// Всё читается при запуске в память и дальше дописывается в конец файла: старые данные не портятся даже при сбое.
// Удаление заявки — особый случай: файл переписывается целиком без неё (с «свёрнутыми» правками),
// чтобы персональных данных удалённого человека не осталось на диске.
// Для сотен и тысяч заявок этого с запасом; если вырастете — замените этот файл на базу данных,
// остальной код пользуется только add / get / list / patch / remove / stats.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { DEFAULT_STATUS, STATUSES } from './statuses.js'

const digits = (s) => String(s ?? '').replace(/\D/g, '')
const lower = (s) => String(s ?? '').normalize('NFC').toLowerCase()
const copy = (r) => ({ ...r, tariff: r.tariff ? { ...r.tariff } : r.tariff })

// Подходит ли заявка под поиск и фильтры. Поиск без учёта регистра по имени, контакту, комментарию и заметке;
// запрос из 4+ цифр находит и телефон, записанный со скобками и дефисами; «#12» или «12» — по номеру.
export function matches(rec, { q = '', status = '', tariff = '' } = {}) {
  if (status && rec.status !== status) return false
  if (tariff && rec.tariff?.key !== tariff) return false
  const needle = lower(q).trim()
  if (!needle) return true
  const num = /^#?(\d{1,9})$/.exec(needle)
  if (num && rec.id === Number(num[1])) return true
  if ([rec.name, rec.contact, rec.comment, rec.note].some((f) => lower(f).includes(needle))) return true
  const nd = digits(needle)
  return nd.length >= 4 && needle.replace(/[\d\s()+.-]/g, '') === '' && digits(rec.contact).includes(nd)
}

export function createStore(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const file = path.join(dir, 'applications.jsonl')

  const records = new Map() // id -> заявка в актуальном состоянии
  let nextId = 1
  let skipped = 0

  function replay(line) {
    let ev
    try { ev = JSON.parse(line) } catch { skipped++; return }
    if (!ev || typeof ev !== 'object') { skipped++; return }
    if (ev.op === 'meta') { // служебная строка: следующий номер, чтобы номер удалённой заявки не выдавался снова
      if (Number.isInteger(ev.nextId)) nextId = Math.max(nextId, ev.nextId)
      return
    }
    if (ev.op === 'patch') {
      const r = records.get(ev.id)
      if (r && ev.set && typeof ev.set === 'object') Object.assign(r, ev.set, { updatedAt: ev.at })
      return
    }
    const id = Number(ev.id)
    if (!Number.isInteger(id) || id < 1) { skipped++; return }
    records.set(id, { status: DEFAULT_STATUS, note: '', ...ev, id })
    nextId = Math.max(nextId, id + 1)
  }

  if (fs.existsSync(file)) {
    const text = fs.readFileSync(file, 'utf8')
    for (const line of text.split('\n')) if (line.trim()) replay(line)
    // если процесс когда-то оборвался на середине записи — не склеиваем следующую строку с обрывком
    if (text && !text.endsWith('\n')) fs.appendFileSync(file, '\n')
  }

  // все изменения файла идут строго по очереди: номера не повторяются, перезапись не сталкивается с дозаписью
  let queue = Promise.resolve()
  function enqueue(fn) {
    const run = queue.then(fn)
    queue = run.catch(() => {})
    return run
  }

  const add = (record) => enqueue(async () => {
    const saved = { id: nextId, ...record }
    await fsp.appendFile(file, JSON.stringify(saved) + '\n', { mode: 0o600 })
    nextId++
    records.set(saved.id, { status: DEFAULT_STATUS, note: '', ...saved })
    return copy(records.get(saved.id))
  })

  // set: { status?, note? } — уже проверенные значения. Возвращает обновлённую заявку или null, если такой нет.
  const patch = (id, set) => enqueue(async () => {
    const r = records.get(id)
    if (!r) return null
    const at = new Date().toISOString()
    await fsp.appendFile(file, JSON.stringify({ op: 'patch', id, set, at }) + '\n', { mode: 0o600 })
    Object.assign(r, set, { updatedAt: at })
    return copy(r)
  })

  // Удаление: файл пересобирается без заявки и без правок к ней и подменяется атомарно.
  const remove = (id) => enqueue(async () => {
    if (!records.has(id)) return false
    const rest = [...records.values()].filter((r) => r.id !== id)
    const tmp = `${file}.tmp`
    const lines = [JSON.stringify({ op: 'meta', nextId }), ...rest.map((r) => JSON.stringify(r))]
    await fsp.writeFile(tmp, lines.join('\n') + '\n', { mode: 0o600 })
    await fsp.rename(tmp, file)
    records.delete(id)
    return true
  })

  const get = (id) => (records.has(id) ? copy(records.get(id)) : null)

  // Новые сверху. limit/offset — для постраничного вывода; filters — см. matches().
  async function list({ limit = 100, offset = 0, ...filters } = {}) {
    const all = [...records.values()].filter((r) => matches(r, filters)).sort((a, b) => b.id - a.id)
    return { total: all.length, items: all.slice(offset, offset + limit).map(copy) }
  }

  // Сводка для панели: сколько всего, по статусам, по тарифам и за последние сутки/неделю.
  function stats(now = Date.now()) {
    const byStatus = Object.fromEntries(Object.keys(STATUSES).map((k) => [k, 0]))
    const byTariff = {}
    let last24h = 0
    let last7d = 0
    for (const r of records.values()) {
      byStatus[r.status] = (byStatus[r.status] || 0) + 1
      const key = r.tariff?.key || 'unknown'
      byTariff[key] = (byTariff[key] || 0) + 1
      const age = now - Date.parse(r.createdAt)
      if (age <= 86_400_000) last24h++
      if (age <= 7 * 86_400_000) last7d++
    }
    return { total: records.size, byStatus, byTariff, last24h, last7d }
  }

  return { add, get, list, patch, remove, stats, file, get skipped() { return skipped } }
}
