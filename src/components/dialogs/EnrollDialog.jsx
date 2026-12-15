import { useEffect, useRef, useState } from 'react'
import FolderWindow from './FolderWindow.jsx'
import { TARIFFS, priceText } from '../../content.js'
import { sendEnrollment } from '../../api.js'
import { PRIVACY_URL } from '../../data/constants.js'
import { explainEmail, normalizeEmail } from '../../../shared/email.js'

// Лимиты синхронны с сервером (server/validate.js — LIMITS). Под полями имени и
// комментария счётчик показывает введённые и оставшиеся символы.
const NAME_MAX = 60
const COMMENT_MAX = 500

// Проверки полей: '' — всё в порядке, иначе текст, который показывается под полем.
// Адрес проверяется тем же кодом, что и на сервере (shared/email.js), поэтому форму нельзя обойти прямым запросом.
// Согласие на обработку персональных данных больше не спрашивается флажком: его даёт сам факт отправки формы
// (см. страницу «Политика обработки персональных данных»).
const CHECKS = {
  name: (v) => (!v.trim() ? 'Укажите имя' : v.trim().length > NAME_MAX ? `Имя слишком длинное (не больше ${NAME_MAX} символов)` : ''),
  contact: (v) => explainEmail(v),
}
const FIELDS = ['name', 'contact'] // порядок на экране: на первое из них с ошибкой ставим курсор
const valueOf = (el) => (el.type === 'checkbox' ? el.checked : el.value)

// Счётчик «введено/всего» — внутри поля, в правом углу (span.field-wrap обнимает поле:
// счётчик позиционируется поверх него, не занимая места в потоке); у предела краснеет
function CharCount({ value, max }) {
  const len = value.length
  return (
    <span className={`char-count${len >= max ? ' is-full' : ''}`} aria-live="polite">{len}/{max}</span>
  )
}

// Поле и, если с ним что-то не так, сообщение под ним
function Field({ id, error, children }) {
  return (
    <div className="field">
      {children}
      {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
    </div>
  )
}
// атрибуты для программ экранного доступа: поле помечено как неверное и связано с текстом ошибки
const flag = (id, error) => ({ 'aria-invalid': error ? 'true' : undefined, 'aria-describedby': error ? `${id}-error` : undefined })

// Окно записи: тариф можно выбрать прямо здесь (переключатель-«радио»),
// а если открыли кнопкой у конкретной карточки — он уже выбран.
// tariffs — список тарифов с сервера (правится в панели); без сервера — зашитый из content.js
export default function EnrollDialog({ tariff, tariffs = TARIFFS, onClose }) {
  const [pickedKey, setTariffKey] = useState(tariffs[tariff] ? tariff : Object.keys(tariffs)[0])
  // Список тарифов обновляется с сервера, пока окно открыто: выбранный администратор мог скрыть или удалить.
  // Тогда берём первый из оставшихся — иначе окно падало бы при отрисовке и роняло весь сайт (белый экран).
  const tariffKey = tariffs[pickedKey] ? pickedKey : Object.keys(tariffs)[0]
  const t = tariffs[tariffKey]
  useEffect(() => { if (!t) onClose() }, [t]) // тарифов не осталось вовсе — записываться некуда, закрываем окно
  const [status, setStatus] = useState('idle') // idle | sending | done
  const [sentTitle, setSentTitle] = useState('') // название тарифа на момент отправки — для экрана «Спасибо»
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [comment, setComment] = useState('') // только ради счётчика символов
  const [errors, setErrors] = useState({})     // { поле: текст ошибки } — только поля, где что-то не так
  const [failure, setFailure] = useState('')   // общая ошибка отправки: нет связи, сервер недоступен, слишком много заявок

  const setError = (field, text) => setErrors((prev) => {
    if ((prev[field] || '') === text) return prev
    const next = { ...prev }
    if (text) next[field] = text
    else delete next[field]
    return next
  })
  const check = (field, el) => setError(field, CHECKS[field](valueOf(el)))

  // Нажатие на кнопку или переключатель: пока оно длится, проверку «при уходе с поля» откладываем.
  // Иначе сообщение появляется под полем, всё ниже сдвигается, и отпускание мыши (или пальца) приходится уже на другой
  // элемент — клик пропадает, и человеку кажется, что переключатель или «Записаться» не нажимаются. При отправке проверка всё равно будет.
  const pressing = useRef(false)
  const timers = useRef([])
  const later = (fn, ms) => timers.current.push(setTimeout(fn, ms))
  useEffect(() => () => timers.current.forEach(clearTimeout), []) // окно закрыли — отложенные действия не нужны
  const onPress = (e) => {
    if (!e.target.closest('button, input[type="radio"], .tp-item')) return
    pressing.current = true
    later(() => { pressing.current = false }, 1500) // запасной выход: отпустили кнопку за пределами формы
  }
  const onRelease = () => later(() => { pressing.current = false }, 300) // после клика и «запоздалых» событий касания

  // Ушли с поля — проверяем его. Пока печатают — не ругаемся, но уже показанная ошибка исчезает или обновляется сразу.
  // Пустое поле, которого человек не касался, при уходе не ругается («Укажите имя» появится при отправке).
  const onBlur = (field) => (e) => {
    if (pressing.current) return
    if (valueOf(e.target) === '' && !errors[field]) return
    check(field, e.target)
  }
  const onInput = (field) => (e) => { if (errors[field]) check(field, e.target) }

  async function submit(e) {
    e.preventDefault()
    const form = e.currentTarget
    const found = {}
    for (const f of FIELDS) {
      const msg = CHECKS[f](valueOf(form.elements[f]))
      if (msg) found[f] = msg
    }
    setErrors(found)
    setFailure('')
    const first = FIELDS.find((f) => found[f])
    if (first) { form.elements[first].focus(); return } // показываем все ошибки сразу, курсор — на первую

    const data = {
      name: form.elements.name.value.trim(),
      contact: normalizeEmail(form.elements.contact.value), // в API поле по-прежнему называется contact
      comment: form.elements.comment.value.trim(),
      tariff: t.title,
      price: t.price,
    }
    setName(data.name)
    setEmail(data.contact)
    setStatus('sending')
    try {
      await sendEnrollment(data)
      setSentTitle(data.tariff)
      setStatus('done')
    } catch (err) {
      setStatus('idle')
      // сервер проверяет заявку ещё раз; если он нашёл ошибку в поле — показываем её у этого поля
      const fromServer = ['name', 'contact', 'comment'].filter((f) => err.fields?.[f])
      if (fromServer.length) {
        setErrors(Object.fromEntries(fromServer.map((f) => [f, err.fields[f]])))
        form.elements[fromServer[0]].focus()
      } else {
        setFailure(err.status === 429 ? err.message : 'Не удалось отправить заявку. Попробуйте ещё раз.')
      }
    }
  }

  if (!t) return null

  return (
    <FolderWindow variant="compact" title={`Запись: ${t.title}`} color={t.color} onClose={onClose}>
      {(close) => status === 'done' ? (
        <div className="thanks">
          <h4>Спасибо, {name}!</h4>
          <p>Заявка на тариф «{sentTitle}» оформлена. Мы свяжемся с вами по электронной почте: <b className="thanks-email">{email}</b></p>
          <button type="button" className="submit" onClick={close}>Закрыть</button>
        </div>
      ) : (
        <form className="form" onSubmit={submit} noValidate onPointerDownCapture={onPress} onPointerUpCapture={onRelease} onPointerCancelCapture={onRelease}>
          <fieldset className="tariff-picker">
            <legend>Выберите тариф</legend>
            {Object.entries(tariffs).map(([key, tr]) => (
              <label key={key} className={`tp-item${key === tariffKey ? ' picked' : ''}`} style={{ '--tc': tr.color }}>
                <input type="radio" name="tariff" value={key} checked={key === tariffKey} onChange={() => setTariffKey(key)} />
                <span className="tp-check" aria-hidden="true" />
                <span className="tp-name">{tr.title}</span>
                <span className="tp-price">{priceText(tr.price)}</span>
              </label>
            ))}
          </fieldset>
          <Field id="enroll-name" error={errors.name}>
            <label>Ваше имя
              <span className="field-wrap">
                <input
                  name="name"
                  autoComplete="name"
                  maxLength={NAME_MAX}
                  value={name}
                  aria-required="true"
                  onBlur={onBlur('name')}
                  onChange={(e) => { setName(e.target.value); onInput('name')(e) }}
                  {...flag('enroll-name', errors.name)}
                />
                <CharCount value={name} max={NAME_MAX} />
              </span>
            </label>
          </Field>
          <Field id="enroll-contact" error={errors.contact}>
            <label>Ваш e-mail
              <input name="contact" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="name@example.ru" aria-required="true" onBlur={onBlur('contact')} onChange={onInput('contact')} {...flag('enroll-contact', errors.contact)} />
            </label>
          </Field>
          <Field id="enroll-comment" error={errors.comment}>
            <label>Комментарий (необязательно)
              <span className="field-wrap">
                <textarea
                  name="comment"
                  rows="4"
                  maxLength={COMMENT_MAX}
                  value={comment}
                  {...flag('enroll-comment', errors.comment)}
                  onChange={(e) => setComment(e.target.value)}
                />
                <CharCount value={comment} max={COMMENT_MAX} />
              </span>
            </label>
          </Field>
          {failure && <p role="alert" className="err">{failure}</p>}
          <button type="submit" className="submit" disabled={status === 'sending'}>{status === 'sending' ? 'Отправляем…' : 'Записаться'}</button>
          {/* согласия флажком нет — его даёт отправка формы, поэтому посетитель должен видеть об этом уведомление со ссылкой на политику
              (сервер записывает в заявку отметку о согласии). Ссылка в новой вкладке, чтобы не потерять заполненную форму */}
          <p className="consent"><span>Нажимая «Записаться», вы даёте согласие на обработку персональных данных в соответствии с <a href={PRIVACY_URL} target="_blank" rel="noopener">политикой обработки персональных данных</a>.</span></p>
        </form>
      )}
    </FolderWindow>
  )
}
