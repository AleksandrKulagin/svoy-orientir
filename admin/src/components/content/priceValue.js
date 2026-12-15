// Цена тарифа из поля ввода. Пустое поле — это НЕ ноль: Number('') даёт 0, и тариф молча становился «Бесплатно».
// Возвращает целое число от 0 до PRICE_MAX или null, если значение не годится.
export const PRICE_MAX = 1_000_000
export const PRICE_HINT = 'Укажите цену — целое число от 0 до 1 000 000 (0 покажется как «Бесплатно»)'

export function readPrice(text) {
  const s = String(text ?? '').trim()
  if (s === '') return null
  const n = Number(s)
  return Number.isInteger(n) && n >= 0 && n <= PRICE_MAX ? n : null
}
