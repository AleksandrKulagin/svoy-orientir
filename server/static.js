// Раздача собранного сайта (папка dist) без сторонних библиотек.
//  • Range-запросы — без них в браузере не работает перемотка видео;
//  • ETag + 304, правильные Cache-Control (файлы с хэшем в имени кэшируются на год, index.html — никогда);
//  • gzip для текстовых файлов; защита от выхода за пределы dist и от раздачи «скрытых» файлов (.env и т.п.);
//  • сайт одностраничный: адрес без расширения, которого нет в dist, отдаёт index.html.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.xml': 'application/xml; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.mp4': 'video/mp4', '.m4v': 'video/x-m4v', '.webm': 'video/webm', '.mov': 'video/quicktime', '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg', '.pdf': 'application/pdf',
}
const COMPRESSIBLE = /^(text\/|application\/(json|xml)|image\/svg)/
const GZIP_MIN = 1024

export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec((header || '').trim())   // несколько диапазонов не поддерживаем — отдаём файл целиком
  if (!m || (m[1] === '' && m[2] === '')) return null
  let start, end
  if (m[1] === '') {                 // «последние N байт»
    const n = Number(m[2])
    if (n === 0) return 'unsatisfiable'
    start = Math.max(0, size - n); end = size - 1
  } else {
    start = Number(m[1]); end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
  }
  if (start >= size || start > end) return 'unsatisfiable'
  return { start, end }
}

// Отдача одного файла с поддержкой Range, ETag и 304 — для видео из панели (/api/videos/…).
// Устроена так же, как раздача файлов сайта, но без gzip и без «красивых адресов».
export function serveRangeFile(req, res, { file, size, mtimeMs, mtime, type }, { cacheControl = 'no-cache' } = {}) {
  const etag = `W/"${size.toString(16)}-${Math.floor(mtimeMs).toString(16)}"`
  const lastModified = mtime.toUTCString()
  const headers = { 'Content-Type': type, 'Cache-Control': cacheControl, 'Last-Modified': lastModified, 'Accept-Ranges': 'bytes' }

  const inm = req.headers['if-none-match']
  const notModified = inm
    ? inm.split(',').some((t) => { const v = t.trim().replace(/-gz"$/, '"'); return v === etag || v === '*' })
    : req.headers['if-modified-since'] && Date.parse(req.headers['if-modified-since']) >= Math.floor(mtimeMs / 1000) * 1000
  if (notModified) {
    res.writeHead(304, { ...headers, ETag: etag })
    return res.end()
  }

  const head = req.method === 'HEAD'
  let range = null
  if (req.headers.range) {
    const ifRange = req.headers['if-range']
    if (!ifRange || ifRange === etag || ifRange === lastModified) range = parseRange(req.headers.range, size)
  }
  if (range === 'unsatisfiable') {
    res.writeHead(416, { 'Content-Range': `bytes */${size}`, 'Content-Type': 'text/plain; charset=utf-8' })
    return res.end()
  }
  if (range) {
    res.writeHead(206, { ...headers, ETag: etag, 'Content-Range': `bytes ${range.start}-${range.end}/${size}`, 'Content-Length': range.end - range.start + 1 })
    return head ? res.end() : pipeFile(res, file, range)
  }

  res.writeHead(200, { ...headers, ETag: etag, 'Content-Length': size })
  return head ? res.end() : pipeFile(res, file, null)
}

export function createStatic(distDir, { cacheControl: forcedCache } = {}) {
  const root = path.resolve(distDir)
  const gzCache = new Map() // `${путь}:${mtime}:${размер}` -> Buffer (небольшой кэш, чтобы не сжимать на каждый запрос)

  const cacheControl = (rel) => {
    if (forcedCache) return forcedCache
    if (rel === 'index.html') return 'no-cache'
    if (rel.startsWith('assets/')) return 'public, max-age=31536000, immutable' // Vite кладёт хэш в имя файла
    return 'public, max-age=86400'
  }

  async function resolve(pathname) {
    let decoded
    try { decoded = decodeURIComponent(pathname) } catch { return { status: 400 } }
    if (decoded.includes('\0') || decoded.includes('\\')) return { status: 400 }
    const segments = decoded.split('/').filter(Boolean)
    if (segments.some((s) => s === '..' || s.startsWith('.'))) return { status: 404 }
    const wanted = path.join(root, ...segments)
    if (wanted !== root && !wanted.startsWith(root + path.sep)) return { status: 404 }

    let st = await fsp.stat(wanted).catch(() => null)
    let file = wanted
    if (st?.isDirectory()) { file = path.join(wanted, 'index.html'); st = await fsp.stat(file).catch(() => null) }
    if (st?.isFile()) return { file, st }

    // нет такого файла: «адрес страницы» (без расширения) отдаёт index.html, «адрес файла» — честный 404
    if (!path.extname(segments[segments.length - 1] || '')) {
      const index = path.join(root, 'index.html')
      const ist = await fsp.stat(index).catch(() => null)
      if (ist?.isFile()) return { file: index, st: ist }
    }
    return { status: 404 }
  }

  return async function serve(req, res, pathname) {
    const found = await resolve(pathname)
    if (!found.file) {
      if (found.status === 404 && !fs.existsSync(path.join(root, 'index.html')) && (pathname === '/' || !path.extname(pathname))) {
        res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
        return res.end('Сайт ещё не собран: выполните «npm run build» и перезапустите сервер.')
      }
      res.writeHead(found.status, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end(found.status === 400 ? 'Некорректный адрес' : 'Не найдено')
    }

    const { file, st } = found
    const rel = path.relative(root, file).split(path.sep).join('/')
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`
    const lastModified = st.mtime.toUTCString()
    const headers = { 'Content-Type': type, 'Cache-Control': cacheControl(rel), 'Last-Modified': lastModified, 'Accept-Ranges': 'bytes' }

    // 304 — браузер уже имеет свежую копию
    const inm = req.headers['if-none-match']
    const notModified = inm
      ? inm.split(',').some((t) => { const v = t.trim().replace(/-gz"$/, '"'); return v === etag || v === '*' })
      : req.headers['if-modified-since'] && Date.parse(req.headers['if-modified-since']) >= Math.floor(st.mtimeMs / 1000) * 1000
    if (notModified) {
      res.writeHead(304, { ...headers, ETag: etag })
      return res.end()
    }

    const head = req.method === 'HEAD'

    // Range (частичная отдача: перемотка видео, докачка)
    let range = null
    if (req.headers.range) {
      const ifRange = req.headers['if-range']
      if (!ifRange || ifRange === etag || ifRange === lastModified) range = parseRange(req.headers.range, st.size)
    }
    if (range === 'unsatisfiable') {
      res.writeHead(416, { 'Content-Range': `bytes */${st.size}`, 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end()
    }
    if (range) {
      res.writeHead(206, { ...headers, ETag: etag, 'Content-Range': `bytes ${range.start}-${range.end}/${st.size}`, 'Content-Length': range.end - range.start + 1 })
      return head ? res.end() : pipeFile(res, file, range)
    }

    // gzip для текста
    const wantsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '')
    if (wantsGzip && COMPRESSIBLE.test(type) && st.size >= GZIP_MIN && st.size < 5 * 1024 * 1024) {
      const key = `${file}:${st.mtimeMs}:${st.size}`
      let gz = gzCache.get(key)
      if (!gz) {
        gz = await new Promise((ok, fail) => fs.readFile(file, (e, buf) => (e ? fail(e) : zlib.gzip(buf, { level: 9 }, (e2, out) => (e2 ? fail(e2) : ok(out))))))
        if (gzCache.size >= 64) gzCache.delete(gzCache.keys().next().value)
        gzCache.set(key, gz)
      }
      res.writeHead(200, { ...headers, ETag: etag.replace(/"$/, '-gz"'), 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': gz.length })
      return res.end(head ? undefined : gz)
    }

    res.writeHead(200, { ...headers, ETag: etag, ...(COMPRESSIBLE.test(type) ? { Vary: 'Accept-Encoding' } : {}), 'Content-Length': st.size })
    return head ? res.end() : pipeFile(res, file, null)
  }
}

function pipeFile(res, file, range) {
  const stream = fs.createReadStream(file, range ? { start: range.start, end: range.end } : undefined)
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())   // клиент закрыл вкладку/перемотал — не читаем файл зря
  stream.pipe(res)
}
