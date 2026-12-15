// Настройки сервера. Всё задаётся переменными окружения или файлом .env в корне проекта (см. .env.example).
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// Все переменные, которые понимает сервер (и сайт: VITE_ENROLL_URL). По этому списку server/diagnose.js ловит опечатки в .env.
export const KNOWN_ENV_KEYS = [
  'PORT', 'HOST', 'DIST_DIR', 'DATA_DIR', 'ADMIN_USER', 'ADMIN_PASSWORD', 'ADMIN_SESSION_HOURS', 'PUBLIC_URL', 'CORS_ORIGIN',
  'TRUST_PROXY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_API_BASE', 'NOTIFY_WEBHOOK_URL',
  'ENROLL_RATE_MAX', 'ENROLL_RATE_WINDOW_MIN', 'TIMEZONE', 'VITE_ENROLL_URL',
]

const int = (value, fallback, { min = 1, max = Infinity } = {}) => {
  const n = Number.parseInt(value, 10)
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback
}
const flag = (value) => /^(1|true|yes|on)$/i.test(String(value ?? '').trim())
const list = (value) => String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean)

export function loadConfig(env = process.env, root = ROOT) {
  return {
    port: int(env.PORT, 3000, { min: 0, max: 65535 }),
    host: env.HOST || '0.0.0.0',
    distDir: path.resolve(root, env.DIST_DIR || 'dist'),
    dataDir: path.resolve(root, env.DATA_DIR || 'data'),

    // Админ-доступ к заявкам. Пока пароль не задан, админские адреса отключены (отвечают 404).
    adminUser: env.ADMIN_USER || 'admin',
    adminPassword: env.ADMIN_PASSWORD || '',
    adminSessionMs: int(env.ADMIN_SESSION_HOURS, 12, { max: 24 * 30 }) * 3_600_000, // сколько панель помнит вход без действий

    // Адрес сайта (https://ваш-сайт.ru) — по желанию; если задан, в уведомлении о заявке появится ссылка на админ-панель
    publicUrl: String(env.PUBLIC_URL || '').trim().replace(/\/+$/, ''),

    // Откуда разрешено слать заявки, если сайт лежит на другом адресе (например, на GitHub Pages).
    // Список через запятую, «*» — откуда угодно. Если сайт и сервер на одном адресе, оставьте пусто.
    corsOrigins: list(env.CORS_ORIGIN),

    // true — сервер стоит за nginx/Caddy/Cloudflare и настоящий IP берётся из X-Forwarded-For
    trustProxy: flag(env.TRUST_PROXY),

    // Уведомления о новых заявках (оба необязательны)
    telegram: { token: env.TELEGRAM_BOT_TOKEN || '', chatId: env.TELEGRAM_CHAT_ID || '', apiBase: env.TELEGRAM_API_BASE || 'https://api.telegram.org' },
    webhookUrl: env.NOTIFY_WEBHOOK_URL || '',

    // Защита формы от спама: не больше N заявок с одного IP за окно
    enrollLimit: { max: int(env.ENROLL_RATE_MAX, 5), windowMs: int(env.ENROLL_RATE_WINDOW_MIN, 10) * 60_000 },
    // Защита админки от подбора пароля: не больше N неудачных входов с одного IP за окно
    authLimit: { max: 10, windowMs: 15 * 60_000 },

    // лимит тела поднят ради картинок из панели (base64 ≈ +33% к размеру файла; сама
    // картинка проверяется на 3 МБ). Заявка — пара килобайт, спам и так ограничен лимитом
    maxBodyBytes: 4.5 * 1024 * 1024,
    timeZone: env.TIMEZONE || 'Asia/Omsk', // для даты в CSV: UTC+6 — на 3 часа больше московского времени
    silent: false,
  }
}
