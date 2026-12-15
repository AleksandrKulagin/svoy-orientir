// Тесты API заявок, админки, уведомлений и хранилища:  npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { ROOT } from '../config.js'
import { parseEnv } from '../env.js'
import { TARIFFS, findTariff } from '../tariffs.js'
import { validateEnrollment } from '../validate.js'
import { csvCell, toCsv } from '../app.js'
import { createStore } from '../store.js'
import { startApp, tmpDir, formBody, postJson, basic, waitFor, mockServer, raw, legacyApplication } from './helpers.js'

// ───────── соответствие тарифов сайту ─────────

test('тарифы сервера совпадают с TARIFFS в src/content.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'src/content.js'), 'utf8')
  const block = src.match(/export const TARIFFS = \{([\s\S]*?)\n\}/)?.[1]
  assert.ok(block, 'не нашёл TARIFFS в src/content.js')
  const site = {}
  for (const m of block.matchAll(/(\w+):\s*\{\s*title:\s*'([^']+)'[^}]*?price:\s*(\d+)/g)) site[m[1]] = { title: m[2], price: Number(m[3]) }
  assert.deepEqual(site, TARIFFS, 'Тарифы разошлись: поправьте server/tariffs.js под src/content.js (или наоборот)')
})

test('тариф находится по ключу и по названию (регистр и пробелы не важны)', () => {
  assert.equal(findTariff('full').title, 'Полный ориентир')
  assert.equal(findTariff('  полный ОРИЕНТИР ').key, 'full')
  assert.equal(findTariff('Супервизионный ориентир специалисту').key, 'supervision')
  assert.equal(findTariff('nope'), null)
  assert.equal(findTariff(5), null)
  assert.equal(findTariff(''), null)
})

// ───────── проверка данных ─────────

test('валидация: очищает пробелы и управляющие символы, собирает все ошибки сразу', () => {
  const ok = validateEnrollment(formBody({ name: '  Анна\u0000   Иванова\n', comment: 'Строка 1\r\nСтрока 2\u0007' }))
  assert.equal(ok.ok, true)
  assert.equal(ok.value.name, 'Анна Иванова')
  assert.equal(ok.value.comment, 'Строка 1\nСтрока 2')

  const bad = validateEnrollment({ name: '', contact: 'xx', consent: '', tariff: '??', comment: 5 })
  assert.equal(bad.ok, false)
  assert.deepEqual(Object.keys(bad.errors).sort(), ['comment', 'contact', 'name', 'tariff'])

  for (const body of [null, [], 'строка', 42]) assert.equal(validateEnrollment(body).ok, false)
  assert.equal(validateEnrollment(formBody({ name: 'я'.repeat(61) })).ok, false, 'имя длиннее 60 символов не проходит')
  assert.equal(validateEnrollment(formBody({ comment: 'я'.repeat(501) })).ok, false, 'комментарий длиннее 500 символов не проходит')
  assert.equal(validateEnrollment(formBody({ comment: undefined })).ok, true)
  assert.equal(validateEnrollment(formBody({ consent: false })).ok, true, 'согласие на ПДн больше не спрашивается флажком в форме')
  assert.equal(validateEnrollment(formBody({})).ok, true, 'заявка без поля consent проходит')
})

// ───────── приём заявок ─────────

test('заявка в формате фронтенда принимается и сохраняется; цена берётся с сервера', async (t) => {
  const s = await startApp({ env: { ADMIN_PASSWORD: 'pw' } }); t.after(() => s.close())
  const res = await postJson(s.url, formBody({ price: 1 })) // подделанная цена
  assert.equal(res.status, 201)
  assert.deepEqual(await res.json(), { ok: true, id: 1 })

  const list = await (await fetch(`${s.url}/api/admin/applications`, { headers: basic('admin', 'pw') })).json()
  assert.equal(list.total, 1)
  const a = list.items[0]
  assert.equal(a.price, 799)
  assert.deepEqual(a.tariff, { key: 'full', title: 'Полный ориентир' })
  assert.equal(a.name, 'Анна')
  assert.equal(a.consent, true)
  assert.ok(Date.parse(a.createdAt) && a.consentAt)
})

test('номера заявок идут подряд, даже если они приходят одновременно', async (t) => {
  const s = await startApp({ tweak: (c) => { c.enrollLimit.max = 100 } }); t.after(() => s.close())
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => postJson(s.url, formBody({ name: `Клиент ${i}` })).then((r) => r.json())))
  assert.deepEqual(results.map((r) => r.id).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1))
  const lines = fs.readFileSync(s.app.store.file, 'utf8').trim().split('\n')
  assert.equal(lines.length, 20)
  lines.forEach((l) => JSON.parse(l)) // каждая строка — целая заявка
})

test('тариф можно указать ключом; бесплатный тариф стоит 0', async (t) => {
  const s = await startApp(); t.after(() => s.close())
  assert.equal((await postJson(s.url, formBody({ tariff: 'supervision' }))).status, 201)
  assert.equal((await postJson(s.url, formBody({ tariff: 'Первый ориентир', price: 0 }))).status, 201)
  const { items } = await s.app.store.list()
  assert.deepEqual(items.map((a) => [a.tariff.key, a.price]), [['intro', 0], ['supervision', 1299]])
})

test('ошибки проверки: 400 и список полей, в хранилище ничего не попадает', async (t) => {
  const s = await startApp({ tweak: (c) => { c.enrollLimit.max = 100 } }); t.after(() => s.close())
  const cases = [
    [{ name: '' }, 'name'], [{ contact: 'привет' }, 'contact'], [{ tariff: 'Золотой' }, 'tariff'],
  ]
  for (const [over, field] of cases) {
    const res = await postJson(s.url, formBody(over))
    assert.equal(res.status, 400, field)
    const j = await res.json()
    assert.equal(j.error, 'validation')
    assert.ok(j.fields[field], `нет сообщения для «${field}»`)
  }
  assert.equal((await s.app.store.list()).total, 0)
})

test('неправильный запрос: 415 без JSON, 400 на битый JSON, 413 на большое тело, 405 на GET', async (t) => {
  // лимит тела в конфиге поднят ради картинок панели, поэтому механизм проверяем на явном маленьком лимите
  const s = await startApp({ tweak: (c) => { c.enrollLimit.max = 100; c.maxBodyBytes = 16 * 1024 } }); t.after(() => s.close())
  assert.equal((await fetch(`${s.url}/api/enroll`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' })).status, 415)
  const broken = await fetch(`${s.url}/api/enroll`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":' })
  assert.equal(broken.status, 400)
  assert.equal((await broken.json()).error, 'invalid_json')
  const big = await postJson(s.url, formBody({ comment: 'я'.repeat(20000) }))
  assert.equal(big.status, 413)
  // тело без Content-Length (chunked): сервер тоже обязан остановиться на лимите
  const chunked = await new Promise((ok, fail) => {
    const req = http.request(s.url + '/api/enroll', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' } }, (res) => { res.resume(); ok(res.statusCode) })
    req.on('error', (e) => (e.code === 'ECONNRESET' ? ok(413) : fail(e)))
    req.write('{"comment":"'); for (let i = 0; i < 40; i++) req.write('x'.repeat(1000)); req.end('"}')
  })
  assert.equal(chunked, 413)
  const get = await fetch(`${s.url}/api/enroll`)
  assert.equal(get.status, 405)
  assert.match(get.headers.get('allow'), /POST/)
  assert.equal((await s.app.store.list()).total, 0)
})

test('лимит заявок с одного IP: после превышения — 429 и Retry-After', async (t) => {
  const s = await startApp({ env: { ENROLL_RATE_MAX: '3' } }); t.after(() => s.close())
  for (let i = 0; i < 3; i++) assert.equal((await postJson(s.url, formBody())).status, 201)
  const blocked = await postJson(s.url, formBody())
  assert.equal(blocked.status, 429)
  assert.ok(Number(blocked.headers.get('retry-after')) > 0)
  assert.equal((await s.app.store.list()).total, 3)
})

test('IP из X-Forwarded-For учитывается только за доверенным прокси', async (t) => {
  const direct = await startApp({ env: { ENROLL_RATE_MAX: '1' } }); t.after(() => direct.close())
  await postJson(direct.url, formBody(), { 'X-Forwarded-For': '1.1.1.1' })
  assert.equal((await postJson(direct.url, formBody(), { 'X-Forwarded-For': '2.2.2.2' })).status, 429, 'подделка заголовка не должна обходить лимит')

  const proxied = await startApp({ env: { ENROLL_RATE_MAX: '1', TRUST_PROXY: 'true' } }); t.after(() => proxied.close())
  assert.equal((await postJson(proxied.url, formBody(), { 'X-Forwarded-For': '1.1.1.1' })).status, 201)
  assert.equal((await postJson(proxied.url, formBody(), { 'X-Forwarded-For': '2.2.2.2' })).status, 201, 'разные клиенты за прокси — разные лимиты')
  assert.equal((await postJson(proxied.url, formBody(), { 'X-Forwarded-For': '9.9.9.9, 2.2.2.2' })).status, 429, 'берётся последний адрес — его дописал наш прокси')
})

// ───────── CORS ─────────

test('CORS: по умолчанию выключен; разрешённый адрес проходит, чужой — нет', async (t) => {
  const none = await startApp(); t.after(() => none.close())
  const r0 = await postJson(none.url, formBody(), { Origin: 'https://site.example' })
  assert.equal(r0.headers.get('access-control-allow-origin'), null)

  const s = await startApp({ env: { CORS_ORIGIN: 'https://site.example, https://www.site.example' } }); t.after(() => s.close())
  const pre = await fetch(`${s.url}/api/enroll`, { method: 'OPTIONS', headers: { Origin: 'https://www.site.example', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } })
  assert.equal(pre.status, 204)
  assert.equal(pre.headers.get('access-control-allow-origin'), 'https://www.site.example')
  assert.match(pre.headers.get('access-control-allow-headers'), /Content-Type/i)

  const bad = await fetch(`${s.url}/api/enroll`, { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } })
  assert.equal(bad.status, 403)
  assert.equal(bad.headers.get('access-control-allow-origin'), null)

  const ok = await postJson(s.url, formBody(), { Origin: 'https://site.example' })
  assert.equal(ok.status, 201)
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://site.example')
  const err = await postJson(s.url, formBody({ name: '' }), { Origin: 'https://site.example' })
  assert.equal(err.headers.get('access-control-allow-origin'), 'https://site.example', 'браузер должен увидеть и ответ с ошибкой')
})

// ───────── админка ─────────

test('админка выключена (404), пока не задан пароль', async (t) => {
  const s = await startApp(); t.after(() => s.close())
  assert.equal((await fetch(`${s.url}/api/admin/applications`, { headers: basic('admin', '') })).status, 404)
  assert.equal((await fetch(`${s.url}/api/admin/applications.csv`)).status, 404)
})

test('админка: без пароля и с неверным — 401, с верным — список; новые сверху, есть постраничность', async (t) => {
  const s = await startApp({ env: { ADMIN_PASSWORD: 'секрет-123', ADMIN_USER: 'owner' }, tweak: (c) => { c.enrollLimit.max = 100 } }); t.after(() => s.close())
  for (let i = 1; i <= 5; i++) await postJson(s.url, formBody({ name: `Клиент ${i}` }))

  const anon = await fetch(`${s.url}/api/admin/applications`)
  assert.equal(anon.status, 401)
  assert.match(anon.headers.get('www-authenticate'), /^Basic/)
  for (const h of [basic('owner', 'неверный'), basic('admin', 'секрет-123'), basic('', ''), { Authorization: 'Basic !!!' }, { Authorization: 'Bearer abc123' }]) {
    assert.equal((await fetch(`${s.url}/api/admin/applications`, { headers: h })).status, 401)
  }
  const page1 = await (await fetch(`${s.url}/api/admin/applications?limit=2`, { headers: basic('owner', 'секрет-123') })).json()
  assert.equal(page1.total, 5)
  assert.deepEqual(page1.items.map((a) => a.name), ['Клиент 5', 'Клиент 4'])
  const page2 = await (await fetch(`${s.url}/api/admin/applications?limit=2&offset=2`, { headers: basic('owner', 'секрет-123') })).json()
  assert.deepEqual(page2.items.map((a) => a.name), ['Клиент 3', 'Клиент 2'])
  const clamped = await (await fetch(`${s.url}/api/admin/applications?limit=-5&offset=abc`, { headers: basic('owner', 'секрет-123') })).json()
  assert.ok(clamped.items.length >= 1)
})

test('админка: перебор пароля блокируется даже для верного пароля', async (t) => {
  const s = await startApp({ env: { ADMIN_PASSWORD: 'pw' }, tweak: (c) => { c.authLimit = { max: 3, windowMs: 60_000 } } }); t.after(() => s.close())
  for (let i = 0; i < 3; i++) assert.equal((await fetch(`${s.url}/api/admin/applications`, { headers: basic('admin', 'bad') })).status, 401)
  const locked = await fetch(`${s.url}/api/admin/applications`, { headers: basic('admin', 'pw') })
  assert.equal(locked.status, 429)
  assert.ok(Number(locked.headers.get('retry-after')) > 0)
})

test('CSV: BOM, разделитель «;», защита от формул, телефоны с «+» не портятся', async (t) => {
  const s = await startApp({ env: { ADMIN_PASSWORD: 'pw' }, tweak: (c) => { c.enrollLimit.max = 100 } }); t.after(() => s.close())
  await postJson(s.url, formBody({ name: '=HYPERLINK("http://evil","клик")', contact: 'a@b.ru', comment: 'Строка 1\nСтрока 2; с "кавычками"' }))
  await legacyApplication(s.app.store, { name: 'Мария', contact: '+7 (495) 123-45-67' }) // телефон из прошлой версии
  const res = await raw(s.url, { path: '/api/admin/applications.csv', headers: basic('admin', 'pw') })
  assert.equal(res.status, 200)
  assert.match(res.headers['content-type'], /text\/csv/)
  assert.match(res.headers['content-disposition'], /attachment; filename="applications-\d{4}-\d{2}-\d{2}\.csv"/)
  assert.deepEqual([...res.body.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'в начале файла должен быть BOM — без него Excel покажет кракозябры')
  const text = res.body.toString('utf8')
  assert.ok(text.startsWith('\uFEFF№;Дата;Тариф;Цена, ₽;Имя;Контакт;Комментарий;Статус;Заметка\r\n'), 'колонки согласия на ПДн в выгрузке больше нет')
  assert.ok(text.includes('"\'=HYPERLINK(""http://evil"",""клик"")"'), 'формула должна быть обезврежена апострофом')
  assert.ok(text.includes('"Строка 1\nСтрока 2; с ""кавычками"""'))
  // «Имя» и «Тариф» — шириной с самый длинный тариф списка («Полный ориентир», 15 символов):
  // ячейки добиваются пробелами до одной ширины
  assert.match(text, /;Мария {10};\+7 \(495\) 123-45-67;/)
  assert.match(text, /\r\n2;\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2};Полный ориентир;799;Мария {10};/)
})

test('csvCell: опасные начала обезврежены, обычный текст не тронут', () => {
  for (const [input, out] of [
    ['=1+1', "'=1+1"], ['@SUM(A1)', "'@SUM(A1)"], ['-2+3', "'-2+3"], ['+cmd|x', "'+cmd|x"], ['\tтаб', "'\tтаб"],
    ['+7 (495) 123-45-67', '+7 (495) 123-45-67'], ['-5', '-5'], ['обычный', 'обычный'], ['a;b', '"a;b"'], ['', ''], [null, ''], [799, '799'],
  ]) assert.equal(csvCell(input), out, JSON.stringify(input))
})

test('CSV использует часовой пояс из настроек', () => {
  const csv = toCsv([{ id: 1, createdAt: '2026-12-06T21:30:00.000Z', tariff: { title: 'T' }, price: 0, name: 'n', contact: 'c', comment: '' }], 'Europe/Moscow')
  assert.match(csv, /\r\n1;2026-12-07 00:30:00;/)
})

test('CSV: колонки «Тариф» и «Имя» — шириной самого длинного тарифа списка', () => {
  const csv = toCsv([
    { id: 1, createdAt: '2026-12-06T21:30:00.000Z', tariff: { title: 'Базовый' }, price: 0, name: 'Ян', contact: 'c@b.ru', comment: '' },
    { id: 2, createdAt: '2026-12-06T21:30:00.000Z', tariff: { title: 'Полный ориентир' }, price: 0, name: 'Мария', contact: 'c@b.ru', comment: '' },
  ], 'Europe/Moscow', [{ title: 'Полный ориентир' }, { title: 'Базовый' }])
  // тариф и имя добиты пробелами до 15 символов — ширины «Полный ориентир»
  assert.match(csv, /\r\n1;[^;]*;Базовый {8};0;Ян {13};c@b\.ru;/)
  assert.match(csv, /\r\n2;[^;]*;Полный ориентир;0;Мария {10};c@b\.ru;/)
})

// ───────── уведомления ─────────

test('Telegram: сообщение уходит в бота, значения экранируются; webhook получает JSON заявки', async (t) => {
  const tg = await mockServer(); const hook = await mockServer(); t.after(() => Promise.all([tg.close(), hook.close()]))
  const s = await startApp({ env: { TELEGRAM_BOT_TOKEN: '123:ABC', TELEGRAM_CHAT_ID: '-1001', TELEGRAM_API_BASE: tg.url, NOTIFY_WEBHOOK_URL: `${hook.url}/hook` } }); t.after(() => s.close())
  assert.deepEqual(s.app.channels, ['telegram', 'webhook'])
  const res = await postJson(s.url, formBody({ name: '<b>Анна</b> & Ко', comment: 'до 18:00' }))
  assert.equal(res.status, 201)

  const call = await waitFor(() => tg.calls[0])
  assert.equal(call.url, '/bot123:ABC/sendMessage')
  const body = JSON.parse(call.body)
  assert.equal(body.chat_id, '-1001')
  assert.equal(body.parse_mode, 'HTML')
  assert.ok(body.text.includes('Новая заявка №1'))
  assert.ok(body.text.includes('&lt;b&gt;Анна&lt;/b&gt; &amp; Ко'), 'HTML из имени не должен сработать в Telegram')
  assert.ok(body.text.includes('Полный ориентир') && body.text.includes('799 ₽') && body.text.includes('до 18:00'))

  const h = await waitFor(() => hook.calls[0])
  assert.equal(h.url, '/hook')
  const payload = JSON.parse(h.body)
  assert.equal(payload.event, 'enrollment')
  assert.equal(payload.id, 1)
  assert.equal(payload.tariff.key, 'full')
})

test('сбой уведомления не ломает приём заявки', async (t) => {
  const broken = await mockServer(500); t.after(() => broken.close())
  const s = await startApp({ env: { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1', TELEGRAM_API_BASE: broken.url, NOTIFY_WEBHOOK_URL: 'http://127.0.0.1:1/unreachable' } }); t.after(() => s.close())
  const res = await postJson(s.url, formBody())
  assert.equal(res.status, 201)
  await waitFor(() => broken.calls.length === 1)
  assert.equal((await s.app.store.list()).total, 1, 'заявка осталась в хранилище')
})

test('без настроенных каналов уведомлений заявка просто сохраняется', async (t) => {
  const s = await startApp(); t.after(() => s.close())
  assert.deepEqual(s.app.channels, [])
  assert.equal((await postJson(s.url, formBody())).status, 201)
})

// ───────── хранилище ─────────

test('хранилище: после перезапуска номера продолжаются, битые строки пропускаются', async () => {
  const dir = tmpDir()
  const a = createStore(dir)
  await a.add({ name: 'one' }); await a.add({ name: 'two' })
  fs.appendFileSync(a.file, 'не json\n{"id": 7, "name": "seven"}\n{"id": 8, "name": "обрыв') // последняя строка оборвана, без \n
  const b = createStore(dir)
  assert.equal(b.skipped, 2)
  const saved = await b.add({ name: 'next' })
  assert.equal(saved.id, 8, 'номер продолжается от наибольшего целого')
  const { items, total } = await b.list()
  assert.equal(total, 4)
  assert.deepEqual(items.map((i) => i.name), ['next', 'seven', 'two', 'one'])
  assert.ok(fs.readFileSync(b.file, 'utf8').endsWith('\n'))
  fs.rmSync(dir, { recursive: true, force: true })
})

test('хранилище: пустая папка, пустой список', async () => {
  const dir = path.join(tmpDir(), 'nested', 'data')
  const st = createStore(dir)
  assert.deepEqual(await st.list(), { total: 0, items: [] })
  fs.rmSync(path.dirname(path.dirname(dir)), { recursive: true, force: true })
})

// ───────── служебное ─────────

test('health, неизвестный адрес API, заголовки безопасности', async (t) => {
  const s = await startApp(); t.after(() => s.close())
  const h = await fetch(`${s.url}/api/health`)
  assert.equal(h.status, 200)
  assert.equal((await h.json()).ok, true)
  assert.equal(h.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(h.headers.get('cache-control'), 'no-store')
  const nf = await fetch(`${s.url}/api/unknown`)
  assert.equal(nf.status, 404)
  assert.equal((await nf.json()).ok, false)
  assert.equal((await fetch(`${s.url}/api/health`, { method: 'POST' })).status, 405)
  assert.equal((await raw(s.url, { path: '*' })).status, 400)
})

test('.env: комментарии, кавычки, CRLF, export; уже заданные переменные не затираются', () => {
  const env = parseEnv('# комментарий\r\nPORT=3001\r\nADMIN_PASSWORD="с пробелом # и решёткой"\r\nexport HOST=127.0.0.1 # локально\r\nEMPTY=\r\n\r\nбез_равно\r\nQ=\'одинарные\'\r\n')
  assert.deepEqual(env, { PORT: '3001', ADMIN_PASSWORD: 'с пробелом # и решёткой', HOST: '127.0.0.1', EMPTY: '', Q: 'одинарные' })
})

test('папка заявок внутри папки сайта запрещена — иначе файл с заявками можно скачать', async () => {
  const root = tmpDir()
  await assert.rejects(startApp({ distDir: path.join(root, 'site'), dataDir: path.join(root, 'site', 'data') }), /DATA_DIR/)
  await assert.rejects(startApp({ distDir: path.join(root, 'same'), dataDir: path.join(root, 'same') }), /DATA_DIR/)
  const fine = await startApp({ distDir: path.join(root, 'site'), dataDir: path.join(root, 'site-data') }) // соседняя папка с похожим именем — можно
  await fine.close()
  fs.rmSync(root, { recursive: true, force: true })
})

test('за прокси без TRUST_PROXY сервер один раз предупреждает в логе', async (t) => {
  const warnings = []
  const orig = console.warn
  console.warn = (m) => warnings.push(String(m))
  t.after(() => { console.warn = orig })
  const s = await startApp({ tweak: (c) => { c.silent = false } }); t.after(() => s.close())
  for (let i = 0; i < 3; i++) await postJson(s.url, formBody({ name: `N${i}` }), { 'X-Forwarded-For': '8.8.8.8' })
  const proxyWarnings = warnings.filter((w) => w.includes('TRUST_PROXY'))
  assert.equal(proxyWarnings.length, 1, 'предупреждение должно быть одно, а не на каждый запрос')
})
