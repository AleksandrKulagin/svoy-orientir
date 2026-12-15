// Корневой компонент панели: сессия (вход/выход), вкладки «Заявки», «Основной контент» и «Политика».
// Ответ 401 в любом запросе — сессия кончилась: показываем форму входа.
import { useCallback, useEffect, useState } from 'react'
import { api, onUnauthorized, setCsrf } from './api.js'
import { ToastProvider } from './toast.jsx'
import LoginView from './components/LoginView.jsx'
import TopBar from './components/TopBar.jsx'
import Tabs, { tabFromHash } from './components/Tabs.jsx'
import AppsTab from './components/apps/AppsTab.jsx'
import ContentTab from './components/content/ContentTab.jsx'
import PrivacyTab from './components/content/PrivacyTab.jsx'

export default function App() {
  const [view, setView] = useState('boot')   // boot | login | panel
  const [bootError, setBootError] = useState('')
  const [session, setSession] = useState(null) // { user, statuses, tariffs }
  const [tab, setTab] = useState(tabFromHash)

  const showLogin = useCallback((message = '') => {
    setSession(null)
    setBootError(message)
    setView('login')
  }, [])

  // сессия кончилась (401 в любом запросе) — форма входа
  useEffect(() => {
    onUnauthorized(() => showLogin())
    return () => onUnauthorized(null)
  }, [showLogin])

  // при запуске спрашиваем сервер, кто мы; вернулись по ссылке с открытой вкладкой (#content, #privacy) — открываем её
  useEffect(() => {
    let alive = true
    api('/api/admin/session')
      .then((info) => {
        if (!alive) return
        setCsrf(info.csrf)
        setSession({ user: info.user, statuses: info.statuses, tariffs: info.tariffs })
        setView('panel')
      })
      .catch((err) => {
        if (!alive) return
        if (err.status !== 401) showLogin('Админ-панель недоступна: ' + err.message)
        else showLogin() // при 401 показываем чистую форму входа
      })
    return () => { alive = false }
  }, [showLogin])

  const onLogin = (info) => {
    setCsrf(info.csrf)
    setSession({ user: info.user, statuses: info.statuses, tariffs: info.tariffs })
    setView('panel')
    // вернулись по ссылке с открытой вкладкой
    setTab(tabFromHash())
  }

  const logout = async () => {
    try { await api('/api/admin/logout', { method: 'POST' }) } catch { /* всё равно показываем вход */ }
    showLogin()
  }

  // Список тарифов (для фильтра и цветных плашек в «Заявках») приходит при входе. Во вкладке «Основной контент» тарифы
  // добавляют, переименовывают и перекрашивают — поэтому при возвращении в «Заявки» запрашиваем его заново
  const refreshTariffs = useCallback(() => {
    api('/api/admin/session')
      .then((info) => setSession((s) => (s ? { ...s, tariffs: info.tariffs } : s)))
      .catch(() => { /* не вышло — остаётся прежний список */ })
  }, [])

  const selectTab = (name) => {
    setTab(name)
    if (name === 'apps') refreshTariffs()
    try { history.replaceState(null, '', name === 'apps' ? location.pathname + location.search : `#${name}`) } catch { /* ignore */ }
  }

  return (
    <ToastProvider>
      {view === 'boot' && null}
      {view === 'login' && <LoginView key={bootError ? 'err' : 'clean'} message={bootError} onLogin={onLogin} />}
      {view === 'panel' && session && (
        <div>
          <TopBar user={session.user} onLogout={logout} />
          <main className="page">
            <Tabs active={tab} onSelect={selectTab} />
            <div id="tab-apps" hidden={tab !== 'apps'}>
              <AppsTab statuses={session.statuses} tariffs={session.tariffs} />
            </div>
            <div id="tab-content" hidden={tab !== 'content'}>
              <ContentTab visible={tab === 'content'} />
            </div>
            <div id="tab-privacy" hidden={tab !== 'privacy'}>
              <PrivacyTab visible={tab === 'privacy'} />
            </div>
          </main>
        </div>
      )}
    </ToastProvider>
  )
}
