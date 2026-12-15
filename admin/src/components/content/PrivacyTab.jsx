// Вкладка «Политика»: политика обработки персональных данных — отдельно от основного контента сайта.
// Данные грузятся при первом открытии вкладки и после каждого сохранения (revision пересоздаёт карточку).
import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../api.js'
import { useToast } from '../../toast.jsx'
import PrivacyCard from './PrivacyCard.jsx'

export default function PrivacyTab({ visible }) {
  const toast = useToast()
  const [privacy, setPrivacy] = useState(null)
  const [revision, setRevision] = useState(0)
  const loaded = useRef(false)

  const load = useCallback(async () => {
    try {
      const data = await api('/api/admin/content')
      loaded.current = true
      setPrivacy(data.privacy)
      setRevision((r) => r + 1)
    } catch (err) {
      if (err.status !== 401) toast(err.message, true)
    }
  }, [toast])

  useEffect(() => { if (visible && !loaded.current) load() }, [visible, load])

  if (!visible || !privacy) return null
  return (
    <>
      <p className="content-lead muted">Политика обработки персональных данных — отдельная страница сайта (/privacy), на неё ведёт ссылка из формы записи и из подвала. Текст стартовый: перед запуском сайта проверьте его и приведите в соответствие с тем, что делает ваш сайт.</p>
      <PrivacyCard key={`privacy-${revision}`} privacy={privacy} onSaved={load} />
    </>
  )
}
