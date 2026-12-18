// Глоссарий: весь алфавит сайта с наполнением по каждой букве.
// Чип с числом — сколько терминов уже на букве; редактор открывается под алфавитом.
// Термины добавляются кнопкой «+ Добавить термин»; закрыть редактор — крестик в шапке справа.
// Описание термина растёт по содержимому (автовысота); кнопка удаления всегда круглая.
// «Отменить изменения» гаснет, пока наполнение буквы совпадает с сохранённым.
import { useEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import { trashIcon } from '../icons.jsx'
import BlockMenu from './BlockMenu.jsx'
import HistoryField from '../HistoryField.jsx'

// textarea с автовысотой: высота подстраивается под содержимое — без лишних пустых строк
// и без прокрутки внутри поля
function AutoTextarea(props) {
  const ref = useRef(null)
  const resize = () => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }
  useEffect(resize, [props.value]) // после каждой смены значения — измерить заново
  return (
    <textarea
      {...props}
      rows={1}
      ref={(el) => { ref.current = el }}
      onInput={(e) => { resize(); props.onInput?.(e) }}
    />
  )
}

// постоянный ключ строки: иначе после удаления термина история правок досталась бы соседнему
let rowSeq = 0
const newRow = (t = { term: '', text: '' }) => ({ ...t, id: ++rowSeq })

export default function GlossaryEditor({ letters, terms, onSaved }) {
  const toast = useToast()
  const [openLetter, setOpenLetter] = useState(null)
  const [rows, setRows] = useState([])      // [{ term, text }] — термины открытой буквы
  const [error, setError] = useState('')
  const savedJson = useRef('')              // сохранённое наполнение открытой буквы
  const [dirty, setDirty] = useState(false)

  const openEditor = (letter) => {
    if (openLetter === letter) { setOpenLetter(null); return }
    setOpenLetter(letter)
    setError('')
    const list = (terms[letter] || []).map(newRow)
    if (!list.length) list.push(newRow())
    savedJson.current = JSON.stringify(list)
    setDirty(false)
    setRows(list)
  }
  const close = () => { setOpenLetter(null); setRows([]); setError('') }

  const setRow = (i, patch) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const addRow = () => setRows((rs) => [...rs, newRow()])
  const removeRow = (i) => setRows((rs) => {
    const next = rs.filter((_, k) => k !== i)
    return next.length ? next : [newRow()] // последнюю строку не убираем
  })

  // «Отменить изменения» активна, пока наполнение отличается от сохранённого
  useEffect(() => { setDirty(openLetter !== null && JSON.stringify(rows) !== savedJson.current) }, [rows, openLetter])

  const save = async () => {
    setError('')
    const items = rows
      .map((r) => ({ term: r.term.trim(), text: r.text.trim() }))
      .filter((x) => x.term || x.text)
    try {
      const res = await api(`/api/admin/terms/${encodeURIComponent(openLetter)}`, { method: 'PUT', body: { terms: items } })
      toast(`Буква «${openLetter}»: ${res.terms.length ? `сохранено терминов — ${res.terms.length}` : 'терминов нет'}`)
      await onSaved()
    } catch (ex) {
      if (ex.status !== 401) setError(Object.values(ex.data?.fields || {})[0] || ex.message)
    }
  }

  const reset = () => {
    setRows(JSON.parse(savedJson.current))
    setError('')
    toast('Правки отменены — термины вернулись к сохранённым')
  }

  return (
    <div className="gl-wrap">
      <p className="hint muted">Весь алфавит сайта — как на странице глоссария. Нажмите букву и наполните её терминами; счётчик показывает, сколько уже есть.</p>
      <div className="gl-letters" role="group" aria-label="Буквы алфавита">
        {letters.map((letter) => {
          const count = (terms[letter] || []).length
          return (
            <button
              key={letter}
              className={`gl-chip${count ? ' has-terms' : ''}${openLetter === letter ? ' is-open' : ''}`}
              type="button"
              title={count ? `${count} терм.` : 'Терминов ещё нет'}
              aria-pressed={openLetter === letter}
              onClick={() => openEditor(letter)}
            >
              <span className="gl-letter">{letter}</span>
              {count ? <span className="gl-count">{String(count)}</span> : null}
            </button>
          )
        })}
      </div>
      {openLetter && (
        <div className="gl-editor">
          <div className="cc-head">
            <h3>Термины на букву «{openLetter}»</h3>
            <span className="spacer" />
            <BlockMenu blockKey={`terms:${openLetter}`} label={`буквы «${openLetter}»`} onSaved={onSaved} />
            <button
              className="pg-ico gl-close"
              type="button"
              title="Закрыть редактор"
              aria-label={`Закрыть редактор буквы «${openLetter}»`}
              onClick={close}
            >
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </button>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="gl-rows">
            {rows.map((t, i) => (
              <div key={t.id} className="gl-row">
                <input value={t.term} maxLength="120" placeholder="Термин" aria-label="Термин" onChange={(e) => setRow(i, { term: e.target.value })} />
                <HistoryField value={t.text} onValue={(text) => setRow(i, { text })}>
                  <AutoTextarea maxLength="2000" placeholder="Определение — покажется в окне буквы на сайте" aria-label="Определение термина" value={t.text} onChange={(e) => setRow(i, { text: e.target.value })} />
                </HistoryField>
                <button className="btn-icon small danger" type="button" title="Удалить термин" aria-label={`Удалить термин «${t.term || i + 1}»`} onClick={() => removeRow(i)}>{trashIcon()}</button>
              </div>
            ))}
          </div>
          <button className="add-window" type="button" onClick={addRow}>+ Добавить термин</button>
          <div className="detail-actions">
            <button className="btn primary" type="button" onClick={save}>Сохранить</button>
            <button className="btn" type="button" disabled={!dirty} title="Отменить правки: вернуть сохранённые термины" onClick={reset}>Отменить изменения</button>
          </div>
        </div>
      )}
    </div>
  )
}
