// Загрузка видеофайлов в панели: проверка файла до отправки и отправка на сервер.
// Видео шлётся как есть (тело запроса — сам файл, без base64), имя — в заголовке X-File-Name.
import { apiUpload } from './api.js'

export const MAX_VIDEO = 500 * 1024 * 1024 // как на сервере
export const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|ogv)$/i
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v', 'video/m4v', 'video/ogg', 'video/ogv']
export const VIDEO_ACCEPT = '.mp4,.webm,.mov,.m4v,.ogv,video/mp4,video/webm,video/quicktime,video/x-m4v,video/ogg'

export function checkVideoFile(file) {
  if (!file) return 'Файл не выбран'
  if (!VIDEO_EXT_RE.test(file.name || '') && !VIDEO_TYPES.includes(file.type)) return 'Нужен видеофайл: MP4, WebM, MOV, M4V или OGV'
  if (!file.size) return 'Файл видео пустой'
  if (file.size > MAX_VIDEO) return 'Видео больше 500 МБ — выберите файл поменьше'
  return ''
}

// Без id — загрузка нового ролика, с id — замена файла у существующего.
// Бросает Error с понятным текстом; 401 пробрасывается как есть — общий обработчик покажет форму входа.
export async function uploadVideo(file, { id = null, onProgress } = {}) {
  const problem = checkVideoFile(file)
  if (problem) throw new Error(problem)
  const path = id ? `/api/admin/videos/${id}/file` : '/api/admin/videos'
  return apiUpload(path, {
    method: id ? 'PUT' : 'POST',
    file,
    headers: { 'X-File-Name': encodeURIComponent(file.name || `video.${(VIDEO_EXT_RE.exec(file.name || '')?.[1] || 'mp4')}`) },
    onProgress,
  })
}

// Читаемый текст ошибки из ответа сервера
export const videoErrorText = (ex) => Object.values(ex?.data?.fields || {})[0] || ex?.message || 'Не удалось загрузить видео'

export const formatSize = (bytes) => (bytes >= 1024 * 1024
  ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`
  : `${Math.max(1, Math.round(bytes / 1024))} КБ`)
