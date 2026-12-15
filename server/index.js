// Запуск сервера:  npm start   (перед этим один раз:  npm run build)
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { ROOT, loadConfig } from './config.js'
import { loadEnvFile } from './env.js'
import { createApp } from './app.js'
import { diagnoseEnv } from './diagnose.js'

const envFile = path.join(ROOT, '.env')
const loaded = loadEnvFile(envFile)
const config = loadConfig()
const hints = diagnoseEnv({ root: ROOT, loaded, config })
const app = createApp(config)

const server = http.createServer(app.handler)
server.requestTimeout = 30_000   // запрос (тело заявки) должен прийти за 30 с; на отдачу видео это не влияет
server.headersTimeout = 15_000

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE' ? `Порт ${config.port} уже занят. Задайте другой: PORT=3001 (или в файле .env).` : err)
  process.exit(1)
})

server.listen(config.port, config.host, () => {
  const where = `http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`
  console.log(`Сервер запущен: ${where}`)
  console.log(`  сайт:          ${config.distDir}`)
  console.log(`  заявки:        ${app.store.file}`)
  console.log(`  настройки:     ${loaded.found ? `.env прочитан (задано переменных: ${Object.keys(loaded.values).length})` : '.env НЕ НАЙДЕН — используются значения по умолчанию'}`)
  console.log(`  админ-панель:  ${config.adminPassword ? `${where}/admin (логин: ${config.adminUser})` : 'выключена (задайте ADMIN_PASSWORD)'}`)
  console.log(`  уведомления:   ${app.channels.length ? app.channels.join(', ') : 'не настроены (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID или NOTIFY_WEBHOOK_URL)'}`)
  if (hints.length) {
    console.log('\nНа что обратить внимание:')
    for (const h of hints) console.log(`  ${h.level === 'warn' ? '⚠' : 'ℹ'} ${h.text}`)
  }
})

// .env читается только при запуске. Если его правят у работающего сервера — напомним, что нужен перезапуск
// (в режиме «npm run server» сервер перезапускается сам при правке кода, но за .env не следит).
fs.watchFile(envFile, { interval: 2000 }, (now, before) => {
  if (now.mtimeMs === before.mtimeMs) return
  console.log('\n⚠ Файл .env изменился. Новые настройки вступят в силу после перезапуска: остановите сервер (Ctrl+C) и запустите снова.')
  fs.unwatchFile(envFile)
}).unref()

function shutdown(signal) {
  console.log(`\n${signal}: останавливаю сервер…`)
  const saved = app.stop() // дописываем на диск то, что ещё пишется (история изменений), и только потом выходим
  server.close(() => saved.finally(() => process.exit(0)))
  server.closeIdleConnections?.()
  setTimeout(() => process.exit(0), 5000).unref() // долгие загрузки видео не держат остановку дольше 5 секунд
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
