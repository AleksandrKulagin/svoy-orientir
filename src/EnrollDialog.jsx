import { useState } from 'react'
import FolderWindow from './FolderWindow.jsx'
import { TARIFFS, priceText } from './content.js'
import { sendEnrollment } from './api.js'

// Окно записи: тариф можно выбрать прямо здесь (переключатель-«радио»),
// а если открыли кнопкой у конкретной карточки — он уже выбран.
export default function EnrollDialog({ tariff, onClose }) {
  const [tariffKey, setTariffKey] = useState(TARIFFS[tariff] ? tariff : Object.keys(TARIFFS)[0])
  const t = TARIFFS[tariffKey]
  const [status, setStatus] = useState('idle') // idle | sending | done | error
  const [name, setName] = useState('')

  async function submit(e) {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(e.currentTarget))
    setName(data.name)
    setStatus('sending')
    try {
      await sendEnrollment({ ...data, tariff: t.title, price: t.price })
      setStatus('done')
    } catch {
      setStatus('error')
    }
  }

  return (
    <FolderWindow variant="compact" title={`Запись: ${t.title}`} color={t.color} onClose={onClose}>
      {(close) => status === 'done' ? (
        <div className="thanks">
          <h4>Спасибо, {name}!</h4>
          <p>Заявка на тариф «{t.title}» оформлена. Мы свяжемся с вами по указанным контактам.</p>
          <button type="button" className="submit" onClick={close}>Закрыть</button>
        </div>
      ) : (
        <form className="form" onSubmit={submit}>
          <fieldset className="tariff-picker">
            <legend>Выберите тариф</legend>
            {Object.entries(TARIFFS).map(([key, tr]) => (
              <label key={key} className={`tp-item${key === tariffKey ? ' picked' : ''}`} style={{ '--tc': tr.color }}>
                <input type="radio" name="tariff" value={key} checked={key === tariffKey} onChange={() => setTariffKey(key)} />
                <span className="tp-check" aria-hidden="true" />
                <span className="tp-name">{tr.title}</span>
                <span className="tp-price">{priceText(tr.price)}</span>
              </label>
            ))}
          </fieldset>
          <label>Ваше имя<input name="name" required autoComplete="name" /></label>
          <label>Телефон или e-mail<input name="contact" required autoComplete="email" /></label>
          <label>Комментарий (необязательно)<textarea name="comment" rows="4" /></label>
          <label className="consent"><input type="checkbox" name="consent" required /> Согласен(на) на обработку персональных данных</label>
          {status === 'error' && <p role="alert" className="err">Не удалось отправить заявку. Попробуйте ещё раз.</p>}
          <button type="submit" className="submit" disabled={status === 'sending'}>{status === 'sending' ? 'Отправляем…' : 'Записаться'}</button>
        </form>
      )}
    </FolderWindow>
  )
}
