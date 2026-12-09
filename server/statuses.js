// Статусы заявки в админ-панели. Ключ хранится в файле, подпись показывается человеку (панель и CSV).
export const STATUSES = {
  new: 'Новая',
  in_progress: 'В работе',
  done: 'Обработана',
  canceled: 'Отказ',
}
export const DEFAULT_STATUS = 'new'
export const isStatus = (v) => typeof v === 'string' && Object.prototype.hasOwnProperty.call(STATUSES, v)
