// Тарифы в панели: единый текст раздела, текущее фото и карточки тарифов
// (+ добавление нового). Надпись «Тарифы», кнопка добавления и карточки — в едином стиле.
// Карточки переставляются перетаскиванием за ручку (карточка едет за курсором —
// dragGhost.js) внутри раздела «Тарифы»; перестановка анимируется (FLIP) и сохраняется.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import RichEditor from '../RichEditor.jsx'
import ImageDrop from '../ImageDrop.jsx'
import { uploadMedia, errorText } from '../../media.js'
import SiteSelect from '../SiteSelect.jsx'
import TariffForm from './TariffForm.jsx'
import BlockMenu from './BlockMenu.jsx'
import { readPrice, PRICE_HINT } from './priceValue.js'


export default function TariffsBody({ tariffIntro, tariffs, palette, onSaved }) {
  const toast = useToast()
  const textRef = useRef(null)
  const initialText = tariffIntro.text.join('\n')

  // ── «Отменить изменения» для текста раздела ──
  const baseline = useRef(null)
  const [tick, setTick] = useState(0)
  const [dirty, setDirty] = useState(false)
  useEffect(() => { if (baseline.current === null && textRef.current) baseline.current = textRef.current.getValue() }, [])
  useEffect(() => {
    setDirty(textRef.current.getValue() !== baseline.current)
  }, [tick])

  const resetIntro = () => {
    textRef.current?.load(initialText)
    setTick((t) => t + 1)
    toast('Правки отменены — текст вернулся к сохранённому')
  }

  const saveIntro = async (e) => {
    e.preventDefault()
    try {
      await api('/api/admin/tariff-intro', { method: 'PUT', body: { text: textRef.current.getValue() } })
      toast('Текст раздела «Тарифы» сохранён')
      await onSaved()
    } catch (ex) {
      if (ex.status !== 401) toast(Object.values(ex.data?.fields || {}).join('. ') || ex.message, true)
    }
  }

  // фото раздела: показываем ТЕКУЩУЮ картинку — загруженную из панели или ту, что в сборке сайта. Фото сохраняется сразу,
  // а блок не перезагружаем (onSaved не вызываем): иначе несохранённый текст выше пропал бы
  const [photo, setPhoto] = useState(tariffIntro.photo || null)
  const [photoStamp, setPhotoStamp] = useState(() => Date.now()) // сбрасывает кэш превью после замены файла
  const uploadPhoto = async (file) => {
    try {
      const url = await uploadMedia('tariffs-photo', file)
      await api('/api/admin/tariff-intro', { method: 'PUT', body: { photo: url } })
      setPhoto(url)
      setPhotoStamp(Date.now())
      toast('Фото раздела «Тарифы» заменено')
    } catch (ex) {
      if (ex.status === 401) throw ex
      throw new Error(errorText(ex))
    }
  }
  const resetPhoto = async () => {
    try {
      await api('/api/admin/tariff-intro', { method: 'PUT', body: { photo: null } })
      setPhoto(null)
      toast('Вернулась картинка из сборки сайта')
    } catch (ex) {
      if (ex.status === 401) throw ex
      throw new Error(errorText(ex))
    }
  }

  // ── порядок карточек тарифов: перетаскивание за ручку внутри раздела «Тарифы» ──
  // порядок на время анимации — оптимистичный (orderOverride), после ответа сервера
  // данные перезагружаются (revision пересоздаёт весь раздел — как у окон и разделов)
  const FLIP_MS = 320 // чуть больше длительности анимации в CSS — чтобы успела доиграть
  const cardsRef = useRef(null) // контейнер .tg-cards — ищем карточки для анимации
  const flipPending = useRef(null) // позиции карточек до перестановки
  const [flipTick, setFlipTick] = useState(0)
  const dragRef = useRef(null) // { type: 'tariff', key }
  const [dropMark, setDropMark] = useState(null) // { key, before }
  const [orderOverride, setOrderOverride] = useState(null) // ключи в новом порядке

  const list = orderOverride ? orderOverride.map((k) => tariffs.find((t) => t.key === k)).filter(Boolean) : tariffs

  // после перерисовки с новым порядком — плавно доезжаем из старых позиций в новые
  useLayoutEffect(() => {
    const rects = flipPending.current
    if (!rects || !cardsRef.current) return
    flipPending.current = null
    cardsRef.current.querySelectorAll('[data-tariff-key]').forEach((el) => {
      const prev = rects.get(el.getAttribute('data-tariff-key'))
      if (!prev) return
      const now = el.getBoundingClientRect()
      const dy = prev.top - now.top
      if (Math.abs(dy) < 1) return
      el.style.transition = 'none'
      el.style.transform = `translateY(${dy}px)`
      void el.getBoundingClientRect()
      el.style.transition = 'transform .3s cubic-bezier(.2,.7,.3,1)'
      el.style.transform = ''
      const clean = () => { el.style.transition = ''; el.style.transform = '' }
      el.addEventListener('transitionend', clean, { once: true })
      setTimeout(clean, 450)
    })
  }, [flipTick])

  const dragStart = (info) => { dragRef.current = info }
  const dragEnd = () => { dragRef.current = null; setDropMark(null) }
  const dragOver = (key, e) => {
    const drag = dragRef.current
    if (!drag || drag.type !== 'tariff' || drag.key === key) return
    const r = e.currentTarget.getBoundingClientRect()
    const before = (e.clientY - r.top) < r.height / 2
    // место не меняется (было n и останется n, а не n±1) — линию и просвет не показываем
    const keys = orderOverride || tariffs.map((t) => t.key)
    const cur = keys.indexOf(drag.key)
    const at = keys.filter((k) => k !== drag.key).indexOf(key)
    if ((before ? at : at + 1) === cur) {
      if (dropMark) setDropMark(null)
      return
    }
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    setDropMark({ key, before, h: drag.h || 0 }) // h — высота взятой карточки: столько места освобождается рядом
  }
  const dropTariff = async (targetKey) => {
    const drag = dragRef.current
    if (!drag || drag.type !== 'tariff') return
    dragRef.current = null
    const before = dropMark?.before
    setDropMark(null)
    const source = orderOverride || tariffs.map((t) => t.key)
    const cur = source.indexOf(drag.key)
    const keys = source.filter((k) => k !== drag.key)
    const at = keys.indexOf(targetKey)
    if (at < 0) return
    keys.splice(before ? at : at + 1, 0, drag.key)
    if (keys.indexOf(drag.key) === cur) return // место не изменилось — ничего не сохраняем
    // FLIP: запоминаем позиции карточек до смены порядка
    const rects = new Map()
    cardsRef.current?.querySelectorAll('[data-tariff-key]').forEach((el) => rects.set(el.getAttribute('data-tariff-key'), el.getBoundingClientRect()))
    flipPending.current = rects
    setOrderOverride(keys)
    setFlipTick((t) => t + 1)
    try {
      await api('/api/admin/tariffs-order', { method: 'PUT', body: { order: keys } })
      toast('Порядок тарифов сохранён')
      await new Promise((ok) => setTimeout(ok, FLIP_MS))
      await onSaved() // перезагрузка пересоздаёт раздел — порядок придет с сервера
    } catch (ex) {
      setOrderOverride(null)
      if (ex.status !== 401) toast(Object.values(ex.data?.fields || {})[0] || ex.message, true)
      await onSaved()
    }
  }

  // шаг с клавиатуры: Enter на ручке — вниз, Shift+Enter — вверх
  const keyTariffMove = (key, dir) => {
    const keys = (orderOverride || tariffs.map((t) => t.key))
    const i = keys.indexOf(key)
    const j = i + (dir === 'up' ? -1 : 1)
    if (i < 0 || j < 0 || j >= keys.length) return
    const next = [...keys]
    ;[next[i], next[j]] = [next[j], next[i]]
    api('/api/admin/tariffs-order', { method: 'PUT', body: { order: next } })
      .then(() => { toast('Порядок тарифов сохранён'); return onSaved() })
      .catch((ex) => {
        if (ex.status !== 401) toast(Object.values(ex.data?.fields || {})[0] || ex.message, true)
        return onSaved()
      })
  }

  return (
    <div className="tg-wrap">
      <form className="card tg-intro" onSubmit={saveIntro}>
        <div className="cc-head">
          <h3>Текст раздела</h3>
          <span className="spacer" />
          <BlockMenu blockKey="tariff-intro" label="текста раздела «Тарифы»" onSaved={onSaved} />
        </div>
        <p className="hint muted">Один блок на весь раздел: строка с «- », «• » или «1. » в начале — пункт списка (Enter в пункте продолжает список), пустая строка — пропуск между абзацами. Выделите часть строки и примените оформление.</p>
        <RichEditor ref={textRef} lists fx="tariff" value={initialText} rows={8} placeholder="Строка с «- » или «1. » — пункт списка. Пустая строка — пропуск между абзацами." ariaLabel="Текст раздела «Тарифы»" onInput={() => setTick((t) => t + 1)} />
        <div className="field">
          <span className="field-label">Фото раздела — перетащите файл на карточку или выберите его кнопкой; оно сохраняется сразу</span>
          <div className="imgdrop-grid imgdrop-one">
            <ImageDrop
              title="Фото рядом с текстом"
              hint="Показывается справа от текста раздела «Тарифы»."
              size="Около 800×600 px."
              src={photo ? `${photo}?v=${photoStamp}` : '/kids.webp'}
              custom={Boolean(photo)}
              onFile={uploadPhoto}
              onReset={resetPhoto}
            />
          </div>
        </div>
        <div className="detail-actions">
          <button className="btn primary" type="submit">Сохранить текст</button>
          <button className="btn" type="button" disabled={!dirty} title="Отменить правки: вернуть сохранённый текст" onClick={resetIntro}>Отменить изменения</button>
        </div>
      </form>

      {/* надпись «Тарифы» перед карточками; кнопка добавления — ПОД всеми тарифами */}
      <div className="tg-title">
        <h2>Тарифы</h2>
        <span className="cc-key">карточки на сайте и цены, по которым принимаются заявки</span>
      </div>
      <div
        className="tg-cards"
        ref={cardsRef}
        onDragOver={(e) => {
          if (!dropMark) return
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }}
        onDrop={(e) => {
          if (!dropMark) return
          e.preventDefault()
          dropTariff(dropMark.key)
        }}
      >
        {list.map((t) => (
          <TariffForm
            key={t.key}
            tariff={t}
            palette={palette}
            onSaved={onSaved}
            keyMove={keyTariffMove}
            dragStart={dragStart}
            dragEnd={dragEnd}
            dragOver={dragOver}
            dropTariff={dropTariff}
            dropMark={dropMark}
          />
        ))}
      </div>
      {/* кнопка «+ Добавить новый тариф» — под всеми карточками, в одном стиле с «+ Добавить» и «Добавить раздел» */}
      <AddTariffBar palette={palette} onSaved={onSaved} />
    </div>
  )
}

// «+ Добавить новый тариф» — на всю ширину, в одном стиле с «+ Добавить» и «Добавить раздел»
function AddTariffBar({ palette, onSaved }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [price, setPrice] = useState('0')
  const [descr, setDescr] = useState('')
  const [badge, setBadge] = useState('')
  const [color, setColor] = useState('mint')
  const [error, setError] = useState('')
  const itemsRef = useRef(null)

  const create = async (e) => {
    e.preventDefault()
    setError('')
    const priceValue = readPrice(price)
    if (priceValue === null) { setError(PRICE_HINT); return }
    try {
      const res = await api('/api/admin/tariffs', { method: 'POST', body: { title, price: priceValue, intro: descr, items: itemsRef.current.getValue(), badge, color } })
      toast(`Тариф «${res.tariff.title}» добавлен — карточка уже на сайте`)
      await onSaved()
    } catch (ex) {
      if (ex.status === 401) return
      setError(Object.values(ex.data?.fields || {})[0] || ex.message)
    }
  }

  return (
    <div className="add-tariff-bar">
      {!open && <button className="add-window" type="button" onClick={() => setOpen(true)}>+ Добавить новый тариф</button>}
      {open && (
        <form className="card add-section-form" onSubmit={create}>
          <h2>Новый тариф</h2>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="tg-grid">
            <label>Название
              <input className="fx-name" maxLength="120" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: Тариф для организаций" aria-label="Название тарифа" autoFocus />
            </label>
            <label>Цена, ₽ (0 — «Бесплатно»)
              <input type="number" min="0" max="1000000" step="1" value={price} onChange={(e) => setPrice(e.target.value)} aria-label="Цена тарифа, ₽" />
            </label>
          </div>
          <div className="tg-grid">
            <label>Цвет карточки
              <SiteSelect options={palette.map((p) => ({ value: p.key, label: p.label, swatch: p.hex }))} value={color} ariaLabel="Цвет карточки" onChange={setColor} />
            </label>
            <label>Плашка (необязательно)
              <input className="fx-badge" maxLength="120" value={badge} onChange={(e) => setBadge(e.target.value)} placeholder="Необязательная плашка на карточке" aria-label="Плашка" />
            </label>
          </div>
          <label>Короткое описание
            <input className="fx-tintro" maxLength="300" required value={descr} onChange={(e) => setDescr(e.target.value)} placeholder="Короткое описание на карточке" aria-label="Короткое описание" />
          </label>
          <div className="field">
        <span className="field-label">Пункты — каждая строка пункт на карточке</span>
        <RichEditor ref={itemsRef} fx="items" value="" rows={3} placeholder="Каждая строка — пункт на карточке." ariaLabel="Пункты тарифа" />
      </div>
          <div className="detail-actions">
            <button className="btn primary" type="submit">Создать тариф</button>
            <button className="btn" type="button" onClick={() => setOpen(false)}>Отмена</button>
          </div>
        </form>
      )}
    </div>
  )
}
