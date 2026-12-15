// HTTP-клиент панели: все запросы идут отсюда. CSRF-токен выдаёт сервер при входе
// (и в ответе /api/admin/session), он подставляется в каждый изменяющий запрос.
// Ответ 401 в любом запросе, кроме входа, — сессия кончилась: показываем форму входа.

let csrf = ''
let unauthorizedHandler = null

export function setCsrf(token) { csrf = token || '' }
export function onUnauthorized(fn) { unauthorizedHandler = fn }

export async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'X-Admin-Panel': '1' } // подсказка серверу: не включать окно пароля браузера, у панели своя форма
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf
  const res = await fetch(path, { method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) })
  let data = null
  try { data = await res.json() } catch { /* ответ без тела */ }
  if (res.status === 401 && path !== '/api/admin/login') {
    if (unauthorizedHandler) unauthorizedHandler()
    throw Object.assign(new Error('Нужно войти'), { status: 401 })
  }
  if (!res.ok) throw Object.assign(new Error(data?.message || `Ошибка ${res.status}`), { status: res.status, data })
  return data
}

// подставляется в качестве base при переключении на серверные адреса (CSV и т.п.)
export function qs(params) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v)
  const s = p.toString()
  return s ? `?${s}` : ''
}
