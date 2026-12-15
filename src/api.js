// Отправка заявки. По умолчанию — на тот же сервер, что отдаёт сайт (/api/enroll). Если форма шлёт на отдельный сервер,
// задайте в файле .env перед сборкой:  VITE_ENROLL_URL=https://ваш-адрес
// Раньше при незаданном адресе заявка молча «уходила в консоль», а посетитель видел «Спасибо» — заявка терялась.
// Теперь при недоступном сервере посетитель увидит ошибку и сможет повторить.
// При ошибке бросает Error с полями status (код ответа) и, если сервер нашёл неверные поля, fields: { поле: сообщение }.
const ENROLL_URL = import.meta.env.VITE_ENROLL_URL || '/api/enroll'

export async function sendEnrollment(data) {
  const url = ENROLL_URL
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  if (!res.ok) {
    let body = null
    try { body = await res.json() } catch { /* ответ без тела */ }
    throw Object.assign(new Error(body?.message || `HTTP ${res.status}`), { status: res.status, fields: body?.error === 'validation' ? body.fields : undefined })
  }
}
