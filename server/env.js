// Минимальная замена dotenv: читает файл .env (KEY=value, # комментарии, значения в кавычках).
// Уже заданные (и непустые) переменные окружения не перезаписываются — их приоритет выше файла.
// Кроме значений, возвращает «разбор полётов»: какие строки не поняты, какие ключи повторяются —
// из этого server/diagnose.js составляет подсказки, почему настройка «не сработала».
import fs from 'node:fs'

const KEY = /^[A-Za-z_][A-Za-z0-9_]*$/

// .env могли сохранить не в UTF-8: PowerShell («echo … > .env») и «Юникод» в Блокноте пишут UTF-16.
export function decodeEnv(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return { text: buf.subarray(2).toString('utf16le'), encoding: 'UTF-16' }
  if (buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2, 2 + ((buf.length - 2) & ~1)))
    return { text: swapped.swap16().toString('utf16le'), encoding: 'UTF-16' }
  }
  // UTF-16 без метки порядка байтов: символы ASCII чередуются с нулевыми байтами
  if (buf.length >= 4 && buf[0] !== 0 && buf[1] === 0 && buf[2] !== 0 && buf[3] === 0) return { text: buf.toString('utf16le'), encoding: 'UTF-16' }
  return { text: buf.toString('utf8').replace(/^\uFEFF/, ''), encoding: 'UTF-8' }
}

export function parseEnvDetailed(text) {
  const values = {}
  const problems = [] // { line, reason: 'no_equals' | 'bad_key', yaml?, key? }
  const seen = {}     // КЛЮЧ -> [{ line, empty }] — все места, где он упомянут (повторы: действует последний)
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('#')) return
    const eq = line.indexOf('=')
    if (eq < 1) { problems.push({ line: i + 1, reason: 'no_equals', yaml: /^[^=\s][^=]*?\s*:\s*\S/.test(line) }); return }
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '')
    if (!KEY.test(key)) { problems.push({ line: i + 1, reason: 'bad_key', key }); return }
    let value = line.slice(eq + 1).trim()
    const quote = value[0]
    if ((quote === '"' || quote === "'") && value.length >= 2 && value.endsWith(quote)) value = value.slice(1, -1)
    else value = value.replace(/\s+#.*$/, '') // комментарий после значения без кавычек
    // пустая строка («ADMIN_PASSWORD=» из шаблона) не стирает значение, вписанное выше: чаще всего это забытый хвост шаблона
    if (value !== '' || !(key in values)) values[key] = value
    ;(seen[key] ||= []).push({ line: i + 1, empty: value === '' })
  })
  return { values, problems, seen }
}

export const parseEnv = (text) => parseEnvDetailed(text).values

// Читает файл и дописывает значения в env. Пустая переменная окружения считается незаданной
// (иначе пустой ADMIN_PASSWORD, оставшийся в системе, молча перебивал бы значение из файла).
export function loadEnvFile(file, env = process.env) {
  let buf
  try { buf = fs.readFileSync(file) } catch { return { found: false, file, values: {}, problems: [], seen: {}, applied: [], encoding: '' } }
  const { text, encoding } = decodeEnv(buf)
  const parsed = parseEnvDetailed(text)
  const applied = []
  for (const [k, v] of Object.entries(parsed.values)) {
    if (env[k] === undefined || env[k] === '') { env[k] = v; applied.push(k) }
  }
  return { found: true, file, encoding, ...parsed, applied }
}
