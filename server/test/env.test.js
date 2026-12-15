// Тесты чтения .env и подсказок при запуске:  npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { ROOT, KNOWN_ENV_KEYS } from '../config.js'
import { decodeEnv, parseEnv, parseEnvDetailed, loadEnvFile } from '../env.js'
import { diagnoseEnv, similarKey } from '../diagnose.js'
import { tmpDir } from './helpers.js'

const BOM_LE = Buffer.from([0xff, 0xfe])
const utf16le = (s, bom = true) => Buffer.concat([bom ? BOM_LE : Buffer.alloc(0), Buffer.from(s, 'utf16le')])
const utf16be = (s) => { const b = Buffer.from(s, 'utf16le'); b.swap16(); return Buffer.concat([Buffer.from([0xfe, 0xff]), b]) }

const SAMPLE = 'PORT=3000\r\nADMIN_PASSWORD=пароль-с-кириллицей\r\n'

test('кодировка .env: UTF-8 (с BOM и без), UTF-16 LE/BE — пароль читается одинаково', () => {
  const want = { PORT: '3000', ADMIN_PASSWORD: 'пароль-с-кириллицей' }
  for (const [name, buf] of [
    ['UTF-8', Buffer.from(SAMPLE)], ['UTF-8 с BOM', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(SAMPLE)])],
    ['UTF-16 LE с BOM (PowerShell, Блокнот «Юникод»)', utf16le(SAMPLE)], ['UTF-16 BE с BOM', utf16be(SAMPLE)], ['UTF-16 LE без BOM', utf16le(SAMPLE, false)],
  ]) assert.deepEqual(parseEnv(decodeEnv(buf).text), want, name)
  assert.equal(decodeEnv(utf16le(SAMPLE)).encoding, 'UTF-16')
  assert.equal(decodeEnv(Buffer.from(SAMPLE)).encoding, 'UTF-8')
})

test('разбор: непонятые строки и неподходящие имена попадают в отчёт, а не пропадают молча', () => {
  const r = parseEnvDetailed('# комментарий\nADMIN_PASSWORD: пароль\nADMIN PASSWORD=x\nEMPTY\n=без-имени\nOK=1\n')
  assert.deepEqual(r.values, { OK: '1' })
  assert.deepEqual(r.problems.map((p) => [p.line, p.reason, Boolean(p.yaml)]), [[2, 'no_equals', true], [3, 'bad_key', false], [4, 'no_equals', false], [5, 'no_equals', false]])
  assert.equal(r.problems[1].key, 'ADMIN PASSWORD')
})

test('разбор: пустая строка из шаблона не стирает вписанное выше значение, повтор попадает в отчёт', () => {
  const r = parseEnvDetailed('ADMIN_PASSWORD=секрет\nPORT=1\nADMIN_PASSWORD=\n')
  assert.equal(r.values.ADMIN_PASSWORD, 'секрет')
  assert.deepEqual(r.seen.ADMIN_PASSWORD, [{ line: 1, empty: false }, { line: 3, empty: true }])
  assert.equal(parseEnvDetailed('A=\nA=2\n').values.A, '2', 'а непустое значение ниже — перебивает')
})

test('загрузка: пустая переменная окружения не мешает файлу, непустая — главнее файла', () => {
  const dir = tmpDir(); const file = path.join(dir, '.env')
  fs.writeFileSync(file, 'ADMIN_PASSWORD=из-файла\nPORT=1111\nHOST=1.2.3.4\n')
  const env = { ADMIN_PASSWORD: '', PORT: '9999' }
  const r = loadEnvFile(file, env)
  assert.equal(env.ADMIN_PASSWORD, 'из-файла', 'пустое значение в системе считается незаданным')
  assert.equal(env.PORT, '9999', 'заданное в системе имеет приоритет')
  assert.equal(env.HOST, '1.2.3.4')
  assert.deepEqual(r.applied.sort(), ['ADMIN_PASSWORD', 'HOST'])
  assert.deepEqual(loadEnvFile(path.join(dir, 'нет-такого'), {}).found, false)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('похожие имена: регистр, пробел, дефис, опечатка', () => {
  for (const [bad, good] of [['admin_password', 'ADMIN_PASSWORD'], ['ADMIN PASSWORD', 'ADMIN_PASSWORD'], ['admin-password', 'ADMIN_PASSWORD'], ['AdminPassword', 'ADMIN_PASSWORD'], ['ADMIN_PASWORD', 'ADMIN_PASSWORD'], ['telegram_bot_token', 'TELEGRAM_BOT_TOKEN'], ['PORTT', 'PORT'], ['TRUSTPROXY', 'TRUST_PROXY']]) assert.equal(similarKey(bad), good, bad)
  for (const fine of ['ADMIN_PASSWORD', 'PORT', 'VITE_ENROLL_URL']) assert.equal(similarKey(fine), null, 'точное имя — не опечатка')
  assert.equal(similarKey('СОВСЕМ_ДРУГОЕ'), null)
  assert.equal(similarKey('MY_OWN_SETTING'), null)
})

test('список известных переменных совпадает с теми, что реально читает config.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server/config.js'), 'utf8')
  const used = new Set([...src.matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)].map((m) => m[1]))
  used.add('VITE_ENROLL_URL') // читает не сервер, а сборка сайта
  assert.deepEqual([...used].sort(), [...KNOWN_ENV_KEYS].sort(), 'добавили переменную в config.js — добавьте её и в KNOWN_ENV_KEYS (иначе подсказки о опечатках будут врать)')
  const example = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8')
  for (const k of KNOWN_ENV_KEYS) assert.ok(new RegExp(`^#?\\s*${k}=`, 'm').test(example), `${k} не описана в .env.example`)
})

// ───────── подсказки ─────────

function setup(files) {
  const root = tmpDir()
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(root, name), content)
  const loaded = loadEnvFile(path.join(root, '.env'), {})
  const config = { adminPassword: loaded.values?.ADMIN_PASSWORD || '' }
  const hints = diagnoseEnv({ root, loaded, config }).map((h) => h.text)
  fs.rmSync(root, { recursive: true, force: true })
  return hints
}
const has = (hints, re) => hints.some((h) => re.test(h))

test('подсказки: что именно не так с .env', () => {
  assert.deepEqual(setup({ '.env': 'ADMIN_PASSWORD=длинный-пароль-123\n' }), [], 'всё хорошо — тишина')
  assert.ok(has(setup({ '.env.txt': 'ADMIN_PASSWORD=x\n' }), /\.env\.txt.*расширени.*переименуйте/s), 'файл с .txt')
  assert.ok(has(setup({ '.env.example': 'ADMIN_PASSWORD=x\n' }), /шаблон.*Скопируйте/s), 'только шаблон')
  assert.ok(has(setup({}), /Создайте файл «\.env»/), 'вообще нет файла')
  assert.ok(has(setup({ '.env': 'ADMIN_PASSWORD: пароль\n' }), /строка 1.*нет знака «=».*двоеточие/s), 'yaml-стиль')
  assert.ok(has(setup({ '.env': 'ADMIN PASSWORD=пароль-длинный\n' }), /строка 1.*«ADMIN PASSWORD».*ADMIN_PASSWORD/s), 'пробел в имени')
  assert.ok(has(setup({ '.env': 'admin_password=пароль-длинный\n' }), /«admin_password» — похоже на ADMIN_PASSWORD/), 'регистр')
  assert.ok(has(setup({ '.env': 'ADMIN_PASWORD=пароль-длинный\n' }), /«ADMIN_PASWORD» — похоже на ADMIN_PASSWORD/), 'опечатка')
  assert.ok(has(setup({ '.env': 'PORT=3000\n' }), /нет строки ADMIN_PASSWORD/), 'строки нет совсем')
  assert.ok(has(setup({ '.env': 'ADMIN_PASSWORD=\n' }), /строка 1: ADMIN_PASSWORD пустой/), 'пустой')
  assert.ok(has(setup({ '.env': 'ADMIN_PASSWORD=пароль-длинный\nADMIN_PASSWORD=\n' }), /указан 2 раза \(строки 1, 3\)|указан 2 раза \(строки 1, 2\)/), 'повтор')
  assert.ok(has(setup({ '.env': 'ADMIN_PASSWORD=коротко\n' }), /короче 8 символов/), 'короткий пароль')
  assert.ok(has(setup({ '.env': utf16le('ADMIN_PASSWORD=длинный-пароль-123\n') }), /UTF-16.*пересохранить/s), 'UTF-16 читается, но об этом сказано')
  for (const h of setup({ '.env.txt': 'ADMIN_PASSWORD=секретный-пароль-123\n', '.env': 'ADMIN_PASSWORD: секретный-пароль-123\n' })) assert.ok(!h.includes('секретный-пароль'), 'пароль в подсказках не печатается')
  // отдельно — случай «короткий пароль»: именно там подсказка говорит о самом пароле и не должна его выдать
  const short = setup({ '.env': 'ADMIN_PASSWORD=коротко\n' })
  assert.ok(short.length > 0 && short.every((h) => !h.includes('коротко')), 'короткий пароль не должен попадать в текст подсказки')
})

// ───────── настоящий запуск сервера ─────────

const freePort = () => new Promise((ok) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)) }) })

async function boot(files, { wait = 1500, after } = {}) {
  const root = tmpDir()
  fs.cpSync(path.join(ROOT, 'server'), path.join(root, 'server'), { recursive: true })
  fs.cpSync(path.join(ROOT, 'shared'), path.join(root, 'shared'), { recursive: true }) // общий код с сайтом (проверка e-mail)
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(root, 'package.json'))
  // панель — часть сборки Vite: в тестовую папку кладём dist/admin (или мини-заглушку, если сборки ещё нет)
  const distAdmin = path.join(ROOT, 'dist', 'admin')
  fs.mkdirSync(path.join(root, 'dist', 'admin'), { recursive: true })
  if (fs.existsSync(path.join(distAdmin, 'index.html'))) {
    fs.cpSync(distAdmin, path.join(root, 'dist', 'admin'), { recursive: true })
  } else {
    fs.writeFileSync(path.join(root, 'dist', 'admin', 'index.html'), '<!doctype html><title>панель</title>')
  }
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(root, name), content)
  const port = await freePort()
  const env = { ...process.env, PORT: String(port), HOST: '127.0.0.1' }
  delete env.ADMIN_PASSWORD; delete env.ADMIN_USER
  const child = spawn(process.execPath, ['server/index.js'], { cwd: root, env })
  let out = ''
  child.stdout.on('data', (d) => (out += d)); child.stderr.on('data', (d) => (out += d))
  const t0 = Date.now()
  while (!out.includes('Сервер запущен') && Date.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 50))
  const res = await fetch(`http://127.0.0.1:${port}/admin`)
  const page = await res.text()
  if (after) await after(root)
  await new Promise((r) => setTimeout(r, wait))
  child.kill('SIGTERM'); await new Promise((r) => child.once('exit', r))
  fs.rmSync(root, { recursive: true, force: true })
  return { out, status: res.status, page }
}

test('запуск с .env.txt: панель выключена, в консоли причина, на странице понятная инструкция', async () => {
  const r = await boot({ '.env.txt': 'ADMIN_PASSWORD=длинный-пароль-123\n' }, { wait: 100 })
  assert.equal(r.status, 503)
  assert.match(r.out, /\.env НЕ НАЙДЕН/)
  assert.match(r.out, /На что обратить внимание/)
  assert.match(r.out, /«\.env\.txt».*переименуйте/s)
  assert.match(r.page, /ADMIN_PASSWORD/)
  assert.match(r.page, /Ctrl\+C/)
  assert.ok(!r.page.includes(ROOT) && !/tmp|home/.test(r.page), 'на публичной странице нет путей к папкам сервера')
})

test('запуск с правильным .env (даже сохранённым в UTF-16): панель включена, предупреждений нет', async () => {
  for (const env of [Buffer.from('ADMIN_PASSWORD=длинный-пароль-123\n'), utf16le('ADMIN_PASSWORD=длинный-пароль-123\n')]) {
    const r = await boot({ '.env': env }, { wait: 100 })
    assert.equal(r.status, 200)
    assert.match(r.out, /админ-панель:\s+http:\/\/127\.0\.0\.1:\d+\/admin/)
    assert.ok(!r.out.includes('⚠'), 'при исправном .env нет тревожных сообщений: ' + r.out)
    assert.ok(!r.out.includes('длинный-пароль'), 'пароль не печатается в консоль')
  }
})

test('правка .env у работающего сервера: он напоминает про перезапуск', async () => {
  const r = await boot({ '.env': 'PORT=1\n' }, { wait: 3500, after: async (root) => { await new Promise((r) => setTimeout(r, 300)); fs.writeFileSync(path.join(root, '.env'), 'ADMIN_PASSWORD=новый-пароль-123\n') } })
  assert.match(r.out, /Файл \.env изменился.*перезапуск/s)
})
