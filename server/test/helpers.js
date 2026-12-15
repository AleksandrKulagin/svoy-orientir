import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { loadConfig } from '../config.js'
import { createApp } from '../app.js'

export function tmpDir(prefix = 'svoy-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

// Запускает приложение на свободном порту. env — переменные окружения (как в .env), tweak — правки готового config.
export async function startApp({ env = {}, tweak, fetchImpl, dataDir, distDir } = {}) {
  const root = tmpDir()
  const config = loadConfig({ DATA_DIR: dataDir || path.join(root, 'data'), DIST_DIR: distDir || path.join(root, 'dist'), ...env }, root)
  config.silent = true
  if (tweak) tweak(config)
  const app = createApp(config, { fetchImpl })
  const server = http.createServer(app.handler)
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  const url = `http://127.0.0.1:${server.address().port}`
  return {
    url, config, app, root,
    async close() { server.closeAllConnections?.(); await new Promise((ok) => server.close(ok)); await app.stop(); fs.rmSync(root, { recursive: true, force: true }) },
  }
}

// «Сырой» запрос без нормализации адреса и автоматической распаковки — как его увидит сервер.
export function raw(url, { method = 'GET', path: p, headers = {}, body } = {}) {
  const u = new URL(url)
  return new Promise((ok, fail) => {
    const req = http.request({ host: u.hostname, port: u.port, method, path: p ?? u.pathname + u.search, headers }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', fail)
    req.end(body)
  })
}

// Заявка ровно в том виде, в каком её шлёт EnrollDialog.jsx: поля формы + tariff (название) и price.
export const formBody = (over = {}) => ({ name: 'Анна', contact: 'anna@example.com', comment: '', consent: 'on', tariff: 'Полный ориентир', price: 799, ...over })

export const postJson = (base, body, headers = {}) => fetch(`${base}/api/enroll`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) })

export const basic = (user, pass) => ({ Authorization: 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64') })

export async function waitFor(fn, ms = 3000) {
  const t0 = Date.now()
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() - t0 > ms) throw new Error('waitFor: время вышло')
    await new Promise((r) => setTimeout(r, 25))
  }
}

// Маленький сервер-«пустышка», который запоминает пришедшие запросы (вместо настоящих Telegram/webhook).
export async function mockServer(status = 200) {
  const calls = []
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    calls.push({ method: req.method, url: req.url, body: Buffer.concat(chunks).toString('utf8') })
    res.writeHead(status, { 'Content-Type': 'application/json' }).end('{"ok":true}')
  })
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  return { calls, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((ok) => { server.closeAllConnections?.(); server.close(ok) }) }
}

// Заявка «из прошлой версии»: тогда в контакт можно было писать и телефон. Кладём её в хранилище напрямую, в обход проверки.
export const legacyApplication = (store, over = {}) => store.add({
  createdAt: new Date().toISOString(), name: 'Старая заявка', contact: '+7 (495) 123-45-67', comment: '',
  tariff: { key: 'full', title: 'Полный ориентир' }, price: 799, consent: true, consentAt: new Date().toISOString(), ...over,
})
