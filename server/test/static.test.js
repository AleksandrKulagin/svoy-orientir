// Тесты раздачи сайта (папка dist):  npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { parseRange } from '../static.js'
import { startApp, tmpDir, raw } from './helpers.js'

const VIDEO_NAME = 'Проба 1. Тяни-тяни.mp4'
const VIDEO = crypto.randomBytes(3 * 1024 * 1024 + 123) // 3 МБ случайных данных — «видео»
const JS = Buffer.from('console.log("привет");\n'.repeat(400))

// Готовая «сборка сайта» во временной папке. Рядом с dist кладём secret.txt — его раздавать нельзя ни при каких адресах.
function makeDist() {
  const root = tmpDir('svoy-site-')
  const dist = path.join(root, 'dist')
  fs.mkdirSync(path.join(dist, 'assets'), { recursive: true })
  fs.mkdirSync(path.join(dist, 'videos'), { recursive: true })
  fs.mkdirSync(path.join(dist, 'fonts'), { recursive: true })
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html lang="ru"><body><div id="root"></div>' + '<!-- подпись -->'.repeat(100) + '</body></html>')
  fs.writeFileSync(path.join(dist, 'assets', 'index-abc123.js'), JS)
  fs.writeFileSync(path.join(dist, 'assets', 'index-abc123.css'), 'body{margin:0}\n'.repeat(200))
  fs.writeFileSync(path.join(dist, 'fonts', 'f.woff2'), crypto.randomBytes(2000))
  fs.writeFileSync(path.join(dist, 'favicon.ico'), crypto.randomBytes(500))
  fs.writeFileSync(path.join(dist, 'videos', VIDEO_NAME), VIDEO)
  fs.writeFileSync(path.join(dist, '.hidden'), 'скрытый файл')
  fs.writeFileSync(path.join(root, 'secret.txt'), 'СЕКРЕТ')
  return { root, dist }
}

async function site(t) {
  const { root, dist } = makeDist()
  const s = await startApp({ distDir: dist })
  t.after(async () => { await s.close(); fs.rmSync(root, { recursive: true, force: true }) })
  return s
}

test('parseRange: разные формы заголовка Range', () => {
  assert.deepEqual(parseRange('bytes=0-99', 1000), { start: 0, end: 99 })
  assert.deepEqual(parseRange('bytes=900-', 1000), { start: 900, end: 999 })
  assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 })
  assert.deepEqual(parseRange('bytes=0-99999', 1000), { start: 0, end: 999 }, 'конец за пределами файла обрезается')
  assert.deepEqual(parseRange('bytes=-5000', 1000), { start: 0, end: 999 })
  assert.equal(parseRange('bytes=1000-', 1000), 'unsatisfiable')
  assert.equal(parseRange('bytes=500-100', 1000), 'unsatisfiable')
  assert.equal(parseRange('bytes=-0', 1000), 'unsatisfiable')
  for (const weird of ['', 'bytes=', 'bytes=-', 'items=0-5', 'bytes=0-5,10-20', 'bytes=a-b', undefined]) assert.equal(parseRange(weird, 1000), null, String(weird))
})

test('главная страница: index.html, без кэша, с заголовками безопасности', async (t) => {
  const s = await site(t)
  const r = await raw(s.url, { path: '/' })
  assert.equal(r.status, 200)
  assert.match(r.headers['content-type'], /^text\/html; charset=utf-8/)
  assert.equal(r.headers['cache-control'], 'no-cache')
  assert.equal(r.headers['x-content-type-options'], 'nosniff')
  assert.ok(r.body.toString().includes('<div id="root">'))
  assert.equal((await raw(s.url, { path: '/index.html' })).status, 200)
})

test('кэширование: файлы с хэшем — на год, остальное — на сутки; ETag даёт 304', async (t) => {
  const s = await site(t)
  const js = await raw(s.url, { path: '/assets/index-abc123.js' })
  assert.equal(js.headers['cache-control'], 'public, max-age=31536000, immutable')
  assert.match(js.headers['content-type'], /^text\/javascript/)
  assert.equal((await raw(s.url, { path: '/fonts/f.woff2' })).headers['cache-control'], 'public, max-age=86400')
  assert.equal((await raw(s.url, { path: '/fonts/f.woff2' })).headers['content-type'], 'font/woff2')

  const first = await raw(s.url, { path: '/favicon.ico' })
  assert.ok(first.headers.etag)
  const again = await raw(s.url, { path: '/favicon.ico', headers: { 'If-None-Match': first.headers.etag } })
  assert.equal(again.status, 304)
  assert.equal(again.body.length, 0)
  const changed = await raw(s.url, { path: '/favicon.ico', headers: { 'If-None-Match': 'W/"other"' } })
  assert.equal(changed.status, 200)
})

test('gzip: текст сжимается, бинарные файлы — нет; без запроса сжатия отдаётся как есть', async (t) => {
  const s = await site(t)
  const gz = await raw(s.url, { path: '/assets/index-abc123.js', headers: { 'Accept-Encoding': 'gzip, br' } })
  assert.equal(gz.headers['content-encoding'], 'gzip')
  assert.equal(gz.headers.vary, 'Accept-Encoding')
  assert.ok(gz.body.length < JS.length / 4)
  assert.deepEqual(zlib.gunzipSync(gz.body), JS)
  assert.equal(Number(gz.headers['content-length']), gz.body.length)

  const plain = await raw(s.url, { path: '/assets/index-abc123.js' })
  assert.equal(plain.headers['content-encoding'], undefined)
  assert.deepEqual(plain.body, JS)

  const font = await raw(s.url, { path: '/fonts/f.woff2', headers: { 'Accept-Encoding': 'gzip' } })
  assert.equal(font.headers['content-encoding'], undefined)

  const cond = await raw(s.url, { path: '/assets/index-abc123.js', headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': gz.headers.etag } })
  assert.equal(cond.status, 304, 'ETag сжатой версии тоже понимается')
})

test('видео: Range-запросы (перемотка) отдают ровно запрошенные байты', async (t) => {
  const s = await site(t)
  const p = '/videos/' + encodeURIComponent(VIDEO_NAME) // кириллица в имени файла
  const whole = await raw(s.url, { path: p })
  assert.equal(whole.status, 200)
  assert.equal(whole.headers['content-type'], 'video/mp4')
  assert.equal(whole.headers['accept-ranges'], 'bytes')
  assert.equal(Number(whole.headers['content-length']), VIDEO.length)
  assert.ok(whole.body.equals(VIDEO))

  const head = await raw(s.url, { path: p, headers: { Range: 'bytes=0-1023' } })
  assert.equal(head.status, 206)
  assert.equal(head.headers['content-range'], `bytes 0-1023/${VIDEO.length}`)
  assert.equal(Number(head.headers['content-length']), 1024)
  assert.ok(head.body.equals(VIDEO.subarray(0, 1024)))

  const mid = await raw(s.url, { path: p, headers: { Range: 'bytes=1000000-1999999' } })
  assert.equal(mid.status, 206)
  assert.ok(mid.body.equals(VIDEO.subarray(1000000, 2000000)))

  const tail = await raw(s.url, { path: p, headers: { Range: `bytes=${VIDEO.length - 500}-` } })
  assert.ok(tail.body.equals(VIDEO.subarray(-500)))
  const last = await raw(s.url, { path: p, headers: { Range: 'bytes=-500' } })
  assert.ok(last.body.equals(VIDEO.subarray(-500)))

  const bad = await raw(s.url, { path: p, headers: { Range: `bytes=${VIDEO.length}-` } })
  assert.equal(bad.status, 416)
  assert.equal(bad.headers['content-range'], `bytes */${VIDEO.length}`)

  const multi = await raw(s.url, { path: p, headers: { Range: 'bytes=0-5,10-20' } })
  assert.equal(multi.status, 200, 'несколько диапазонов не поддерживаем — отдаём файл целиком')

  const stale = await raw(s.url, { path: p, headers: { Range: 'bytes=0-99', 'If-Range': 'W/"stale"' } })
  assert.equal(stale.status, 200, 'If-Range не совпал — файл изменился, отдаём целиком')
  const fresh = await raw(s.url, { path: p, headers: { Range: 'bytes=0-99', 'If-Range': whole.headers.etag } })
  assert.equal(fresh.status, 206)

  const h = await raw(s.url, { method: 'HEAD', path: p })
  assert.equal(h.status, 200)
  assert.equal(h.body.length, 0)
  assert.equal(Number(h.headers['content-length']), VIDEO.length)
})

test('закрытое соединение посреди скачивания не роняет сервер', async (t) => {
  const s = await site(t)
  const p = '/videos/' + encodeURIComponent(VIDEO_NAME)
  await new Promise((ok) => {
    const req = import('node:http').then(({ default: http }) => http.get(s.url + p, (res) => { res.once('data', () => { res.destroy(); ok() }) }))
    req.catch(() => ok())
  })
  await new Promise((r) => setTimeout(r, 100))
  assert.equal((await raw(s.url, { path: '/api/health' })).status, 200)
})

test('выйти за пределы папки сайта нельзя ни одним способом', async (t) => {
  const s = await site(t)
  const evil = [
    '/../secret.txt', '/..%2Fsecret.txt', '/%2e%2e/secret.txt', '/%2e%2e%2fsecret.txt', '/assets/../../secret.txt',
    '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt', '/assets/..%5c..%5csecret.txt', '/%252e%252e/secret.txt',
    '//secret.txt', '/./../secret.txt', '/videos/../../secret.txt',
  ]
  for (const p of evil) {
    const r = await raw(s.url, { path: p })
    assert.ok(!r.body.toString().includes('СЕКРЕТ'), `утечка по адресу ${p}`)
    assert.ok([400, 404].includes(r.status) || r.body.toString().includes('<div id="root">'), `${p} → ${r.status}`)
  }
  assert.equal((await raw(s.url, { path: '/%00' })).status, 400)
  assert.equal((await raw(s.url, { path: '/%E0%A4%A' })).status, 400, 'битая кодировка адреса')
})

test('скрытые файлы не раздаются; неизвестный файл — 404; адрес страницы — index.html', async (t) => {
  const s = await site(t)
  assert.equal((await raw(s.url, { path: '/.hidden' })).status, 404)
  assert.equal((await raw(s.url, { path: '/assets/.env' })).status, 404)
  assert.equal((await raw(s.url, { path: encodeURI('/assets/нет.js') })).status, 404)
  assert.equal((await raw(s.url, { path: encodeURI('/videos/нет.mp4') })).status, 404)
  const spa = await raw(s.url, { path: '/tarify/pro' })
  assert.equal(spa.status, 200)
  assert.ok(spa.body.toString().includes('<div id="root">'))
  assert.equal((await raw(s.url, { path: '/videos/' })).status, 200, 'папка без index.html — не ошибка и не листинг')
  assert.equal((await raw(s.url, { method: 'POST', path: '/' })).status, 405)
  assert.equal((await raw(s.url, { method: 'DELETE', path: '/assets/index-abc123.js' })).status, 405)
})

test('сайт не собран: понятное сообщение вместо пустой страницы', async (t) => {
  const s = await startApp(); t.after(() => s.close())
  const r = await raw(s.url, { path: '/' })
  assert.equal(r.status, 503)
  assert.match(r.body.toString(), /npm run build/)
  assert.equal((await raw(s.url, { path: '/api/health' })).status, 200, 'API при этом работает')
})
