// Страница политики обработки персональных данных: тот же вид, что у статичной
// public/privacy.html, но текст приходит из панели администратора. Оформление
// (шрифты, палитра) остаётся прежним; абзац, начинающийся с «- », на странице
// становится пунктом списка. Весь текст экранируется — исполнить чужой HTML нельзя.
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ESC[ch])

export function renderPrivacyHTML({ lead, sections }) {
  const body = (sections || []).map((s) => {
    const paras = (s.p || []).map((p) => (p.startsWith('- ') ? { li: esc(p.slice(2)) } : { p: esc(p) }))
    let listOpen = false
    const parts = []
    for (const item of paras) {
      if (item.li && !listOpen) { parts.push('<ul>'); listOpen = true }
      if (!item.li && listOpen) { parts.push('</ul>'); listOpen = false }
      parts.push(item.li ? `<li>${item.li}</li>` : `<p>${item.p}</p>`)
    }
    if (listOpen) parts.push('</ul>')
    return `      <h2>${esc(s.h)}</h2>\n      ${parts.join('\n      ')}`
  }).join('\n')

  return `<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Политика обработки персональных данных — «Свой ориентир»</title>
  <meta name="robots" content="noindex" />
  <link rel="icon" href="/favicon.ico" sizes="any" />
  <link rel="preload" href="/fonts/TildaSans-VF.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Balsamiq+Sans:wght@400;700&display=swap" rel="stylesheet" />
  <style>
    :root {
      --font-main: 'Tilda Sans VF', system-ui, sans-serif;
      --font-accent: 'Balsamiq Sans', cursive;
      --bg: #f5f1ea;
      --ink: #343A36;
      --green: #264641;
      --mint: #E1F0EB;
      --mint-ink: #19786f;
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: var(--font-main);
      line-height: 1.65;
      font-size: 16px;
    }
    .page { max-width: 800px; margin: 0 auto; padding: 48px 20px 80px; }
    .back {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 28px;
      padding: 9px 16px;
      border-radius: 999px;
      background: var(--mint);
      color: var(--mint-ink);
      font-weight: 600;
      font-size: .92rem;
      text-decoration: none;
      transition: filter .15s;
    }
    .back:hover { filter: brightness(.97); }
    .back:focus-visible { outline: 2px solid var(--green); outline-offset: 3px; }
    h1 {
      font-family: var(--font-accent);
      font-size: clamp(1.6rem, 4.5vw, 2.3rem);
      line-height: 1.25;
      margin: 0 0 6px;
      color: var(--green);
    }
    .updated { margin: 0 0 28px; font-size: .85rem; color: #8a938f; }
    h2 {
      font-size: 1.12rem;
      margin: 30px 0 10px;
      color: var(--green);
    }
    p, li { margin: 0 0 10px; }
    ul { margin: 0 0 12px; padding-left: 22px; }
    .card {
      background: #fff;
      border-radius: 24px;
      padding: 28px 24px;
      margin-top: 12px;
    }
    a { color: var(--mint-ink); }
    footer {
      max-width: 800px;
      margin: 40px auto 0;
      padding: 18px 20px 26px;
      border-top: 1px solid rgba(38, 70, 65, .16);
      font-size: .85rem;
      color: #8a938f;
    }
    @media (max-width: 560px) { .card { padding: 20px 16px; } }
  </style>
</head>
<body>
  <div class="page">
    <a class="back" href="/">&larr; Вернуться на сайт</a>
    <h1>Политика обработки персональных данных</h1>
    <p class="updated">${esc(lead)}</p>
    <div class="card">
${body}
    </div>
  </div>
  <footer>© 2026 «Свой ориентир». Сезонный трек для родителей детей с ТМНР.</footer>
</body>
</html>
`
}
