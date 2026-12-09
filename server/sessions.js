// Сессии админ-панели в памяти процесса. Вошёл → получил случайный идентификатор в cookie;
// «Выйти» сразу делает его недействительным. После перезапуска сервера нужно войти заново — для одного администратора это нормально.
// Каждой сессии выдаётся свой CSRF-токен: изменяющие запросы без него отклоняются.
import crypto from 'node:crypto'

export function createSessions({ ttlMs, max = 20, now = Date.now }) {
  const map = new Map() // id -> { user, csrf, expires }

  function prune() {
    const t = now()
    for (const [id, s] of map) if (s.expires <= t) map.delete(id)
  }

  function create(user) {
    prune()
    while (map.size >= max) map.delete(map.keys().next().value) // самые старые вытесняются
    const id = crypto.randomBytes(32).toString('base64url')
    const session = { user, csrf: crypto.randomBytes(24).toString('base64url'), expires: now() + ttlMs }
    map.set(id, session)
    return { id, ...session }
  }

  // «скользящая» сессия: каждое обращение продлевает её на ttlMs
  function get(id) {
    if (!id) return null
    const s = map.get(id)
    if (!s) return null
    if (s.expires <= now()) { map.delete(id); return null }
    s.expires = now() + ttlMs
    return s
  }

  const destroy = (id) => map.delete(id)

  const sweeper = setInterval(prune, 10 * 60_000)
  sweeper.unref()

  return { create, get, destroy, stop: () => clearInterval(sweeper), get size() { return map.size } }
}
