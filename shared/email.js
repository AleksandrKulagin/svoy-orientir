// Проверка адреса электронной почты — ОДНА на форму сайта (src/components/dialogs/EnrollDialog.jsx) и сервер (server/validate.js),
// поэтому правила не могут разойтись, а форму нельзя «обойти» прямым запросом к серверу.
// Файл не зависит ни от браузера, ни от Node.js — только чистый JavaScript.
//
// Правила практичные, а не «по RFC до последней запятой»: одна «собака», имя ящика из букв, цифр и обычных знаков,
// домен из меток через точку (с обязательной точкой), последняя метка — буквы. Кириллические адреса (имя@почта.рф) допустимы.
// Подсказка при любой ошибке одна и та же — и для пустого поля, и для неверного адреса.

export const EMAIL_MAX = 254   // предел длины адреса целиком (RFC 5321)
const LOCAL_MAX = 64           // предел длины части до «@»

const LOCAL_CHAR = "[\\p{L}\\p{N}!#$%&'*+/=?^_`{|}~-]"
const LOCAL = new RegExp(`^${LOCAL_CHAR}+(?:\\.${LOCAL_CHAR}+)*$`, 'u')   // без точки в начале и в конце, без «..»
const LABEL = '[\\p{L}\\p{N}](?:[\\p{L}\\p{N}-]*[\\p{L}\\p{N}])?'           // метка домена: дефис не по краям
const DOMAIN = new RegExp(`^${LABEL}(?:\\.${LABEL})+$`, 'u')                // минимум две метки, то есть есть точка
const TLD = /^(?:\p{L}{2,}|xn--[a-z0-9-]{2,})$/iu                           // .ru, .com, .рф или punycode (xn--p1ai)

// Единственная подсказка: показывается, если поле не заполнено или в нём не адрес электронной почты.
export const EMAIL_MESSAGE = 'Введите корректный адрес электронной почты, например: name@example.ru'

// Пробелы по краям (в том числе неразрывные) не считаются ошибкой — при отправке они просто обрезаются.
export const normalizeEmail = (value) => String(value ?? '').replace(/^[\s\u00a0]+|[\s\u00a0]+$/g, '')

export function isEmail(value) {
  const v = normalizeEmail(value)
  if (!v || v.length > EMAIL_MAX || /\s/.test(v)) return false
  const parts = v.split('@')
  if (parts.length !== 2) return false
  const [local, domain] = parts
  return local.length <= LOCAL_MAX && LOCAL.test(local) && DOMAIN.test(domain) && TLD.test(domain.slice(domain.lastIndexOf('.') + 1))
}

// '' — адрес в порядке, иначе единственная подсказка EMAIL_MESSAGE
export const explainEmail = (value) => (isEmail(value) ? '' : EMAIL_MESSAGE)
