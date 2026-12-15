// Слайдер тарифов: прокрутка с прилипанием карточек и точки-страницы под треком.
import { useLayoutEffect, useRef, useState } from 'react'

// count — сколько сейчас карточек: тарифы приходят с сервера уже после первой отрисовки и их число меняется в панели,
// а ResizeObserver на размер трека при этом не срабатывает — без count точки показывали бы старое число страниц
export function useTariffSlider(count = 0) {
  const trackRef = useRef(null)
  const [slide, setSlide] = useState(0)

  // положение прокрутки для карточки — как она «встаёт» по прилипанию.
  // На телефоне (≤760px) карточка на экране одна и прилипает по центру — точка
  // ставит её в центр. На планшете и в узком окне (761–1020px) карточек на экране
  // две и прилипают они к левому краю — точка докатывает карточку до левого края
  // (у последней карточки это положение совпадает с парой «вторая + третья»)
  const slideLeft = (i) => {
    const el = trackRef.current
    const card = el.children[i]
    const left = getComputedStyle(card).scrollSnapAlign.includes('start')
      ? card.offsetLeft
      : card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2
    return Math.max(0, Math.min(left, el.scrollWidth - el.clientWidth))
  }

  // «Страницы» слайдера — точки под ним. У каждой страницы свой индекс первой карточки, которая
  // встаёт в это положение прокрутки: на телефоне страниц три (по карточке), на планшете две
  // (пары 1+2 и 2+3 — положения второй и третьей карточек совпадают, и третья точка никогда не
  // загоралась), от 1021px прокрутки нет — страница одна, а точки скрыты в CSS.
  const [pages, setPages] = useState([0, 1, 2])
  const getPages = () => {
    const el = trackRef.current
    if (!el) return [0]
    const starts = [], seen = []
    for (let i = 0; i < el.children.length; i++) {
      const left = Math.round(slideLeft(i))
      if (!seen.some((l) => Math.abs(l - left) < 2)) { seen.push(left); starts.push(i) }
    }
    return starts
  }
  const onTrackScroll = () => {
    const el = trackRef.current
    if (!el) return
    let best = 0, dist = Infinity
    getPages().forEach((card, k) => {
      const d = Math.abs(slideLeft(card) - el.scrollLeft)
      if (d < dist) { dist = d; best = k }
    })
    setSlide(best)
  }

  // число страниц зависит от ширины экрана — пересчитываем при загрузке и при каждом изменении размера
  useLayoutEffect(() => {
    const el = trackRef.current
    if (!el) return
    const sync = () => {
      const next = getPages()
      setPages((prev) => (prev.length === next.length && prev.every((v, k) => v === next[k]) ? prev : next))
      onTrackScroll()
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [count])

  const goSlide = (k) => trackRef.current?.children.length && trackRef.current.scrollTo({ left: slideLeft(pages[k] ?? 0), behavior: 'smooth' })

  return { trackRef, pages, slide, goSlide, onTrackScroll }
}
