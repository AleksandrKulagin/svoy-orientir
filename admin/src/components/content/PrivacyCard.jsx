// Политика обработки персональных данных: подзаголовок и пункты (заголовок + абзацы).
// Пункты можно поднимать, опускать, удалять и добавлять. Страница /privacy рисуется сайтом из данных панели
// (GET /api/content); правки видны на ней после перезагрузки страницы. «Отменить изменения» гаснет, пока правок нет.
// Абзацы набираются тем же редактором, что и остальные тексты сайта (жирный, курсив, цвет, списки).
// Текст каждого пункта живёт внутри редактора (он управляется императивно, как в других карточках),
// а в состоянии карточки хранятся только заголовки и порядок пунктов: раньше сюда клали строку вместо
// массива абзацев, и на следующей отрисовке карточка падала (s.p.join is not a function) — вся панель пустела.
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import { trashIcon } from '../icons.jsx'
import RichEditor from '../RichEditor.jsx'
import BlockMenu from './BlockMenu.jsx'

let rowSeq = 0
// строка пункта: id нужен, чтобы редактор «ехал» вместе с пунктом при перестановке; p — исходный текст для редактора
const makeRow = (h = '', p = '') => ({ id: `r${++rowSeq}`, h, p })
const rowsFrom = (privacy) => privacy.sections.map((s) => makeRow(s.h, s.p.join('\n')))

export default function PrivacyCard({ privacy, onSaved }) {
  const toast = useToast()
  const [lead, setLead] = useState(privacy.lead)
  const [rows, setRows] = useState(() => rowsFrom(privacy))
  const [dirty, setDirty] = useState(false)
  const [tick, setTick] = useState(0)          // редактор сообщил, что текст менялся
  const editors = useRef({})                   // id пункта → редактор (живой текст)
  const baseline = useRef(null)                // состояние после первой отрисовки (текст — как его вернёт редактор)
  const saved = useRef({ lead: privacy.lead, rows: rowsFrom(privacy) }) // для «Отменить изменения»

  const latest = useRef({ lead, rows }) // самое свежее состояние — для функций, которые вызываются позже отрисовки
  latest.current = { lead, rows }
  const liveText = (id) => editors.current[id]?.getValue() ?? ''
  const fingerprint = () => JSON.stringify({ lead: latest.current.lead, rows: latest.current.rows.map((r) => [r.h, liveText(r.id)]) })

  // исходное состояние читаем один раз — когда редакторы уже загрузили текст
  useEffect(() => { if (baseline.current === null) baseline.current = fingerprint() }, [])
  // «Отменить изменения» активна, пока что-то отличается от сохранённого
  useEffect(() => {
    if (baseline.current === null) return
    setDirty(fingerprint() !== baseline.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead, rows, tick])

  const setRow = (i, patch) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const moveRow = (i, dir) => setRows((rs) => {
    const j = i + dir
    if (j < 0 || j >= rs.length) return rs
    const next = [...rs]
    ;[next[i], next[j]] = [next[j], next[i]]
    return next
  })
  const removeRow = (i) => setRows((rs) => {
    const next = rs.filter((_, k) => k !== i)
    return next.length ? next : [makeRow()] // последнюю строку не убираем
  })
  const addRow = () => setRows((rs) => [...rs, makeRow()])

  const reset = () => {
    // новые id пересоздают редакторы с сохранённым текстом
    setLead(saved.current.lead)
    setRows(saved.current.rows.map((r) => makeRow(r.h, r.p)))
    baseline.current = null
    // когда пересозданные редакторы загрузят текст, берём их содержимое за новое «исходное» состояние
    requestAnimationFrame(() => { baseline.current = fingerprint(); setTick((t) => t + 1) })
    toast('Правки отменены — политика вернулась к сохранённой')
  }

  const save = async (e) => {
    e.preventDefault()
    const secs = rows.map((r) => ({ h: r.h.trim(), p: liveText(r.id).split('\n').map((x) => x.trim()).filter(Boolean) }))
    try {
      await api('/api/admin/privacy', { method: 'PUT', body: { lead, sections: secs } })
      toast('Политика обработки персональных данных сохранена — на сайте она появится после перезагрузки страницы')
      await onSaved()
    } catch (ex) {
      if (ex.status !== 401) toast(Object.values(ex.data?.fields || {})[0] || ex.message, true)
    }
  }

  return (
    <form className="card privacy-card" onSubmit={save}>
      <div className="cc-head">
        <h2>Политика обработки персональных данных</h2>
        <a className="btn small" href="/privacy" target="_blank" rel="noopener">Открыть страницу</a>
        <span className="spacer" />
        <BlockMenu blockKey="privacy" label="политики" onSaved={onSaved} />
      </div>
      <p className="hint muted">Каждый пункт — заголовок и текст. В тексте можно выделять жирным, курсивом и цветом, а также делать списки с точками, тире и цифрами — кнопками над полем. Правки видны на сайте после перезагрузки страницы.</p>
      <div className="field">
        <span className="field-label">Подзаголовок</span>
        <input value={lead} maxLength="200" aria-label="Подзаголовок политики" onChange={(e) => setLead(e.target.value)} />
      </div>
      <div className="pr-rows">
        {rows.map((s, i) => (
          <div key={s.id} className="pr-row">
            <div className="pr-row-head">
              <input className="fx-pp-h" value={s.h} maxLength="120" placeholder={`Например: ${i + 1}. Контакты оператора`} aria-label={`Заголовок пункта ${i + 1}`} onChange={(e) => setRow(i, { h: e.target.value })} />
              <span className="pr-ops">
                <button className="btn small" type="button" aria-label="Пункт выше" title="Поднять пункт" disabled={i === 0} onClick={() => moveRow(i, -1)}>↑</button>
                <button className="btn small" type="button" aria-label="Пункт ниже" title="Опустить пункт" disabled={i === rows.length - 1} onClick={() => moveRow(i, 1)}>↓</button>
                <button className="btn-icon small danger" type="button" title="Удалить пункт" aria-label={`Удалить пункт ${i + 1}`} onClick={() => removeRow(i)}>{trashIcon()}</button>
              </span>
            </div>
            <RichEditor
              ref={(el) => { if (el) editors.current[s.id] = el; else delete editors.current[s.id] }}
              lists
              fx="privacy"
              value={s.p}
              rows={4}
              placeholder="Каждая строка — абзац. Пункты списка добавляют кнопки над полем."
              ariaLabel={`Текст пункта ${i + 1}`}
              onInput={() => setTick((t) => t + 1)}
            />
          </div>
        ))}
      </div>
      <button className="add-window" type="button" onClick={addRow}>+ Добавить пункт</button>
      <div className="detail-actions">
        <button className="btn primary" type="submit">Сохранить политику</button>
        <button className="btn" type="button" disabled={!dirty} title="Отменить правки: вернуть сохранённую политику" onClick={reset}>Отменить изменения</button>
      </div>
    </form>
  )
}
