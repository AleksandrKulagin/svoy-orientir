// «Визуальный захват» при перетаскивании: карточка, которую тащат, сама едет за курсором —
// видно, что её взяли, и куда она встанет. Родная полупрозрачная копия HTML5-перетаскивания
// прячется пустым элементом (setDragImage), а сама карточка:
//   • получает класс is-dragging — приподнята, в рамке цвета сайта, полупрозрачна;
//   • pointer-events: none — события dragover проходят СКВОЗЬ неё на карточки под курсором;
//   • движется transform'ом вслед за курсором, не выезжая за пределы списка-контейнера.
// После drop/dragend (или отмене Esc) карточка возвращается на место, а перестановку
// доигрывает анимация FLIP в ContentTab/TariffsBody.
export function startGhostDrag(e, el) {
  if (!e.dataTransfer || !el) return
  // пустой «ghost» в 1px вне экрана: браузер рисует его вместо копии карточки
  const ghost = document.createElement('div')
  ghost.style.cssText = 'position:absolute;left:-100px;top:-100px;width:1px;height:1px;opacity:0;pointer-events:none'
  document.body.append(ghost)
  try { e.dataTransfer.setDragImage(ghost, 0, 0) } catch { /* старые браузеры: останется родная копия */ }

  const startX = e.clientX
  const startY = e.clientY
  const base = el.getBoundingClientRect()
  const box = el.parentElement?.getBoundingClientRect() // список, в пределах которого живёт карточка

  el.classList.add('is-dragging')

  let frame = null
  const move = (ev) => {
    if (frame) return // не чаще кадра: карточка едет за курсором плавно
    const cx = ev.clientX
    const cy = ev.clientY
    frame = requestAnimationFrame(() => {
      frame = null
      let dx = cx - startX
      let dy = cy - startY
      if (box) {
        // курсор мог уйти далеко — карточка не выезжает за границы своего списка
        if (base.height <= box.height) dy = Math.min(Math.max(dy, box.top - base.top), box.bottom - base.bottom)
        if (base.width <= box.width) dx = Math.min(Math.max(dx, box.left - base.left), box.right - base.right)
      }
      el.style.transform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px)`
    })
  }
  const stop = () => {
    document.removeEventListener('dragover', move, true)
    document.removeEventListener('dragend', stop, true)
    if (frame) cancelAnimationFrame(frame)
    el.classList.remove('is-dragging')
    el.style.transform = ''
    ghost.remove()
  }
  document.addEventListener('dragover', move, true)
  document.addEventListener('dragend', stop, true)
}
