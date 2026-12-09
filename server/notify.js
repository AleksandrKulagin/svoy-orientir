// Уведомление о новой заявке: Telegram-бот и/или произвольный webhook (например, Make/Zapier/n8n,
// из которых письмо на почту отправляется в пару кликов). Оба канала необязательны.
// Сбой уведомления НИКОГДА не ломает приём заявки: она уже записана, ошибка только пишется в лог.
import { priceText } from './tariffs.js'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function formatTelegram(app, publicUrl = '') {
  return [
    `🆕 <b>Новая заявка №${app.id}</b>`,
    `Тариф: <b>${esc(app.tariff.title)}</b> — ${esc(priceText(app.price))}`,
    `Имя: ${esc(app.name)}`,
    `Контакт: ${esc(app.contact)}`,
    app.comment ? `Комментарий: ${esc(app.comment)}` : '',
    publicUrl ? `<a href="${esc(publicUrl)}/admin">Открыть админ-панель</a>` : '',
  ].filter(Boolean).join('\n')
}

export function createNotifier(config, { log = () => {}, fetchImpl = globalThis.fetch } = {}) {
  const { telegram, webhookUrl } = config
  const channels = []

  if (telegram.token && telegram.chatId) {
    channels.push(['telegram', async (app) => {
      const res = await fetchImpl(`${telegram.apiBase}/bot${telegram.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: telegram.chatId, text: formatTelegram(app, config.publicUrl), parse_mode: 'HTML', disable_web_page_preview: true }),
        signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
    }])
  }
  if (webhookUrl) {
    channels.push(['webhook', async (app) => {
      const res = await fetchImpl(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event: 'enrollment', ...app }),
        signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
    }])
  }

  return {
    channels: channels.map(([name]) => name),
    // возвращает промисс, но вызывающий код его не ждёт; ошибки проглатываются в лог (без персональных данных)
    notify(app) {
      return Promise.allSettled(channels.map(async ([name, send]) => {
        try { await send(app) } catch (e) { log('warn', `уведомление «${name}» не отправлено: ${e.message}`) }
      }))
    },
  }
}
