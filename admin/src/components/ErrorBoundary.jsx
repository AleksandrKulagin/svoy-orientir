// Граница ошибок: если в какой-то части панели случилась неожиданная ошибка отрисовки,
// вместо пустого экрана показываем понятное сообщение и кнопку «Обновить страницу».
// (Без неё React при любой такой ошибке снимает с экрана ВСЮ панель.)
import { Component } from 'react'

export default class ErrorBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) { return { error } }

  componentDidCatch(error, info) {
    console.error('Ошибка в панели:', error, info?.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="boundary" role="alert">
        <h2>Что-то пошло не так</h2>
        <p>Панель столкнулась с неожиданной ошибкой. Всё, что вы уже сохранили, на месте — несохранённые правки в открытом поле могли пропасть. Обновите страницу, чтобы продолжить.</p>
        <p className="boundary-detail muted">{String(this.state.error?.message || this.state.error)}</p>
        <button className="btn primary" type="button" onClick={() => location.reload()}>Обновить страницу</button>
      </div>
    )
  }
}
