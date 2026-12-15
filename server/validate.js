// Проверка и очистка данных заявки. Возвращает { ok, value } либо { ok: false, errors: { поле: 'сообщение' } }.
// findTariffFn — где искать тариф: по умолчанию зашитый список, сервер передаёт
// текущий из панели администратора (цены могла поменять панель).
import { findTariff as staticFindTariff } from './tariffs.js'
import { explainEmail } from '../shared/email.js'

// Лимиты синхронны с формой на сайте (src/components/dialogs/EnrollDialog.jsx):
// под полем счётчик показывает введённые и оставшиеся символы.
export const LIMITS = { name: 60, comment: 500, note: 2000 } // note — заметка администратора (поле в панели: maxLength=2000)

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g // всё управляющее, кроме \t и \n
const oneLine = (s) => s.normalize('NFC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
const multiLine = (s) => s.normalize('NFC').replace(/\r\n?/g, '\n').replace(CONTROL, '').trim()

// Адрес проверяется тем же кодом, что и в форме на сайте (shared/email.js).
export { isEmail } from '../shared/email.js'

export function validateEnrollment(body, findTariffFn = staticFindTariff) {
  const errors = {}
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, errors: { _: 'Ожидается JSON-объект' } }

  const str = (v) => (typeof v === 'string' ? v : undefined)

  const name = str(body.name) !== undefined ? oneLine(body.name) : ''
  if (!name) errors.name = 'Укажите имя'
  else if (name.length > LIMITS.name) errors.name = `Имя слишком длинное (не больше ${LIMITS.name} символов)`

  // «contact» — название поля в API и в файле заявок осталось прежним (в старых заявках там бывают телефоны), но принимается только e-mail
  const contact = str(body.contact) !== undefined ? oneLine(body.contact) : ''
  const contactError = explainEmail(contact)
  if (contactError) errors.contact = contactError

  let comment = ''
  if (body.comment !== undefined && body.comment !== null) {
    if (typeof body.comment !== 'string') errors.comment = 'Комментарий должен быть текстом'
    else {
      comment = multiLine(body.comment)
      if (comment.length > LIMITS.comment) errors.comment = `Комментарий слишком длинный (не больше ${LIMITS.comment} символов)`
    }
  }

  // согласие на ПДн больше не спрашивается отдельным флажком в форме записи —
  // отправка формы и есть согласие (см. политику обработки ПДн)

  const tariff = findTariffFn(body.tariff)
  if (!tariff) errors.tariff = 'Неизвестный тариф'

  if (Object.keys(errors).length) return { ok: false, errors }
  const clientPrice = typeof body.price === 'number' ? body.price : Number(body.price)
  return { ok: true, value: { name, contact, comment, tariff }, clientPrice: Number.isFinite(clientPrice) ? clientPrice : null }
}

// Заметка администратора: текст до LIMITS.note (2000) символов с переносами строк. null — слишком длинная или не текст.
export function cleanNote(value) {
  if (typeof value !== 'string') return null
  const note = multiLine(value)
  return note.length > LIMITS.note ? null : note
}
