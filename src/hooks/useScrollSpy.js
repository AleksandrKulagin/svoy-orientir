// Прокрутка страницы: «шапка уехала» (scrolled), «кнопка Наверх видна» (showTop)
// и активный раздел под «линией чтения» (activeId) — от него зависит цвет шапки
// и подсветка пункта меню.
import { useEffect, useState } from 'react'

export function useScrollSpy(ids) {
  const [scrolled, setScrolled] = useState(false)
  const [showTop, setShowTop] = useState(false)
  const [activeId, setActiveId] = useState(null)

  const key = ids.join('|')
  useEffect(() => {
    let raf = 0
    const update = () => {
      raf = 0
      // гистерезис порога: включаем «scrolled» после 32px прокрутки, выключаем раньше 12px —
      // у самой границы класс не переключается туда-сюда и переход логотипов не дёргается
      setScrolled((s) => (s ? window.scrollY > 12 : window.scrollY > 32))
      setShowTop(window.scrollY > 700)
      const line = window.innerHeight * 0.4 // «линия чтения»: последний раздел, верх которого выше неё
      let cur = null
      for (const id of key ? key.split('|') : []) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= line) cur = id
      }
      setActiveId(cur)
    }
    // не чаще раза в кадр: при быстрой прокрутке шапка обновляется в такт с отрисовкой и не отстаёт
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update) }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })
    return () => { cancelAnimationFrame(raf); window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll) }
  }, [key])

  return { scrolled, showTop, activeId }
}
