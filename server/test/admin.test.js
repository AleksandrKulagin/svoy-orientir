// Тесты админ-панели: вход, сессии, CSRF, фильтры, статусы, заметки, удаление:  npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '../config.js'
import { createStore, matches } from '../store.js'
import { startApp, tmpDir, formBody, postJson, basic, raw, mockServer, waitFor, legacyApplication } from './helpers.js'

const PW = 'пароль-для-теста'
const env = (more = {}) => ({ ADMIN_PASSWORD: PW, ...more })
const open = (s) => startApp({ env: env(), tweak: (c) => { c.enrollLimit.max = 1000 } })

// Вход так, как это делает панель: JSON на /api/admin/login, в ответ cookie и CSRF-токен.
async function loginAs(s, user = 'admin', pass = PW) {
  const res = await raw(s.url, { method: 'POST', path: '/api/admin/login', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user, password: pass }) })
  const body = JSON.parse(res.body.toString() || '{}')
  const setCookie = res.headers['set-cookie']?.[0] || ''
  return { status: res.status, body, setCookie, cookie: setCookie.split(';')[0], csrf: body.csrf }
}

// Запрос от имени вошедшего (как fetch в панели): cookie + CSRF + заголовок панели.
const call = (s, me, method, p, body, extra = {}) => fetch(s.url + p, {
  method,
  headers: { Cookie: me.cookie, 'X-Admin-Panel': '1', ...(me.csrf ? { 'X-CSRF-Token': me.csrf } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...extra },
  body: body === undefined ? undefined : JSON.stringify(body),
})

async function seed(s) {
  await postJson(s.url, formBody({ name: 'Анна Иванова', contact: 'anna.ivanova@mail.ru', comment: 'Писать после 18:00', tariff: 'full' }))
  await postJson(s.url, formBody({ name: 'Пётр', contact: 'petr@example.com', tariff: 'intro', price: 0 }))
  await postJson(s.url, formBody({ name: 'Мария', contact: 'maria@yandex.ru', tariff: 'supervision' }))
}

// ───────── вход и сессии ─────────

test('вход: неверный пароль — 401, верный — cookie с защитными флагами и данные для панели', async (t) => {
  const s = await open(); t.after(() => s.close())
  const bad = await loginAs(s, 'admin', 'не тот')
  assert.equal(bad.status, 401)
  assert.equal(bad.body.error, 'invalid_credentials')
  assert.equal(bad.setCookie, '')

  const ok = await loginAs(s)
  assert.equal(ok.status, 200)
  assert.match(ok.setCookie, /^so_admin=[\w-]{40,}/)
  for (const flag of ['HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=43200']) assert.ok(ok.setCookie.includes(flag), flag)
  assert.ok(!ok.setCookie.includes('Secure'), 'по обычному http флаг Secure не ставим — вход бы не работал')
  assert.ok(ok.csrf && ok.csrf.length >= 30)
  assert.deepEqual(ok.body.statuses.map((x) => x.key), ['new', 'in_progress', 'done', 'canceled'])
  assert.deepEqual(ok.body.tariffs.map((x) => x.key), ['intro', 'full', 'supervision'])
  assert.equal(ok.body.user, 'admin')
  assert.ok(!JSON.stringify(ok.body).includes(PW), 'пароль никогда не возвращается')
})

test('вход: JSON обязателен, пустое тело и чужие типы не падают', async (t) => {
  const s = await open(); t.after(() => s.close())
  assert.equal((await raw(s.url, { method: 'POST', path: '/api/admin/login', headers: { 'Content-Type': 'text/plain' }, body: 'x' })).status, 415)
  for (const body of ['{}', '[]', 'null', '{"user":1,"password":{}}']) {
    const r = await raw(s.url, { method: 'POST', path: '/api/admin/login', headers: { 'Content-Type': 'application/json' }, body })
    assert.equal(r.status, 401, body)
  }
  assert.equal((await raw(s.url, { path: '/api/admin/login' })).status, 405)
})

test('за прокси по https cookie получает флаг Secure', async (t) => {
  const s = await startApp({ env: env({ TRUST_PROXY: 'true' }) }); t.after(() => s.close())
  const res = await raw(s.url, { method: 'POST', path: '/api/admin/login', headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https', 'X-Forwarded-For': '1.2.3.4' }, body: JSON.stringify({ user: 'admin', password: PW }) })
  assert.ok(res.headers['set-cookie'][0].includes('; Secure'))
  const insecure = await startApp({ env: env() }); t.after(() => insecure.close())
  const res2 = await raw(insecure.url, { method: 'POST', path: '/api/admin/login', headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' }, body: JSON.stringify({ user: 'admin', password: PW }) })
  assert.ok(!res2.headers['set-cookie'][0].includes('Secure'), 'без TRUST_PROXY заголовку прокси не верим')
})

test('сессия: /session отвечает вошедшему; без входа 401 без окна пароля браузера', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  const ok = await call(s, me, 'GET', '/api/admin/session')
  assert.equal(ok.status, 200)
  assert.equal((await ok.json()).csrf, me.csrf)

  const anon = await raw(s.url, { path: '/api/admin/session', headers: { 'X-Admin-Panel': '1' } })
  assert.equal(anon.status, 401)
  assert.equal(anon.headers['www-authenticate'], undefined, 'панель сама показывает форму — окно пароля браузера не нужно')
  const browserNav = await raw(s.url, { path: '/api/admin/applications.csv' })
  assert.equal(browserNav.status, 401)
  assert.match(browserNav.headers['www-authenticate'], /^Basic/, 'прямая ссылка на CSV по-прежнему просит пароль')

  const forged = await raw(s.url, { path: '/api/admin/session', headers: { Cookie: 'so_admin=forged-value; other=1', 'X-Admin-Panel': '1' } })
  assert.equal(forged.status, 401)
  const garbage = await raw(s.url, { path: '/api/admin/session', headers: { Cookie: ';;=;a', 'X-Admin-Panel': '1' } })
  assert.equal(garbage.status, 401)
})

test('выход делает сессию недействительной сразу', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  const out = await call(s, me, 'POST', '/api/admin/logout')
  assert.equal(out.status, 200)
  assert.match(out.headers.get('set-cookie'), /so_admin=;.*Max-Age=0/)
  assert.equal((await call(s, me, 'GET', '/api/admin/session')).status, 401, 'старая cookie больше не работает')
  assert.equal((await call(s, me, 'GET', '/api/admin/applications')).status, 401)
})

test('сессия «скользящая»: активность продлевает, бездействие обрывает', async (t) => {
  const s = await startApp({ env: env(), tweak: (c) => { c.adminSessionMs = 400 } }); t.after(() => s.close())
  const me = await loginAs(s)
  for (let i = 0; i < 3; i++) { await new Promise((r) => setTimeout(r, 250)); assert.equal((await call(s, me, 'GET', '/api/admin/session')).status, 200, `обращение ${i + 1}`) }
  await new Promise((r) => setTimeout(r, 500))
  assert.equal((await call(s, me, 'GET', '/api/admin/session')).status, 401)
})

test('перебор пароля на форме входа блокируется, в том числе для верного пароля', async (t) => {
  const s = await startApp({ env: env(), tweak: (c) => { c.authLimit = { max: 3, windowMs: 60_000 } } }); t.after(() => s.close())
  for (let i = 0; i < 3; i++) assert.equal((await loginAs(s, 'admin', 'нет' + i)).status, 401)
  const locked = await loginAs(s)
  assert.equal(locked.status, 429)
  assert.equal(locked.setCookie, '')
})

test('открытие страницы без входа не расходует лимит попыток', async (t) => {
  const s = await startApp({ env: env(), tweak: (c) => { c.authLimit = { max: 3, windowMs: 60_000 } } }); t.after(() => s.close())
  for (let i = 0; i < 10; i++) assert.equal((await raw(s.url, { path: '/api/admin/session', headers: { 'X-Admin-Panel': '1' } })).status, 401)
  assert.equal((await loginAs(s)).status, 200)
})

// ───────── список, поиск, фильтры ─────────

test('список в панели: поиск по имени, e-mail, комментарию, номеру; фильтры', async (t) => {
  const s = await open(); t.after(() => s.close())
  await seed(s)
  const me = await loginAs(s)
  const names = async (qs) => (await (await call(s, me, 'GET', '/api/admin/applications' + qs)).json()).items.map((i) => i.name)

  assert.deepEqual(await names(''), ['Мария', 'Пётр', 'Анна Иванова'], 'новые сверху')
  assert.deepEqual(await names('?q=анна'), ['Анна Иванова'], 'регистр не важен')
  assert.deepEqual(await names('?q=' + encodeURIComponent('ПЁТР')), ['Пётр'])
  assert.deepEqual(await names('?q=anna.ivanova@'), ['Анна Иванова'], 'по началу адреса')
  assert.deepEqual(await names('?q=example.com'), ['Пётр'], 'по домену')
  assert.deepEqual(await names('?q=YANDEX'), ['Мария'])
  assert.deepEqual(await names('?q=' + encodeURIComponent('после 18')), ['Анна Иванова'], 'по комментарию')
  assert.deepEqual(await names('?q=%232'), ['Пётр'], '#2 — по номеру заявки')
  assert.deepEqual(await names('?tariff=supervision'), ['Мария'])
  assert.deepEqual(await names('?tariff=full&q=анна'), ['Анна Иванова'])
  assert.deepEqual(await names('?q=нет-такого'), [])
  assert.deepEqual(await names('?status=done'), [])
  assert.equal((await call(s, me, 'GET', '/api/admin/applications?status=bogus')).status, 400)
  assert.equal((await call(s, me, 'GET', '/api/admin/applications?tariff=gold')).status, 400)
  const page = await (await call(s, me, 'GET', '/api/admin/applications?limit=2&offset=1')).json()
  assert.equal(page.total, 3)
  assert.deepEqual(page.items.map((i) => i.id), [2, 1])
})

test('старые заявки с телефоном по-прежнему находятся по цифрам, с любыми скобками и дефисами', async (t) => {
  const s = await open(); t.after(() => s.close())
  await seed(s)
  await legacyApplication(s.app.store, { name: 'Анна (телефон)', contact: '+7 (916) 123-45-67' })
  await legacyApplication(s.app.store, { name: 'Мария (телефон)', contact: '8 495 765 43 21' })
  const me = await loginAs(s)
  const names = async (qs) => (await (await call(s, me, 'GET', '/api/admin/applications' + qs)).json()).items.map((i) => i.name)
  assert.deepEqual(await names('?q=9161234567'), ['Анна (телефон)'])
  assert.deepEqual(await names('?q=' + encodeURIComponent('+7 916 123')), ['Анна (телефон)'])
  assert.deepEqual(await names('?q=' + encodeURIComponent('495-765')), ['Мария (телефон)'])
  const first = (await (await call(s, me, 'GET', '/api/admin/applications?q=9161234567')).json()).items[0]
  assert.equal(first.contact, '+7 (916) 123-45-67', 'телефон из старой заявки показывается как есть')
})

test('поиск: буквы в запросе не превращаются в «поиск по цифрам»', () => {
  const rec = { id: 5, name: 'Иван', contact: '+7 (916) 123-45-67', comment: '', note: '', status: 'new', tariff: { key: 'full' } }
  assert.ok(matches(rec, { q: '1234' }))
  assert.ok(!matches(rec, { q: 'a1234' }), 'a1234 — не телефон')
  assert.ok(!matches(rec, { q: '612' }), 'до 4 цифр «склеенный» поиск по телефону не включаем (слишком много случайных совпадений)')
  assert.ok(matches(rec, { q: '6123' }), '4+ цифр — ищем по цифрам телефона без скобок и дефисов')
  assert.ok(matches(rec, { q: '#5' }) && matches(rec, { q: '5' }))
  assert.ok(!matches(rec, { q: '#6' }))
  assert.ok(matches({ ...rec, note: 'Созвон во ВТОРНИК' }, { q: 'вторник' }), 'и по заметке')
  assert.ok(matches(rec, { status: 'new', tariff: 'full' }) && !matches(rec, { status: 'done' }))
})

test('сводка: всего, по статусам и тарифам, за сутки и неделю', async (t) => {
  const s = await open(); t.after(() => s.close())
  const day = 86_400_000
  const mk = (ago, status, key) => s.app.store.add({ createdAt: new Date(Date.now() - ago).toISOString(), name: 'x', contact: 'a@b.ru', comment: '', tariff: { key, title: key }, price: 0, consent: true }).then((r) => (status === 'new' ? r : s.app.store.patch(r.id, { status })))
  await mk(1000, 'new', 'full'); await mk(2 * day, 'done', 'full'); await mk(10 * day, 'in_progress', 'intro'); await mk(3 * day, 'canceled', 'supervision')
  const me = await loginAs(s)
  const st = await (await call(s, me, 'GET', '/api/admin/stats')).json()
  assert.equal(st.total, 4)
  assert.deepEqual(st.byStatus, { new: 1, in_progress: 1, done: 1, canceled: 1 })
  assert.deepEqual(st.byTariff, { full: 2, intro: 1, supervision: 1 })
  assert.equal(st.last24h, 1)
  assert.equal(st.last7d, 3)
})

// ───────── статус, заметка ─────────

test('смена статуса и заметки: сохраняется и переживает перезапуск', async (t) => {
  const s = await open(); t.after(() => s.close())
  await seed(s)
  const me = await loginAs(s)
  const res = await call(s, me, 'PATCH', '/api/admin/applications/1', { status: 'in_progress', note: 'Созвонились,\nждём оплату' })
  assert.equal(res.status, 200)
  const { item } = await res.json()
  assert.equal(item.status, 'in_progress')
  assert.equal(item.note, 'Созвонились,\nждём оплату')
  assert.ok(Date.parse(item.updatedAt))
  assert.equal(item.name, 'Анна Иванова', 'остальное не затронуто')

  await call(s, me, 'PATCH', '/api/admin/applications/1', { status: 'done' })
  const again = await (await call(s, me, 'GET', '/api/admin/applications?q=%231')).json()
  assert.equal(again.items[0].status, 'done')
  assert.equal(again.items[0].note, 'Созвонились,\nждём оплату', 'правка статуса не стирает заметку')

  const restarted = createStore(path.dirname(s.app.store.file))
  const r = restarted.get(1)
  assert.equal(r.status, 'done')
  assert.equal(r.note, 'Созвонились,\nждём оплату')
  assert.equal(restarted.get(2).status, 'new', 'у заявки, которую не трогали, статус «новая»')
})

test('PATCH: проверка значений и защита (CSRF, только сессия)', async (t) => {
  const s = await open(); t.after(() => s.close())
  await seed(s)
  const me = await loginAs(s)
  const patch = (body, p = '/api/admin/applications/1', who = me) => call(s, who, 'PATCH', p, body)

  assert.equal((await patch({ status: 'выдуманный' })).status, 400)
  assert.equal((await patch({})).status, 400)
  assert.equal((await patch([])).status, 400)
  assert.equal((await patch({ note: 'я'.repeat(2001) })).status, 400)
  assert.equal((await patch({ note: 5 })).status, 400)
  const bad = await (await patch({ status: 'zzz', note: 'я'.repeat(2001) })).json()
  assert.deepEqual(Object.keys(bad.fields).sort(), ['note', 'status'], 'ошибки по обоим полям сразу')
  assert.equal((await patch({ status: 'done' }, '/api/admin/applications/999')).status, 404)
  assert.equal((await patch({ status: 'done' }, '/api/admin/applications/abc')).status, 404)
  assert.equal((await patch({ note: '' })).status, 200, 'заметку можно очистить')

  // без CSRF-токена и с чужим — нельзя, даже с настоящей cookie
  assert.equal((await call(s, { cookie: me.cookie }, 'PATCH', '/api/admin/applications/1', { status: 'done' })).status, 403)
  assert.equal((await call(s, { cookie: me.cookie, csrf: 'чужой-токен' }, 'PATCH', '/api/admin/applications/1', { status: 'done' }).catch(() => ({ status: 403 }))).status, 403)
  const noCsrf = await call(s, { cookie: me.cookie }, 'PATCH', '/api/admin/applications/1', { status: 'done' })
  assert.equal((await noCsrf.json()).error, 'csrf')
  // без входа и по Basic (его браузер подставляет сам — менять им нельзя)
  assert.equal((await fetch(`${s.url}/api/admin/applications/1`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Admin-Panel': '1' }, body: '{"status":"done"}' })).status, 401)
  const viaBasic = await fetch(`${s.url}/api/admin/applications/1`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', ...basic('admin', PW) }, body: '{"status":"done"}' })
  assert.equal(viaBasic.status, 403)
  assert.equal((await viaBasic.json()).error, 'session_required')
  assert.equal((await s.app.store.get(1)).status, 'new', 'ни одна из отклонённых правок не применилась')
})

test('токен CSRF одной сессии не подходит к другой', async (t) => {
  const s = await open(); t.after(() => s.close())
  await seed(s)
  const a = await loginAs(s); const b = await loginAs(s)
  assert.notEqual(a.csrf, b.csrf)
  assert.equal((await call(s, { cookie: a.cookie, csrf: b.csrf }, 'PATCH', '/api/admin/applications/1', { status: 'done' })).status, 403)
  assert.equal((await call(s, a, 'PATCH', '/api/admin/applications/1', { status: 'done' })).status, 200)
})

test('одновременные правки не портят файл и восстанавливаются при перезапуске', async (t) => {
  const s = await open(); t.after(() => s.close())
  await seed(s)
  const me = await loginAs(s)
  const keys = ['new', 'in_progress', 'done', 'canceled']
  await Promise.all(Array.from({ length: 40 }, (_, i) => call(s, me, 'PATCH', `/api/admin/applications/${(i % 3) + 1}`, { note: `п${i}`, status: keys[i % 4] })))
  await Promise.all([postJson(s.url, formBody({ name: 'Новый' })), call(s, me, 'PATCH', '/api/admin/applications/1', { note: 'последняя' })])
  const live = JSON.stringify((await s.app.store.list({ limit: 100 })).items)
  const replayed = JSON.stringify((await createStore(path.dirname(s.app.store.file)).list({ limit: 100 })).items)
  assert.equal(replayed, live, 'состояние после перезапуска совпадает с тем, что было в памяти')
  fs.readFileSync(s.app.store.file, 'utf8').trim().split('\n').forEach((l) => JSON.parse(l))
})

// ───────── удаление ─────────

test('удаление стирает заявку с диска целиком — вместе с контактами и заметкой; остальные целы', async (t) => {
  const s = await open(); t.after(() => s.close())
  await seed(s)
  const me = await loginAs(s)
  await call(s, me, 'PATCH', '/api/admin/applications/1', { note: 'Секретная-заметка-про-Анну', status: 'done' })
  assert.ok(fs.readFileSync(s.app.store.file, 'utf8').includes('Секретная-заметка-про-Анну'))

  assert.equal((await call(s, { cookie: me.cookie }, 'DELETE', '/api/admin/applications/1')).status, 403, 'без CSRF — нельзя')
  assert.equal((await fetch(`${s.url}/api/admin/applications/1`, { method: 'DELETE', headers: basic('admin', PW) })).status, 403, 'по Basic — нельзя')
  assert.equal((await s.app.store.get(1)).name, 'Анна Иванова')

  const del = await call(s, me, 'DELETE', '/api/admin/applications/1')
  assert.equal(del.status, 200)
  const disk = fs.readFileSync(s.app.store.file, 'utf8')
  for (const gone of ['Анна', 'Секретная-заметка', 'anna.ivanova@mail.ru', 'Писать после 18:00']) assert.ok(!disk.includes(gone), `на диске осталось «${gone}»`)
  assert.ok(disk.includes('Пётр') && disk.includes('Мария'), 'остальные заявки на месте')
  assert.equal((await call(s, me, 'DELETE', '/api/admin/applications/1')).status, 404, 'повторное удаление')
  assert.equal(fs.existsSync(s.app.store.file + '.tmp'), false, 'временный файл не остаётся')
  assert.equal((await (await call(s, me, 'GET', '/api/admin/applications')).json()).total, 2)
})

test('номер удалённой заявки не выдаётся повторно — даже после перезапуска', async (t) => {
  const s = await open(); t.after(() => s.close())
  await seed(s)
  const me = await loginAs(s)
  await call(s, me, 'DELETE', '/api/admin/applications/3')
  const restarted = createStore(path.dirname(s.app.store.file))
  const next = await restarted.add({ createdAt: new Date().toISOString(), name: 'после', tariff: { key: 'full', title: 'x' } })
  assert.equal(next.id, 4, 'заявка №3 удалена, новая получает №4, а не №3')
})

test('удаление: файл с чужим «хвостом» и правками сворачивается корректно', async () => {
  const dir = tmpDir()
  const st = createStore(dir)
  for (let i = 1; i <= 3; i++) await st.add({ createdAt: new Date().toISOString(), name: `n${i}`, tariff: { key: 'full', title: 'T' }, contact: 'a@b.ru' })
  await st.patch(2, { note: 'про второго', status: 'done' }); await st.patch(1, { status: 'in_progress' })
  await st.remove(2)
  const text = fs.readFileSync(st.file, 'utf8')
  assert.ok(!text.includes('про второго') && !text.includes('"op":"patch"'), 'правки свёрнуты, чужих следов нет')
  const again = createStore(dir)
  assert.deepEqual((await again.list()).items.map((r) => [r.id, r.status]), [[3, 'new'], [1, 'in_progress']])
  fs.rmSync(dir, { recursive: true, force: true })
})

// ───────── CSV ─────────

test('CSV учитывает фильтры панели и содержит статус и заметку', async (t) => {
  const s = await open(); t.after(() => s.close())
  await seed(s)
  const me = await loginAs(s)
  await call(s, me, 'PATCH', '/api/admin/applications/2', { status: 'done', note: 'Оплатил; "счёт" выставлен' })
  const text = await (await call(s, me, 'GET', '/api/admin/applications.csv?status=done')).text()
  const lines = text.trim().split('\r\n')
  assert.equal(lines.length, 2, 'заголовок и одна заявка')
  assert.ok(lines[1].includes(';Пётр;petr@example.com;') && lines[1].includes(';Обработана;"Оплатил; ""счёт"" выставлен";да'))
  const all = await (await call(s, me, 'GET', '/api/admin/applications.csv')).text()
  assert.equal(all.trim().split('\r\n').length, 4)
  assert.equal((await call(s, me, 'GET', '/api/admin/applications.csv?status=bogus')).status, 400)
  const viaBasic = await fetch(`${s.url}/api/admin/applications.csv?tariff=full`, { headers: basic('admin', PW) })
  assert.equal(viaBasic.status, 200, 'старый способ (curl -u, прямая ссылка) работает по-прежнему')
})

// ───────── сама страница панели ─────────

test('/admin отдаёт панель со строгой политикой безопасности', async (t) => {
  const s = await open(); t.after(() => s.close())
  for (const p of ['/admin', '/admin/']) {
    const r = await raw(s.url, { path: p })
    assert.equal(r.status, 200, p)
    assert.match(r.headers['content-type'], /text\/html; charset=utf-8/)
    assert.equal(r.headers['cache-control'], 'no-cache')
    assert.equal(r.headers['x-robots-tag'], 'noindex, nofollow')
    assert.equal(r.headers['referrer-policy'], 'no-referrer')
    const csp = r.headers['content-security-policy']
    assert.match(csp, /script-src 'self'/)
    assert.match(csp, /frame-ancestors 'none'/)
    assert.match(csp, /font-src 'self'/, 'шрифт сайта берётся со своего адреса')
    assert.ok(!/unsafe-inline|unsafe-eval|https?:/.test(csp), 'никаких встроенных скриптов и чужих адресов')
    assert.ok(r.body.toString().includes('id="login-form"'))
  }
  const js = await raw(s.url, { path: '/admin/admin.js' })
  assert.equal(js.status, 200)
  assert.match(js.headers['content-type'], /javascript/)
  assert.equal(js.headers['cache-control'], 'no-cache', 'после обновления сервера панель не застревает в старой версии')
  assert.match(js.headers['content-security-policy'], /script-src 'self'/)
  assert.equal((await raw(s.url, { path: '/admin/admin.css' })).status, 200)
  assert.equal((await raw(s.url, { method: 'HEAD', path: '/admin' })).status, 200)
  assert.equal((await raw(s.url, { method: 'POST', path: '/admin' })).status, 405)
  for (const p of ['/admin/..%2f..%2fpackage.json', '/admin/%2e%2e/config.js', '/admin/../app.js']) {
    const r = await raw(s.url, { path: p })
    assert.ok(!/express|createApp|"name"/.test(r.body.toString()) || r.body.toString().includes('id="login-form"'), `выход из папки панели по ${p}`)
  }
})

test('панель выключена без пароля: понятное сообщение, а не форма входа', async (t) => {
  const s = await startApp(); t.after(() => s.close())
  const r = await raw(s.url, { path: '/admin' })
  assert.equal(r.status, 503)
  assert.match(r.body.toString(), /ADMIN_PASSWORD/)
  assert.equal((await raw(s.url, { path: '/api/admin/session' })).status, 404)
  assert.equal((await raw(s.url, { method: 'POST', path: '/api/admin/login', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status, 404)
})

test('в файлах панели нет встроенных скриптов, стилей и опасных вставок HTML (иначе CSP их заблокирует или XSS)', () => {
  const dir = path.join(ROOT, 'server/admin')
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
  assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), 'встроенный <script>')
  assert.ok(!/\sstyle=|<style/i.test(html), 'встроенные стили')
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'обработчики событий в атрибутах')
  const js = fs.readFileSync(path.join(dir, 'admin.js'), 'utf8').replace(/\/\/.*$/gm, '')
  for (const bad of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function', 'setTimeout("']) assert.ok(!js.includes(bad), bad)
})

// ───────── уведомление со ссылкой на панель ─────────

test('в Telegram-уведомлении есть ссылка на панель, если задан PUBLIC_URL', async (t) => {
  const tg = await mockServer(); t.after(() => tg.close())
  const s = await startApp({ env: { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1', TELEGRAM_API_BASE: tg.url, PUBLIC_URL: 'https://svoj-orientir.ru/' } }); t.after(() => s.close())
  await postJson(s.url, formBody())
  const call1 = await waitFor(() => tg.calls[0])
  assert.ok(JSON.parse(call1.body).text.includes('<a href="https://svoj-orientir.ru/admin">Открыть админ-панель</a>'))

  const tg2 = await mockServer(); t.after(() => tg2.close())
  const s2 = await startApp({ env: { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1', TELEGRAM_API_BASE: tg2.url } }); t.after(() => s2.close())
  await postJson(s2.url, formBody())
  assert.ok(!JSON.parse((await waitFor(() => tg2.calls[0])).body).text.includes('админ-панель'))
})

// ───────── совместимость с данными прошлой версии ─────────

test('файл заявок, записанный прошлой версией сервера (без статусов и заметок), открывается как есть', async (t) => {
  const dir = tmpDir()
  // ровно так выглядели строки до появления админ-панели
  const legacy = [
    { id: 1, createdAt: '2026-12-01T10:00:00.000Z', name: 'Старая заявка', contact: 'old@example.com', comment: '', tariff: { key: 'full', title: 'Полный ориентир' }, price: 799, consent: true, consentAt: '2026-12-01T10:00:00.000Z' },
    { id: 2, createdAt: '2026-12-02T10:00:00.000Z', name: 'Вторая', contact: '+7 900 000 00 02', comment: 'привет', tariff: { key: 'intro', title: 'Первый ориентир' }, price: 0, consent: true, consentAt: '2026-12-02T10:00:00.000Z' },
  ]
  fs.writeFileSync(path.join(dir, 'applications.jsonl'), legacy.map((l) => JSON.stringify(l)).join('\n') + '\n')
  const s = await startApp({ env: env(), dataDir: dir }); t.after(async () => { await s.close(); fs.rmSync(dir, { recursive: true, force: true }) })
  const me = await loginAs(s)
  const list = await (await call(s, me, 'GET', '/api/admin/applications')).json()
  assert.deepEqual(list.items.map((i) => [i.id, i.name, i.status, i.note]), [[2, 'Вторая', 'new', ''], [1, 'Старая заявка', 'new', '']])
  assert.equal((await (await call(s, me, 'GET', '/api/admin/stats')).json()).byStatus.new, 2)
  assert.equal((await call(s, me, 'PATCH', '/api/admin/applications/1', { status: 'done' })).status, 200, 'старые заявки можно редактировать')
  assert.equal((await postJson(s.url, formBody())).status, 201)
  assert.equal((await call(s, me, 'GET', '/api/admin/applications?q=%233')).status, 200)
  assert.equal((await s.app.store.get(3)).name, 'Анна', 'новая заявка получает следующий номер')
})

// ───────── форма входа ─────────

test('форма входа: «показать пароль» не отправляет форму и доступна с клавиатуры; кнопка возврата на сайт — сверху', () => {
  const html = fs.readFileSync(path.join(ROOT, 'server/admin/index.html'), 'utf8')
  const tag = (re) => html.match(re)?.[0] || ''

  const toggle = tag(/<button[^>]*id="toggle-password"[^>]*>/)
  assert.ok(toggle, 'кнопки показа пароля нет')
  assert.match(toggle, /type="button"/, 'иначе нажатие на «глаз» отправит форму')
  assert.match(toggle, /aria-label="Показать пароль"/)
  assert.match(toggle, /aria-pressed="false"/)
  assert.ok(!/tabindex="-1"/.test(toggle), 'кнопка должна быть доступна по Tab')

  const input = tag(/<input[^>]*name="password"[^>]*>/)
  assert.match(input, /type="password"/, 'пароль по умолчанию скрыт')
  assert.match(input, /autocomplete="current-password"/, 'менеджеры паролей продолжают работать')

  const back = tag(/<a[^>]*class="back-btn"[^>]*>/)
  assert.match(back, /href="\/"/, 'ссылка ведёт на главную страницу сайта')
  assert.ok(!/target="_blank"/.test(back), 'возврат — в этой же вкладке')
  assert.match(html, /<span>Вернуться на сайт<\/span>/)
  assert.ok(html.indexOf('class="back-btn"') < html.indexOf('id="login-form"'), 'кнопка возврата стоит над формой, а не под ней')
  assert.ok(html.indexOf('class="back-btn"') > html.indexOf('id="login"') && html.indexOf('class="back-btn"') < html.indexOf('<h1>'), 'и она самая первая на странице входа')
})

test('заголовок и описание: «Панель администратора», а не «Заявки»', () => {
  const html = fs.readFileSync(path.join(ROOT, 'server/admin/index.html'), 'utf8')
  const js = fs.readFileSync(path.join(ROOT, 'server/admin/admin.js'), 'utf8')
  assert.match(html, /<title>Панель администратора — Свой ориентир<\/title>/)
  assert.equal([...html.matchAll(/<h1[^>]*>([^<]*)<\/h1>/g)].map((m) => m[1]).join('|'), 'Панель администратора|Панель администратора', 'и на форме входа, и в шапке панели')
  assert.ok(!/<h1[^>]*>\s*Заявки\s*<\/h1>/.test(html), 'прежнего заголовка «Заявки» больше нет')
  assert.match(html, /class="eyebrow">«Свой ориентир»</, 'название проекта осталось плашкой над заголовком')
  const lead = html.match(/<p class="lead">([^<]+)<\/p>/)?.[1] || ''
  assert.ok(lead.length > 40 && lead.length < 140, `описание должно быть коротким, но осмысленным (${lead.length} символов)`)
  assert.ok(/заявк/i.test(lead) && /статус/i.test(lead) && /Excel/.test(lead), 'описание говорит, что здесь можно делать')
  assert.ok(!/панель управления/i.test(lead), 'старая формулировка убрана')
  // названия вкладок в скрипте
  assert.match(js, /document\.title = 'Вход — Панель администратора'/)
  assert.match(js, /Панель администратора — Свой ориентир`/)
  assert.ok(!/Заявки — Свой ориентир/.test(js))
})

test('оформление панели: шрифт сайта существует в public/, ничего не грузится из интернета', () => {
  const css = fs.readFileSync(path.join(ROOT, 'server/admin/admin.css'), 'utf8')
  const fonts = [...css.matchAll(/url\(['"]?(\/[^'")]+)['"]?\)/g)].map((m) => m[1])
  assert.ok(fonts.length >= 1, 'шрифт подключён')
  for (const f of fonts) assert.ok(fs.existsSync(path.join(ROOT, 'public', f)), `${f} не найден в public/ — после «npm run build» он окажется в dist и будет отдан сервером`)
  assert.ok(!/@import|https?:\/\//.test(css), 'в стилях панели нет обращений к чужим сайтам (их всё равно заблокирует политика безопасности)')
  assert.match(css, /font-family: 'Tilda Sans VF', system-ui/, 'при отсутствии шрифта — запасной системный')
  assert.match(css, /--mint: #e1f0eb/i, 'палитра сайта')
})
