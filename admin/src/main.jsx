import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import './admin.css'
import '../../shared/video-player.css'

// Файл, брошенный мимо зоны загрузки картинки, браузер по умолчанию открывает вместо панели — и несохранённые правки
// пропадают. Поэтому всё, что не попало в зону (.dz), «роняем» без действия: страница остаётся на месте.
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files')
window.addEventListener('dragover', (e) => {
  if (!hasFiles(e) || e.target.closest?.('.dz')) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'none'
})
window.addEventListener('drop', (e) => { if (hasFiles(e) && !e.target.closest?.('.dz')) e.preventDefault() })

// Пока над страницей тащат файл, на <html> стоит класс is-filedrag: зоны загрузки картинок подсвечиваются
// («Бросьте файл сюда»), и сразу видно, куда его можно отпустить. dragover приходит, пока файл над окном;
// как только он ушёл (или его отпустили) — класс снимается
let dragTimer = null
const stopFileDrag = () => { clearTimeout(dragTimer); document.documentElement.classList.remove('is-filedrag') }
const keepFileDrag = (e) => {
  if (!hasFiles(e)) return
  document.documentElement.classList.add('is-filedrag')
  clearTimeout(dragTimer)
  dragTimer = setTimeout(stopFileDrag, 700)
}
window.addEventListener('dragenter', keepFileDrag)
window.addEventListener('dragover', keepFileDrag)
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) stopFileDrag() }) // файл ушёл за границу окна
window.addEventListener('drop', stopFileDrag)
window.addEventListener('dragend', stopFileDrag)

createRoot(document.getElementById('root')).render(<ErrorBoundary><App /></ErrorBoundary>)
