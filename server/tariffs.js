// Тарифы, как их знает сервер. Цену берём ОТСЮДА, а не из заявки: страница в браузере может быть устаревшей
// или подделанной. При изменении цен или названий в src/content.js (TARIFFS) поправьте и этот файл —
// тест `npm test` сверяет оба списка и подскажет, если они разошлись.
export const TARIFFS = {
  intro: { title: 'Первый ориентир', price: 0 },
  full: { title: 'Полный ориентир', price: 799 },
  supervision: { title: 'Супервизионный ориентир специалисту', price: 1299 },
}

const norm = (s) => String(s).normalize('NFC').trim().toLowerCase()

// Тариф можно передать ключом ('full') или названием ('Полный ориентир') — фронтенд присылает название.
export function findTariff(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  const v = norm(value)
  for (const [key, t] of Object.entries(TARIFFS)) {
    if (norm(key) === v || norm(t.title) === v) return { key, title: t.title, price: t.price }
  }
  return null
}

export const priceText = (p) => (p === 0 ? 'Бесплатно' : `${p} ₽`)
