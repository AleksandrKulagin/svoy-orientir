// Списки (точки, тире, цифры) и разметка в политике:  npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { listKind } from '../../shared/lists.js'
import { MICRO_DIAGNOSTICS_LINES, parseDiagnostics } from '../../shared/diagnostics.js'
import { startApp } from './helpers.js'

test('маркеры: точки, тире, цифры распознаются, остальное — обычные строки', () => {
  assert.deepEqual(listKind('- пункт'), { kind: 'dot', text: 'пункт' })
  assert.deepEqual(listKind('• пункт'), { kind: 'dot', text: 'пункт' })
  assert.deepEqual(listKind('— пункт'), { kind: 'dash', text: 'пункт' })
  assert.deepEqual(listKind('– пункт'), { kind: 'dash', text: 'пункт' })
  assert.deepEqual(listKind('1. пункт'), { kind: 'num', text: 'пункт', n: 1 })
  assert.deepEqual(listKind('12) пункт'), { kind: 'num', text: 'пункт', n: 12 })
  assert.deepEqual(listKind('3.\u00a0пункт'), { kind: 'num', text: 'пункт', n: 3 }, 'неразрывный пробел тоже годится')
  assert.deepEqual(listKind('-\u00a0пункт'), { kind: 'dot', text: 'пункт' })
})

test('маркеры: обычный текст списком не считается', () => {
  for (const line of ['Обычная строка', '-без пробела', '—без пробела', '**Жирный** текст', '1.5 кг в день', '2024. Год', '1 пункт', '', '<b>- в теге</b>', 'слово - слово']) {
    assert.equal(listKind(line), null, JSON.stringify(line))
  }
  assert.equal(listKind(undefined), null)
})

test('диагностические блоки: строки микрошагов разбираются в пять проб с карточками', () => {
  const d = parseDiagnostics(MICRO_DIAGNOSTICS_LINES)
  assert.equal(d.kicker, 'Домашние пробы')
  assert.equal(d.title, '«Физические возможности»')
  assert.match(d.prep, /мягкий мяч/)
  assert.equal(d.notes.length, 1)
  assert.match(d.notes[0], /папке «Видео»/)
  assert.deepEqual(d.tasks.map((t) => t.n), [1, 2, 3, 4, 5])
  assert.equal(d.tasks[0].title, 'Фиксация взгляда и поворот головы')
  assert.match(d.tasks[0].position, /^ребёнок удобно сидит/)
  assert.match(d.tasks[0].action, /^медленно перемещайте/)
  assert.match(d.tasks[0].note, /^фиксирует ли взгляд/)
  assert.equal(d.tasks[2].note, '')
  assert.equal(d.tasks[3].title, 'Действие двумя руками')
  assert.ok(d.tasks.every((t) => t.position && t.action), 'у каждой пробы есть красная и зелёная карточки')
})

test('диагностические блоки: обычный текст окна остаётся обычным текстом', () => {
  const d = parseDiagnostics(['Материалы раздела готовятся — скоро они появятся здесь.'])
  assert.equal(d.tasks.length, 0)
  assert.equal(d.title, 'Материалы раздела готовятся — скоро они появятся здесь.')
})

test('диагностические блоки: шапка — обычный блок, а прокручивается только содержимое под ней', () => {
  const jsx = fs.readFileSync(new URL('../../src/components/dialogs/DiagnosticDeck.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(jsx, /<header\s+className="diag-head"/, 'глобальный стиль сайта для <header> (position: fixed) уводил шапку наверх окна')
  assert.match(jsx, /<div className="diag-head">/)
  assert.match(jsx, /<div className="diag-scroll" ref=\{scrollRef\}>/)
  const css = fs.readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8')
  assert.match(css, /\.opanel\.diag-panel \{[^}]*overflow: hidden/s)
  assert.match(css, /\.diag-scroll \{[^}]*overflow-x: hidden/s)
  assert.match(css, /\.diag-scroll \{[^}]*overflow-y: auto/s)
  assert.match(css, /\.diag-head \{[^}]*padding: 0 74px 0 28px/s)
  assert.match(jsx, /scrollRef\.current\.scrollTop = 0/, 'новая проба открывается с начала')
  // кнопки и точки-пробы — в нижней панели окна, а не внутри прокручиваемого текста
  const iScroll = jsx.indexOf('className="diag-scroll"')
  const iFoot = jsx.indexOf('className="diag-foot"')
  const iControls = jsx.indexOf('className="diag-controls"')
  assert.ok(iScroll >= 0 && iFoot > iScroll && iControls > iFoot, 'элементы управления вынесены под прокручиваемую область')
  assert.match(css, /\.diag-foot \{[^}]*flex: none/s)
})

test('диагностические блоки: на мобильном шапка не закреплена, анимация карточек — исходная из колоды', () => {
  const jsx = fs.readFileSync(new URL('../../src/components/dialogs/DiagnosticDeck.jsx', import.meta.url), 'utf8')
  const css = fs.readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8')
  assert.match(jsx, /rootRef\.current\.scrollTop = 0/, 'на мобильном прокрутка окна тоже сбрасывается при смене пробы')
  assert.doesNotMatch(jsx, /is-leaving|is-returning|measureOrigins/, 'слайд-листание и подгонка к diag-stack убраны')
  assert.match(css, /@keyframes diag-deal-pos \{[^}]*translateY\(8px\) scale\(\.86\)/s)
  assert.match(css, /@keyframes diag-deal-act \{[^}]*translateY\(8px\) scale\(\.86\)/s)
  assert.doesNotMatch(css, /@keyframes diag-(swipe-out|return-in|put-pos|put-act|fade-out)|\.diag-stage\.is-leaving/)
  const diagStart = css.indexOf('.opanel.diag-panel')
  const mobileStart = css.indexOf('@media (max-width: 760px)', diagStart)
  const mobile = css.slice(mobileStart, css.indexOf('@media (prefers-reduced-motion: reduce)', mobileStart))
  assert.match(mobile, /\.diag \{[^}]*overflow-y: auto/s, 'на мобильном прокручивается окно целиком, шапка уезжает вместе с текстом')
  assert.match(mobile, /\.diag-scroll \{[^}]*overflow: visible/s)
  assert.match(mobile, /\.diag-foot \{[^}]*position: sticky/s)
})

test('диагностические блоки: в diag-stack по карточке на каждую пробу, верхняя уходит влево и возвращается', () => {
  const jsx = fs.readFileSync(new URL('../../src/components/dialogs/DiagnosticDeck.jsx', import.meta.url), 'utf8')
  const css = fs.readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8')
  assert.match(jsx, /const stackCards = tasks\.map/)
  assert.match(jsx, /i >= stackCount - at && 'is-dealt'/)
  assert.match(jsx, /className="diag-stack" aria-hidden="true">\{stackCards\}/)
  assert.doesNotMatch(jsx, /<span \/><span \/><span \/>/, 'жёстко заданных трёх карточек колоды больше нет')
  assert.match(css, /\.diag-stack span \{[^}]*transition: transform/s)
  assert.match(css, /\.diag-stack span\.is-dealt \{[^}]*opacity: 0/s)
  assert.match(css, /\.diag-stack span\.is-dealt \{[^}]*translate\(calc\(var\(--dx, 0px\) - 48px\)/s)
  assert.match(css, /@keyframes diag-deal-pos \{[^}]*translateY\(8px\) scale\(\.86\)/s)
})

test('диагностические блоки: цифра пробы — на карточке колоды, а не перед названием', () => {
  const jsx = fs.readFileSync(new URL('../../src/components/dialogs/DiagnosticDeck.jsx', import.meta.url), 'utf8')
  const css = fs.readFileSync(new URL('../../src/styles.css', import.meta.url), 'utf8')
  assert.doesNotMatch(jsx, /diag-task-num/, 'цифра перед названием пробы убрана')
  assert.doesNotMatch(css, /\.diag-task-num\b/, 'стили цифры перед названием удалены')
  assert.match(jsx, /const cardTask = tasks\[order\[stackCount - 1 - i\]\]/)
  assert.match(jsx, /className=\{classes\}[\s\S]*?>\s*\{cardTask\?\.n\}\s*<\/span>/)
  assert.match(css, /\.diag-stack span \{[^}]*place-items: center/s)
  assert.match(css, /\.diag-stack span \{[^}]*background: linear-gradient\(135deg, var\(--diag-red\) 0%, var\(--diag-green\) 100%\)/s)
  assert.match(css, /\.diag-stack span \{[^}]*font: 700 1\.1rem\/1 var\(--font-accent\)/s)
  assert.doesNotMatch(css, /\.diag-stack span\.is-(red|green)\b/, 'отдельные красные и зелёные заливки убраны — у всех карточек градиент')
})

async function login(s) {
  const res = await fetch(`${s.url}/api/admin/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'admin', password: 'пароль-для-теста' }) })
  const { csrf } = await res.json()
  const cookie = res.headers.get('set-cookie').split(';')[0]
  return (method, p, body) => fetch(s.url + p, { method, headers: { Cookie: cookie, 'X-Admin-Panel': '1', 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }))
}

test('политика: разметка из редактора и строки со списками сохраняются, чужие теги вырезаются', async (t) => {
  const s = await startApp({ env: { ADMIN_PASSWORD: 'пароль-для-теста' } }); t.after(() => s.close())
  const call = await login(s)
  const res = await call('PUT', '/api/admin/privacy', {
    sections: [{ h: 'Пункт', p: ['Обычный <b>жирный</b> и <span class="tc-red">красный</span> текст', '- первая точка', '— первое тире', '1. первая цифра', '2. вторая цифра', '<script>alert(1)</script>Чисто', '<b onclick="x()">атрибут</b>'] }],
  })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  const p = (await (await fetch(`${s.url}/api/content`)).json()).privacy.sections[0].p
  assert.equal(p[0], 'Обычный <b>жирный</b> и <span class="tc-red">красный</span> текст')
  assert.deepEqual(p.slice(1, 5), ['- первая точка', '— первое тире', '1. первая цифра', '2. вторая цифра'])
  assert.ok(!p.join('').includes('<script'), 'тег script вырезан')
  assert.ok(!p.join('').includes('onclick'), 'атрибуты у разрешённых тегов вырезаны')
  assert.ok(p.join('|').includes('Чисто'))
})

test('политика: разметка переживает перезапуск сервера', async (t) => {
  const s = await startApp({ env: { ADMIN_PASSWORD: 'пароль-для-теста' } }); t.after(() => s.close())
  const call = await login(s)
  await call('PUT', '/api/admin/privacy', { sections: [{ h: 'Пункт', p: ['Текст <i>курсив</i>', '1. раз', '2. два'] }] })
  await s.app.content.flush()
  const { createContentStore } = await import('../content.js')
  const { dirname } = await import('node:path')
  const again = createContentStore(dirname(s.app.content.file), { log: () => {} })
  assert.deepEqual(again.privacyDoc().sections[0].p, ['Текст <i>курсив</i>', '1. раз', '2. два'])
})

test('текст окна: строки с маркерами сохраняются как есть', async (t) => {
  const s = await startApp({ env: { ADMIN_PASSWORD: 'пароль-для-теста' } }); t.after(() => s.close())
  const call = await login(s)
  const res = await call('PUT', '/api/admin/content/myths', { text: 'Вступление\n- точка\n— тире\n1. цифра\nКонец' })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  const text = (await (await fetch(`${s.url}/api/content`)).json()).sections.myths.text
  assert.deepEqual(text, ['Вступление', '- точка', '— тире', '1. цифра', 'Конец'])
})
