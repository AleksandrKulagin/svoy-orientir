// HTTP-приложение: API заявок + раздача собранного сайта. Всё на встроенном http, без зависимостей.
//
//   POST /api/enroll                      приём заявки с формы «Записаться» (то, что шлёт src/api.js)
//   GET  /api/health                      проверка «сервер жив» (для хостинга/мониторинга)
//   /admin                                админ-панель в браузере (вход по логину и паролю из .env)
//   POST /api/admin/login | logout        вход и выход (cookie-сессия); GET /api/admin/session — кто я
//   GET  /api/admin/applications[.csv]    список заявок (JSON / Excel) с поиском и фильтрами; GET …/stats — сводка
//   PATCH | DELETE /api/admin/applications/:id   сменить статус и заметку / удалить насовсем
//   всё остальное                         файлы сайта из папки dist
// Админские адреса работают только когда в .env задан ADMIN_PASSWORD. Для скриптов GET-запросы принимают и Basic-авторизацию.
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStore } from './store.js'
import { createLimiter } from './ratelimit.js'
import { createNotifier } from './notify.js'
import { createStatic } from './static.js'
import { createSessions } from './sessions.js'
import { STATUSES, isStatus } from './statuses.js'
import { validateEnrollment, cleanNote } from './validate.js'
import { TARIFFS } from './tariffs.js'

class HttpError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code }
}

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest()
const safeEqual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b)) // одинаковая длина и постоянное время — не угадать по задержке

export function csvCell(value) {
  let s = value == null ? '' : String(value)
  // «CSV-инъекция»: ячейка, начинающаяся с = + - @, в Excel выполнится как формула. Телефоны вида «+7 (495) …» формулой не считаем.
  if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s().-]*$/.test(s))) s = `'${s}`
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export function toCsv(items, timeZone) {
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const rows = [['№', 'Дата', 'Тариф', 'Цена, ₽', 'Имя', 'Контакт', 'Комментарий', 'Статус', 'Заметка', 'Согласие на ПДн']]
  for (const a of items) {
    rows.push([a.id, fmt.format(new Date(a.createdAt)), a.tariff?.title, a.price, a.name, a.contact, a.comment, STATUSES[a.status] || a.status || '', a.note, a.consent ? 'да' : 'нет'])
  }
  // BOM + «;» + CRLF — так русский Excel открывает файл сразу правильно, без мастера импорта
  return '\uFEFF' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n'
}

export function createApp(config, { fetchImpl } = {}) {
  // Папка с заявками не должна лежать внутри раздаваемой папки сайта — иначе файл с персональными данными скачает любой.
  const rel = path.relative(config.distDir, config.dataDir)
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new Error(`DATA_DIR (${config.dataDir}) не должен находиться внутри DIST_DIR (${config.distDir}): заявки стали бы доступны по ссылке.`)
  }

  const log = (level, msg) => { if (!config.silent) console[level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log'](`${new Date().toISOString()} [${level}] ${msg}`) }
  const store = createStore(config.dataDir)
  const notifier = createNotifier(config, { log, fetchImpl })
  const serveStatic = createStatic(config.distDir)
  const enrollLimiter = createLimiter(config.enrollLimit)
  const authLimiter = createLimiter(config.authLimit)

  if (store.skipped) log('warn', `в ${store.file} пропущено повреждённых строк: ${store.skipped}`)

  let warnedProxy = false
  function clientIp(req) {
    if (!config.trustProxy && req.headers['x-forwarded-for'] && !warnedProxy && /^(::1|127\.|::ffff:127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|f[cd])/i.test(req.socket.remoteAddress || '')) {
      warnedProxy = true // один раз: похоже, сервер стоит за прокси, а TRUST_PROXY не включён — все посетители выглядят как один IP
      log('warn', 'приходит заголовок X-Forwarded-For, но TRUST_PROXY не включён: лимит заявок считается на адрес прокси, а не посетителя. Если сервер стоит за nginx/Caddy, добавьте в .env: TRUST_PROXY=true')
    }
    if (config.trustProxy) {
      const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean)
      if (xff.length) return xff[xff.length - 1] // последний адрес дописал наш прокси; левые могла подделать сама вкладка
    }
    return req.socket.remoteAddress || 'unknown'
  }

  function send(res, status, body, extra = {}) {
    const isJson = typeof body !== 'string'
    const data = isJson ? JSON.stringify(body) : body
    res.writeHead(status, { 'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(data), 'Cache-Control': 'no-store', ...extra })
    res.end(data)
  }

  function corsHeaders(req) {
    const origin = req.headers.origin
    if (!origin || !config.corsOrigins.length) return {}
    if (config.corsOrigins.includes('*')) return { 'Access-Control-Allow-Origin': '*' }
    if (config.corsOrigins.includes(origin)) return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' }
    return {}
  }

  async function readJson(req) {
    const type = String(req.headers['content-type'] || '').toLowerCase()
    if (!type.startsWith('application/json')) throw new HttpError(415, 'unsupported_media_type', 'Нужен Content-Type: application/json')
    const declared = Number(req.headers['content-length'])
    if (declared > config.maxBodyBytes) throw new HttpError(413, 'payload_too_large', 'Слишком большой запрос')
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > config.maxBodyBytes) throw new HttpError(413, 'payload_too_large', 'Слишком большой запрос')
      chunks.push(chunk)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw new HttpError(400, 'invalid_json', 'Некорректный JSON') }
  }

  async function enroll(req, res) {
    const cors = corsHeaders(req)
    if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
    const ip = clientIp(req)
    const gate = enrollLimiter.take(ip)
    if (!gate.allowed) return send(res, 429, { ok: false, error: 'too_many_requests', message: 'Слишком много заявок. Попробуйте чуть позже.' }, { ...cors, 'Retry-After': gate.retryAfter })

    const body = await readJson(req)
    const checked = validateEnrollment(body)
    if (!checked.ok) return send(res, 400, { ok: false, error: 'validation', fields: checked.errors }, cors)

    const { name, contact, comment, tariff } = checked.value
    const current = TARIFFS[tariff.key]
    if (checked.clientPrice !== null && checked.clientPrice !== current.price) {
      log('warn', `цена в заявке (${checked.clientPrice}) не совпадает с ценой сервера (${current.price}) для «${tariff.title}» — сайт собран со старым списком тарифов?`)
    }
    const now = new Date().toISOString()
    const saved = await store.add({ createdAt: now, name, contact, comment, tariff: { key: tariff.key, title: tariff.title }, price: current.price, consent: true, consentAt: now })
    log('log', `заявка №${saved.id}: ${tariff.key}`) // в лог — только номер и тариф, без персональных данных
    notifier.notify(saved)  // не ждём: ответ пользователю не должен зависеть от Telegram
    return send(res, 201, { ok: true, id: saved.id }, cors)
  }

  // ───────── админ-панель ─────────
  const SESSION_COOKIE = 'so_admin'
  const sessions = createSessions({ ttlMs: config.adminSessionMs })
  const adminDir = fileURLToPath(new URL('./admin', import.meta.url))
  const serveAdminFiles = createStatic(adminDir, { cacheControl: 'no-cache' })

  const cookiesOf = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((p) => { const i = p.indexOf('='); return i < 0 ? [] : [p.slice(0, i).trim(), p.slice(i + 1).trim()] }).filter((p) => p.length))
  const isHttps = (req) => Boolean(req.socket.encrypted) || (config.trustProxy && String(req.headers['x-forwarded-proto'] || '').split(',').pop().trim() === 'https')
  const sessionCookie = (req, value, maxAgeSec) => `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${isHttps(req) ? '; Secure' : ''}`

  const credentialsOk = (user, pass) => Boolean(safeEqual(user, config.adminUser) & safeEqual(pass, config.adminPassword)) // «&», а не «&&»: проверяем оба поля всегда

  function basicCredentials(req) {
    const m = /^Basic\s+(.+)$/i.exec(req.headers.authorization || '')
    if (!m) return null
    const decoded = Buffer.from(m[1], 'base64').toString('utf8')
    const i = decoded.indexOf(':')
    return i < 0 ? { user: '', pass: '' } : { user: decoded.slice(0, i), pass: decoded.slice(i + 1) }
  }

  const tooManyAttempts = (res, wait) => send(res, 429, { ok: false, error: 'too_many_attempts', message: 'Слишком много неудачных попыток входа. Подождите и попробуйте снова.' }, { 'Retry-After': wait })

  // Кто пришёл? Возвращает { session } или { basic: true }; если пускать нельзя — сам отвечает клиенту и возвращает null.
  //  • сессия по cookie — для панели; изменяющие запросы (write) требуют ещё и CSRF-токен из заголовка;
  //  • Basic-авторизация — только для чтения (скрипты, ссылка на CSV): изменять с её помощью нельзя, иначе браузер,
  //    запомнивший пароль, мог бы отправить изменение по чужой команде с другого сайта.
  function authorize(req, res, { write = false } = {}) {
    const session = sessions.get(cookiesOf(req)[SESSION_COOKIE])
    if (session) {
      const token = req.headers['x-csrf-token']
      if (write && !(typeof token === 'string' && safeEqual(token, session.csrf))) {
        send(res, 403, { ok: false, error: 'csrf', message: 'Сессия устарела: обновите страницу и повторите.' })
        return null
      }
      return { session }
    }
    const creds = basicCredentials(req)
    if (creds) {
      const ip = clientIp(req)
      const gate = authLimiter.check(ip)
      if (!gate.allowed) { tooManyAttempts(res, gate.retryAfter); return null }
      if (credentialsOk(creds.user, creds.pass)) {
        if (!write) return { basic: true }
        send(res, 403, { ok: false, error: 'session_required', message: 'Изменять заявки можно только из админ-панели (/admin).' })
        return null
      }
      authLimiter.add(ip)
    }
    // Заголовок WWW-Authenticate включает окно пароля в браузере — панели оно не нужно, у неё своя форма входа
    const prompt = req.headers['x-admin-panel'] ? {} : { 'WWW-Authenticate': 'Basic realm="Svoy orientir", charset="UTF-8"' }
    send(res, 401, { ok: false, error: 'unauthorized' }, prompt)
    return null
  }

  const sessionInfo = (s) => ({
    ok: true,
    user: s.user,
    csrf: s.csrf,
    statuses: Object.entries(STATUSES).map(([key, label]) => ({ key, label })),
    tariffs: Object.entries(TARIFFS).map(([key, t]) => ({ key, title: t.title, price: t.price })),
  })

  async function login(req, res) {
    if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
    const ip = clientIp(req)
    const gate = authLimiter.check(ip)
    if (!gate.allowed) return tooManyAttempts(res, gate.retryAfter)
    const body = await readJson(req)
    const user = typeof body?.user === 'string' ? body.user : ''
    const pass = typeof body?.password === 'string' ? body.password : ''
    if (!credentialsOk(user, pass)) {
      authLimiter.add(ip)
      return send(res, 401, { ok: false, error: 'invalid_credentials', message: 'Неверный логин или пароль' })
    }
    const s = sessions.create(config.adminUser)
    log('log', 'вход в админ-панель')
    return send(res, 200, sessionInfo(s), { 'Set-Cookie': sessionCookie(req, s.id, Math.round(config.adminSessionMs / 1000)) })
  }

  // Поиск и фильтры из адреса: ?q=текст&status=new&tariff=full. Неизвестные значения — ошибка, а не «тихо показать всё».
  function filtersOf(url) {
    const q = (url.searchParams.get('q') || '').slice(0, 200)
    const status = url.searchParams.get('status') || ''
    const tariff = url.searchParams.get('tariff') || ''
    if (status && !isStatus(status)) throw new HttpError(400, 'bad_filter', 'Неизвестный статус')
    if (tariff && !TARIFFS[tariff]) throw new HttpError(400, 'bad_filter', 'Неизвестный тариф')
    return { q, status, tariff }
  }

  async function adminPage(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed')
    if (!config.adminPassword) {
      return send(res, 503, [
        'Админ-панель выключена: сервер не видит пароль (переменную ADMIN_PASSWORD).',
        '',
        'Что сделать:',
        '1. В папке проекта, рядом с package.json, должен лежать файл «.env» (не «.env.txt» и не «.env.example») со строкой  ADMIN_PASSWORD=ваш-пароль',
        '2. Сохраните файл.',
        '3. Остановите сервер (Ctrl+C) и запустите заново: npm start. Пока сервер не перезапущен, он работает со старыми настройками.',
        '',
        'Не помогло — посмотрите окно, где запущен сервер: в блоке «На что обратить внимание» написано, что именно не так.',
      ].join('\n'))
    }
    // у панели свои, строгие правила: только свои скрипты и стили, никаких встроенных — чужой код на странице не выполнится
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    const rest = pathname.slice('/admin'.length)
    return serveAdminFiles(req, res, rest === '' ? '/' : rest)
  }

  async function admin(req, res, pathname, url) {
    if (!config.adminPassword) throw new HttpError(404, 'not_found') // админка выключена, пока не задан пароль

    if (pathname === '/api/admin/login') return login(req, res)

    if (pathname === '/api/admin/logout') {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      const a = authorize(req, res, { write: true })
      if (!a) return
      if (a.session) sessions.destroy(cookiesOf(req)[SESSION_COOKIE])
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) })
    }

    if (pathname === '/api/admin/session') {
      if (req.method !== 'GET') throw new HttpError(405, 'method_not_allowed')
      const a = authorize(req, res)
      if (!a) return
      if (!a.session) return send(res, 401, { ok: false, error: 'session_required' })
      return send(res, 200, sessionInfo(a.session))
    }

    if (pathname === '/api/admin/stats') {
      if (req.method !== 'GET') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res)) return
      return send(res, 200, { ok: true, ...store.stats() })
    }

    if (pathname === '/api/admin/applications' || pathname === '/api/admin/applications.csv') {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res)) return
      const filters = filtersOf(url)
      if (pathname.endsWith('.csv')) {
        const { items } = await store.list({ limit: Infinity, ...filters })
        const stamp = new Date().toISOString().slice(0, 10)
        return send(res, 200, toCsv(items, config.timeZone), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="applications-${stamp}.csv"` })
      }
      const limit = Math.min(Math.max(Number.parseInt(url.searchParams.get('limit'), 10) || 100, 1), 1000)
      const offset = Math.max(Number.parseInt(url.searchParams.get('offset'), 10) || 0, 0)
      return send(res, 200, { ok: true, ...(await store.list({ limit, offset, ...filters })) })
    }

    const one = /^\/api\/admin\/applications\/(\d{1,9})$/.exec(pathname)
    if (one) {
      const id = Number(one[1])
      if (req.method === 'PATCH') {
        if (!authorize(req, res, { write: true })) return
        const body = await readJson(req)
        const set = {}
        const errors = {}
        if (body && typeof body === 'object' && !Array.isArray(body)) {
          if (body.status !== undefined) { if (isStatus(body.status)) set.status = body.status; else errors.status = 'Неизвестный статус' }
          if (body.note !== undefined) {
            const note = cleanNote(body.note)
            if (note === null) errors.note = 'Заметка слишком длинная (не больше 2000 символов)'
            else set.note = note
          }
        }
        if (!Object.keys(set).length && !Object.keys(errors).length) errors._ = 'Нечего менять: передайте status и/или note'
        if (Object.keys(errors).length) return send(res, 400, { ok: false, error: 'validation', fields: errors })
        const item = await store.patch(id, set)
        if (!item) throw new HttpError(404, 'not_found', 'Заявка не найдена')
        return send(res, 200, { ok: true, item })
      }
      if (req.method === 'DELETE') {
        if (!authorize(req, res, { write: true })) return
        if (!(await store.remove(id))) throw new HttpError(404, 'not_found', 'Заявка не найдена')
        log('log', `заявка №${id} удалена`)
        return send(res, 200, { ok: true })
      }
      throw new HttpError(405, 'method_not_allowed')
    }

    throw new HttpError(404, 'not_found')
  }

  async function api(req, res, pathname, url) {
    if (pathname === '/api/health') {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed')
      return send(res, 200, { ok: true, time: new Date().toISOString() })
    }
    if (pathname === '/api/enroll') {
      if (req.method === 'OPTIONS') { // предварительный запрос браузера при отправке с другого адреса (CORS)
        const cors = corsHeaders(req)
        return res.writeHead(cors['Access-Control-Allow-Origin'] ? 204 : 403, { ...cors, 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', 'Content-Length': 0 }).end()
      }
      return enroll(req, res)
    }
    if (pathname.startsWith('/api/admin/')) return admin(req, res, pathname, url)
    throw new HttpError(404, 'not_found', 'Нет такого адреса API')
  }

  async function handler(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
    res.setHeader('X-Frame-Options', 'SAMEORIGIN')
    try {
      if (!req.url || req.url[0] !== '/') throw new HttpError(400, 'bad_request')
      const url = new URL(req.url, 'http://localhost')
      const pathname = url.pathname
      if (pathname === '/api' || pathname.startsWith('/api/')) return await api(req, res, pathname, url)
      if (pathname === '/admin' || pathname.startsWith('/admin/')) return await adminPage(req, res, pathname)
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed')
      return await serveStatic(req, res, pathname)
    } catch (err) {
      if (res.headersSent) return res.destroy()
      const status = err instanceof HttpError ? err.status : 500
      if (status === 500) log('error', `необработанная ошибка: ${err?.stack || err}`)
      const extra = status === 405 ? { Allow: req.url?.startsWith('/api/enroll') ? 'POST, OPTIONS' : req.url?.startsWith('/api/admin/') ? 'GET, HEAD, POST, PATCH, DELETE' : 'GET, HEAD' } : status === 413 ? { Connection: 'close' } : {}
      const asApi = req.url?.startsWith('/api')
      return asApi
        ? send(res, status, { ok: false, error: err instanceof HttpError ? err.code : 'internal_error', ...(err instanceof HttpError && err.message !== err.code ? { message: err.message } : {}) }, { ...corsHeaders(req), ...extra })
        : send(res, status, status === 500 ? 'Внутренняя ошибка сервера' : status === 405 ? 'Метод не поддерживается' : 'Некорректный запрос', extra)
    }
  }

  return { handler, store, channels: notifier.channels, stop: () => { enrollLimiter.stop(); authLimiter.stop(); sessions.stop() } }
}
