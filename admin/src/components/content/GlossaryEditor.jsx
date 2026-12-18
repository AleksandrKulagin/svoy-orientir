// Глоссарий: весь алфавит сайта с наполнением по каждой букве.
// Алфавит — сеткой в 2–3 строки; под ним кнопка «+ Добавить термин»: новый термин
// автоматически встаёт на свою букву (по первой букве названия), редактор этой буквы
// открывается после сохранения. Чип с числом — сколько терминов уже на букве.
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
const newRow = (t = { term: '', text: '' }) => ({ term: t.term || '', text: t.text || '', id: ++rowSeq })

export default function GlossaryEditor({ letters, terms, onSaved }) {
  const toast = useToast()
  const [openLetter, setOpenLetter] = useState(null)
  const [rows, setRows] = useState([])      // [{ term, text }] — термины открытой буквы
  const [error, setError] = useState('')
  const savedJson = useRef('')              // сохранённое наполнение открытой буквы
  const [dirty, setDirty] = useState(false)

  // ── добавление термина под алфавитом: буква определяется по первой букве названия ──
  const [adding, setAdding] = useState(false)
  const [newTerm, setNewTerm] = useState('')
  const [newText, setNewText] = useState('')
  const [addError, setAddError] = useState('')
  const [busy, setBusy] = useState(false)
  const newLetter = newTerm.trim().charAt(0).toUpperCase()
  const letterKnown = newLetter && letters.includes(newLetter)

  const openEditor = (letter) => {
    if (openLetter === letter) { setOpenLetter(null); return }
    setAdding(false)
    setAddError('')
    setOpenLetter(letter)
    setError('')
    const list = (terms[letter] || []).map(newRow)
    savedJson.current = JSON.stringify(list)
    setDirty(false)
    setRows(list)
  }
  const close = () => { setOpenLetter(null); setRows([]); setError('') }

  const setRow = (i, patch) => setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...patch } : r)))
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

  const cancelAdd = () => {
    setAdding(false)
    setNewTerm('')
    setNewText('')
    setAddError('')
  }

  const addTerm = async (e) => {
    e.preventDefault()
    const term = newTerm.trim()
    const text = newText.trim()
    if (!term || !text) { setAddError('У термина нужны название и определение.'); return }
    const letter = term.charAt(0).toUpperCase()
    if (!letters.includes(letter)) {
      setAddError(`Буквы «${letter}» нет в алфавите глоссария — начните термин с другой буквы.`)
      return
    }
    // если эта буква открыта с несохранёнными правками — сохраняем и их, а не затираем
    const source = openLetter === letter ? rows : (terms[letter] || []).map(newRow)
    const current = source
      .map((r) => ({ term: r.term.trim(), text: r.text.trim() }))
      .filter((x) => x.term || x.text)
    if (current.some((x) => x.term.toLowerCase() === term.toLowerCase())) {
      setAddError('Такой термин уже есть на этой букве.')
      return
    }
    setBusy(true)
    setAddError('')
    try {
      const res = await api(`/api/admin/terms/${encodeURIComponent(letter)}`, { method: 'PUT', body: { terms: [...current, { term, text }] } })
      toast(`Термин «${term}» добавлен на букву «${letter}»`)
      setAdding(false)
      setNewTerm('')
      setNewText('')
      await onSaved()
    } catch (ex) {
      if (ex.status !== 401) setAddError(Object.values(ex.data?.fields || {})[0] || ex.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="gl-wrap">
      <p className="hint muted">Весь алфавит сайта — как на странице глоссария. Нажмите букву, чтобы править её термины, или добавьте термин кнопкой под алфавитом — он сам встанет на нужную букву.</p>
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

      <div className="gl-add-bar">
        {!adding && (
          <button className="add-window" type="button" onClick={() => { setAdding(true); setAddError('') }}>+ Добавить термин</button>
        )}
        {adding && (
          <form className="gl-add" onSubmit={addTerm}>
            <div className="gl-add-head">
              <h3>Новый термин</h3>
              <span className="spacer" />
              <button
                className="pg-ico gl-close"
                type="button"
                title="Закрыть"
                aria-label="Закрыть добавление термина"
                onClick={cancelAdd}
              >
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
              </button>
            </div>
            {addError && <p className="error" role="alert">{addError}</p>}
            <div className="gl-add-grid">
              <input
                value={newTerm}
                maxLength="120"
                placeholder="Термин"
                aria-label="Новый термин"
                autoFocus
                onChange={(e) => setNewTerm(e.target.value)}
              />
              <AutoTextarea
                maxLength="2000"
                placeholder="Определение — покажется в окне буквы на сайте"
                aria-label="Определение нового термина"
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
              />
            </div>
            <p className="hint muted gl-add-hint">
              {newLetter
                ? (letterKnown
                    ? <>Термин встанет на букву <b>«{newLetter}»</b>.</>
                    : <>Буквы <b>«{newLetter}»</b> нет в алфавите глоссария.</>)
                : 'Буква определяется по первой букве названия.'}
            </p>
            <div className="detail-actions">
              <button className="btn primary" type="submit" disabled={busy || !newTerm.trim() || !newText.trim()}>Добавить термин</button>
              <button className="btn" type="button" onClick={cancelAdd}>Отмена</button>
            </div>
          </form>
        )}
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
          {rows.length ? (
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
          ) : (
            <p className="hint muted">На букве «{openLetter}» пока нет терминов — добавьте первый кнопкой «+ Добавить термин» под алфавитом.</p>
          )}
          <div className="detail-actions">
            <button className="btn primary" type="button" disabled={!rows.length} onClick={save}>Сохранить</button>
            <button className="btn" type="button" disabled={!dirty} title="Отменить правки: вернуть сохранённые термины" onClick={reset}>Отменить изменения</button>
          </div>
        </div>
      )}
    </div>
  )
}
