// Подсказки при запуске: почему настройка из .env могла «не сработать».
// Самая частая беда — молчаливая: файл назван не так, сохранён не в той кодировке, строка записана не в том виде.
// Сервер не выдаёт значений паролей — только имена переменных и номера строк.
import fs from 'node:fs'
import path from 'node:path'
import { KNOWN_ENV_KEYS } from './config.js'

const squash = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')

function distance(a, b) { // расстояние Левенштейна — для опечаток вроде ADMIN_PASWORD
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  }
  return d[a.length][b.length]
}

// на какую известную переменную похоже написанное имя (null — ни на какую)
export function similarKey(name) {
  if (KNOWN_ENV_KEYS.includes(name)) return null
  const sq = squash(name)
  for (const k of KNOWN_ENV_KEYS) if (squash(k) === sq) return k // другой регистр, пробел или дефис вместо «_»
  let best = null
  for (const k of KNOWN_ENV_KEYS) { const dist = distance(sq, squash(k)); if (dist <= 2 && (!best || dist < best.dist)) best = { k, dist } }
  return best ? best.k : null
}

const MISNAMED = ['.env.txt', 'env', 'env.txt', '.env.local', '.env.production', '.env.development', '.env.example']

// → [{ level: 'warn' | 'info', text }]
export function diagnoseEnv({ root, loaded, config }) {
  const out = []
  const warn = (text) => out.push({ level: 'warn', text })
  const info = (text) => out.push({ level: 'info', text })

  if (!loaded.found) {
    warn(`Файл «.env» не найден (искал здесь: ${loaded.file}). Все настройки сейчас по умолчанию.`)
    const near = MISNAMED.filter((n) => fs.existsSync(path.join(root, n)))
    if (near.includes('.env.txt') || near.includes('env.txt')) warn('Рядом лежит «.env.txt»: Windows скрыла расширение .txt. Включите показ расширений (Проводник → Вид → Расширения имён файлов) и переименуйте файл в «.env».')
    else if (near.includes('.env.example')) warn('Лежит только «.env.example» — это шаблон, он не читается. Скопируйте его в файл «.env» (без «.example») и впишите значения уже туда.')
    else if (near.length) warn(`Найден файл «${near[0]}», а сервер читает только «.env». Переименуйте его.`)
    else warn('Создайте файл «.env» рядом с package.json (скопируйте .env.example).')
  } else {
    if (loaded.encoding !== 'UTF-8') info(`Файл .env сохранён в ${loaded.encoding} — я его прочитал, но лучше пересохранить как UTF-8.`)
    for (const p of loaded.problems) {
      if (p.reason === 'no_equals') warn(`.env, строка ${p.line}: не понял — нет знака «=». Нужен вид ИМЯ=значение${p.yaml ? ' (двоеточие здесь не подходит)' : ''}, например ADMIN_PASSWORD=ваш-пароль.`)
      else {
        const guess = similarKey(p.key)
        warn(`.env, строка ${p.line}: имя «${p.key}» не подходит (только латинские буквы, цифры и «_»)${guess ? `. Возможно, нужно ${guess}` : ''}.`)
      }
    }
    for (const key of Object.keys(loaded.values)) {
      const guess = similarKey(key)
      if (guess) warn(`.env: «${key}» — похоже на ${guess}. Имя должно быть записано ровно так: заглавными буквами, через «_».`)
    }
    for (const [key, uses] of Object.entries(loaded.seen)) {
      if (uses.length > 1) warn(`.env: ${key} указан ${uses.length} раза (строки ${uses.map((u) => u.line).join(', ')}). Действует последнее непустое значение — оставьте лучше одну строку, чтобы не путаться.`)
    }
  }

  if (!config.adminPassword) {
    const uses = loaded.seen?.ADMIN_PASSWORD
    if (loaded.found && !uses && !out.some((o) => /ADMIN_PASSWORD/.test(o.text))) warn('В .env нет строки ADMIN_PASSWORD=… — добавьте её, и админ-панель включится.')
    else if (uses && uses.every((u) => u.empty) && uses.length === 1) warn(`.env, строка ${uses[0].line}: ADMIN_PASSWORD пустой — впишите пароль сразу после знака «=».`)
    warn('После правки .env остановите сервер (Ctrl+C) и запустите снова: файл читается только при запуске.')
  } else if (config.adminPassword.length < 8) {
    warn('Пароль админ-панели короче 8 символов — придумайте подлиннее: через панель проходят персональные данные.')
  }
  return out
}
