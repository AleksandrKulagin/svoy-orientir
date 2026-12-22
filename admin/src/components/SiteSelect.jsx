// Выпадающий список в стилистике сайта.
// Нативный select перекрасить нельзя: открытый список рисует система. Этот рисуем сами:
// закрытое поле — «пилюля» со стрелкой сайта, список — белая карточка с мятным наведением.
// options: [{ value, label, swatch? }] — swatch это hex цвета для кружка слева.
// Список управляемый: value извне, onChange на каждый выбор пользователя (в том числе
// повторный выбор того же пункта — так «Обычный шрифт» снимает шрифт с выделения).
// active — подсветка кнопки (применённое к выделенному тексту оформление в редакторе);
// по умолчанию выключена — обычные списки панели выглядят как раньше
import { useEffect, useRef, useState } from 'react'
import { chevronIcon } from './icons.jsx'

let closeOpen = null // открытый список один: открытие нового закрывает предыдущий

export default function SiteSelect({ options, value, onChange, ariaLabel = '', className = '', active = false }) {
  const val = options.some((o) => o.value === value) ? value : options[0]?.value ?? ''
  const [isOpen, setIsOpen] = useState(false)
  const rootRef = useRef(null)
  const btnRef = useRef(null)
  const popRef = useRef(null)

  useEffect(() => {
    if (!isOpen) return undefined
    const onOutside = (e) => { if (!rootRef.current?.contains(e.target)) setIsOpen(false) }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [isOpen])

  // список не должен вылезать за край экрана: на узких экранах длинные списки у правого
  // края («Цвет» в панели редактора) прижимаем к правому краю, у левого — к левому
  useEffect(() => {
    if (!isOpen) return undefined
    const pop = popRef.current
    if (!pop) return undefined
    pop.style.left = ''
    pop.style.right = ''
    const r = pop.getBoundingClientRect()
    if (r.right > window.innerWidth - 8 && r.width < window.innerWidth - 16) { pop.style.left = 'auto'; pop.style.right = '0' }
    else if (r.left < 8) { pop.style.left = '0'; pop.style.right = 'auto' }
    return undefined
  }, [isOpen])

  const open = () => {
    if (closeOpen && closeOpen !== close) closeOpen()
    setIsOpen(true)
    closeOpen = close
  }
  const close = () => {
    if (!isOpen) return
    setIsOpen(false)
    if (closeOpen === close) closeOpen = null
  }
  const pick = (v) => {
    onChange?.(v) // выбор пользователя всегда уведомляет — даже если значение не поменялось
    close()
    btnRef.current?.focus()
  }

  const onPopKey = (e) => {
    const opts = [...rootRef.current.querySelectorAll('.ss-opt')]
    const i = opts.indexOf(document.activeElement)
    if (e.key === 'ArrowDown') { e.preventDefault(); opts[Math.min(i + 1, opts.length - 1)]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); opts[Math.max(i - 1, 0)]?.focus() }
    else if (e.key === 'Escape') { e.preventDefault(); close(); btnRef.current?.focus() }
    else if (e.key === 'Tab') close()
  }

  const current = options.find((o) => o.value === val)
  return (
    <span ref={rootRef} className={`site-select${className ? ` ${className}` : ''}${isOpen ? ' is-open' : ''}`}>
      <button ref={btnRef} className={`ss-btn${active ? ' is-on' : ''}`} type="button" aria-haspopup="listbox" aria-expanded={isOpen} aria-label={ariaLabel} onClick={() => (isOpen ? close() : open())} onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); open() } }}>
        {current?.swatch ? <span className="ss-swatch" style={{ background: current.swatch }} /> : <span className="ss-swatch" hidden />}
        <span className={`ss-label ${current?.className || ''}`}>{current ? current.label : ''}</span>
        {chevronIcon()}
      </button>
      <ul ref={popRef} className="ss-pop" role="listbox" hidden={!isOpen} onKeyDown={onPopKey}>
        {options.map((o) => (
          <li key={o.value} role="option" aria-selected={String(o.value === val)}>
            <button className={`ss-opt${o.value === val ? ' is-picked' : ''}`} type="button" onClick={() => pick(o.value)}>
              {o.swatch ? <span className="ss-swatch" style={{ background: o.swatch }} /> : null}
              <span className={`ss-label ${o.className || ''}`}>{o.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </span>
  )
}
