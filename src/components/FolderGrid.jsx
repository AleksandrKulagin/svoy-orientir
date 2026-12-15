// Папка одного окна раздела: рисунок по ключу окна или цвету раздела, подпись и aria —
// у видео-окна свои (у него вместо подписи иконка).
import Folder from './Folder.jsx'
import { FOLDER_IMG, FOLDER_CLS, FOLDER_BY_COLOR } from '../data/constants.js'
import folderGreen from '../assets/folder-green.webp'

export function FolderItem({ winKey, section, pageColor, onOpen }) {
  const img = FOLDER_IMG[winKey] || FOLDER_BY_COLOR[pageColor] || folderGreen
  return (
    <Folder
      img={img}
      cls={FOLDER_CLS[winKey] || ''}
      label={winKey === 'video' ? undefined : section.title}
      aria={winKey === 'video' ? (section.title || 'Смотреть видео') : undefined}
      onClick={() => onOpen(winKey)}
    />
  )
}

// Сетка папок раздела: рисуется, только если в разделе есть окна.
export default function FolderGrid({ wins, pageColor, cls = '', onOpen }) {
  if (!wins.length) return null
  return (
    <div className={`fgrid${cls ? ` ${cls}` : ''}`}>
      {wins.map(([key, s]) => <FolderItem key={key} winKey={key} section={s} pageColor={pageColor} onOpen={onOpen} />)}
    </div>
  )
}
