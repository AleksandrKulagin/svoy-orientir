// Тесты раздела «Видео»: список из сборки, загрузка и замена файлов из панели,
// обложки, описания, порядок, удаление и раздача с перемоткой:  npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createContentStore } from '../content.js'
import { startApp, tmpDir, raw } from './helpers.js'

const PW = 'пароль-для-теста'
const open = (opts = {}) => startApp({ env: { ADMIN_PASSWORD: PW }, ...opts })

const pngDataUrl = (fill = 0, size = 32) => {
  const buf = Buffer.alloc(size, fill)
  Buffer.from('89504e470d0a1a0a', 'hex').copy(buf)
  return 'data:image/png;base64,' + buf.toString('base64')
}

async function login(s) {
  const res = await fetch(`${s.url}/api/admin/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: PW }),
  })
  const { csrf } = await res.json()
  const cookie = res.headers.get('set-cookie').split(';')[0]
  return { cookie, csrf }
}

const adminHeaders = (me, more = {}) => ({ Cookie: me.cookie, 'X-Admin-Panel': '1', 'X-CSRF-Token': me.csrf, ...more })

async function callJson(s, me, method, p, body) {
  const res = await fetch(s.url + p, {
    method,
    headers: adminHeaders(me, body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: res.status, json: await res.json().catch(() => null) }
}

// загрузка видео: тело запроса — сам файл, имя — в X-File-Name (как шлёт панель)
const upload = (s, me, method, p, buf, name, type = 'video/mp4') => raw(s.url, {
  method, path: p, body: buf,
  headers: adminHeaders(me, { 'Content-Type': type, 'X-File-Name': encodeURIComponent(name) }),
})

const publicContent = async (s) => (await fetch(`${s.url}/api/content`)).json()

test('видео из папки сборки попадают в список с обложкой и описанием; порядок — по имени с числами', async (t) => {
  const dir = tmpDir('svoy-videos-')
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const videosDir = path.join(dir, 'videos')
  const mediaDir = path.join(dir, 'media')
  fs.mkdirSync(videosDir, { recursive: true })
  fs.writeFileSync(path.join(videosDir, 'Проба 2. Звони.mp4'), 'два')
  fs.writeFileSync(path.join(videosDir, 'Проба 2. Звони.webp'), 'обложка')
  fs.writeFileSync(path.join(videosDir, 'Проба 1. Тяни-тяни.mp4'), 'один')
  fs.writeFileSync(path.join(videosDir, 'Проба 1. Тяни-тяни.webp'), 'обложка')
  fs.writeFileSync(path.join(videosDir, 'Проба 1. Тяни-тяни.txt'), 'Первая строка\r\nВторая строка')

  const store = createContentStore(mediaDir, { log: () => {}, staticVideosDir: videosDir })
  const list = store.publicVideos()
  assert.deepEqual(list.map((v) => v.title), ['Проба 1. Тяни-тяни', 'Проба 2. Звони'])
  assert.equal(list[0].src, '/videos/' + encodeURIComponent('Проба 1. Тяни-тяни.mp4'))
  assert.equal(list[0].poster, '/videos/' + encodeURIComponent('Проба 1. Тяни-тяни.webp'))
  assert.equal(list[0].desc, 'Первая строка\nВторая строка')
  assert.equal(list[1].poster, '/videos/' + encodeURIComponent('Проба 2. Звони.webp'))
  assert.equal(list[1].desc, '')
  assert.equal(store.listVideos()[0].managed, false)
})

test('видео из панели: загрузка, описание, обложка, замена файла, порядок, удаление и раздача с Range', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await login(s)
  const bytes = crypto.randomBytes(300 * 1024)

  // без входа и без CSRF загружать нельзя
  const anon = await raw(s.url, { method: 'POST', path: '/api/admin/videos', headers: { 'X-File-Name': 'a.mp4', 'Content-Type': 'video/mp4' }, body: bytes })
  assert.equal(anon.status, 401)
  const noCsrf = await raw(s.url, { method: 'POST', path: '/api/admin/videos', headers: { Cookie: me.cookie, 'X-Admin-Panel': '1', 'X-File-Name': 'a.mp4', 'Content-Type': 'video/mp4' }, body: bytes })
  assert.equal(noCsrf.status, 403)

  // не видеофайл отклоняется и в список не попадает
  const bad = await upload(s, me, 'POST', '/api/admin/videos', Buffer.from('текст'), 'заметка.txt', 'text/plain')
  assert.equal(bad.status, 400)
  assert.match(JSON.parse(bad.body.toString()).fields.file, /видеофайл/i)
  assert.deepEqual((await publicContent(s)).videos, [])

  // загрузка нового видео
  const first = await upload(s, me, 'POST', '/api/admin/videos', bytes, 'Проба 1. Тяни-тяни.mp4')
  assert.equal(first.status, 201, first.body.toString())
  const v1 = JSON.parse(first.body.toString()).video
  assert.match(v1.id, /^v-[a-z0-9]{10}$/)
  assert.equal(v1.title, 'Проба 1. Тяни-тяни')
  assert.equal(v1.src, `/api/videos/${v1.id}.mp4`)
  assert.equal(v1.poster, null)
  assert.equal(v1.desc, '')
  assert.equal(v1.managed, true)

  // сайт и панель видят видео
  assert.equal((await publicContent(s)).videos[0].src, v1.src)
  const adminList = await callJson(s, me, 'GET', '/api/admin/videos')
  assert.equal(adminList.status, 200)
  assert.equal(adminList.json.videos[0].id, v1.id)

  // видео раздаётся целиком, с HEAD, Range (перемотка), ETag/304 и без выхода за папку
  const whole = await raw(s.url, { path: v1.src })
  assert.equal(whole.status, 200)
  assert.equal(whole.headers['content-type'], 'video/mp4')
  assert.equal(whole.headers['accept-ranges'], 'bytes')
  assert.equal(Number(whole.headers['content-length']), bytes.length)
  assert.ok(whole.body.equals(bytes))

  const part = await raw(s.url, { path: v1.src, headers: { Range: 'bytes=100-599' } })
  assert.equal(part.status, 206)
  assert.equal(part.headers['content-range'], `bytes 100-599/${bytes.length}`)
  assert.ok(part.body.equals(bytes.subarray(100, 600)))

  const stale = await raw(s.url, { path: v1.src, headers: { Range: 'bytes=0-9', 'If-Range': 'W/"stale"' } })
  assert.equal(stale.status, 200)

  const head = await raw(s.url, { method: 'HEAD', path: v1.src })
  assert.equal(head.status, 200)
  assert.equal(head.body.length, 0)

  const again = await raw(s.url, { path: v1.src, headers: { 'If-None-Match': whole.headers.etag } })
  assert.equal(again.status, 304)

  assert.equal((await raw(s.url, { path: '/api/videos/' + encodeURIComponent('нет.mp4') })).status, 404)
  assert.equal((await raw(s.url, { path: '/api/videos/..%2Fcontent.json' })).status, 404)

  // название и описание
  const longDesc = 'я'.repeat(5001)
  assert.equal((await callJson(s, me, 'PUT', `/api/admin/videos/${v1.id}`, { desc: longDesc })).status, 400)
  assert.equal((await callJson(s, me, 'PUT', `/api/admin/videos/${v1.id}`, { title: '   ' })).status, 400)
  const upd = await callJson(s, me, 'PUT', `/api/admin/videos/${v1.id}`, { title: 'Тяни-тяни', desc: 'Первая строка\r\nВторая строка' })
  assert.equal(upd.status, 200)
  assert.equal(upd.json.video.title, 'Тяни-тяни')
  assert.equal(upd.json.video.desc, 'Первая строка\nВторая строка')
  assert.equal((await publicContent(s)).videos[0].desc, 'Первая строка\nВторая строка')

  // обложка
  const poster = await callJson(s, me, 'PUT', `/api/admin/videos/${v1.id}/poster`, { dataUrl: pngDataUrl(7) })
  assert.equal(poster.status, 200, JSON.stringify(poster.json))
  assert.equal(poster.json.video.poster, `/api/media/video-${v1.id}.png`)
  const posterRes = await raw(s.url, { path: poster.json.video.poster })
  assert.equal(posterRes.status, 200)
  assert.equal(posterRes.body.length, 32)
  assert.equal((await publicContent(s)).videos[0].poster, poster.json.video.poster)

  // замена файла: id, название, описание и обложка остаются, старый файл удаляется
  const webm = crypto.randomBytes(120 * 1024)
  const replaced = await upload(s, me, 'PUT', `/api/admin/videos/${v1.id}/file`, webm, 'Новая версия.webm', 'video/webm')
  assert.equal(replaced.status, 200, replaced.body.toString())
  const v1b = JSON.parse(replaced.body.toString()).video
  assert.equal(v1b.id, v1.id)
  assert.equal(v1b.title, 'Тяни-тяни')
  assert.equal(v1b.desc, 'Первая строка\nВторая строка')
  assert.equal(v1b.poster, `/api/media/video-${v1.id}.png`)
  assert.equal(v1b.src, `/api/videos/${v1.id}.webm`)
  assert.equal((await raw(s.url, { path: v1.src })).status, 404, 'старый файл удалён')
  const fresh = await raw(s.url, { path: v1b.src })
  assert.ok(fresh.body.equals(webm))

  // карточка окна «Видео» сохраняется без текста (панель его для видео не отправляет) и не задевает ролики
  const adminContent = (await callJson(s, me, 'GET', '/api/admin/content')).json
  const videoWindow = adminContent.sections.find((x) => x.key === 'video')
  const winSave = await callJson(s, me, 'PUT', '/api/admin/content/video', { title: videoWindow.title, color: videoWindow.color, page: videoWindow.page })
  assert.equal(winSave.status, 200, JSON.stringify(winSave.json))
  assert.equal((await publicContent(s)).videos[0].id, v1.id)

  // второе видео и порядок
  const second = await upload(s, me, 'POST', '/api/admin/videos', crypto.randomBytes(2048), 'Второе.mp4')
  assert.equal(second.status, 201)
  const v2 = JSON.parse(second.body.toString()).video
  const order = await callJson(s, me, 'PUT', '/api/admin/videos-order', { order: [v2.id, v1.id] })
  assert.equal(order.status, 200)
  assert.deepEqual(order.json.videos.map((v) => v.id), [v2.id, v1.id])
  assert.deepEqual((await publicContent(s)).videos.map((v) => v.id), [v2.id, v1.id])
  assert.equal((await callJson(s, me, 'PUT', '/api/admin/videos-order', { order: [v1.id] })).status, 400)

  // убрали обложку — файл удалён
  const noPoster = await callJson(s, me, 'DELETE', `/api/admin/videos/${v1.id}/poster`)
  assert.equal(noPoster.status, 200)
  assert.equal(noPoster.json.video.poster, null)
  assert.equal((await raw(s.url, { path: poster.json.video.poster })).status, 404)

  // удаление видео убирает файл с сервера
  const del = await callJson(s, me, 'DELETE', `/api/admin/videos/${v1.id}`)
  assert.equal(del.status, 200)
  assert.equal((await raw(s.url, { path: v1b.src })).status, 404)
  assert.deepEqual((await publicContent(s)).videos.map((v) => v.id), [v2.id])
  assert.equal((await callJson(s, me, 'DELETE', `/api/admin/videos/${v1.id}`)).status, 404)

  // после перезапуска список и файл на месте
  await s.app.content.flush()
  const reopened = createContentStore(path.join(s.config.dataDir), { log: () => {} })
  assert.deepEqual(reopened.publicVideos().map((v) => ({ id: v.id, src: v.src, title: v.title })), [{ id: v2.id, src: v2.src, title: 'Второе' }])
  assert.ok(fs.existsSync(path.join(s.config.dataDir, 'videos', `${v2.id}.mp4`)))
})

test('старые видео из dist/videos остаются на сайте, пока панель их не удалит; правка и удаление не трогают файл сборки', async (t) => {
  const root = tmpDir('svoy-video-site-')
  const dist = path.join(root, 'dist')
  fs.mkdirSync(path.join(dist, 'videos'), { recursive: true })
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html lang="ru"><body><div id="root"></div></body></html>')
  const videoFile = path.join(dist, 'videos', 'Проба 1. Тяни-тяни.mp4')
  fs.writeFileSync(videoFile, crypto.randomBytes(4096))
  fs.writeFileSync(path.join(dist, 'videos', 'Проба 1. Тяни-тяни.txt'), 'Старое описание')
  fs.writeFileSync(path.join(dist, 'videos', 'Проба 1. Тяни-тяни.webp'), 'постер')
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))

  const s = await open({ distDir: dist })
  t.after(() => s.close())
  const me = await login(s)
  const list = (await publicContent(s)).videos
  assert.equal(list.length, 1)
  assert.equal(list[0].title, 'Проба 1. Тяни-тяни')
  assert.equal(list[0].desc, 'Старое описание')
  assert.equal(list[0].poster, '/videos/' + encodeURIComponent('Проба 1. Тяни-тяни.webp'))
  assert.equal((await callJson(s, me, 'GET', '/api/admin/videos')).json.videos[0].managed, false)

  // правка названия и описания сохраняется в data/content.json
  assert.equal((await callJson(s, me, 'PUT', `/api/admin/videos/${list[0].id}`, { title: 'Проба 1', desc: 'Новое описание' })).status, 200)
  assert.equal((await publicContent(s)).videos[0].title, 'Проба 1')
  assert.equal((await publicContent(s)).videos[0].desc, 'Новое описание')

  // исходный файл сборки продолжает раздаваться по старому адресу
  assert.equal((await raw(s.url, { path: '/videos/' + encodeURIComponent('Проба 1. Тяни-тяни.mp4'), headers: { Range: 'bytes=0-9' } })).status, 206)

  // удаление из панели убирает ролик с сайта, но файл в dist остаётся
  assert.equal((await callJson(s, me, 'DELETE', `/api/admin/videos/${list[0].id}`)).status, 200)
  assert.deepEqual((await publicContent(s)).videos, [])
  assert.ok(fs.existsSync(videoFile))
  assert.equal((await raw(s.url, { path: '/videos/' + encodeURIComponent('Проба 1. Тяни-тяни.mp4') })).status, 200)
})
