// Ограничитель частоты в памяти: не больше `max` событий на ключ (обычно IP) за окно `windowMs`.
// Данные живут в памяти процесса и сбрасываются при перезапуске — для защиты формы от спама этого достаточно.
export function createLimiter({ max, windowMs, now = Date.now }) {
  const hits = new Map() // ключ -> метки времени событий внутри окна

  function fresh(key) {
    const t = now() - windowMs
    const arr = (hits.get(key) || []).filter((x) => x > t)
    if (arr.length) hits.set(key, arr)
    else hits.delete(key)
    return arr
  }
  // сколько секунд ждать, пока не освободится место (0 — можно прямо сейчас)
  function retryAfter(key) {
    const arr = fresh(key)
    return arr.length < max ? 0 : Math.max(1, Math.ceil((arr[0] + windowMs - now()) / 1000))
  }
  function add(key) {
    const arr = fresh(key)
    arr.push(now())
    hits.set(key, arr)
  }
  // check — только проверить, add — записать событие, take — и то и другое (если лимит не исчерпан)
  function take(key) {
    const wait = retryAfter(key)
    if (wait) return { allowed: false, retryAfter: wait }
    add(key)
    return { allowed: true, retryAfter: 0 }
  }

  const sweeper = setInterval(() => { for (const k of [...hits.keys()]) fresh(k) }, Math.max(windowMs, 60_000))
  sweeper.unref()

  return { check: (key) => ({ allowed: retryAfter(key) === 0, retryAfter: retryAfter(key) }), add, take, stop: () => clearInterval(sweeper) }
}
