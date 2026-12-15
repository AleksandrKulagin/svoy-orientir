import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import './admin.css'

// Файл, брошенный мимо зоны загрузки картинки, браузер по умолчанию открывает вместо панели — и несохранённые правки
// пропадают. Поэтому всё, что не попало в зону (.dz), «роняем» без действия: страница остаётся на месте.
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files')
window.addEventListener('dragover', (e) => {
  if (!hasFiles(e) || e.target.closest?.('.dz')) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'none'
})
window.addEventListener('drop', (e) => { if (hasFiles(e) && !e.target.closest?.('.dz')) e.preventDefault() })

createRoot(document.getElementById('root')).render(<ErrorBoundary><App /></ErrorBoundary>)
