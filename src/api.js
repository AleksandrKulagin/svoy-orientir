// Отправка заявки. Адрес обработчика задайте в файле .env:  VITE_ENROLL_URL=https://ваш-адрес
// При ошибке бросает Error с полями status (код ответа) и, если сервер нашёл неверные поля, fields: { поле: сообщение }.
export async function sendEnrollment(data) {
  const url = import.meta.env.VITE_ENROLL_URL
  if (!url) {
    console.info('VITE_ENROLL_URL не задан, заявка никуда не отправлена:', data)
    return
  }
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  if (!res.ok) {
    let body = null
    try { body = await res.json() } catch { /* ответ без тела */ }
    throw Object.assign(new Error(body?.message || `HTTP ${res.status}`), { status: res.status, fields: body?.error === 'validation' ? body.fields : undefined })
  }
}
