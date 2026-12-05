// Screenshot 4.0 su iPhone emulati (Chromium + Playwright, NON Safari reale) con dati simulati isolati.
// Ogni scenario usa un contesto browser nuovo: nessun dato reale viene letto o modificato.
// Uso: node tools/screenshots.mjs <cartella-sito> <cartella-output> [filtro]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const site = process.argv[2] || 'site';
const out = process.argv[3] || 'screenshots';
const only = process.argv[4] || '';
await mkdir(out, { recursive: true });
const PORT = 8500 + Math.floor(Math.random() * 400);
const srv = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', site], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 800));
const browser = await chromium.launch(process.env.HTTPS_PROXY && process.env.SHOTS_LIVE ? { proxy: { server: process.env.HTTPS_PROXY } } : {});

// ---------- Dati simulati (formato 3.1: minuti interi → migrati in secondi dalla 4.0) ----------
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (i) => { const x = new Date(2026, 10, 30, 12); x.setDate(x.getDate() + i); return x; };
function history(n, { gaps = true } = {}) {
  const sleep = {};
  const read = {};
  for (let i = 0; i < n; i++) {
    const x = day(i);
    const sat = x.getDay() === 6;
    if (!sat && (!gaps || i % 4 !== 2)) sleep[iso(x)] = i % 3 === 0 ? { bed: `23:${String(20 + i * 3).padStart(2, '0')}`, ok: true, ...(i % 2 ? { hours: 7 } : {}) } : i === 5 ? { bed: '00:20', ok: false } : { ok: true };
    if (!gaps || i % 5 !== 3) read[iso(x)] = { min: 5 + (i * 7) % 14 };
  }
  return { sleep, read };
}
const ALL_SEEN = { level: 99, achievements: ['primo-passo', 'prima-giornata', 'tre-notti', 'sette-letture', 'prima-settimana', 'ora-di-lettura', 'dieci-giornate', 'ripartenza', 'settimana-sonno', 'quattro-settimane', 'trenta-giorni', 'dieci-ore'], phases: ['1:0', '1:1', '1:2', '1:3', '1:4'], goals: ['1:0:sleep', '1:0:read', '1:1:sleep', '1:1:read', '1:2:sleep', '1:2:read', '1:3:sleep', '1:3:read', '1:4:sleep', '1:4:read', 'lettura:30', 'lettura:60', 'lettura:150', 'lettura:300'], recaps: ['1:0'], summaries: ['1'] };
const seed = ({ entries = { sleep: {}, read: {} }, welcome = '4.1.0', seen = ALL_SEEN, lastOpen = null, book = 'Il nome della rosa' } = {}) => JSON.stringify({
  app: 'mezzanotte', version: 3,
  habits: [{ id: 'sleep', type: 'bedtime', name: 'Sonno', icon: 'moon', color: 'sleep', since: '2026-11-30', archivedAt: null, config: { deadline: '00:00', freeWeekdays: [6], wake: '07:30', hoursGoal: 7, routine: true } },
    { id: 'read', type: 'duration', name: 'Lettura', icon: 'book', color: 'read', since: '2026-11-30', archivedAt: null, config: { goals: [{ from: '2026-11-30', min: 5 }], book } }],
  entries, journeys: [{ id: 1, start: '2026-11-30' }], settings: {},
  meta: { ...(lastOpen ? { lastOpen } : {}), seen: { welcome, ...seen } },
});

const DEVICES = {
  se: { dev: 'iPhone SE', size: { width: 375, height: 667 }, safe: ':root{--safe-top:20px!important;--safe-bottom:0px!important}' },
  pro: { dev: 'iPhone 15 Pro', size: { width: 393, height: 852 }, safe: ':root{--safe-top:59px!important;--safe-bottom:34px!important}' },
  max: { dev: 'iPhone 15 Pro Max', size: { width: 430, height: 932 }, safe: ':root{--safe-top:59px!important;--safe-bottom:34px!important}' },
};
const BIG_TEXT = 'html{font-size:23px!important}'; // ≈ testo «Molto grande» di iOS (corpo 23 pt)

const report = [];
async function scene(name, { device = 'pro', time, data, big = false, reduce = false, steps = async () => {} }) {
  if (only && !name.includes(only)) return;
  const D0 = DEVICES[device];
  // app installata sulla schermata Home: tutto lo schermo, senza le barre di Safari
  const ctx = await browser.newContext({ ...devices[D0.dev], viewport: D0.size, screen: D0.size, deviceScaleFactor: 2, timezoneId: 'Europe/Rome', locale: 'it-IT', reducedMotion: reduce ? 'reduce' : 'no-preference', serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.clock.install({ time: new Date(time) });
  await page.addInitScript(([v, css]) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.clear();
      if (v) localStorage.setItem('mezzanotte:v2', v);
      sessionStorage.setItem('seeded', '1');
    }
    document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st); });
  }, [data, D0.safe + (big ? BIG_TEXT : '')]);
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForTimeout(1200);
  let n = 0;
  const shot = async (label) => {
    await page.waitForTimeout(450);
    const file = `${name}${label ? `-${label}` : ''}-${device}${big ? '-testo-grande' : ''}.png`;
    await page.screenshot({ path: path.join(out, file) });
    n++;
    return file;
  };
  const check = async () => page.evaluate(() => {
    const v = document.querySelector('.view.active');
    const tab = document.querySelector('.tabbar')?.getBoundingClientRect().top ?? innerHeight;
    const small = [...document.querySelectorAll('button, [role="switch"], summary, input')].filter((el) => {
      const b = el.getBoundingClientRect();
      if (!b.width || el.closest('[inert]') || getComputedStyle(el).visibility === 'hidden') return false;
      const st = getComputedStyle(el, '::after');
      return (b.width < 44 || b.height < 44) && !(st.content !== 'none' && el.classList.contains('switch'));
    }).map((el) => `${el.className || el.tagName}(${Math.round(el.getBoundingClientRect().width)}×${Math.round(el.getBoundingClientRect().height)})`).slice(0, 6);
    const actions = [...document.querySelectorAll('#view-today .mission .m-actions .act:first-child')].map((b) => b.getBoundingClientRect().bottom < tab);
    return { overflowX: v ? v.scrollWidth > v.clientWidth : false, smallTargets: small, missionsAboveTabbar: actions };
  });
  await steps({ page, shot, check });
  const res = { scene: name, device: D0.dev, big, reduce, shots: n, errors, ...(await check()) };
  report.push(res);
  await ctx.close();
}

const tenDays = () => seed({ entries: history(9) });
const tabs = async ({ page, shot }) => {
  for (const t of ['today', 'goals', 'progress', 'profile']) {
    await page.click(`.tab[data-tab="${t}"]`);
    await shot(t);
  }
};

// 1. preparazione e giorno 1
await scene('01-preparazione-28nov', { time: '2026-11-28T10:00:00+01:00', data: seed(), steps: async ({ shot }) => shot() });
await scene('02-giorno1', { time: '2026-11-30T08:30:00+01:00', data: seed(), steps: async ({ page, shot }) => { await shot(); await page.click('.tab[data-tab="progress"]'); await shot('progressi-vuoti'); } });
// 2. giorno 10: le quattro sezioni, su tre iPhone e con testo grande
for (const device of ['pro', 'se', 'max']) await scene('03-giorno10', { device, time: '2026-12-09T08:52:00+01:00', data: tenDays(), steps: tabs });
await scene('03-giorno10', { device: 'pro', big: true, time: '2026-12-09T08:52:00+01:00', data: tenDays(), steps: async ({ page, shot }) => { await shot('today'); await page.click('.tab[data-tab="profile"]'); await shot('profile'); } });
await scene('03-giorno10-dettagli', {
  time: '2026-12-09T08:52:00+01:00', data: tenDays(), steps: async ({ page, shot }) => {
    await page.click('.week-mini'); await shot('settimana');
    await page.click('.sheet [data-action="close-sheet"]'); await page.waitForTimeout(400);
    await page.click('.tab[data-tab="progress"]'); await page.click('[data-action="progress-tab"][data-id="calendar"]'); await shot('calendario');
    await page.click('[data-action="progress-tab"][data-id="history"]'); await shot('storico');
    await page.click('.tab[data-tab="profile"]'); await page.click('.ach-cell.on'); await shot('medaglia');
    await page.click('.sheet [data-action="close-sheet"]'); await page.waitForTimeout(400);
    await page.click('.tab[data-tab="goals"]'); await page.click('.phase.done summary'); await shot('fase-espansa');
  },
});
// 3. routine serale
for (const [hm, label] of [['22:10', 'prima'], ['23:15', '2315'], ['23:30', '2330'], ['23:45', '2345']]) {
  await scene(`04-routine-${label}`, { time: `2026-12-09T${hm}:00+01:00`, data: tenDays(), steps: async ({ shot }) => shot() });
}
await scene('04-routine-dettagli', { time: '2026-12-09T23:38:00+01:00', data: tenDays(), steps: async ({ page, shot }) => { await page.click('[data-action="routine-toggle"]'); await shot(); } });
// 4. sonno prima e dopo mezzanotte, con conferma
await scene('05-sonno-conferma-2338', {
  time: '2026-12-09T23:38:00+01:00', data: tenDays(), steps: async ({ page, shot }) => {
    await page.click('[data-action="bed-ask"]'); await shot('foglio');
    await page.click('[data-action="bed-confirm"]'); await shot('registrato');
  },
});
await scene('05-sonno-dopo-mezzanotte', {
  time: '2026-12-10T00:40:00+01:00', data: tenDays(), steps: async ({ page, shot }) => {
    await shot();
    await page.click('[data-action="bed-ask"]'); await shot('foglio');
  },
});
await scene('05-sonno-dettagli', { time: '2026-12-09T14:00:00+01:00', data: tenDays(), steps: async ({ page, shot }) => { await page.click('[data-action="open-sleep"]'); await shot(); } });
// 5. sabato libero
await scene('06-sabato-libero', { time: '2026-12-12T23:20:00+01:00', data: seed({ entries: history(12) }), steps: async ({ shot }) => shot() });
// 5b. sabato facoltativo ma premiato, eccezione programmata (4.1)
await scene('06b-sabato-premiato', {
  time: '2026-12-05T23:40:00+01:00', data: seed({ entries: history(5) }), steps: async ({ page, shot }) => {
    await shot('opzione');
    await page.click('[data-action="bed-ask"]'); await shot('conferma');
    await page.click('[data-action="bed-confirm"]'); await page.waitForTimeout(300); await shot('completato');
  },
});
const withExc = () => { const e = history(9); e.sleep['2026-12-11'] = { exc: true, note: 'Cena' }; return seed({ entries: e }); };
await scene('14-eccezione', {
  time: '2026-12-09T09:00:00+01:00', data: tenDays(), steps: async ({ page, shot }) => {
    await page.click('[data-action="open-sleep"]'); await shot('dettagli');
    await page.click('.sheet .list-item[data-action="open-exception"]');
    await page.click('.exc-day[data-iso="2026-12-11"]'); await page.click('[data-action="exc-reason"][data-v="Cena"]'); await shot('programma');
    await page.click('[data-action="exc-save"]'); await page.waitForTimeout(300); await shot('settimana');
  },
});
await scene('14-eccezione-sera', { time: '2026-12-11T23:20:00+01:00', data: withExc(), steps: async ({ shot }) => shot() });
await scene('14-eccezione-calendario', {
  time: '2026-12-11T12:00:00+01:00', data: withExc(), steps: async ({ page, shot }) => {
    await page.click('.tab[data-tab="progress"]'); await page.click('[data-action="progress-tab"][data-id="calendar"]'); await shot();
    await page.click('[data-action="progress-tab"][data-id="history"]'); await shot('storico');
  },
});
// 6. timer: avvio, in corso, obiettivo raggiunto, pausa, salvataggio
await scene('07-timer', {
  time: '2026-12-09T21:30:00+01:00', data: tenDays(), steps: async ({ page, shot }) => {
    await page.click('#view-today [data-action="open-timer"]'); await shot('pronto');
    await page.click('[data-action="timer-start"]');
    await page.clock.fastForward('02:10'); await shot('in-corso');
    await page.clock.fastForward('03:30'); await shot('obiettivo-raggiunto');
    await page.click('[data-action="timer-pause"]'); await shot('pausa');
    await page.click('[data-action="timer-resume"]');
    await page.click('[data-action="timer-finish"]'); await shot('salvato');
  },
});
// 7. giornata completa (sonno confermato + lettura) → messaggio, nessuna schermata
await scene('08-giornata-completa', {
  time: '2026-12-09T23:50:00+01:00', data: tenDays(), steps: async ({ page, shot }) => {
    await page.click('[data-action="bed-ask"]'); await page.click('[data-action="bed-confirm"]'); await page.waitForTimeout(600);
    await page.click('#view-today [data-action="quick-read"]'); await page.waitForTimeout(250); await shot();
  },
});
// 8. più celebrazioni simultanee (livello + medaglie + obiettivi) in un'unica schermata
await scene('09-celebrazioni-raggruppate', {
  time: '2026-12-09T18:30:00+01:00', data: seed({ entries: history(9), seen: { level: 1, achievements: ['primo-passo'], phases: [], goals: [], recaps: ['1:0'], summaries: [] } }), steps: async ({ shot }) => shot(),
});
await scene('09-celebrazioni-sera', {
  time: '2026-12-09T23:05:00+01:00', data: seed({ entries: history(9), seen: { level: 1, achievements: ['primo-passo'], phases: [], goals: [], recaps: ['1:0'], summaries: [] } }), steps: async ({ shot }) => shot(),
});
// 9. rientro dopo giorni di assenza
await scene('10-rientro', {
  time: '2026-12-12T10:00:00+01:00', data: seed({ entries: history(6), lastOpen: '2026-12-06' }), steps: async ({ page, shot }) => { await shot(); await page.click('[data-action="open-catchup"]'); await shot('recupera'); },
});
// 10. bilancio finale
await scene('11-bilancio', {
  time: '2026-12-30T09:00:00+01:00', data: seed({ entries: history(30, { gaps: false }), seen: { ...ALL_SEEN, summaries: [] } }), steps: async ({ page, shot }) => { await shot('celebrazione'); await page.click('[data-action="ov-summary"]').catch(() => {}); await shot('scheda'); },
});
// 11. aggiornamento dalla 3.1: novità mostrate una volta
await scene('12-novita-4.0', { time: '2026-12-09T08:52:00+01:00', data: seed({ entries: history(9), welcome: '3.1.0' }), steps: async ({ shot }) => shot() });
// 12. movimento ridotto e iPhone SE la sera
await scene('13-se-sera', { device: 'se', reduce: true, time: '2026-12-09T23:38:00+01:00', data: tenDays(), steps: async ({ shot }) => shot() });

await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.errors.length || r.overflowX || r.missionsAboveTabbar.includes(false));
console.log(report.map((r) => `${r.errors.length || r.overflowX ? '✗' : '✓'} ${r.scene} · ${r.device}${r.big ? ' · testo grande' : ''} · ${r.shots} foto${r.smallTargets.length ? ` · <44px: ${r.smallTargets.join(', ')}` : ''}${r.missionsAboveTabbar.includes(false) ? ' · azioni sotto la barra' : ''}${r.errors.length ? ` · ERRORI: ${r.errors.join(' | ')}` : ''}`).join('\n'));
console.log(`${report.length} scenari, ${bad.length} con problemi`);
await browser.close();
srv.kill();
