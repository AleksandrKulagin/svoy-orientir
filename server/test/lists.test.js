// Списки (точки, тире, цифры) и разметка в политике:  npm test
import test from 'node:test'
import assert from 'node:assert/strict'
import { listKind } from '../../shared/lists.js'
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
