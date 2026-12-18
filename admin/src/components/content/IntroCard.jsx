// Приветственный блок (блок перед «Родителям»): все элементы страницы — с редактированием.
// Тексты: вступление под афишей, текст рядом с фотографиями, плашка «Материалы сезона».
// Картинки — четыре карточки в сетке: у каждой превью, перетаскивание файла прямо на карточку
// (drag and drop) или выбор файла кнопкой, возврат исходной картинки. Бургер-меню — история и возврат.
// Тексты в полях набраны теми же шрифтами, что и на сайте.
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import { uploadMedia, errorText } from '../../media.js'
import RichEditor from '../RichEditor.jsx'
import ImageDrop from '../ImageDrop.jsx'
import BlockMenu from './BlockMenu.jsx'
import { chevronIcon } from '../icons.jsx'
import { readCollapsed, writeCollapsed } from './collapsed.js'
import posterDefault from '../../../../src/assets/poster.webp'
import posterWideDefault from '../../../../src/assets/poster-wide.webp'
import promo1Default from '../../../../src/assets/promo-1.webp'
import promo2Default from '../../../../src/assets/promo-2.webp'

// поле intro ↔ имя картинки в хранилище панели. Какая картинка где показывается — как в Hero.jsx и Promo.jsx:
// «poster» — основной постер, «posterWide» — постер для телефонов (горизонтальный)
const IMAGES = [
  { field: 'poster', media: 'poster', def: posterDefault, label: 'Постер — большой экран', hint: 'На широких экранах (шире 760 px).', size: 'Лучше вертикальная, около 700×1000 px.' },
  { field: 'posterWide', media: 'poster-wide', def: posterWideDefault, label: 'Постер — телефоны', hint: 'На узких экранах (до 760 px).', size: 'Лучше горизонтальная, около 900×630 px.' },
  { field: 'promo1', media: 'promo-1', def: promo1Default, label: 'Фото ДО', hint: 'Показывается сначала; переключатель на сайте меняет его на второе.', size: 'Около 900×600 px.' },
  { field: 'promo2', media: 'promo-2', def: promo2Default, label: 'Фото ПОСЛЕ', hint: 'Показывается после нажатия переключателя на сайте.', size: 'Около 900×600 px.' },
]

export default function IntroCard({ intro, onSaved }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const heroRef = useRef(null)
  const promoRef = useRef(null)
  const sandRef = useRef(null)
  // свёрнутый приветственный блок помнится между визитами панели — как свёрнутые разделы
  const [collapsed, setCollapsed] = useState(() => readCollapsed().has('intro'))
  const toggle = () => {
    const next = !collapsed
    setCollapsed(next)
    const set = readCollapsed()
    if (next) set.add('intro'); else set.delete('intro')
    writeCollapsed(set)
  }
  const initialHero = intro.hero.join('\n')
  const initialPromo = intro.promo.join('\n')
  const initialSand = (intro.sand || []).join('\n')

  // ── «Отменить изменения»: активна, только если тексты отличаются от сохранённых ──
  const baseline = useRef(null) // значения при загрузке карточки (после преобразования разметки)
  const [tick, setTick] = useState(0)
  const [dirty, setDirty] = useState(false)
  const snapshot = () => `${heroRef.current.getValue()}\u0001${promoRef.current.getValue()}\u0001${sandRef.current.getValue()}`
  const track = () => setTick((t) => t + 1) // редакторы сообщают, что текст менялся
  // исходный текст редакторов читаем один раз — сразу после первой отрисовки
  useEffect(() => { if (baseline.current === null && heroRef.current && promoRef.current && sandRef.current) baseline.current = snapshot() }, [])
  useEffect(() => {
    if (baseline.current === null) return
    setDirty(snapshot() !== baseline.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick])

  const reset = () => {
    heroRef.current?.load(initialHero)
    promoRef.current?.load(initialPromo)
    sandRef.current?.load(initialSand)
    setTick((t) => t + 1)
    toast('Правки отменены — блок вернулся к сохранённому')
  }

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await api('/api/admin/intro', { method: 'PUT', body: { hero: heroRef.current.getValue(), promo: promoRef.current.getValue(), sand: sandRef.current.getValue() } })
      toast('Приветственный блок сохранён')
      await onSaved()
    } catch (ex) {
      if (ex.status !== 401) toast(Object.values(ex.data?.fields || {}).join('. ') || ex.message, true)
    } finally {
      setBusy(false)
    }
  }

  // ── картинки: сохраняются сразу. Блок при этом НЕ перезагружается (onSaved не вызываем): иначе несохранённый
  // текст в полях выше пропал бы — поэтому адреса картинок держим в состоянии карточки ──
  const [images, setImages] = useState(() => Object.fromEntries(IMAGES.map((im) => [im.field, intro[im.field] || null])))
  const [stamp, setStamp] = useState(() => Date.now()) // сбрасывает кэш превью после замены файла с тем же именем

  const uploadImage = async (img, file) => {
    try {
      const url = await uploadMedia(img.media, file)
      await api('/api/admin/intro', { method: 'PUT', body: { [img.field]: url } })
      setImages((m) => ({ ...m, [img.field]: url }))
      setStamp(Date.now())
      toast(`Картинка «${img.label}» заменена`)
    } catch (ex) {
      if (ex.status === 401) throw ex
      throw new Error(errorText(ex))
    }
  }

  const resetImage = async (img) => {
    try {
      await api('/api/admin/intro', { method: 'PUT', body: { [img.field]: null } })
      setImages((m) => ({ ...m, [img.field]: null }))
      toast(`Вернулась картинка из сборки сайта (${img.label.toLowerCase()})`)
    } catch (ex) {
      if (ex.status === 401) throw ex
      throw new Error(errorText(ex))
    }
  }

  return (
    <form className={`card intro-card${collapsed ? ' is-collapsed' : ''}`} onSubmit={save}>
      <div className="cc-head">
        <h2>Приветственный блок</h2>
        <span className="spacer" />
        <BlockMenu blockKey="intro" label="приветственного блока" onSaved={onSaved} />
        <button
          className="pg-toggle"
          type="button"
          title={collapsed ? 'Развернуть приветственный блок' : 'Свернуть приветственный блок'}
          aria-label="Свернуть или развернуть приветственный блок"
          aria-expanded={!collapsed}
          onClick={toggle}
        >
          <span className={`pg-chevron${collapsed ? ' is-collapsed' : ''}`} aria-hidden="true">{chevronIcon()}</span>
        </button>
      </div>
      <div className="intro-body" hidden={collapsed}>
        <p className="hint muted">Это первый экран страницы: вступительный текст и постер. Текст можно редактировать, делать его жирным, курсивом, менять шрифт и цвет.</p>
        <div className="field">
          <h3 className="field-label">Вступление</h3>
          <RichEditor ref={heroRef} value={initialHero} rows={9} fx="intro" placeholder="Каждая строка — абзац." ariaLabel="Вступление под афишей" leadStars onInput={track} />
        </div>
        <div className="in-grid">
          <div className="field">
            <h3 className="field-label">Текст в блоке с подручным</h3>
            <RichEditor ref={sandRef} fx="sand" value={initialSand} rows={3} placeholder={'ИНФОРМАЦИЯ О РАЗДЕЛАХ'} ariaLabel="Плашка «Материалы сезона»" onInput={track} />
          </div>
          <div className="field">
            <h3 className="field-label">Текст в блоке с переключателем "Развить потенциал"</h3>
            <RichEditor ref={promoRef} value={initialPromo} rows={3} fx="promo" ariaLabel="Текст рядом с фотографиями" leadStars onInput={track} />
          </div>
        </div>

        <div className="field">
          <h3 className="field-label">Изображения</h3>
          <div className="imgdrop-grid">
            {IMAGES.map((im) => {
              const custom = images[im.field]
              return (
                <ImageDrop
                  key={im.field}
                  title={im.label}
                  hint={im.hint}
                  size={im.size}
                  src={custom ? `${custom}?v=${stamp}` : im.def}
                  custom={Boolean(custom)}
                  onFile={(file) => uploadImage(im, file)}
                  onReset={() => resetImage(im)}
                />
              )
            })}
          </div>
        </div>

        <div className="detail-actions">
          <button className="btn primary" type="submit" disabled={busy}>Сохранить</button>
          <button className="btn" type="button" disabled={!dirty} title="Отменить правки: вернуть сохранённый текст" onClick={reset}>Отменить изменения</button>
          <span className="muted hint">Картинки сохраняются сразу после замены, тексты — кнопкой «Сохранить».</span>
        </div>
      </div>
    </form>
  )
}
