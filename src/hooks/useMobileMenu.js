// Мобильное меню: открытие/закрытие, Escape, блокировка прокрутки страницы,
// а на широком экране (от 851px) меню не нужно — закрывается само.
import { useEffect, useState } from 'react'

export function useMobileMenu() {
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (e) => e.key === 'Escape' && setMenuOpen(false)
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [menuOpen])

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 851px)')
    const on = () => mq.matches && setMenuOpen(false)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  return [menuOpen, setMenuOpen]
}
