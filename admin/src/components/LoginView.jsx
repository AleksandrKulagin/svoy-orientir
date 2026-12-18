// Форма входа: логин и пароль, «глаз» показывает набранный пароль.
// Мышь и касание не уводят фокус из поля: на телефоне не закрывается клавиатура.
import { useEffect, useRef, useState } from 'react'
import { api } from '../api.js'

export default function LoginView({ message, onLogin }) {
  const userRef = useRef(null)
  const passwordRef = useRef(null)
  const [visible, setVisible] = useState(false) // пароль показан «глазом»
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(message || '')

  // заголовок вкладки — как и раньше на странице входа
  useEffect(() => { document.title = 'Вход — Панель администратора' }, [])

  // не вошли с сообщением — пароль под рукой, чтобы поправить; вышли или сессия
  // истекла — показанный пароль снова скрыт, курсор в поле логина
  useEffect(() => {
    if (error) { passwordRef.current?.focus(); passwordRef.current?.select() }
    else { setVisible(false); userRef.current?.focus() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggleVisible = () => setVisible((v) => !v)
  const revealLabel = visible ? 'Скрыть пароль' : 'Показать пароль'

  const submit = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    setBusy(true)
    try {
      const info = await api('/api/admin/login', { method: 'POST', body: { user: form.user.value.trim(), password: form.password.value } })
      form.password.value = ''
      onLogin(info)
    } catch (err) {
      setError(err.status === 401 || err.status === 429 ? err.message : 'Не удалось войти. Проверьте соединение и попробуйте ещё раз.')
      passwordRef.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="login">
      <div className="login-col">
        <a className="back-btn" href="/">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M19 12H5M11 5l-7 7 7 7"/></svg>
          <span>Вернуться на сайт</span>
        </a>

        <form className="card login-card" autoComplete="on" onSubmit={submit}>
          <span className="eyebrow">Сезонный трек «Свой ориентир»</span>
          <h1>Панель администратора</h1>
          <label>Логин
            <input ref={userRef} name="user" autoComplete="username" autoCapitalize="none" spellCheck="false" required autoFocus />
          </label>
          <label>Пароль
            <span className="password-field">
              <input ref={passwordRef} name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck="false" required />
              <button className="reveal" type="button" aria-label={revealLabel} aria-pressed={visible} title={revealLabel}
                onMouseDown={(e) => e.preventDefault()}
                onClick={toggleVisible}>
                <svg className="eye" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" hidden={visible}>
                  <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>
                </svg>
                <svg className="eye-off" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" hidden={!visible}>
                  <path d="M9.9 5.2A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.1M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.9 9.9 0 0 0 4.4-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/>
                </svg>
              </button>
            </span>
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn primary" type="submit" disabled={busy}>Войти</button>
        </form>
      </div>
    </main>
  )
}
