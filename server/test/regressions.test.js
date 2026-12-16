// Регрессионные тесты: каждая проверка ловит ошибку, которая раньше пряталась в сервере:  npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createContentStore } from '../content.js'
import { startApp, tmpDir, formBody, postJson, raw } from './helpers.js'

const PW = 'пароль-для-теста'
const open = () => startApp({ env: { ADMIN_PASSWORD: PW }, tweak: (c) => { c.enrollLimit.max = 1000 } })

// настоящая PNG-«заглушка» нужного размера: первые байты — подпись PNG, дальше заполнитель
const pngDataUrl = (fill = 0, size = 32) => {
  const buf = Buffer.alloc(size, fill)
  Buffer.from('89504e470d0a1a0a', 'hex').copy(buf)
  return 'data:image/png;base64,' + buf.toString('base64')
}

async function admin(s) {
  const res = await fetch(`${s.url}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: PW }) })
  const { csrf } = await res.json()
  const cookie = res.headers.get('set-cookie').split(';')[0]
  const call = async (method, p, body) => {
    const r = await fetch(s.url + p, {
      method,
      headers: { Cookie: cookie, 'X-Admin-Panel': '1', 'X-CSRF-Token': csrf, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: r.status, json: await r.json().catch(() => null) }
  }
  return { cookie, csrf, call }
}

const publicContent = async (s) => (await fetch(`${s.url}/api/content`)).json()
const dataDirOf = (s) => path.dirname(s.app.content.file)

// ───────── заметки администратора ─────────

test('заметка: до 2000 символов сохраняется (как разрешает поле в панели), 2001 — отклоняется', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  await postJson(s.url, formBody())

  const long = await me.call('PATCH', '/api/admin/applications/1', { note: 'я'.repeat(2000) })
  assert.equal(long.status, 200)
  assert.equal(long.json.item.note.length, 2000)

  const tooLong = await me.call('PATCH', '/api/admin/applications/1', { note: 'я'.repeat(2001) })
  assert.equal(tooLong.status, 400)
  assert.match(tooLong.json.fields.note, /2000/)
})

test('комментарий в заявке посетителя по-прежнему ограничен 500 символами', async (t) => {
  const s = await open(); t.after(() => s.close())
  const res = await postJson(s.url, formBody({ comment: 'я'.repeat(501) }))
  assert.equal(res.status, 400)
})

// ───────── адреса ─────────

test('битое %-экранирование в адресе админ-API — 400, а не 500 (и без входа тоже)', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  for (const p of ['/api/admin/terms/%', '/api/admin/history/%E0%A4%A', '/api/admin/zzz%']) {
    const anon = await raw(s.url, { path: p })
    assert.equal(anon.status, 400, `${p} без входа`)
    const authed = await raw(s.url, { path: p, headers: { Cookie: me.cookie } })
    assert.equal(authed.status, 400, `${p} со входом`)
  }
})

// ───────── картинки ─────────

test('фото раздела «Тарифы» переживает перезапуск сервера', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  const up = await me.call('POST', '/api/admin/media', { name: 'tariffs-photo', dataUrl: pngDataUrl() })
  assert.equal(up.status, 201)
  const set = await me.call('PUT', '/api/admin/tariff-intro', { photo: up.json.url })
  assert.equal(set.status, 200)
  await s.app.content.flush()

  const reopened = createContentStore(dataDirOf(s), { log: () => {} })
  assert.equal(reopened.publicTariffIntro().photo, '/api/media/tariffs-photo.png')
})

test('если файла фото уже нет на диске, после перезапуска остаётся зашитое (а не битая ссылка)', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  const up = await me.call('POST', '/api/admin/media', { name: 'tariffs-photo', dataUrl: pngDataUrl() })
  await me.call('PUT', '/api/admin/tariff-intro', { photo: up.json.url })
  await s.app.content.flush()
  fs.rmSync(path.join(dataDirOf(s), 'media', 'tariffs-photo.png'))

  const reopened = createContentStore(dataDirOf(s), { log: () => {} })
  assert.equal(reopened.publicTariffIntro().photo, null)
})

test('ETag картинки зависит от времени изменения файла, а не только от размера', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  await me.call('POST', '/api/admin/media', { name: 'poster', dataUrl: pngDataUrl(1) })
  const first = (await fetch(`${s.url}/api/media/poster.png`)).headers.get('etag')
  assert.doesNotMatch(first, /NaN/)

  // тот же размер, другое содержимое и время
  await me.call('POST', '/api/admin/media', { name: 'poster', dataUrl: pngDataUrl(2) })
  const file = path.join(dataDirOf(s), 'media', 'poster.png')
  const later = new Date(Date.now() + 60_000)
  fs.utimesSync(file, later, later)
  const second = (await fetch(`${s.url}/api/media/poster.png`)).headers.get('etag')
  assert.notEqual(second, first)

  // старый ETag больше не даёт 304
  const cond = await fetch(`${s.url}/api/media/poster.png`, { headers: { 'If-None-Match': first } })
  assert.equal(cond.status, 200)
  const same = await fetch(`${s.url}/api/media/poster.png`, { headers: { 'If-None-Match': second } })
  assert.equal(same.status, 304)
})

test('убрали картинку в панели — файл удалён и по ссылке больше не открывается', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  const up = await me.call('POST', '/api/admin/media', { name: 'tariffs-photo', dataUrl: pngDataUrl() })
  await me.call('PUT', '/api/admin/tariff-intro', { photo: up.json.url })
  assert.equal((await fetch(`${s.url}/api/media/tariffs-photo.png`)).status, 200)

  const off = await me.call('PUT', '/api/admin/tariff-intro', { photo: null })
  assert.equal(off.status, 200)
  assert.equal((await fetch(`${s.url}/api/media/tariffs-photo.png`)).status, 404)

  // то же для картинок приветственного блока
  const poster = await me.call('POST', '/api/admin/media', { name: 'poster', dataUrl: pngDataUrl() })
  await me.call('PUT', '/api/admin/intro', { poster: poster.json.url })
  assert.equal((await fetch(`${s.url}/api/media/poster.png`)).status, 200)
  await me.call('PUT', '/api/admin/intro', { poster: null })
  assert.equal((await fetch(`${s.url}/api/media/poster.png`)).status, 404)
})

// ───────── история изменений ─────────

test('история: приветственный блок можно вернуть к версии и к оригиналу', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  const original = (await publicContent(s)).intro.hero

  assert.equal((await me.call('PUT', '/api/admin/intro', { hero: 'Первая правка\nвторой абзац' })).status, 200)
  assert.equal((await me.call('PUT', '/api/admin/intro', { hero: 'Вторая правка' })).status, 200)
  assert.deepEqual((await publicContent(s)).intro.hero, ['Вторая правка'])

  const { json } = await me.call('GET', '/api/admin/history/intro')
  const firstEdit = json.versions.find((v) => v.data.hero.length === 2)
  const back = await me.call('POST', '/api/admin/history/intro/restore', { ts: firstEdit.ts })
  assert.equal(back.status, 200, JSON.stringify(back.json))
  assert.deepEqual((await publicContent(s)).intro.hero, ['Первая правка', 'второй абзац'])

  const orig = await me.call('POST', '/api/admin/history/intro/restore-original', {})
  assert.equal(orig.status, 200, JSON.stringify(orig.json))
  assert.deepEqual((await publicContent(s)).intro.hero, original)
})

test('история: текст и фото раздела «Тарифы» возвращаются к оригиналу', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  const original = (await publicContent(s)).tariffIntro

  const up = await me.call('POST', '/api/admin/media', { name: 'tariffs-photo', dataUrl: pngDataUrl() })
  await me.call('PUT', '/api/admin/tariff-intro', { text: 'Новый текст тарифов', photo: up.json.url })
  assert.equal((await publicContent(s)).tariffIntro.photo, '/api/media/tariffs-photo.png')

  const orig = await me.call('POST', '/api/admin/history/tariff-intro/restore-original', {})
  assert.equal(orig.status, 200, JSON.stringify(orig.json))
  const now = (await publicContent(s)).tariffIntro
  assert.deepEqual(now.text, original.text)
  assert.equal(now.photo, original.photo, 'своё фото сброшено к зашитому')
})

test('история: откат к версии, где картинки уже нет на диске, не падает', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  const up = await me.call('POST', '/api/admin/media', { name: 'poster', dataUrl: pngDataUrl() })
  await me.call('PUT', '/api/admin/intro', { hero: 'Версия с картинкой', poster: up.json.url })
  await me.call('PUT', '/api/admin/intro', { hero: 'Версия потом' })
  fs.rmSync(path.join(dataDirOf(s), 'media', 'poster.png'), { force: true })

  const { json } = await me.call('GET', '/api/admin/history/intro')
  const withPoster = json.versions.find((v) => v.data.poster && v.data.hero.join('') === 'Версия с картинкой')
  assert.ok(withPoster, 'снимок с картинкой есть в истории')
  const back = await me.call('POST', '/api/admin/history/intro/restore', { ts: withPoster.ts })
  assert.equal(back.status, 200, JSON.stringify(back.json))
  assert.deepEqual((await publicContent(s)).intro.hero, ['Версия с картинкой'])
})

test('история: первая правка буквы глоссария сохраняет и состояние «до»', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  const letter = encodeURIComponent('Т')
  const before = (await publicContent(s)).terms['Т']

  assert.equal((await me.call('PUT', `/api/admin/terms/${letter}`, { terms: [{ term: 'ТЕСТ', text: 'расшифровка' }] })).status, 200)
  const { json } = await me.call('GET', `/api/admin/history/${encodeURIComponent('terms:Т')}`)
  assert.equal(json.versions.length, 2, 'снимок «до» и снимок «после»')

  const orig = await me.call('POST', `/api/admin/history/${encodeURIComponent('terms:Т')}/restore-original`, {})
  assert.equal(orig.status, 200)
  assert.deepEqual((await publicContent(s)).terms['Т'], before)
})

test('история: метки времени версий уникальны, даже если правки идут подряд', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  for (let i = 0; i < 6; i++) await me.call('PUT', '/api/admin/intro', { hero: `правка ${i}` })
  const { json } = await me.call('GET', '/api/admin/history/intro')
  const stamps = json.versions.map((v) => v.ts)
  assert.equal(new Set(stamps).size, stamps.length)
})

// ───────── повреждённый файл содержимого ─────────

test('повреждённый content.json не пропадает молча: рядом сохраняется копия и пишется в журнал', () => {
  const dir = tmpDir('svoy-broken-')
  const broken = '{ "pages": [ { "key": "parents", '
  fs.writeFileSync(path.join(dir, 'content.json'), broken)
  const messages = []
  const store = createContentStore(dir, { log: (level, msg) => messages.push({ level, msg }) })

  const backups = fs.readdirSync(dir).filter((f) => f.startsWith('content.json.broken-'))
  assert.equal(backups.length, 1)
  assert.equal(fs.readFileSync(path.join(dir, backups[0]), 'utf8'), broken, 'копия — байт в байт')
  assert.equal(messages.length, 1)
  assert.equal(messages[0].level, 'error')
  assert.match(messages[0].msg, /content\.json/)
  assert.ok(store.publicPages().length > 0, 'сайт работает на значениях по умолчанию')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('нормальный content.json копий не плодит', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  await me.call('PUT', '/api/admin/intro', { hero: 'Текст' })
  await s.app.content.flush()
  createContentStore(dataDirOf(s), { log: () => assert.fail('в журнал ничего писать не нужно') })
  assert.deepEqual(fs.readdirSync(dataDirOf(s)).filter((f) => f.includes('.broken-')), [])
})

// ───── остановка сервера ─────

test('остановка сервера дожидается записи истории изменений', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await admin(s)
  assert.equal((await me.call('PUT', '/api/admin/intro', { hero: 'Правка перед остановкой' })).status, 200)
  const stopped = s.app.stop()
  assert.equal(typeof stopped?.then, 'function', 'stop() возвращает промис')
  await stopped
  const history = JSON.parse(fs.readFileSync(path.join(dataDirOf(s), 'history.json'), 'utf8'))
  assert.ok(history.intro?.length >= 2, 'снимок «до» и снимок «после» уже на диске')
  assert.deepEqual(history.intro[history.intro.length - 1].data.hero, ['Правка перед остановкой'])
})

// ───── оформление панели и сайта: защита от возврата прежних дефектов ─────

const ROOT_DIR = new URL('../../', import.meta.url).pathname
const readSrc = (rel) => fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8')

test('панель: панель инструментов редактора не прокручивается (иначе обрезаются выпадающие списки шрифта и цвета)', () => {
  const css = readSrc('admin/src/admin.css')
  const bar = /\.rte-bar \{([^}]*)\}/.exec(css)?.[1] || ''
  assert.match(bar, /flex-wrap: wrap/, 'кнопки переносятся')
  assert.doesNotMatch(css, /\.rte-bar[^{]*\{[^}]*overflow/, 'у панели инструментов нет overflow — он режет всплывающие списки')
})

test('панель: кнопка сброса называется «Убрать оформление» и ставит основной шрифт и цвет', () => {
  const src = readSrc('admin/src/components/RichEditor.jsx')
  assert.match(src, /✕<\/span> Убрать оформление<\/button>/)
  assert.match(src, /\['ff-main', 'tc-ink'\]/, 'сброс явно ставит --font-main (ff-main) и --ink (tc-ink)')
  assert.match(readSrc('src/styles.css'), /\.ff-main \{\s*font-family: var\(--font-main\);/, 'на сайте у ff-main есть стиль')
})

test('панель: у строки и поля переименования раздела скругление calc(var(--radius) - 1px)', () => {
  const css = readSrc('admin/src/admin.css')
  assert.match(css, /\.pg-rename \{[^}]*border-radius: calc\(var\(--radius\) - 1px\);/)
  assert.match(css, /\.pg-rename input \{[^}]*border-radius: calc\(var\(--radius\) - 1px\);/)
})

test('панель: поля набраны шрифтами сайта (значения из styles.css), а в общих правилах нет «выдуманных»', () => {
  const css = readSrc('admin/src/admin.css')
  for (const [cls, re] of [
    ['fx-intro', /font-family: var\(--font-accent\); font-size: 16px; font-weight: 400/],
    ['fx-promo', /font-family: var\(--font-accent\); font-size: 20\.8px; font-weight: 700/],
    ['fx-sand', /font-family: var\(--font-main\); font-size: 24px; font-weight: 700/],
    ['fx-window', /font-family: var\(--font-main\); font-size: 16px; font-weight: 400; line-height: 1\.55/],
  ]) assert.match(css, new RegExp(`\\.rte-area\\.${cls}\\s*\\{[^}]*${re.source}`), cls)
})

test('сайт: правки из панели видны только после перезагрузки (без опроса сервера и окна об обновлении)', () => {
  const hook = readSrc('src/hooks/useSiteContent.js')
  assert.doesNotMatch(hook, /setInterval|visibilitychange|setSiteUpdated/, 'сайт не опрашивает сервер')
  assert.equal(fs.existsSync(path.join(ROOT_DIR, 'src/components/UpdateNotice.jsx')), false, 'окна «Сайт был обновлен» больше нет')
  assert.doesNotMatch(readSrc('src/App.jsx'), /UpdateNotice|siteUpdated/)
})
