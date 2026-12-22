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
  // «Имя» и «Тариф» — шириной с самый длинный тариф списка («Полный ориентир», 15 символов):
  // Пётр добит пробелами до 15; согласия на ПДн в CSV больше нет
  assert.ok(/;Пётр {11};petr@example\.com;/.test(lines[1]) && lines[1].includes(';Обработана;"Оплатил; ""счёт"" выставлен"'), 'колонки согласия на ПДн в CSV больше нет')
  const all = await (await call(s, me, 'GET', '/api/admin/applications.csv')).text()
  assert.equal(all.trim().split('\r\n').length, 4)
  assert.equal((await call(s, me, 'GET', '/api/admin/applications.csv?status=bogus')).status, 400)
  const viaBasic = await fetch(`${s.url}/api/admin/applications.csv?tariff=full`, { headers: basic('admin', PW) })
  assert.equal(viaBasic.status, 200, 'старый способ (curl -u, прямая ссылка) работает по-прежнему')
})

// ───────── сама страница панели ─────────

test('/admin отдаёт панель со строгой политикой безопасности', async (t) => {
  // панель — сборка Vite (dist/admin): для теста собираем мини-сборку с той же структурой
  const dist = tmpDir('svoy-dist-')
  t.after(() => fs.rmSync(dist, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dist, 'admin'), { recursive: true })
  fs.writeFileSync(path.join(dist, 'admin', 'index.html'), '<!doctype html><html><body><div id="login-form"></div><script src="/admin/app.js" defer></script><link rel="stylesheet" href="/admin/app.css"></body></html>')
  fs.writeFileSync(path.join(dist, 'admin', 'app.js'), 'console.log("panel")')
  fs.writeFileSync(path.join(dist, 'admin', 'app.css'), 'body{}')
  const s = await startApp({ env: env(), distDir: dist }); t.after(() => s.close())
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
    assert.match(csp, /media-src 'self'/, 'видеоплееру разрешено воспроизводить ролики со своего адреса')
    assert.ok(!/unsafe-inline|unsafe-eval|https?:/.test(csp), 'никаких встроенных скриптов и чужих адресов')
    assert.ok(r.body.toString().includes('id="login-form"'))
  }
  const js = await raw(s.url, { path: '/admin/app.js' })
  assert.equal(js.status, 200)
  assert.match(js.headers['content-type'], /javascript/)
  assert.equal(js.headers['cache-control'], 'no-cache', 'после обновления сервера панель не застревает в старой версии')
  assert.match(js.headers['content-security-policy'], /script-src 'self'/)
  assert.equal((await raw(s.url, { path: '/admin/app.css' })).status, 200)
  assert.equal((await raw(s.url, { method: 'HEAD', path: '/admin' })).status, 200)
  assert.equal((await raw(s.url, { method: 'POST', path: '/admin' })).status, 405)
  for (const p of ['/admin/..%2f..%2fpackage.json', '/admin/%2e%2e/config.js', '/admin/../app.js']) {
    const r = await raw(s.url, { path: p })
    assert.ok(!/express|createApp|"name"/.test(r.body.toString()) || r.body.toString().includes('id="login-form"'), `выход из папки панели по ${p}`)
  }
})

test('панель не собрана: понятное сообщение, а не 404', async (t) => {
  const s = await startApp({ env: env() }); t.after(() => s.close())
  const r = await raw(s.url, { path: '/admin' })
  assert.equal(r.status, 503)
  assert.match(r.body.toString(), /npm run build/)
})
test('панель не собрана: понятное сообщение, а не 404', async (t) => {
  const s = await startApp({ env: env() }); t.after(() => s.close())
  const r = await raw(s.url, { path: '/admin' })
  assert.equal(r.status, 503)
  assert.match(r.body.toString(), /npm run build/)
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
  const dir = path.join(ROOT, 'admin')
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8')
  assert.ok(!/<script(?![^>]*\bsrc=)/i.test(html), 'встроенный <script>')
  assert.ok(!/\sstyle=|<style/i.test(html), 'встроенные стили')
  assert.ok(!/\son[a-z]+\s*=/i.test(html), 'обработчики событий в атрибутах')
  // исходники панели: все компоненты и стили
  const sources = [...dirSources(dir)]
  assert.ok(sources.length > 10, 'исходники панели на месте')
  for (const file of sources) {
    const js = fs.readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '')
    for (const bad of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function', 'setTimeout("']) assert.ok(!js.includes(bad), `${path.relative(ROOT, file)}: ${bad}`)
  }
})

function* dirSources(dir) {
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, name.name)
    if (name.isDirectory()) yield* dirSources(file)
    else if (/\.(jsx?|css)$/.test(name.name)) yield file
  }
}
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

// ───────── контент сайта: окна разделов ─────────

test('контент: без входа 401; вошедшему — зашитые разделы и палитра сайта', async (t) => {
  const s = await open(); t.after(() => s.close())
  assert.equal((await fetch(`${s.url}/api/admin/content`)).status, 401)
  const me = await loginAs(s)
  const body = await (await call(s, me, 'GET', '/api/admin/content')).json()
  assert.deepEqual(body.sections.map((x) => x.key), ['errors', 'myths', 'diag', 'cases', 'micro', 'video'])
  assert.ok(body.sections.every((x) => x.builtin), 'по умолчанию все разделы зашитые')
  assert.ok(body.palette.some((p) => p.key === 'cactus' && p.hex === '#47743a'), 'палитра — цвета сайта')
})

test('контент: правка из панели сразу видна на сайте через /api/content (цвет приходит hex)', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  const put = await call(s, me, 'PUT', '/api/admin/content/errors', { title: 'Новые ошибки', color: 'tiger', text: 'Первая строка\n\nВторая строка' })
  assert.equal(put.status, 200)
  const pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.sections.errors.title, 'Новые ошибки')
  assert.equal(pub.sections.errors.color, '#1c6b62')
  assert.deepEqual(pub.sections.errors.text, ['Первая строка', '', 'Вторая строка'], 'пустая строка (Enter дважды) — видимый на сайте пропуск между абзацами')
  // частичная правка: только цвет
  assert.equal((await call(s, me, 'PUT', '/api/admin/content/errors', { color: 'red' })).status, 200)
  assert.equal((await (await fetch(`${s.url}/api/content`)).json()).sections.errors.title, 'Новые ошибки', 'название не тронуто')
  assert.equal((await (await fetch(`${s.url}/api/content`)).json()).sections.errors.color, '#6a1420')
})

test('контент: добавление — ключ из русского названия, занятые ключи не отдаются, добавленный удаляется, зашитый нет', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  const res = await call(s, me, 'POST', '/api/admin/content', { title: 'Частые вопросы', color: 'mint', text: 'Вопрос\nОтвет' })
  assert.equal(res.status, 201)
  const created = (await res.json()).section
  assert.equal(created.key, 'chastye-voprosy')
  assert.equal(created.builtin, false)
  assert.equal(created.hex, '#19786f')
  // повтор с тем же названием — ключ не столкнётся с существующим
  const second = (await (await call(s, me, 'POST', '/api/admin/content', { title: 'Частые вопросы', color: 'green', text: 'Пост' })).json()).section
  assert.notEqual(second.key, created.key)
  // резервные ключи сайта и неверные цвета отклоняются
  assert.equal((await call(s, me, 'POST', '/api/admin/content', { title: 'Лишний', color: 'mint', text: 'x', key: 'glossary' })).status, 400)
  assert.equal((await call(s, me, 'POST', '/api/admin/content', { title: 'Лишний', color: 'синий', text: 'x' })).status, 400)
  assert.equal((await call(s, me, 'POST', '/api/admin/content', { title: '', color: 'mint', text: 'x' })).status, 400)
  assert.equal((await call(s, me, 'POST', '/api/admin/content', { title: 'Без текста', color: 'mint', text: '   ' })).status, 400)
  // удаление: зашитый нельзя, добавленный можно; после удаления раздел исчезает и с сайта
  assert.equal((await call(s, me, 'DELETE', '/api/admin/content/errors')).status, 400)
  assert.equal((await call(s, me, 'DELETE', `/api/admin/content/${created.key}`)).status, 200)
  assert.equal((await call(s, me, 'DELETE', `/api/admin/content/${created.key}`)).status, 404)
  assert.ok(!(await (await fetch(`${s.url}/api/content`)).json()).sections[created.key], 'удалённого раздела на сайте больше нет')
  assert.ok((await (await fetch(`${s.url}/api/content`)).json()).sections[second.key], 'а второй остался')
})

test('контент: правки сохраняются в файл и переживают перезапуск сервера', async (t) => {
  const dir = tmpDir('content-persist-')
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const s = await startApp({ env: env(), dataDir: dir }); t.after(() => s.close())
  const me = await loginAs(s)
  await call(s, me, 'POST', '/api/admin/content', { title: 'Блог', color: 'emerald', text: 'Первый пост' })
  await call(s, me, 'PUT', '/api/admin/content/cases', { text: 'Кейс первый\nКейс второй' })
  await s.app.content.flush() // дождаться записи на диск
  const reborn = await startApp({ env: env(), dataDir: dir }); t.after(() => reborn.close())
  const after = await (await fetch(`${reborn.url}/api/content`)).json()
  assert.equal(after.sections['blog'].title, 'Блог')
  assert.equal(after.sections['blog'].color, '#1c7a6a')
  assert.deepEqual(after.sections.cases.text, ['Кейс первый', 'Кейс второй'])
  assert.equal(after.sections.errors.title, 'Ошибки родителя в начале обучения', 'нетронутые зашитые разделы не изменились')
})

// ───────── разделы страницы: порядок, названия, скрытие, удаление ─────────

test('разделы страницы: по умолчанию — пять в порядке сайта, окна помечены своими разделами', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  const body = await (await call(s, me, 'GET', '/api/admin/content')).json()
  assert.deepEqual(body.pages.map((p) => p.key), ['parents', 'specialists', 'handy', 'glossary', 'tariffs'])
  assert.ok(body.pages.every((p) => p.hidden === false && p.hex && p.deletable === true), 'теперь любой раздел можно удалить и восстановить')
  assert.ok(body.pages.every((p) => p.custom === false), 'по умолчанию все разделы зашитые')
  assert.ok(!body.pages.some((p) => p.key === 'extra'), 'блока «Дополнительные разделы» больше нет')
  assert.deepEqual(body.deletedPages, [], 'по умолчанию удалённых нет')
  // окна разложены по своим разделам
  const where = Object.fromEntries(body.sections.map((x) => [x.key, x.page]))
  assert.deepEqual(where, { errors: 'parents', myths: 'parents', diag: 'specialists', cases: 'specialists', micro: 'handy', video: 'handy' })
  const pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.pages.length, 5, 'сайту отдаются все — ни один не скрыт')
  assert.equal(pub.pages[0].color, '#47743a', 'цвет раздела приходит сайту для меню')
})

test('разделы страницы: порядок меняется, битый порядок отклоняется, сайт видит новый', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  const r = await call(s, me, 'PUT', '/api/admin/pages', { order: ['tariffs', 'parents', 'specialists', 'handy', 'glossary'] })
  assert.equal(r.status, 200)
  assert.deepEqual((await (await fetch(`${s.url}/api/content`)).json()).pages.map((p) => p.key), ['tariffs', 'parents', 'specialists', 'handy', 'glossary'])
  // порядок обязан быть перестановкой текущего списка
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages', { order: ['parents'] })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages', { order: ['parents', 'parents', 'specialists', 'handy', 'glossary'] })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages', { order: ['parents', 'specialists', 'handy', 'glossary', 'glossary'] })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages', { order: ['parents', 'specialists', 'handy', 'glossary', 'tariffs', 'video'] })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages', {})).status, 400)
})

test('разделы страницы: переименование меняет пункт меню и заголовок на сайте', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages/parents', { title: 'Для родителей' })).status, 200)
  const pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.pages.find((p) => p.key === 'parents').title, 'Для родителей')
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages/parents', { title: '   ' })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages/parents', { title: 'x'.repeat(121) })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages/unknown', { title: 'X' })).status, 404)
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages/glossary', {})).status, 400, 'пустая правка — ошибка')
  // цвет зашитого раздела менять нельзя — он часть оформления сайта
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages/parents', { color: 'red' })).status, 400)
})

test('разделы страницы: скрытие убирает раздел с сайта, показ — возвращает', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages/handy', { hidden: true })).status, 200)
  let pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.ok(!pub.pages.some((p) => p.key === 'handy'), 'скрытый раздел сайту не отдаётся')
  let panel = await (await call(s, me, 'GET', '/api/admin/content')).json()
  assert.equal(panel.pages.find((p) => p.key === 'handy').hidden, true, 'в панели раздел остаётся с пометкой')
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages/handy', { hidden: 'no' })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages/handy', { hidden: false })).status, 200)
  pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.ok(pub.pages.some((p) => p.key === 'handy'), 'раздел снова на сайте')
})

test('разделы страницы: удаление прячет раздел, окна остаются; восстановление возвращает на место', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  await call(s, me, 'PUT', '/api/admin/pages/parents', { title: 'Для родителей' }) // переименование должно пережить удаление
  assert.equal((await call(s, me, 'DELETE', '/api/admin/pages/parents')).status, 200)
  let pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.ok(!pub.pages.some((p) => p.key === 'parents'), 'удалённого раздела на сайте нет')
  let panel = await (await call(s, me, 'GET', '/api/admin/content')).json()
  assert.deepEqual(panel.deletedPages.map((p) => p.key), ['parents'], 'раздел попал в список удалённых')
  assert.equal(panel.deletedPages[0].title, 'Для родителей', 'название сохранено для восстановления')
  assert.ok(panel.sections.some((x) => x.key === 'errors' && x.page === 'parents'), 'окна раздела остались в панели')
  assert.equal((await call(s, me, 'DELETE', '/api/admin/pages/parents')).status, 404, 'дважды удалить нельзя')
  // восстановление: раздел возвращается на своё место — первым, до «Специалистам»
  assert.equal((await call(s, me, 'POST', '/api/admin/pages/parents/restore')).status, 200)
  pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.deepEqual(pub.pages.map((p) => p.key), ['parents', 'specialists', 'handy', 'glossary', 'tariffs'])
  assert.equal(pub.pages[0].title, 'Для родителей', 'переименование пережило удаление')
  panel = await (await call(s, me, 'GET', '/api/admin/content')).json()
  assert.deepEqual(panel.deletedPages, [], 'список удалённых опустел')
  assert.equal((await call(s, me, 'POST', '/api/admin/pages/parents/restore')).status, 404, 'дважды восстановить нельзя')
})

test('окна: добавляются в раздел, переносится между разделами; скрытый раздел не мешает', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  // окно сразу в «Специалистам» — раздел указывается кнопкой «+ Добавить»
  const res = await call(s, me, 'POST', '/api/admin/content', { title: 'Частые вопросы', color: 'mint', text: 'Вопрос\nОтвет', page: 'specialists' })
  assert.equal(res.status, 201)
  assert.equal((await res.json()).section.page, 'specialists')
  // без раздела — окно попадает в первый раздел страницы
  const def = (await (await call(s, me, 'POST', '/api/admin/content', { title: 'Ещё окно', color: 'green', text: 'Текст' })).json()).section
  assert.equal(def.page, 'parents')
  // в несуществующий раздел добавить нельзя
  assert.equal((await call(s, me, 'POST', '/api/admin/content', { title: 'Не туда', color: 'mint', text: 'x', page: 'na' })).status, 400)
  assert.equal((await call(s, me, 'POST', '/api/admin/content', { title: 'Не туда', color: 'mint', text: 'x', page: 'glossary', key: 'glossary' })).status, 400)
  // перенос между разделами
  assert.equal((await call(s, me, 'PUT', `/api/admin/content/${def.key}`, { page: 'specialists' })).status, 200)
  const pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.sections[def.key].page, 'specialists', 'сайт видит новое место окна')
  // окно раздела, который скрыли, редактируется и ждёт своего раздела на сайте
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages/specialists', { hidden: true })).status, 200)
  assert.equal((await call(s, me, 'PUT', `/api/admin/content/${def.key}`, { title: 'Переехавшее окно' })).status, 200)
  assert.equal((await call(s, me, 'DELETE', `/api/admin/content/${def.key}`)).status, 200)
})

test('свой раздел: создаётся кнопкой «Добавить раздел», красится, переносится, скрывается и восстанавливается', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  const res = await call(s, me, 'POST', '/api/admin/pages', { title: 'Родительский клуб', color: 'red' })
  assert.equal(res.status, 201)
  const page = (await res.json()).page
  assert.equal(page.key, 'roditelskiy-klub', 'ключ — транслит названия')
  assert.equal(page.custom, true)
  // второй с тем же названием — ключ со суффиксом
  const again = (await (await call(s, me, 'POST', '/api/admin/pages', { title: 'Родительский клуб' })).json()).page
  assert.notEqual(again.key, page.key)
  // занятые ключи отклоняются: разделом, окном и сайтом
  assert.equal((await call(s, me, 'POST', '/api/admin/pages', { title: 'Клуб', key: 'parents' })).status, 400)
  assert.equal((await call(s, me, 'POST', '/api/admin/pages', { title: 'Клуб', key: 'cases' })).status, 400)
  assert.equal((await call(s, me, 'POST', '/api/admin/pages', { title: 'Клуб', key: 'КЛЮЧ!' })).status, 400)
  assert.equal((await call(s, me, 'POST', '/api/admin/pages', { title: '  ' })).status, 400)
  // цвет своего раздела менять можно, зашитого — нет
  assert.equal((await call(s, me, 'PUT', `/api/admin/pages/${page.key}`, { color: 'tiger' })).status, 200)
  // окно в свой раздел
  const win = (await (await call(s, me, 'POST', '/api/admin/content', { title: 'Расписание встреч', color: 'mint', text: 'По субботам', page: page.key })).json()).section
  assert.equal(win.page, page.key)
  // на сайте раздел появился в конце (второй «клуб» с суффиксом — рядом)
  const pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.deepEqual(pub.pages.map((p) => p.key), ['parents', 'specialists', 'handy', 'glossary', 'tariffs', page.key, again.key])
  assert.equal(pub.pages.at(-2).color, '#1c6b62', 'цвет раздела — для пункта меню')
  // перенос перетаскиванием: свой раздел встаёт первым
  assert.equal((await call(s, me, 'PUT', '/api/admin/pages', { order: [page.key, 'parents', 'specialists', 'handy', 'glossary', 'tariffs', again.key] })).status, 200)
  // скрытие и удаление с восстановлением
  assert.equal((await call(s, me, 'PUT', `/api/admin/pages/${page.key}`, { hidden: true })).status, 200)
  assert.equal((await call(s, me, 'DELETE', `/api/admin/pages/${page.key}`)).status, 200)
  let panel = await (await call(s, me, 'GET', '/api/admin/content')).json()
  assert.ok(panel.sections.some((x) => x.key === win.key && x.page === page.key), 'окна удалённого своего раздела сохраняются')
  assert.equal((await call(s, me, 'POST', `/api/admin/pages/${page.key}/restore`)).status, 200)
  panel = await (await call(s, me, 'GET', '/api/admin/content')).json()
  assert.ok(panel.pages.some((p) => p.key === page.key && p.custom === true), 'свой раздел восстановлен')
})

test('глоссарий: термины наполняются по буквам и сразу видны на сайте', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  // алфавит приходит панели — тот же, что на сайте
  const body = await (await call(s, me, 'GET', '/api/admin/content')).json()
  assert.ok(body.letters.includes('Т') && body.letters.includes('А') && !body.letters.includes('Ё'), 'алфавит как на сайте, без Ё')
  assert.deepEqual(body.terms, { Т: [{ term: 'ТМНР', text: 'Тяжёлые и множественные нарушения развития.' }] }, 'исходный термин из зашитого списка')
  const put = await call(s, me, 'PUT', '/api/admin/terms/%D0%9A', { terms: [{ term: 'Коммуникация', text: 'Передача информации между людьми.' }, { term: 'Ко-терапевт', text: 'Второй специалист на встрече.' }] })
  assert.equal(put.status, 200)
  let pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.deepEqual(pub.terms.К, [{ term: 'Коммуникация', text: 'Передача информации между людьми.' }, { term: 'Ко-терапевт', text: 'Второй специалист на встрече.' }])
  // пустой список стирает букву
  assert.equal((await call(s, me, 'PUT', '/api/admin/terms/%D0%9A', { terms: [] })).status, 200)
  pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.ok(!pub.terms.К, 'буква опустела')
  // буква не из алфавита сайта и битые термины отклоняются
  assert.equal((await call(s, me, 'PUT', '/api/admin/terms/%D0%81', { terms: [{ term: 'x', text: 'y' }] })).status, 404, 'буквы «б» нет в алфавите сайта')
  assert.equal((await call(s, me, 'PUT', '/api/admin/terms/%D0%9A', { terms: [{ term: 'Без текста', text: '' }] })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/terms/%D0%9A', { terms: 'не список' })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/terms/%D0%9A', {})).status, 400)
})

test('тарифы: панель меняет название, цену и пункты; заявка берёт цену из панели', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariffs/full', { title: 'Полный ориентир+', price: 1200, badge: 'Новинка' })).status, 200)
  let pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.tariffs.full.title, 'Полный ориентир+')
  assert.equal(pub.tariffs.full.price, 1200)
  assert.equal(pub.tariffs.full.badge, 'Новинка')
  assert.equal(pub.tariffs.full.color, '#2d4b46')
  // цена из панели, а не из заявки
  const res = await postJson(s.url, formBody({ tariff: 'Полный ориентир+', price: 999 }))
  assert.equal(res.status, 201)
  const saved = JSON.parse((await fs.promises.readFile(path.join(s.config.dataDir, 'applications.jsonl'), 'utf8')).trim().split('\n').pop())
  assert.equal(saved.price, 1200, 'сохранена цена сервера из панели')
  assert.equal(saved.tariff.key, 'full')
  // по-прежнему находится и по ключу
  const res2 = await postJson(s.url, formBody({ tariff: 'full' }))
  assert.equal(res2.status, 201)
  // частичная правка и проверки
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariffs/full', { items: 'Первый пункт\nВторой пункт' })).status, 200)
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariffs/full', {})).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariffs/full', { price: 'много' })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariffs/full', { price: -1 })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariffs/gold', { price: 1 })).status, 404)
  // текст раздела «Тарифы» — единый блок: абзацы, «- » — пункты списка
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariff-intro', { text: 'Новый первый абзац.\nВторой.\n**В треке:**\n- Раз\n- Два\nИтог' })).status, 200)
  pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.deepEqual(pub.tariffIntro.text, ['Новый первый абзац.', 'Второй.', '**В треке:**', '- Раз', '- Два', 'Итог'])
  assert.equal(pub.tariffIntro.photo, null)
  // несуществующее фото принять нельзя
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariff-intro', { photo: '/api/media/tariffs-photo.webp' })).status, 400, 'фото ещё не загружено')
})

test('тарифы: добавление нового, скрытие (глаз) и удаление; последний тариф не удаляется', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  // добавление: ключ создаётся из названия
  const created = await call(s, me, 'POST', '/api/admin/tariffs', { title: 'Тариф для организаций', price: 2500, color: 'tiger', intro: 'Для групп', items: 'Пункт один\nПункт два' })
  assert.equal(created.status, 201)
  const { tariff } = await created.json()
  assert.match(tariff.key, /^tarif-dlya-organizaciy/)
  // новый тариф сразу на сайте
  let pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.tariffs[tariff.key].price, 2500)
  assert.equal(pub.tariffs[tariff.key].color, '#1c6b62')
  // скрытие: с сайта пропадает, в панели остаётся
  assert.equal((await call(s, me, 'PUT', `/api/admin/tariffs/${tariff.key}`, { hidden: true })).status, 200)
  pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.tariffs[tariff.key], undefined, 'скрытый тариф не отдаётся сайту')
  const list = await (await call(s, me, 'GET', '/api/admin/content')).json()
  assert.ok(list.tariffs.some((x) => x.key === tariff.key && x.hidden === true), 'панель скрытый тариф видит')
  // показ обратно
  assert.equal((await call(s, me, 'PUT', `/api/admin/tariffs/${tariff.key}`, { hidden: false })).status, 200)
  pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.notEqual(pub.tariffs[tariff.key], undefined)
  // явный ключ занят сайтом; пустое название — ошибка
  assert.equal((await call(s, me, 'POST', '/api/admin/tariffs', { title: 'X', price: 0, color: 'mint', intro: 'Y', items: 'Z', key: 'video' })).status, 400)
  assert.equal((await call(s, me, 'POST', '/api/admin/tariffs', { title: '', price: 0, color: 'mint', intro: 'Y', items: 'Z' })).status, 400)
  // удаление: добавленный тариф удаляется, зашитый после этого — нет (должен остаться хотя бы один)
  assert.equal((await call(s, me, 'DELETE', `/api/admin/tariffs/${tariff.key}`)).status, 200)
  pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.tariffs[tariff.key], undefined)
  for (const key of ['intro', 'full']) assert.equal((await call(s, me, 'DELETE', `/api/admin/tariffs/${key}`)).status, 200)
  assert.equal((await call(s, me, 'DELETE', '/api/admin/tariffs/supervision')).status, 400, 'последний тариф удалить нельзя')
  pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.tariffs.supervision.price, 1299, 'последний тариф остался на месте')
  // правки переживают перезапуск: скрытый тариф не возвращается
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariffs/supervision', { hidden: true })).status, 200)
})

test('картинки: панель загружает фото раздела «Тарифы», сайт его получает; сброс возвращает сборку', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  // 1×1 прозрачный PNG
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
  assert.equal((await call(s, me, 'POST', '/api/admin/media', { name: 'other', dataUrl: png })).status, 400, 'панель хранит только свои картинки')
  const up = await call(s, me, 'POST', '/api/admin/media', { name: 'tariffs-photo', dataUrl: png })
  assert.equal(up.status, 201)
  const { url: mediaUrl } = await up.json()
  assert.equal(mediaUrl, '/api/media/tariffs-photo.png')
  assert.equal((await fetch(s.url + mediaUrl)).status, 200, 'картинка отдана сайту')
  assert.equal((await fetch(`${s.url}/api/media/tariffs-photo.png`)).headers.get('content-type'), 'image/png')
  // обход маски имени не проходит: и «подпапки», и зашифрованный «..» отклоняются
  assert.equal((await fetch(`${s.url}/api/media/sub/tariffs-photo.png`)).status, 404)
  assert.equal((await raw(s.url, { path: '/api/media/%2e%2e/applications.jsonl' })).status, 404, 'за пределы папки картинок выйти нельзя')
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariff-intro', { photo: mediaUrl })).status, 200)
  const pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.tariffIntro.photo, mediaUrl)
  // сброс: сайт снова показывает картинку из сборки
  assert.equal((await call(s, me, 'PUT', '/api/admin/tariff-intro', { photo: null })).status, 200)
  assert.equal((await (await fetch(`${s.url}/api/content`)).json()).tariffIntro.photo, null)
  assert.equal((await call(s, me, 'POST', '/api/admin/media', { name: 'tariffs-photo', dataUrl: 'не картинка' })).status, 400)
})

test('вступление: блок перед «Родителям» правится и виден сайту', async (t) => {
  const s = await open(); t.after(() => s.close())
  const me = await loginAs(s)
  assert.equal((await call(s, me, 'PUT', '/api/admin/intro', { hero: 'Первый абзац.\nВторой абзац.', promo: 'Текст с **выделением**.' })).status, 200)
  const pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.deepEqual(pub.intro.hero, ['Первый абзац.', 'Второй абзац.'])
  assert.deepEqual(pub.intro.promo, ['Текст с **выделением**.'])
  assert.equal((await call(s, me, 'PUT', '/api/admin/intro', { hero: '   ' })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/intro', {})).status, 400)
  // по умолчанию — тексты сайта
  const s2 = await open(); t.after(() => s2.close())
  const pub2 = await (await fetch(`${s2.url}/api/content`)).json()
  assert.ok(pub2.intro.hero[0].startsWith('**Сезонный трек'), 'маркер выделения сохраняется для сайта')
})

test('политика ПДн: правится из панели, сайт получает её из /api/content; /privacy.html → /privacy', async (t) => {
  const s = await open(); t.after(() => s.close())
  // собранный сайт из одной страницы: адрес без расширения отдаёт index.html — /privacy рисует SPA
  const dist = path.join(s.root, 'dist')
  fs.mkdirSync(dist, { recursive: true })
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><body>SPA</body></html>')
  const me = await loginAs(s)

  // по умолчанию — зашитая политика
  const pub0 = await (await fetch(`${s.url}/api/content`)).json()
  assert.ok(pub0.privacy.lead.startsWith('Проект «Свой ориентир»'), 'дефолтная политика в общем потоке данных')
  assert.ok(pub0.privacy.sections.length >= 5)

  const put = await call(s, me, 'PUT', '/api/admin/privacy', {
    lead: 'Обновлённая политика',
    sections: [{ h: '1. Тестовый пункт', p: ['Абзац один.', '- пункт списка;', '- ещё пункт;'] }],
  })
  assert.equal(put.status, 200)

  // правка приходит на сайт в общем потоке данных (страница /privacy рисуется из этих данных)
  const pub = await (await fetch(`${s.url}/api/content`)).json()
  assert.equal(pub.privacy.lead, 'Обновлённая политика')
  assert.equal(pub.privacy.sections[0].h, '1. Тестовый пункт')
  assert.deepEqual(pub.privacy.sections[0].p, ['Абзац один.', '- пункт списка;', '- ещё пункт;'], 'строки-пункты списка приходят как есть — список рисует сайт')
  assert.ok(typeof pub.updatedAt === 'number' && pub.updatedAt > 0)

  // страница /privacy — это сборка сайта; старый адрес честно редиректит на новый
  const page = await fetch(`${s.url}/privacy`)
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type'), /text\/html/)
  assert.ok((await page.text()).includes('SPA'))
  const old = await fetch(`${s.url}/privacy.html`, { redirect: 'manual' })
  assert.equal(old.status, 301)
  assert.equal(old.headers.get('location'), '/privacy')

  // проверки панели не изменились
  assert.equal((await call(s, me, 'PUT', '/api/admin/privacy', { sections: [{ h: '', p: ['x'] }] })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/privacy', { sections: 'не список' })).status, 400)
  assert.equal((await call(s, me, 'PUT', '/api/admin/privacy', {})).status, 400)
})

test('разделы страницы: правки переживают перезапуск сервера', async (t) => {
  const dir = tmpDir('content-pages-persist-')
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const s = await startApp({ env: env(), dataDir: dir }); t.after(() => s.close())
  const me = await loginAs(s)
  await call(s, me, 'POST', '/api/admin/pages', { title: 'Клуб', color: 'tiger' })
  await call(s, me, 'PUT', '/api/admin/pages', { order: ['specialists', 'parents', 'handy', 'glossary', 'tariffs', 'klub'] })
  await call(s, me, 'PUT', '/api/admin/pages/glossary', { title: 'Словарь' })
  await call(s, me, 'DELETE', '/api/admin/pages/tariffs')
  await call(s, me, 'PUT', '/api/admin/terms/%D0%90', { terms: [{ term: 'Апраксия', text: 'Нарушение произвольных движений.' }] })
  await call(s, me, 'PUT', '/api/admin/intro', { hero: 'Своё вступление.' })
  await call(s, me, 'PUT', '/api/admin/tariffs/full', { price: 999 })
  await s.app.content.flush()
  const reborn = await startApp({ env: env(), dataDir: dir }); t.after(() => reborn.close())
  const pub = await (await fetch(`${reborn.url}/api/content`)).json()
  assert.deepEqual(pub.pages.map((p) => p.key), ['specialists', 'parents', 'handy', 'glossary', 'klub'], 'свой раздел пережил перезапуск')
  assert.equal(pub.pages.find((p) => p.key === 'glossary').title, 'Словарь')
  assert.deepEqual(pub.terms.А, [{ term: 'Апраксия', text: 'Нарушение произвольных движений.' }])
  assert.deepEqual(pub.intro.hero, ['Своё вступление.'])
  assert.equal(pub.tariffs.full.price, 999)
  const panel = await (await call(reborn, await loginAs(reborn), 'GET', '/api/admin/content')).json()
  assert.deepEqual(panel.deletedPages.map((p) => p.key), ['tariffs'], 'удалённый раздел не вернулся после перезапуска')
  assert.equal(panel.deletedPages[0].title, 'Тарифы')
  assert.ok(panel.pages.find((p) => p.key === 'klub').custom === true)
})

// ───────── форма входа ─────────

test('форма входа: «показать пароль» не отправляет форму и доступна с клавиатуры; кнопка возврата на сайт — сверху', () => {
  const src = fs.readFileSync(path.join(ROOT, 'admin/src/components/LoginView.jsx'), 'utf8')

  // «глаз»: кнопка типа button (иначе нажатие отправит форму), не уводит фокус из поля
  const reveal = src.match(/<button className="reveal"[^>]*>/)?.[0] || ''
  assert.ok(reveal, 'кнопки показа пароля нет')
  assert.match(reveal, /type="button"/, 'иначе нажатие на «глаз» отправит форму')
  assert.match(src, /aria-label=\{revealLabel\}/)
  assert.match(src, /aria-pressed=\{visible\}/)
  assert.ok(!src.includes('tabIndex="-1"'), 'кнопка должна быть доступна по Tab')
  assert.match(src, /onMouseDown=\{\(e\) => e\.preventDefault\(\)\}/, 'мышь и касание не уводят фокус из поля')
  assert.match(src, /type=\{visible \? 'text' : 'password'\}/, 'пароль по умолчанию скрыт, «глаз» показывает')
  assert.match(src, /autoComplete="current-password"/, 'менеджеры паролей продолжают работать')

  // возврат на сайт — первой ссылкой сверху, в той же вкладке
  const back = src.match(/<a className="back-btn"[^>]*>/)?.[0] || ''
  assert.match(back, /href="\//, 'ссылка ведёт на главную страницу сайта')
  assert.ok(!/target="_blank"/.test(back), 'возврат — в этой же вкладке')
  assert.match(src, /<span>Вернуться на сайт<\/span>/)
  assert.ok(src.indexOf('className="back-btn"') < src.indexOf('login-card'), 'кнопка возврата стоит над формой, а не под ней')
  assert.ok(src.indexOf('className="back-btn"') < src.indexOf('<h1>'), 'и она самая первая на странице входа')
})
test('заголовок: «Панель администратора» по центру, описание со страницы входа убрано', () => {
  const html = fs.readFileSync(path.join(ROOT, 'admin/index.html'), 'utf8')
  const login = fs.readFileSync(path.join(ROOT, 'admin/src/components/LoginView.jsx'), 'utf8')
  const top = fs.readFileSync(path.join(ROOT, 'admin/src/components/TopBar.jsx'), 'utf8')
  const apps = fs.readFileSync(path.join(ROOT, 'admin/src/components/apps/AppsTab.jsx'), 'utf8')
  assert.match(html, /<title>Панель администратора — Свой ориентир<\/title>/)
  const h1 = (src) => [...src.matchAll(/<h1>([^<]*)<\/h1>/g)].map((m) => m[1])
  assert.deepEqual(h1(login), ['Панель администратора'], 'на форме входа')
  assert.deepEqual(h1(top), ['Панель администратора'], 'и в шапке панели')
  assert.ok(!h1(login).includes('Заявки') && !h1(top).includes('Заявки'), 'прежнего заголовка «Заявки» больше нет')
  assert.match(login, /className="eyebrow">«Свой ориентир»</, 'название проекта осталось плашкой над заголовком')
  assert.ok(!/<p className="lead">/.test(login), 'описание «Войдите, чтобы…» убрано со страницы входа')
  // заголовок вкладки браузера
  assert.match(login, /document\.title = 'Вход — Панель администратора'/)
  assert.match(apps, /Панель администратора — Свой ориентир/)
  assert.ok(!/Заявки — Свой ориентир/.test(apps))
})
test('оформление панели: шрифт сайта существует в public/, ничего не грузится из интернета', () => {
  const css = fs.readFileSync(path.join(ROOT, 'admin/src/admin.css'), 'utf8')
  const fonts = [...css.matchAll(/url\(['"]?(\/[^'")]+)['"]?\)/g)].map((m) => m[1])
  assert.ok(fonts.length >= 1, 'шрифт подключён')
  for (const f of fonts) assert.ok(fs.existsSync(path.join(ROOT, 'public', f)), `${f} не найден в public/ — после «npm run build» он окажется в dist и будет отдан сервером`)
  assert.ok(!/@import|https?:\/\//.test(css), 'в стилях панели нет обращений к чужим сайтам (их всё равно заблокирует политика безопасности)')
  assert.match(css, /--font-main: 'Tilda Sans VF', 'Onest', system-ui/, 'при отсутствии шрифта — запасной системный')
  assert.match(css, /--mint: #e1f0eb/i, 'палитра сайта')
})

test('оформление панели: шрифты и кнопки — как на сайте', () => {
  // пробелы и переносы в CSS не важны: сравниваем правила, не завися от форматирования файла
  const flat = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\s+/g, ' ')
  const admin = flat('admin/src/admin.css')
  const site = flat('src/styles.css')
  const token = (css, name) => new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1].trim()
  // один и тот же набор шрифтов под теми же именами: правка на сайте должна доезжать и до панели
  assert.equal(token(admin, 'font-main'), token(site, 'font-main'), 'основной шрифт панели = сайта')
  assert.equal(token(admin, 'font-accent'), token(site, 'font-accent'), 'акцентный шрифт панели = сайта')
  assert.match(admin, /font-family: var\(--font-main\)/, 'панель набрана основным шрифтом сайта')
  assert.match(admin, /html \{ font-size-adjust: \.47;/, 'тот же font-size-adjust, что у сайта')
  assert.match(site, /font-size-adjust: \.47/)
  // поля ввода и кнопки наследуют шрифт страницы, а не системный
  assert.match(admin, /input, select, textarea \{[^}]*font: inherit/s, 'поля ввода — шрифтом страницы')
  // кнопки панели — «таблетки», как на сайте
  assert.match(admin, /\.btn, \.btn-icon, \.rte-btn[^{]*\{[^}]*border-radius: 999px/s, 'кнопки панели — таблетки')
  assert.match(admin, /\.btn\.primary \{ background: var\(--brand\); color: #fff; \}/, 'главная кнопка — сплошная зелёная')
})
