// Проверка и очистка данных заявки. Возвращает { ok, value } либо { ok: false, errors: { поле: 'сообщение' } }.
import { findTariff } from './tariffs.js'

export const LIMITS = { name: 100, contact: 120, comment: 2000 }

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g // всё управляющее, кроме \t и \n
const oneLine = (s) => s.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
const multiLine = (s) => s.normalize('NFC').replace(/\r\n?/g, '\n').replace(CONTROL, '').trim()

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const PHONE = /^\+?[\d\s().-]{6,}$/

export function isContact(s) {
  if (EMAIL.test(s)) return true
  if (!PHONE.test(s)) return false
  const digits = s.replace(/\D/g, '').length
  return digits >= 10 && digits <= 15
}

const truthy = (v) => v === true || (typeof v === 'string' && /^(on|true|1|yes|да)$/i.test(v.trim()))

export function validateEnrollment(body) {
  const errors = {}
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }

  const str = (v) => (typeof v === 'string' ? v : undefined)

  const name = str(body.name) !== undefined ? oneLine(body.name) : ''
  if (!name) errors.name = 'Укажите имя'
  else if (name.length > LIMITS.name) errors.name = `Имя слишком длинное (не больше ${LIMITS.name} символов)`

  const contact = str(body.contact) !== undefined ? oneLine(body.contact) : ''
  if (!contact || !isContact(contact) || contact.length > LIMITS.contact) errors.contact = 'Укажите телефон или e-mail'

  let comment = ''
  if (body.comment !== undefined && body.comment !== null) {
    if (typeof body.comment !== 'string') errors.comment = 'Комментарий должен быть текстом'
    else {
      comment = multiLine(body.comment)
      if (comment.length > LIMITS.comment) errors.comment = `Комментарий слишком длинный (не больше ${LIMITS.comment} символов)`
    }
  }

  if (!truthy(body.consent)) errors.consent = 'Нужно согласие на обработку персональных данных'

  const tariff = findTariff(body.tariff)
  if (!tariff) errors.tariff = 'Неизвестный тариф'

  if (Object.keys(errors).length) return { ok: false, errors }
  const clientPrice = typeof body.price === 'number' ? body.price : Number(body.price)
  return { ok: true, value: { name, contact, comment, tariff }, clientPrice: Number.isFinite(clientPrice) ? clientPrice : null }
}

// Заметка администратора: текст до 2000 символов с переносами строк. null — слишком длинная или не текст.
export function cleanNote(value) {
  if (typeof value !== 'string') return null
  const note = multiLine(value)
  return note.length > LIMITS.comment ? null : note
}
