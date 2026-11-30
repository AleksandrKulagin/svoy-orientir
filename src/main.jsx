import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'

// Открытие страницы с самого верха настраивается в index.html — ещё до первой отрисовки,
// поэтому прыжка и моргания при перезагрузке нет.

createRoot(document.getElementById('root')).render(<App />)
