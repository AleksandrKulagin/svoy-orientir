// Общий сигнал для эффектов на папках. Когда окно-папка начинает закрываться,
// круговая волна клика и подсказка на папке должны исчезнуть сразу: иначе они
// продолжают играть под затухающим окном и проступают на странице после закрытия.
const EVENT = 'folder-fx-clear'

export function clearFolderEffects() {
  window.dispatchEvent(new Event(EVENT))
}

export function onFolderEffectsClear(handler) {
  window.addEventListener(EVENT, handler)
  return () => window.removeEventListener(EVENT, handler)
}
