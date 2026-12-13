// usage: node testflows.cjs [flowId|all] [outDir]
const { chromium } = require('/private/tmp/claude-501/s/897130945457/scratchpad/shots/node_modules/playwright-core');
const want = process.argv[2] || 'all', out = process.argv[3] || '/private/tmp/claude-501/s/897130945457/scratchpad/fshots';
require('fs').mkdirSync(out, { recursive: true });
(async () => {
  const b = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  const p = await b.newPage({ viewport: { width: 1360, height: 1000 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.goto('file:///private/tmp/claude-501/s/897130945457/scratchpad/factory/index.html');
  await p.waitForTimeout(500);
  const flows = await p.evaluate(() => FLOWS.map(f => ({ id: f.id, n: f.scenes.length, pts: f.scenes.map(s => s.point || null) })));
  console.log('flows:', flows.map(f => `${f.id}(${f.n})`).join(' '));
  for (const f of flows) {
    if (want !== 'all' && want !== f.id) continue;
    await p.evaluate(id => { location.hash = id }, f.id); await p.waitForTimeout(200);
    for (let i = 0; i < f.n; i++) {
      await p.evaluate(i => document.querySelectorAll('#prog i')[i].click(), i);
      await p.waitForTimeout(950);
      const pt = f.pts[i];
      if (pt) { const ok = await p.evaluate(k => !!document.querySelector('#canvas [data-h="' + k + '"]'), pt); if (!ok) console.log(`MISSING point ${f.id}#${i + 1}: ${pt}`); }
      const over = await p.evaluate(() => { const w = document.querySelector('#canvas .win'); if (!w) return 'no .win'; const m = w.querySelector('.mn'); return m && m.scrollHeight > m.clientHeight + 4 ? `main overflows by ${m.scrollHeight - m.clientHeight}px` : '' });
      if (over) console.log(`OVERFLOW ${f.id}#${i + 1}: ${over}`);
      if (want !== 'all') await p.locator('.stagebox').screenshot({ path: `${out}/${f.id}-${String(i + 1).padStart(2, '0')}.png` });
    }
  }
  console.log('errors:', errs.length ? errs : 'none');
  await b.close();
})();
