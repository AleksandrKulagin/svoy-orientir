// Свёрнутые разделы помнятся между визитами панели — каждый раскрывается своим «шевроном».
const COLLAPSE_KEY = 'so-admin-collapsed-sections'

export const readCollapsed = () => {
  try { return new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]')) } catch { return new Set() }
}
export const writeCollapsed = (set) => {
  try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...set])) } catch { /* ignore */ }
}
