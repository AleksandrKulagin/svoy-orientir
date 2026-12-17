// Загрузка картинок в панели: проверка файла и отправка на сервер (POST /api/admin/media).
// Один код для всех мест, где можно заменить картинку (приветственный блок, фото раздела «Тарифы»).
import { api } from './api.js'

export const MAX_IMAGE = 3 * 1024 * 1024 // как на сервере
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const IMAGE_ACCEPT = IMAGE_TYPES.join(',')

// Проверка файла до отправки: возвращает текст ошибки или '' (файл годится)
export function checkImageFile(file) {
  if (!file) return 'Файл не выбран'
  if (!IMAGE_TYPES.includes(file.type)) return 'Нужна картинка PNG, JPEG, WebP или GIF'
  if (file.size > MAX_IMAGE) return 'Файл больше 3 МБ — выберите поменьше'
  return ''
}

const readAsDataUrl = (file) => new Promise((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(r.result)
  r.onerror = () => no(new Error('Не удалось прочитать файл'))
  r.readAsDataURL(file)
})

// Загружает файл под именем name (poster, promo-1, tariffs-photo…), возвращает адрес картинки на сайте.
// Бросает Error с понятным текстом; 401 пробрасывается как есть — общий обработчик покажет форму входа.
export async function uploadMedia(name, file) {
  const problem = checkImageFile(file)
  if (problem) throw new Error(problem)
  const dataUrl = await readAsDataUrl(file)
  const res = await api('/api/admin/media', { method: 'POST', body: { name, dataUrl } })
  return res.url
}

// Обложка видео: сохраняется сразу вместе с привязкой к ролику (PUT …/videos/:id/poster)
export async function uploadVideoPoster(id, file) {
  const problem = checkImageFile(file)
  if (problem) throw new Error(problem)
  const dataUrl = await readAsDataUrl(file)
  return api(`/api/admin/videos/${id}/poster`, { method: 'PUT', body: { dataUrl } })
}

export async function removeVideoPoster(id) {
  return api(`/api/admin/videos/${id}/poster`, { method: 'DELETE' })
}

// Читаемый текст ошибки из ответа сервера
export const errorText = (ex) => Object.values(ex?.data?.fields || {})[0] || ex?.message || 'Не удалось загрузить картинку'
