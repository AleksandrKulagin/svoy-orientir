// HTTP-приложение: API заявок + раздача собранного сайта. Всё на встроенном http, без зависимостей.
//
//   POST /api/enroll                      приём заявки с формы «Записаться» (то, что шлёт src/api.js)
//   GET  /api/health                      проверка «сервер жив» (для хостинга/мониторинга)
//   GET  /api/content                     тексты окон, разделы, термины, тарифы, вступление, политика ПДн
//                                         и метка updatedAt (время последней правки в панели)
//   GET  /api/content-version             только метка updatedAt: по ней открытая страница сайта узнаёт о правках
//   GET  /privacy.html → /privacy          старый адрес политики ПДн теперь редиректит на страницу сайта
//                                         (/privacy рисует сам сайт из данных панели — без HTML-файла)
//   GET  /api/media/:файл                 картинки, загруженные в панели (например, фото в «Тарифах»)
//   GET  /api/videos/:файл                видео, загруженные в панели (с перемоткой, Range)
//   /admin                                админ-панель в браузере (вход по логину и паролю из .env)
//   POST /api/admin/login | logout        вход и выход (cookie-сессия); GET /api/admin/session — кто я
//   GET  /api/admin/applications[.csv]    список заявок (JSON / Excel) с поиском и фильтрами; GET …/stats — сводка
//   PATCH | DELETE /api/admin/applications/:id   сменить статус и заметку / удалить насовсем
//   GET|POST /api/admin/content           окна разделов: список и добавление; PUT | DELETE …/:key — правка и удаление
//   GET|POST /api/admin/pages             разделы страницы: список вместе с окнами; POST — «Добавить раздел»
//   PUT /api/admin/pages                  порядок разделов страницы (перетаскивание в панели)
//   PUT | DELETE /api/admin/pages/:key    переименование, скрытие и цвет / удаление раздела; POST …/:key/restore — восстановить
//   GET|POST /api/admin/videos            список видео / загрузка нового видеофайла (тело — сам файл)
//   PUT | DELETE /api/admin/videos/:id    название и описание / удаление видео
//   PUT …/videos/:id/file                 замена видеофайла; PUT | DELETE …/poster — обложка
//   PUT /api/admin/videos-order           порядок видео в окне «Видео»
//   PUT /api/admin/terms/:буква          термины глоссария по букве
//   PUT | DELETE /api/admin/tariffs/:ключ  правка карточки тарифа (в т.ч. hidden) / удаление
//   POST /api/admin/tariffs                добавление нового тарифа
//   PUT /api/admin/tariff-intro          текст и картинка в разделе «Тарифы» до карточек
//   POST /api/admin/media                 загрузка картинки (base64 data-URL)
//   PUT /api/admin/intro                  блок перед «Родителям»: вступление и текст с фотографиями
//   PUT /api/admin/privacy               политика обработки персональных данных
//   всё остальное                         файлы сайта из папки dist
// Админские адреса работают только когда в .env задан ADMIN_PASSWORD. Для скриптов GET-запросы принимают и Basic-авторизацию.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createStore } from './store.js'
import { createLimiter } from './ratelimit.js'
import { createNotifier } from './notify.js'
import { createStatic, serveRangeFile } from './static.js'
import { createSessions } from './sessions.js'
import { STATUSES, isStatus } from './statuses.js'
import { validateEnrollment, cleanNote, LIMITS } from './validate.js'
import { createContentStore, VIDEO_MAX_BYTES } from './content.js'
import { ROOT } from './config.js'

class HttpError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code }
}

// Адрес с битым %-экранированием (например, «/api/admin/x%») — ошибка клиента (400), а не сбой сервера (500)
function decodePath(pathname) {
  try { return decodeURIComponent(pathname) } catch { throw new HttpError(400, 'bad_request', 'Некорректный адрес') }
}

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest()
const safeEqual = (a, b) => crypto.timingSafeEqual(sha(a), sha(b)) // одинаковая длина и постоянное время — не угадать по задержке

export function csvCell(value) {
  let s = value == null ? '' : String(value)
  // «CSV-инъекция»: ячейка, начинающаяся с = + - @, в Excel выполнится как формула. Телефоны вида «+7 (495) …» формулой не считаем.
  if (/^[=@\t\r]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s().-]*$/.test(s))) s = `'${s}`
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

// Ширина колонок «Тариф» и «Имя» в выгрузке — по самому длинному тарифу списка:
// ячейки дополняются пробелами до одной ширины, поэтому столбец в Excel/блокноте
// ровно под максимальный тариф и не «пляшет» от строки к строке.
function columnWidth(items, tariffs) {
  const titles = [...(Array.isArray(tariffs) ? tariffs : []), ...items.map((a) => a.tariff?.title)]
    .filter((t) => typeof t === 'string')
  return titles.reduce((w, t) => Math.max(w, t.length), 1)
}

export function toCsv(items, timeZone, tariffs = []) {
  const fmt = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  // согласия на ПДн в выгрузке больше нет: из формы записи убрали, в CSV столбец не нужен
  const pad = (value, width) => String(value ?? '').padEnd(width)
  const w = columnWidth(items, tariffs)
  const rows = [['№', 'Дата', 'Тариф', 'Цена, ₽', 'Имя', 'Контакт', 'Комментарий', 'Статус', 'Заметка']]
  for (const a of items) {
    rows.push([a.id, fmt.format(new Date(a.createdAt)), pad(a.tariff?.title, w), a.price, pad(a.name, w), a.contact, a.comment, STATUSES[a.status] || a.status || '', a.note])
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
  // старые видео из сборки: в dist/videos (после сборки) или в public/videos, если сайт ещё не собран
  const distVideos = path.join(config.distDir, 'videos')
  const staticVideosDir = fs.existsSync(distVideos)
    ? distVideos
    : (config.distDir === path.join(ROOT, 'dist') ? path.join(ROOT, 'public', 'videos') : null)
  const content = createContentStore(config.dataDir, { log, staticVideosDir })
  // hex цветов палитры: панель красит чипы тарифов в таблице заявок цветом тарифа
  const HEX_OF_COLOR = Object.fromEntries(content.palette().map((p) => [p.key, p.hex]))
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

  // Загрузка видео из панели: тело запроса — сам файл (не base64), имя файла — в X-File-Name
  // в URL-кодировке. У видео свой лимит размера, поэтому readJson здесь не подходит.
  const videoFileName = (req) => {
    const raw = req.headers['x-file-name']
    if (!raw) return ''
    try { return decodeURIComponent(String(raw)) } catch { return '' }
  }
  const videoTooLarge = (res) => send(res, 413, {
    ok: false, error: 'payload_too_large',
    fields: { file: `Видео слишком большое (не больше ${Math.round(VIDEO_MAX_BYTES / 1024 / 1024)} МБ)` },
    message: `Видео слишком большое (не больше ${Math.round(VIDEO_MAX_BYTES / 1024 / 1024)} МБ)`,
  }, { Connection: 'close' })
  const declaredVideoTooLarge = (req) => Number(req.headers['content-length']) > VIDEO_MAX_BYTES

  async function enroll(req, res) {
    const cors = corsHeaders(req)
    if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
    const ip = clientIp(req)
    const gate = enrollLimiter.take(ip)
    if (!gate.allowed) return send(res, 429, { ok: false, error: 'too_many_requests', message: 'Слишком много заявок. Попробуйте чуть позже.' }, { ...cors, 'Retry-After': gate.retryAfter })

    const body = await readJson(req)
    const checked = validateEnrollment(body, (v) => content.findTariff(v))
    if (!checked.ok) return send(res, 400, { ok: false, error: 'validation', fields: checked.errors }, cors)

    const { name, contact, comment, tariff } = checked.value
    if (checked.clientPrice !== null && checked.clientPrice !== tariff.price) {
      log('warn', `цена в заявке (${checked.clientPrice}) не совпадает с ценой сервера (${tariff.price}) для «${tariff.title}» — сайт собран со старым списком тарифов?`)
    }
    const now = new Date().toISOString()
    const saved = await store.add({ createdAt: now, name, contact, comment, tariff: { key: tariff.key, title: tariff.title }, price: tariff.price, consent: true, consentAt: now })
    log('log', `заявка №${saved.id}: ${tariff.key}`) // в лог — только номер и тариф, без персональных данных
    notifier.notify(saved)  // не ждём: ответ пользователю не должен зависеть от Telegram
    return send(res, 201, { ok: true, id: saved.id }, cors)
  }

  // ───────── админ-панель ─────────
  const SESSION_COOKIE = 'so_admin'
  const sessions = createSessions({ ttlMs: config.adminSessionMs })
  // панель — часть сборки Vite (второй вход admin/index.html): исходники в admin/, сборка в dist/admin
  const adminDir = path.join(config.distDir, 'admin')
  const adminIndex = path.join(adminDir, 'index.html')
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
    // тарифы — из хранилища контента: панель могла переименовать или поменять цены.
    // hex нужен панели, чтобы покрасить чип тарифа в таблице заявок его цветом
    tariffs: content.listTariffs().map((t) => ({ key: t.key, title: t.title, price: t.price, color: t.color, hex: HEX_OF_COLOR[t.color] || '#2d4b46' })),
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
    if (tariff && !content.findTariff(tariff)) throw new HttpError(400, 'bad_filter', 'Неизвестный тариф')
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
    // media-src нужен видеоплееру: ролики отдаются с того же адреса (/api/videos/… и /videos/…)
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' data:; media-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Robots-Tag', 'noindex, nofollow')
    // панель собирается Vite вместе с сайтом: если сборки ещё нет — подскажем, что сделать
    if (!fs.existsSync(adminIndex)) {
      return send(res, 503, [
        'Админ-панель ещё не собрана: её собирает Vite вместе с сайтом.',
        '',
        'Что сделать: выполните «npm run build» и перезапустите сервер (npm start).',
        'Исходники панели лежат в папке admin/ проекта.',
      ].join('\n'))
    }
    const rest = pathname.slice('/admin'.length)
    return serveAdminFiles(req, res, rest === '' ? '/' : rest)
  }

  async function admin(req, res, pathname, url) {
    if (!config.adminPassword) throw new HttpError(404, 'not_found') // админка выключена, пока не задан пароль
    const decodedPath = decodePath(pathname)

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
        return send(res, 200, toCsv(items, config.timeZone, content.listTariffs()), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="applications-${stamp}.csv"` })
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
            if (note === null) errors.note = `Заметка слишком длинная (не больше ${LIMITS.note} символов)`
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

    // ───────── разделы сайта: правка и добавление из панели ─────────
    if (pathname === '/api/admin/content') {
      if (req.method === 'GET') {
        if (!authorize(req, res)) return
        return send(res, 200, {
          ok: true, palette: content.palette(), sections: content.list(), pages: content.pageList(), deletedPages: content.deletedList(),
          letters: content.letters(), terms: content.publicTerms(), tariffs: content.listTariffs(),
          tariffIntro: content.publicTariffIntro(), intro: content.publicIntro(), privacy: content.privacyDoc(),
          videos: content.listVideos(),
        })
      }
      if (req.method === 'POST') {
        if (!authorize(req, res, { write: true })) return
        const r = await content.create(await readJson(req))
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', `добавлено окно «${r.section.title}» (${r.section.key}) в раздел «${r.section.page}»`)
        return send(res, 201, { ok: true, section: r.section })
      }
      throw new HttpError(405, 'method_not_allowed')
    }

    const sectionOne = /^\/api\/admin\/content\/([a-z][a-z0-9-]{1,40})$/.exec(pathname)
    if (sectionOne) {
      const key = sectionOne[1]
      if (req.method === 'PUT') {
        if (!authorize(req, res, { write: true })) return
        const r = await content.update(key, await readJson(req))
        if (r.notFound) throw new HttpError(404, 'not_found', 'Раздел не найден')
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', `изменено окно «${r.section.title}» (${key})`)
        return send(res, 200, { ok: true, section: r.section })
      }
      if (req.method === 'DELETE') {
        if (!authorize(req, res, { write: true })) return
        const r = await content.remove(key)
        if (r.notFound) throw new HttpError(404, 'not_found', 'Раздел не найден')
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', `удалено окно (${key})`)
        return send(res, 200, { ok: true })
      }
      throw new HttpError(405, 'method_not_allowed')
    }

    // ───────── глоссарий, тарифы, вступление, политика и картинки ─────────
    const termsOne = /^\/api\/admin\/terms\/(.{1,3})$/.exec(decodedPath)
    if (termsOne) {
      if (req.method !== 'PUT') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const r = await content.updateTerms(termsOne[1], await readJson(req))
      if (r.notFound) throw new HttpError(404, 'not_found', 'Такой буквы в алфавите сайта нет')
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', `обновлены термины глоссария: «${termsOne[1]}» (${r.terms.length})`)
      return send(res, 200, { ok: true, letter: termsOne[1], terms: r.terms })
    }

    if (pathname === '/api/admin/tariffs') {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const r = await content.createTariff(await readJson(req))
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', `добавлен тариф «${r.tariff.title}» (${r.tariff.key})`)
      return send(res, 201, { ok: true, tariff: r.tariff })
    }

    const tariffOne = /^\/api\/admin\/tariffs\/([a-z][a-z0-9-]{1,40})$/.exec(pathname)
    if (tariffOne) {
      if (req.method === 'PUT') {
        if (!authorize(req, res, { write: true })) return
        const r = await content.updateTariff(tariffOne[1], await readJson(req))
        if (r.notFound) throw new HttpError(404, 'not_found', 'Такого тарифа нет')
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', `изменён тариф «${r.tariff.title}» (${r.tariff.key})`)
        return send(res, 200, { ok: true, tariff: r.tariff })
      }
      if (req.method === 'DELETE') {
        if (!authorize(req, res, { write: true })) return
        const r = await content.removeTariff(tariffOne[1])
        if (r.notFound) throw new HttpError(404, 'not_found', 'Такого тарифа нет')
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', `удалён тариф (${tariffOne[1]})`)
        return send(res, 200, { ok: true })
      }
      throw new HttpError(405, 'method_not_allowed')
    }

    if (pathname === '/api/admin/tariff-intro') {
      if (req.method !== 'PUT') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const r = await content.updateTariffIntro(await readJson(req))
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', `изменён текст раздела «Тарифы»${r.tariffIntro.photo ? ' (своё фото)' : ''}`)
      return send(res, 200, { ok: true, tariffIntro: r.tariffIntro })
    }

    // ───────── видео: список, загрузка, замена, обложка, описание и удаление ─────────
    if (pathname === '/api/admin/videos') {
      if (req.method === 'GET') {
        if (!authorize(req, res)) return
        return send(res, 200, { ok: true, videos: content.listVideos() })
      }
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      if (declaredVideoTooLarge(req)) return videoTooLarge(res)
      const r = await content.addVideo(req, { filename: videoFileName(req), mime: req.headers['content-type'] })
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', `загружено видео «${r.video.title}» (${r.video.id}, ${Math.round(r.size / 1024)} КБ)`)
      return send(res, 201, { ok: true, video: r.video })
    }

    if (pathname === '/api/admin/videos-order') {
      if (req.method !== 'PUT') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const r = await content.reorderVideos(await readJson(req))
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', 'изменён порядок видео')
      return send(res, 200, { ok: true, videos: r.videos })
    }

    const videoPoster = /^\/api\/admin\/videos\/([a-z0-9][a-z0-9-]{0,30})\/poster$/.exec(pathname)
    if (videoPoster) {
      if (!authorize(req, res, { write: true })) return
      if (req.method === 'PUT') {
        const body = await readJson(req)
        const r = await content.setVideoPoster(videoPoster[1], body?.dataUrl)
        if (r.notFound) throw new HttpError(404, 'not_found', 'Видео не найдено')
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', `загружена обложка видео (${videoPoster[1]})`)
        return send(res, 200, { ok: true, video: r.video, url: r.url })
      }
      if (req.method === 'DELETE') {
        const r = await content.removeVideoPoster(videoPoster[1])
        if (r.notFound) throw new HttpError(404, 'not_found', 'Видео не найдено')
        log('log', `убрана обложка видео (${videoPoster[1]})`)
        return send(res, 200, { ok: true, video: r.video })
      }
      throw new HttpError(405, 'method_not_allowed')
    }

    const videoFileOne = /^\/api\/admin\/videos\/([a-z0-9][a-z0-9-]{0,30})\/file$/.exec(pathname)
    if (videoFileOne) {
      if (req.method !== 'PUT') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      if (declaredVideoTooLarge(req)) return videoTooLarge(res)
      const r = await content.replaceVideo(videoFileOne[1], req, { filename: videoFileName(req), mime: req.headers['content-type'] })
      if (r.notFound) throw new HttpError(404, 'not_found', 'Видео не найдено')
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', `заменён видеофайл (${r.video.id}, ${Math.round(r.size / 1024)} КБ)`)
      return send(res, 200, { ok: true, video: r.video })
    }

    const videoOne = /^\/api\/admin\/videos\/([a-z0-9][a-z0-9-]{0,30})$/.exec(pathname)
    if (videoOne) {
      if (req.method === 'PUT') {
        if (!authorize(req, res, { write: true })) return
        const r = await content.updateVideo(videoOne[1], await readJson(req))
        if (r.notFound) throw new HttpError(404, 'not_found', 'Видео не найдено')
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', `изменено видео «${r.video.title}» (${videoOne[1]})`)
        return send(res, 200, { ok: true, video: r.video })
      }
      if (req.method === 'DELETE') {
        if (!authorize(req, res, { write: true })) return
        const r = await content.removeVideo(videoOne[1])
        if (r.notFound) throw new HttpError(404, 'not_found', 'Видео не найдено')
        log('log', `удалено видео (${videoOne[1]})`)
        return send(res, 200, { ok: true })
      }
      throw new HttpError(405, 'method_not_allowed')
    }

    if (pathname === '/api/admin/media') {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const body = await readJson(req)
      const r = await content.saveMedia(String(body?.name || ''), body?.dataUrl)
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', `загружена картинка ${r.url} (${Math.round((Buffer.byteLength(String(body?.dataUrl || '')) * 3) / 4 / 1024)} КБ)`)
      return send(res, 201, { ok: true, url: r.url })
    }

    if (pathname === '/api/admin/intro') {
      if (req.method !== 'PUT') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const r = await content.updateIntro(await readJson(req))
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', 'изменён приветственный блок')
      return send(res, 200, { ok: true, intro: r.intro })
    }

    if (pathname === '/api/admin/privacy') {
      if (req.method !== 'PUT') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const r = await content.updatePrivacy(await readJson(req))
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', 'изменена политика обработки персональных данных')
      return send(res, 200, { ok: true, privacy: r.privacy })
    }

    if (pathname === '/api/admin/sections-order') {
      if (req.method !== 'PUT') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const r = await content.reorderSections(await readJson(req))
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', 'изменён порядок окон-разделов на сайте')
      return send(res, 200, { ok: true })
    }

    if (pathname === '/api/admin/tariffs-order') {
      if (req.method !== 'PUT') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const r = await content.reorderTariffs(await readJson(req))
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', 'изменён порядок тарифов')
      return send(res, 200, { ok: true })
    }

    // ───────── история изменений блоков: просмотр, версия, оригинал ─────────
    const historyRestore = /^\/api\/admin\/history\/([^/]+)\/restore-original$/.exec(decodedPath)
    if (historyRestore) {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const r = await content.restoreOriginal(historyRestore[1])
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', `блок возвращён к оригиналу (${historyRestore[1]})`)
      return send(res, 200, { ok: true })
    }
    const historyOne = /^\/api\/admin\/history\/([^/]+)\/restore$/.exec(decodedPath)
    if (historyOne) {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const body = await readJson(req)
      const r = await content.restoreVersion(historyOne[1], Number(body?.ts))
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      log('log', `блок восстановлен из истории (${historyOne[1]}, ${new Date(Number(body?.ts)).toLocaleString('ru-RU')})`)
      return send(res, 200, { ok: true })
    }
    const historyView = /^\/api\/admin\/history\/([^/]+)$/.exec(decodedPath)
    if (historyView) {
      if (req.method !== 'GET') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: false })) return
      const r = content.historyOf(historyView[1])
      if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
      return send(res, 200, { ok: true, key: r.key, versions: r.versions })
    }

    // ───────── разделы страницы: порядок, названия, скрытие, удаление и восстановление ─────────
    const pageRestore = /^\/api\/admin\/pages\/([a-z][a-z0-9-]{1,40})\/restore$/.exec(pathname)
    if (pageRestore) {
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed')
      if (!authorize(req, res, { write: true })) return
      const r = await content.restorePage(pageRestore[1])
      if (r.notFound) throw new HttpError(404, 'not_found', 'Раздел не найден среди удалённых')
      log('log', `раздел страницы восстановлен (${r.page.key})`)
      return send(res, 200, { ok: true, page: r.page })
    }

    if (pathname === '/api/admin/pages') {
      if (req.method === 'PUT') {
        if (!authorize(req, res, { write: true })) return
        const r = await content.reorderPages(await readJson(req))
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', 'изменён порядок разделов страницы')
        return send(res, 200, { ok: true, pages: r.pages })
      }
      if (req.method === 'POST') { // «Добавить раздел» в панели
        if (!authorize(req, res, { write: true })) return
        const r = await content.createPage(await readJson(req))
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', `добавлен раздел страницы «${r.page.title}» (${r.page.key})`)
        return send(res, 201, { ok: true, page: r.page })
      }
      throw new HttpError(405, 'method_not_allowed')
    }

    const pageOne = /^\/api\/admin\/pages\/([a-z][a-z0-9-]{1,40})$/.exec(pathname)
    if (pageOne) {
      const key = pageOne[1]
      if (req.method === 'PUT') {
        if (!authorize(req, res, { write: true })) return
        const r = await content.updatePage(key, await readJson(req))
        if (r.notFound) throw new HttpError(404, 'not_found', 'Раздел страницы не найден')
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', `изменён раздел страницы (${key})`)
        return send(res, 200, { ok: true, page: r.page })
      }
      if (req.method === 'DELETE') {
        if (!authorize(req, res, { write: true })) return
        const r = await content.removePage(key)
        if (r.notFound) throw new HttpError(404, 'not_found', 'Раздел страницы не найден')
        if (!r.ok) return send(res, 400, { ok: false, error: 'validation', fields: r.errors })
        log('log', `раздел страницы удалён (${key})`)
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
    if (pathname === '/api/content') {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed')
      return send(res, 200, {
        ok: true,
        sections: content.publicAll(), pages: content.publicPages(),
        terms: content.publicTerms(), tariffs: content.publicTariffs(),
        tariffIntro: content.publicTariffIntro(), intro: content.publicIntro(),
        privacy: content.privacyDoc(), // политика ПДн: страница /privacy рисуется из этих данных
        videos: content.publicVideos(), // список видео для окна «Видео» (загруженные из панели и из сборки)
        updatedAt: content.updatedAt(), // меняется при каждой правке в панели; сайт замечает это (GET /api/content-version) и показывает окно «Сайт был обновлен»
      }, corsHeaders(req))
    }
    if (pathname === '/api/content-version') {
      // только метка последней правки в панели: сайт проверяет её раз в несколько секунд и, если она сменилась,
      // показывает окно «Сайт был обновлен». Ответ крошечный — в отличие от всего содержимого (GET /api/content)
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed')
      return send(res, 200, { ok: true, updatedAt: content.updatedAt() }, corsHeaders(req))
    }
    if (pathname === '/api/media') {
      throw new HttpError(405, 'method_not_allowed')
    }
    const mediaOne = /^\/api\/media\/([a-z0-9-]{1,40}\.(?:png|jpe?g|webp|gif))$/.exec(pathname)
    if (mediaOne) {
      // картинки панели — публичные, как и все картинки сайта: адрес их и не угадать
      const found = content.mediaFile(mediaOne[1])
      if (!found) throw new HttpError(404, 'not_found', 'Картинки нет')
      const etag = `W/"${found.size.toString(16)}-${Math.floor(found.mtimeMs).toString(16)}"`
      if (req.headers['if-none-match'] === etag) return res.writeHead(304, { ETag: etag }).end()
      const buf = fs.readFileSync(found.file)
      res.writeHead(200, { 'Content-Type': found.type, 'Content-Length': buf.length, 'Cache-Control': 'no-cache', ETag: etag })
      return req.method === 'HEAD' ? res.end() : res.end(buf)
    }
    if (pathname === '/api/videos') {
      throw new HttpError(405, 'method_not_allowed')
    }
    const videoOne = /^\/api\/videos\/([a-z0-9][a-z0-9-]{0,30}\.(?:mp4|webm|mov|m4v|ogv))$/.exec(pathname)
    if (videoOne) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed')
      const found = content.videoFile(videoOne[1])
      if (!found) throw new HttpError(404, 'not_found', 'Видео нет')
      return serveRangeFile(req, res, found, { cacheControl: 'no-cache' })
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
      // старый адрес страницы политики: HTML-файла больше нет — политика теперь
      // обычная страница сайта /privacy, текст приходит в неё из /api/content
      if (pathname === '/privacy.html' && (req.method === 'GET' || req.method === 'HEAD')) {
        res.writeHead(301, { Location: '/privacy', 'Cache-Control': 'no-cache' })
        return res.end()
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method_not_allowed')
      return await serveStatic(req, res, pathname)
    } catch (err) {
      if (res.headersSent) return res.destroy()
      const status = err instanceof HttpError ? err.status : 500
      if (status === 500) log('error', `необработанная ошибка: ${err?.stack || err}`)
      const extra = status === 405 ? { Allow: req.url?.startsWith('/api/enroll') ? 'POST, OPTIONS' : req.url?.startsWith('/api/admin/') ? 'GET, HEAD, POST, PUT, PATCH, DELETE' : 'GET, HEAD' } : status === 413 ? { Connection: 'close' } : {}
      const asApi = req.url?.startsWith('/api')
      return asApi
        ? send(res, status, { ok: false, error: err instanceof HttpError ? err.code : 'internal_error', ...(err instanceof HttpError && err.message !== err.code ? { message: err.message } : {}) }, { ...corsHeaders(req), ...extra })
        : send(res, status, status === 500 ? 'Внутренняя ошибка сервера' : status === 405 ? 'Метод не поддерживается' : 'Некорректный запрос', extra)
    }
  }

  return { handler, store, content, channels: notifier.channels, // stop останавливает таймеры и возвращает промис: когда он выполнен, все записи (в том числе история изменений) уже на диске
    stop: () => { enrollLimiter.stop(); authLimiter.stop(); sessions.stop(); return content.flush() } }
}
