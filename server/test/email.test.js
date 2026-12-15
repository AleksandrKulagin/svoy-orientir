// Тесты проверки e-mail (общий код сайта и сервера) и формы записи:  npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '../config.js'
import { explainEmail, isEmail, normalizeEmail, EMAIL_MESSAGE, EMAIL_MAX } from '../../shared/email.js'
import { validateEnrollment } from '../validate.js'
import { startApp, formBody, postJson } from './helpers.js'

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('допустимые адреса принимаются: обычные, с плюсом и точками, кириллица, punycode, пробелы по краям', () => {
  for (const ok of [
    'a@b.ru', 'anna.k+tag@mail.example.com', 'имя@почта.рф', 'иван.петров@mail.ru', "o'brien@example.ie", 'user_name@sub-domain.example.co.uk',
    '1234@example.org', 'x@xn--80ak6aa92e.com', 'a@xn--p1ai.xn--p1ai', 'A.B@Example.COM', '  a@b.ru  ', '\u00a0a@b.ru\u00a0', 'a-b@c-d.io',
    'a'.repeat(64) + '@example.com', 'a@' + 'b'.repeat(63) + '.com',
  ]) assert.equal(explainEmail(ok), '', JSON.stringify(ok))
})

test('недопустимые адреса отклоняются — и для пустого поля, и для любого неверного адреса подсказка ОДНА и та же', () => {
  const bad = [
    '', '   ', '\u00a0', 'plainaddress', 'анна', '+7 (495) 123-45-67', '89161234567',          // пусто, нет «@», телефон
    'a@@b.com', 'a@b@c.com', '@b.ru', 'a@', 'a@b', 'a@localhost',                                // «@» не там или не один, нет домена или точки
    'a b@c.com', 'a@b c.com', 'a@b.com\nb@c.com', 'a@b.com, c@d.com', 'a@b.com;c@d.com', 'a,b@c.com', // пробелы и несколько адресов
    '.a@b.com', 'a.@b.com', 'a..b@c.com', '<a@b.com>', 'mailto:a@b.com', 'a"b@c.com', '😀@b.com', 'a(b)@c.com', 'a\\b@c.com',
    'a@b.', 'a@.com', 'a@b..com', 'a@-b.com', 'a@b-.com', 'a@b.c', 'a@b.123', 'a@b_c.com', 'a@[127.0.0.1]', 'a@b.com.',
    'a'.repeat(65) + '@example.com', 'a@' + 'b'.repeat(EMAIL_MAX) + '.com',
    undefined, null, 42, {}, [],
  ]
  for (const value of bad) {
    assert.equal(isEmail(value), false, JSON.stringify(value)?.slice(0, 40))
    assert.equal(explainEmail(value), EMAIL_MESSAGE, `${JSON.stringify(value)?.slice(0, 40)}: подсказка должна быть единственной`)
  }
  assert.equal(isEmail('a@b.ru'), true)
  assert.equal(explainEmail('a@b.ru'), '', 'у верного адреса подсказки нет')
})

test('подсказка одна: понятный текст с примером, годится и для пустого поля, и для неверного адреса', () => {
  assert.equal(EMAIL_MESSAGE, 'Введите корректный адрес электронной почты, например: name@example.ru')
  assert.match(EMAIL_MESSAGE, /адрес электронной почты/)
  assert.match(EMAIL_MESSAGE, /name@example\.ru/, 'с образцом, как должен выглядеть адрес')
  assert.equal(explainEmail(''), explainEmail('abc'), 'пустое поле и «не адрес» получают один и тот же текст')
})

test('normalizeEmail убирает пробелы по краям, не трогая сам адрес', () => {
  assert.equal(normalizeEmail('  Anna@Mail.RU \n'), 'Anna@Mail.RU')
  assert.equal(normalizeEmail(null), '')
  assert.equal(normalizeEmail(undefined), '')
})

// ───────── сервер ─────────

test('сервер принимает только e-mail: телефон, мусор и два адреса отклоняются, у поля contact одна и та же подсказка', async (t) => {
  const s = await startApp({ tweak: (c) => { c.enrollLimit.max = 100 } }); t.after(() => s.close())
  for (const contact of ['+7 (495) 123-45-67', 'анна', 'a@b', 'a@b.com, c@d.com', 'a b@c.ru', '']) {
    const res = await postJson(s.url, formBody({ contact }))
    assert.equal(res.status, 400, contact)
    const j = await res.json()
    assert.equal(j.error, 'validation')
    assert.equal(j.fields.contact, EMAIL_MESSAGE, contact)
  }
  assert.equal((await s.app.store.list()).total, 0, 'неверные заявки не сохранены')

  const missing = await postJson(s.url, { name: 'Анна', consent: 'on', tariff: 'full' })
  assert.equal((await missing.json()).fields.contact, EMAIL_MESSAGE, 'поле не прислали вовсе')
  const notString = await postJson(s.url, formBody({ contact: 12345 }))
  assert.equal((await notString.json()).fields.contact, EMAIL_MESSAGE, 'число вместо строки')
  const obj = await postJson(s.url, formBody({ contact: { a: 1 } }))
  assert.equal(obj.status, 400)
})

test('сервер принимает кириллический адрес и обрезает пробелы; ошибки всех полей приходят разом', async (t) => {
  const s = await startApp(); t.after(() => s.close())
  assert.equal((await postJson(s.url, formBody({ contact: '  иван@почта.рф ' }))).status, 201)
  assert.equal((await s.app.store.get(1)).contact, 'иван@почта.рф')
  const res = await postJson(s.url, { name: '', contact: 'нет-собаки', consent: '', tariff: 'full' })
  assert.deepEqual(Object.keys((await res.json()).fields).sort(), ['contact', 'name'], 'согласие на ПДн больше не проверяется')
})

test('validateEnrollment: контакт очищается от управляющих символов до проверки', () => {
  assert.equal(validateEnrollment(formBody({ contact: 'a@b.ru\u0000' })).ok, true)
  assert.equal(validateEnrollment(formBody({ contact: 'a@b.ru\nbcc: x@y.ru' })).ok, false, 'вставка перевода строки (заголовки письма) не проходит')
})

// ───────── форма на сайте ─────────

test('форма записи: телефона нет, e-mail проверяется своим кодом, а не браузером, поля подсвечиваются', () => {
  const src = read('src/components/dialogs/EnrollDialog.jsx')
  assert.ok(!/Телефон|телефон/.test(src), 'в форме не должно остаться слов про телефон')
  assert.match(src, /<label>Ваш e-mail/)
  assert.match(src, /type="email"/, 'на телефоне откроется клавиатура с «@»')
  assert.match(src, /autoComplete="email"/)
  assert.match(src, /<form[^>]*\bnoValidate\b/, 'иначе браузер покажет свои пузыри вместо наших сообщений')
  assert.ok(!/\srequired[\s/>]/.test(src), 'встроенный required заменён нашими проверками')
  assert.match(src, /from '\.\.\/\.\.\/\.\.\/shared\/email\.js'/, 'тот же код проверки, что и на сервере')
  assert.match(src, /aria-invalid/)
  assert.match(src, /aria-describedby/)
  assert.match(src, /className="field-error"/)
  assert.match(src, /\.focus\(\)/, 'курсор ставится на первое неверное поле')
  assert.match(src, /onPointerDownCapture/, 'проверка при уходе с поля не должна «съедать» нажатие на кнопку и флажок')
  assert.match(src, /pressing\.current/)
  assert.match(src, /name: form\.elements\.name/, 'имя уходит на сервер')
  assert.match(src, /contact: normalizeEmail\(/, 'в API поле по-прежнему называется contact')
})

test('стили ошибок: красная рамка поля (достаточно «сильным» селектором), сообщение, отдельный вид для флажка согласия', () => {
  const css = read('src/styles.css')
  for (const needle of ['.field-error', 'textarea[aria-invalid="true"]', 'input[type="checkbox"][aria-invalid="true"]']) assert.ok(css.includes(needle), needle)
  // Рамку базового правила поля (.form input:not(checkbox):not(radio)) перебивает только селектор не слабее его. Проверяем и сам селектор, и значения.
  const start = css.indexOf('.form input:not([type="checkbox"]):not([type="radio"])[aria-invalid="true"]')
  assert.ok(start > 0, 'селектор неверного текстового поля должен повторять :not(...) базового правила, иначе рамка останется серой')
  const block = css.slice(start, css.indexOf('}', start))
  assert.match(block, /border-color: #b3261e/)
  assert.match(block, /box-shadow: 0 0 0 3px/)
  assert.match(block, /\[aria-invalid="true"\]:focus/, 'обводка остаётся красной и в фокусе')
  assert.match(block, /textarea\[aria-invalid="true"\]/, 'и у комментария тоже')
})

test('api.js: ошибки сервера по полям доходят до формы', () => {
  const src = read('src/api.js')
  assert.match(src, /status: res\.status/)
  assert.match(src, /fields: body\?\.error === 'validation'/)
})

test('shared/email.js — чистый JavaScript без импортов (иначе он не соберётся в сайт или не запустится на сервере)', () => {
  const src = read('shared/email.js')
  assert.ok(!/^\s*import\s/m.test(src), 'импортов быть не должно')
  assert.ok(!/\b(window|document|process|require|Buffer)\b/.test(src.replace(/\/\/.*$/gm, '')), 'нет зависимостей от браузера или Node.js')
})
