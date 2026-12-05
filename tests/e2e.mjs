// Test end-to-end con Playwright (Chromium, emulazione iPhone). Nessun Safari reale: è un emulatore.
// Serve il sito in una sottocartella come su GitHub Pages e verifica anche l'aggiornamento reale
// dall'app 1.0 (tests/fixtures/v1-site) alla 4.0 tramite service worker, con migrazione dei dati,
// l'avvio ufficiale del 30 novembre 2026, la registrazione esplicita del sonno, il timer al secondo,
// tutti i sabati, la fase finale e il bilancio (29-30 dicembre).
// Uso: node tests/e2e.mjs [cartella-screenshot]
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdtemp, symlink, mkdir, readFile, writeFile, cp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import http from 'node:http';

const get = (url) => new Promise((resolve, reject) => {
  http.get(url, (res) => {
    let body = '';
    res.setEncoding('utf8');
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve({ status: res.statusCode, body, type: res.headers['content-type'] }));
  }).on('error', reject);
});

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const here = path.dirname(fileURLToPath(import.meta.url));
const site = path.resolve(here, '..', 'site');
const shots = process.argv[2] || null;
if (shots) await mkdir(shots, { recursive: true });

// cartella servita: /mezzanotte → v1 oppure v3 (scambiabile come un nuovo deploy)
const www = await mkdtemp(path.join(process.env.TMPDIR || tmpdir(), 'mz-'));
const v1dir = path.join(www, 'v1');
await cp(path.join(here, 'fixtures', 'v1-site'), v1dir, { recursive: true });
await symlink(path.join(site, 'icons'), path.join(v1dir, 'icons'));
const mount = path.join(www, 'mezzanotte');
// ogni deploy è una copia nuova (date dei file aggiornate, come un vero deploy su GitHub Pages)
let deploys = 0;
async function deploy(dir) {
  const target = path.join(www, `deploy-${++deploys}`);
  await cp(dir, target, { recursive: true, dereference: true });
  await rm(mount, { force: true });
  await symlink(target, mount);
}
await deploy(v1dir);
const PORT = 8000 + Math.floor(Math.random() * 900);
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', www], { stdio: 'ignore' });
const BASE = `http://127.0.0.1:${PORT}/mezzanotte/`;

let passed = 0;
const step = async (name, fn) => {
  try {
    await fn();
    passed++;
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}\n  ${err.stack || err}`);
    process.exitCode = 1;
    throw err;
  }
};
async function waitServer() {
  for (let i = 0; i < 50; i++) {
    try { if ((await get(BASE)).status === 200) return; } catch { /* attendi */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('server non avviato');
}

const IPHONE = { ...devices['iPhone 15 Pro'], viewport: { width: 393, height: 852 }, screen: { width: 393, height: 852 }, timezoneId: 'Europe/Rome', locale: 'it-IT' };
const browser = await chromium.launch();
const errors = [];
const watch = (page) => {
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
};
const SAFE = ':root{--safe-top:59px!important;--safe-bottom:34px!important}';
// simula le safe area dell'iPhone (Dynamic Island e barra inferiore) nelle pagine di test
const withSafeArea = (p) => p.addInitScript((css) => document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st); }), SAFE);
const M = (page) => page.evaluate(() => window.__mezzanotte && { state: window.__mezzanotte.state, xp: window.__mezzanotte.computed?.xp, level: window.__mezzanotte.computed?.level, source: window.__mezzanotte.source, version: window.__mezzanotte.version });
const VERSION = '4.1.0';

// dati scritti dall'app 1.0
const V1_DAYS = {
  '2026-11-22': { bed: '23:20', sleep: true, min: 5 },
  '2026-11-23': { bed: '00:40', sleep: false, min: 15 },
  '2026-11-24': { sleep: true, min: 20 },
  '2026-11-25': { sleep: true, min: 17 },
};

try {
  await waitServer();
  const ctx = await browser.newContext({ ...IPHONE, acceptDownloads: true });
  const page = await ctx.newPage();
  watch(page);
  // mercoledì 25 novembre 2026, 21:30 ora di Roma
  await page.clock.install({ time: new Date('2026-11-25T21:30:00+01:00') });
  const shot = async (name, p = page) => { if (shots) await p.screenshot({ path: path.join(shots, `${name}.png`) }); };

  // apre una pagina in un dato momento (stesso archivio locale dell'iPhone di test)
  const at = async (time) => {
    const p = await ctx.newPage();
    watch(p);
    await withSafeArea(p);
    await p.clock.install({ time: new Date(time) });
    await p.goto(BASE);
    await p.waitForFunction((v) => window.__mezzanotte?.version === v, VERSION);
    return p;
  };
  // chiude le celebrazioni a schermo intero ancora in coda
  const settle = async (p) => {
    for (let i = 0; i < 8; i++) {
      await p.waitForTimeout(450);
      if (await p.locator('.overlay.show [data-action="ov-close"]').count()) await p.click('.overlay.show [data-action="ov-close"]');
      else if (await p.locator('.sheet.show[data-type="summary"]').count()) await p.click('.sheet .close-btn');
      else if (i > 1) break;
    }
    await p.waitForTimeout(300);
  };
  const day = (p, iso) => p.evaluate((d) => ({ sleep: window.__mezzanotte.state.entries.sleep[d], read: window.__mezzanotte.state.entries.read[d] }), iso);
  const closeSheet = async (p) => {
    await p.click('.sheet .close-btn, .sheet [data-action="close-sheet"]');
    await p.waitForSelector('.sheet', { state: 'detached' });
  };

  let v1raw;
  await step('app 1.0 installata: onboarding, dati e timer di lettura avviato', async () => {
    await page.goto(BASE);
    await page.waitForSelector('#onboarding');
    await page.fill('#ob-start', '2026-11-22');
    await page.click('[data-action="start"]');
    await page.waitForSelector('#view-today.active .hero');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true);
    await page.evaluate((days) => {
      const s = JSON.parse(localStorage.getItem('mezzanotte:v1'));
      s.days = days;
      s.settings.book = 'Il nome della rosa';
      localStorage.setItem('mezzanotte:v1', JSON.stringify(s));
    }, V1_DAYS);
    await page.reload();
    await page.waitForSelector('#view-today.active .hero');
    await page.click('#view-today [data-action="timer-start"]');
    await page.clock.fastForward('02:00');
    v1raw = await page.evaluate(() => localStorage.getItem('mezzanotte:v1'));
    assert.equal(JSON.parse(v1raw).version, 1);
  });

  await step('aggiornamento automatico 1.0 → 4.0 tramite service worker', async () => {
    await deploy(site);
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
    await page.waitForFunction((v) => window.__mezzanotte && window.__mezzanotte.version === v, VERSION, { timeout: 20000 });
    await page.waitForSelector('.overlay.show .welcome');
    const txt = await page.textContent('.overlay.show');
    assert.match(txt, /Mezzanotte 4\.1/);
    assert.match(txt, /lunedì 30 novembre/);
    assert.match(txt, /4 giorni di prova/);
    assert.deepEqual(await page.evaluate(() => caches.keys()), ['mezzanotte-v4.1.0']);
    await shot('00-benvenuto');
  });

  await step('migrazione: prove conservate a parte, minuti → secondi esatti, nulla cancellato, Giorno 1 il 30 novembre', async () => {
    const m = await M(page);
    assert.equal(m.source, 'v1');
    const s = m.state;
    assert.equal(s.version, 4);
    assert.deepEqual(s.journeys.map((j) => j.start), ['2026-11-30']);
    assert.deepEqual(s.entries.sleep, {});
    assert.deepEqual(s.entries.read, {});
    for (const [iso, d] of Object.entries(V1_DAYS)) {
      assert.equal(s.trial.entries.sleep[iso].ok, d.sleep, iso);
      assert.equal(s.trial.entries.read[iso].sec, d.min * 60, iso);
    }
    assert.equal(s.trial.journeys[0].start, '2026-11-22');
    assert.equal(s.habits.find((h) => h.id === 'read').config.book, 'Il nome della rosa');
    assert.ok(s.migrations.some((x) => x.to === 4));
    assert.equal(m.xp.total, 0);
    const kept = await page.evaluate(() => ({ pre: localStorage.getItem('mezzanotte:backup-pre-3.0'), v1: JSON.parse(localStorage.getItem('mezzanotte:v1')), timer: localStorage.getItem('mezzanotte:timer') }));
    assert.equal(kept.pre, v1raw); // dati originali intatti
    assert.equal(kept.v1.start, '2026-11-30'); // copia compatibile 1.x
    assert.equal(kept.timer, null); // il timer avviato nei giorni di prova non conta
    const idb = await page.evaluate(() => new Promise((res) => {
      const r = indexedDB.open('mezzanotte', 1);
      r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('mezzanotte:v2'); g.onsuccess = () => res(JSON.parse(g.result)); };
    }));
    assert.equal(idb.trial.entries.read['2026-11-24'].sec, 1200);
    await page.click('.overlay [data-action="ov-close"]');
    await page.reload();
    await page.waitForSelector('#view-today.active .prep');
    const again = await M(page);
    assert.equal(again.source, 'v2');
    assert.deepEqual(again.state.trial, s.trial);
    assert.equal(again.state.migrations.length, s.migrations.length); // migrazione idempotente
    assert.equal(await page.locator('.overlay').count(), 0); // novità mostrate una sola volta
  });

  await step('dati della 3.1 (schema 3) → 4.0: copia di ripristino, secondi, medaglie e preferenze conservate', async () => {
    const c0 = await browser.newContext(IPHONE);
    const p0 = await c0.newPage();
    watch(p0);
    await p0.clock.install({ time: new Date('2026-12-02T10:00:00+01:00') });
    const v3 = { app: 'mezzanotte', version: 3, habits: [], entries: { sleep: { '2026-11-30': { ok: true, bed: '23:40' } }, read: { '2026-11-30': { min: 5 }, '2026-12-01': { min: 4 } } }, journeys: [{ id: 1, start: '2026-11-30' }], settings: { sound: false, haptics: false }, meta: { lastExport: '2026-11-29T10:00:00.000Z', seen: { welcome: '3.1.0', level: 1, achievements: ['primo-passo', 'prima-giornata'], phases: [], goals: [], recaps: [], summaries: [] } } };
    const raw = JSON.stringify(v3);
    await p0.addInitScript((d) => { if (!localStorage.getItem('mezzanotte:v2')) localStorage.setItem('mezzanotte:v2', d); }, raw);
    await p0.goto(BASE);
    await p0.waitForSelector('.overlay.show .welcome');
    assert.match(await p0.textContent('.overlay.show'), /Il tuo percorso è intatto/);
    const s = (await M(p0)).state;
    assert.equal(s.version, 4);
    assert.equal(s.journeys[0].start, '2026-11-30');
    assert.equal(s.entries.read['2026-11-30'].sec, 300);
    assert.equal(s.entries.read['2026-12-01'].sec, 240);
    assert.deepEqual(s.entries.sleep['2026-11-30'], { ok: true, bed: '23:40' });
    assert.equal(s.settings.haptics, false);
    assert.deepEqual(s.meta.seen.achievements, ['primo-passo', 'prima-giornata']);
    assert.equal(await p0.evaluate(() => localStorage.getItem('mezzanotte:backup-pre-4.0')), raw);
    // 4 minuti del 1° dicembre restano 4 minuti: lettura non completata, nessun XP inventato
    assert.equal((await M(p0)).xp.total, 20 + 20 + 10);
    await p0.click('.overlay [data-action="ov-close"]');
    await p0.reload();
    await p0.waitForSelector('#view-today .mission');
    assert.equal(await p0.locator('.overlay').count(), 0);
    assert.equal(await p0.evaluate(() => localStorage.getItem('mezzanotte:backup-pre-4.0')), raw);
    await c0.close();
  });

  await step('prima del 30 novembre: schermata di preparazione, nessun conteggio', async () => {
    await page.close();
    const p = await at('2026-11-26T18:00:00+01:00');
    await p.waitForSelector('#view-today.active .prep');
    assert.equal(await p.locator('#view-today .mission').count(), 0);
    assert.match(await p.textContent('#view-today .large-title'), /Si parte lunedì/);
    assert.match(await p.textContent('#view-today .prep'), /lunedì 30 novembre/);
    assert.match(await p.textContent('#view-today .prep-count'), /3\s*giorni/);
    assert.match(await p.textContent('#view-today [data-prep-line]'), /Mancano 3 giorni, 11 h e 00 min/);
    await p.clock.fastForward('01:00:00');
    await p.waitForFunction(() => /3 giorni, 10 h e 00 min/.test(document.querySelector('[data-prep-line]').textContent));
    assert.match(await p.textContent('#view-today'), /A letto entro mezzanotte[\s\S]*Almeno 5 minuti di lettura/);
    assert.equal(await p.locator('#view-today .plan-row').count(), 5);
    await shot('01-preparazione', p);
    await p.click('.tab[data-tab="progress"]');
    assert.match(await p.textContent('#view-progress'), /Le statistiche partono lunedì 30 novembre/);
    await p.click('[data-action="progress-tab"][data-id="calendar"]');
    assert.equal(await p.locator('#view-progress button.cal-cell:not([disabled])').count(), 0);
    await p.click('.tab[data-tab="goals"]');
    const phases = await p.$$eval('#view-goals .phase .ph-top > span', (els) => els.map((e) => e.textContent));
    assert.deepEqual(phases, ['30 nov – 6 dic', '7–13 dic', '14–20 dic', '21–27 dic', '28–29 dic']);
    assert.match(await p.textContent('#view-goals .j-metrics'), /0\s*\/ 30[\s\S]*0\s*\/ 10/);
    assert.match(await p.textContent('#view-goals .j-totals'), /0\/22[\s\S]*0\/23[\s\S]*0\/115/);
    await p.close();
  });

  await step('29 novembre sera: ancora preparazione, nessuna pressione e nessun errore conteggiato', async () => {
    const p = await at('2026-11-29T23:30:00+01:00');
    await p.waitForSelector('#view-today.active .prep');
    assert.match(await p.textContent('#view-today .large-title'), /Si parte domani/);
    assert.match(await p.textContent('#view-today .prep-count'), /5\s*ore/);
    assert.match(await p.textContent('#view-today [data-prep-line]'), /Mancano 5 h e 30 min/);
    assert.equal(await p.locator('#view-today .routine-card, #view-today [data-routine], #view-today [data-action="bed-ask"]').count(), 0);
    assert.equal((await M(p)).xp.total, 0);
    await p.clock.fastForward('05:31:00'); // lunedì 30, 05:01
    await p.waitForSelector('#view-today .mission');
    assert.match(await p.textContent('#view-today .large-title'), /Giorno 1\s*di 30/);
    await p.close();
  });

  await step('30 novembre: Giorno 1, «Ho letto 5 minuti» con XP e medaglia; il sonno resta in attesa di giorno', async () => {
    const p = await at('2026-11-30T08:00:00+01:00');
    await p.waitForSelector('#view-today.active .mission');
    assert.match(await p.textContent('#view-today .large-title'), /Giorno 1\s*di 30/);
    const sleepCard = await p.textContent('#view-today [data-card="sleep"]');
    assert.match(sleepCard, /A letto entro le 00:00[\s\S]*Routine alle 23:15/);
    assert.match(sleepCard, /In attesa/);
    assert.equal(await p.locator('#view-today [data-action="bed-ask"]').count(), 0); // di giorno nessun «A letto ora»
    await p.click('#view-today [data-card="read"] [data-action="quick-read"]');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.read['2026-11-30']?.sec === 300);
    assert.equal((await M(p)).xp.total, 20);
    assert.match(await p.textContent('#view-today [data-card="read"]'), /5 \/ 5 min oggi[\s\S]*Fatto/);
    await p.waitForSelector('.ach-toast.show .medal-art.on');
    assert.match(await p.textContent('.ach-toast'), /Primo passo/);
    await p.waitForFunction(() => document.querySelector('[data-xp]').textContent === '20');
    await p.close();
  });

  await step('sonno: tocco anticipato alle 21:40 senza conferma → nessun dato e nessun XP; routine a un passo; conferma alle 23:47', async () => {
    const p = await at('2026-11-30T21:10:00+01:00');
    await settle(p);
    assert.match(await p.textContent('#view-today [data-routine]'), /Routine serale tra 2 ore e 5 minuti/);
    await p.clock.fastForward('30:00'); // 21:40
    await p.click('#view-today [data-action="bed-ask"]');
    await p.waitForSelector('.sheet.show[data-type="bed"]');
    assert.match(await p.textContent('.sheet'), /Stai andando a letto\?[\s\S]*Registra l'orario solo quando sei davvero a letto[\s\S]*Sì, registra le 21:40/);
    assert.equal(await p.evaluate(() => document.activeElement?.id), 'sheet-title'); // focus nella finestra
    await p.click('.sheet .btn-ghost[data-action="close-sheet"]'); // «Non ancora»
    await p.waitForSelector('.sheet', { state: 'detached' });
    assert.equal(await p.evaluate(() => document.activeElement?.dataset.action), 'bed-ask'); // focus ripristinato
    assert.equal((await day(p, '2026-11-30')).sleep, undefined);
    assert.equal((await M(p)).xp.total, 20);
    await p.reload();
    await p.waitForSelector('#view-today .mission');
    assert.equal((await day(p, '2026-11-30')).sleep, undefined); // nemmeno riaprendo l'app
    await p.clock.fastForward('01:40:00'); // 23:20
    await p.waitForFunction(() => /Non iniziare nuovi lavori/.test(document.querySelector('.routine-card')?.textContent || ''));
    assert.equal(await p.locator('#view-today .routine-card').count(), 1);
    assert.equal(await p.locator('#view-today .rc-steps:not([hidden])').count(), 0); // un passo solo, dettagli espandibili
    assert.ok(await p.locator('#view-today .act-sleep[data-action="bed-ask"]').count()); // «A letto ora» in evidenza
    await p.clock.fastForward('15:00'); // 23:35
    await p.waitForFunction(() => /Chiudi i progetti[\s\S]*Annota da dove ripartire domani/.test(document.querySelector('.routine-card')?.textContent || ''));
    await p.click('#view-today [data-action="routine-toggle"]');
    assert.equal(await p.locator('#view-today .rc-steps li').count(), 4);
    await p.clock.fastForward('12:00'); // 23:47
    await p.waitForFunction(() => /Preparati per dormire/.test(document.querySelector('.routine-card')?.textContent || ''));
    await shot('02-routine', p);
    await p.click('#view-today [data-action="bed-ask"]');
    await p.waitForSelector('.sheet.show[data-type="bed"]');
    assert.match(await p.textContent('.sheet'), /Sì, registra le 23:47[\s\S]*Risulterà in orario/);
    await shot('02b-conferma-sonno', p);
    await p.click('[data-action="bed-confirm"]');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.sleep['2026-11-30']?.ok === true);
    assert.deepEqual((await day(p, '2026-11-30')).sleep, { ok: true, bed: '23:47' });
    assert.equal((await M(p)).xp.total, 50); // +20 sonno, +10 giornata completa
    assert.match(await p.textContent('.toast.show'), /Hai mantenuto la parola data a te stesso/);
    assert.equal(await p.locator('.overlay').count(), 0); // la giornata completa non apre schermate
    assert.equal(await p.locator('#view-today [data-action="bed-ask"]').count(), 0); // nessun secondo tocco possibile
    assert.match(await p.textContent('#view-today [data-card="sleep"]'), /A letto alle 23:47 · in orario/);
    // annulla dal messaggio e poi ripeti: gli XP tornano uguali, mai duplicati
    await p.click('.toast.show button');
    await p.waitForFunction(() => !window.__mezzanotte.state.entries.sleep['2026-11-30']);
    assert.equal((await M(p)).xp.total, 20);
    await p.click('#view-today [data-action="bed-ask"]');
    await p.click('[data-action="bed-confirm"]');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.sleep['2026-11-30']?.bed === '23:47');
    assert.equal((await M(p)).xp.total, 50);
    await p.close();
  });

  await step('convenzione della mezzanotte: 00:40 sulla notte di ieri, 04:59 ancora ieri, 05:00 nuovo giorno', async () => {
    const p = await at('2026-12-02T00:40:00+01:00'); // notte di martedì 1 dicembre
    await settle(p);
    assert.match(await p.textContent('#view-today .th-date'), /martedì 1 dicembre/i);
    assert.match(await p.textContent('#view-today .routine-card'), /Riposa adesso. Domani riparti/);
    await p.click('#view-today [data-action="bed-ask"]');
    assert.match(await p.textContent('.sheet'), /Sì, registra le 00:40[\s\S]*Dopo le 00:00: risulterà in ritardo \(notte di martedì\)/);
    await p.click('[data-action="bed-confirm"]');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.sleep['2026-12-01']?.bed === '00:40');
    assert.deepEqual((await day(p, '2026-12-01')).sleep, { ok: false, bed: '00:40' });
    assert.match(await p.textContent('.toast.show'), /dopo mezzanotte/);
    assert.equal(await p.evaluate(() => window.__mezzanotte.state.entries.sleep['2026-12-02']), undefined);
    // orario futuro per la notte di oggi: rifiutato
    await p.click('#view-today [data-action="open-day"][data-focus="sleep"]');
    await p.waitForSelector('.sheet.show [data-editor="sleep"]');
    await p.close();
    const q = await at('2026-12-03T04:59:00+01:00');
    await settle(q);
    assert.match(await q.textContent('#view-today .th-date'), /mercoledì 2 dicembre/i);
    await q.clock.fastForward('01:00'); // 05:00
    await q.waitForFunction(() => /giovedì 3 dicembre/i.test(document.querySelector('#view-today .th-date')?.textContent || ''));
    await q.close();
  });

  await step('nessuna dichiarazione del futuro: orario non ancora arrivato rifiutato, «entro» per stanotte non disponibile', async () => {
    const p = await at('2026-12-03T21:00:00+01:00');
    await settle(p);
    await p.click('#view-today [data-action="open-sleep"]');
    await p.waitForSelector('.sheet.show[data-type="sleep"]');
    assert.match(await p.textContent('.sheet'), /Registra una notte passata/);
    await p.click('.sheet [data-action="open-day"][data-iso="2026-12-03"]');
    await p.waitForSelector('.sheet.show [data-editor="sleep"]');
    assert.equal(await p.locator('.sheet [data-action="sleep-set"][data-val="1"]').count(), 0);
    await p.fill('#bed-2026-12-03', '23:30');
    await p.dispatchEvent('#bed-2026-12-03', 'change');
    await p.waitForSelector('.toast.show');
    assert.match(await p.textContent('.toast.show'), /non è ancora arrivato/);
    assert.equal((await day(p, '2026-12-03')).sleep, undefined);
    await closeSheet(p);
    // conferma reale alle 21:40: in orario
    await p.clock.fastForward('40:00');
    await p.click('#view-today [data-action="bed-ask"]');
    await p.click('[data-action="bed-confirm"]');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.sleep['2026-12-03']?.bed === '21:40');
    assert.equal((await day(p, '2026-12-03')).sleep.ok, true);
    await p.close();
  });

  await step('timer: pausa, ripresa, 4:30 non bastano, sessioni sommate al secondo, ricarica, doppio Salva', async () => {
    const p = await at('2026-12-02T21:00:00+01:00');
    await settle(p);
    await p.click('#view-today [data-action="open-timer"]');
    await p.waitForSelector('.sheet.show[data-type="timer"] .reader');
    assert.match(await p.textContent('.reader'), /Il nome della rosa/);
    assert.match(await p.textContent('.reader .rd-stats'), /Totali del percorso\s*5 min/);
    await p.click('.reader [data-action="timer-start"]');
    await p.clock.fastForward('02:00');
    await p.click('.reader [data-action="timer-pause"]');
    const paused = await p.textContent('.reader [data-timer]');
    await p.clock.fastForward('03:00');
    await p.waitForTimeout(200);
    assert.equal(await p.textContent('.reader [data-timer]'), paused);
    assert.match(await p.textContent('[data-timer-label]'), /In pausa/);
    assert.equal(await p.locator('.ach-toast, .overlay').count(), 0); // niente XP o medaglie durante la sessione
    await p.click('.reader [data-action="timer-resume"]');
    await p.clock.fastForward('02:30');
    await shot('03-timer', p);
    await p.click('.reader [data-action="timer-finish"]');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.read['2026-12-02']?.sec === 270);
    assert.equal(await p.evaluate(() => localStorage.getItem('mezzanotte:timer')), null);
    // 4 min 30 s: sotto l'obiettivo, nessun XP per la lettura di oggi
    assert.equal(await p.getAttribute('#view-today [data-card="read"]', 'data-status'), 'pending');
    // seconda sessione, con ricarica dell'app nel mezzo: il tempo non si perde
    await p.click('#view-today [data-action="open-timer"]');
    await p.click('.reader [data-action="timer-start"]');
    await p.clock.fastForward('00:20');
    await p.reload();
    await p.waitForSelector('#view-today .mission');
    assert.match(await p.textContent('#view-today [data-card="read"]'), /00:2\d/);
    await p.click('#view-today [data-card="read"] [data-action="open-timer"]');
    await p.clock.fastForward('00:10');
    await p.waitForFunction(() => /Obiettivo raggiunto/.test(document.querySelector('[data-timer-label]')?.textContent || ''));
    await p.click('.reader [data-action="timer-finish"]');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.read['2026-12-02']?.sec >= 300);
    const afterTwo = (await day(p, '2026-12-02')).read.sec;
    assert.ok(afterTwo >= 300 && afterTwo <= 304, String(afterTwo)); // l'orologio del test scorre anche in tempo reale
    assert.equal(await p.getAttribute('#view-today [data-card="read"]', 'data-status'), 'done');
    // doppio tocco su «Termina e salva»: la sessione si salva una volta sola
    await p.click('#view-today [data-action="open-timer"]');
    await p.click('.reader [data-action="timer-start"]');
    await p.clock.fastForward('00:10');
    await p.evaluate(() => { const b = document.querySelector('[data-action="timer-finish"]'); b.click(); b.click(); });
    await p.waitForTimeout(500);
    const afterSave = (await day(p, '2026-12-02')).read.sec;
    assert.ok(afterSave - afterTwo >= 10 && afterSave - afterTwo <= 13, String(afterSave - afterTwo)); // salvata una volta sola
    // «Ho letto 5 minuti» con la lettura già fatta non somma nulla
    assert.equal(await p.locator('#view-today [data-card="read"] [data-action="quick-read"]').count(), 0);
    await p.close();
  });

  await step('timer a cavallo delle 5:00: l\'utente sceglie il giorno, durata contata una volta', async () => {
    const p = await at('2026-12-03T04:58:00+01:00');
    await settle(p);
    await p.click('#view-today [data-action="open-timer"]');
    await p.click('.reader [data-action="timer-start"]');
    await p.clock.fastForward('03:00'); // 05:01: nuovo giorno logico
    await p.click('.reader [data-action="timer-finish"]');
    await p.waitForSelector('.dialog-wrap.show');
    assert.match(await p.textContent('.dialog-wrap'), /A quale giorno va la lettura\?[\s\S]*3 min/);
    await p.click('.dialog-wrap .actions button.strong'); // oggi
    await p.waitForFunction(() => window.__mezzanotte.state.entries.read['2026-12-03']?.sec >= 180);
    const before = (await day(p, '2026-12-02')).read.sec;
    assert.ok((await day(p, '2026-12-03')).read.sec <= 183);
    assert.equal((await day(p, '2026-12-02')).read.sec, before); // la notte precedente non riceve nulla
    await p.close();
  });

  await step('obiettivi settimanali e fase completata: una sola celebrazione, riepilogo spostato in Progressi', async () => {
    const p = await at('2026-12-05T20:00:00+01:00');
    await settle(p);
    if (await p.locator('[data-action="away-dismiss"]').count()) await p.click('[data-action="away-dismiss"]');
    await p.click('.tab[data-tab="progress"]');
    await p.click('[data-action="progress-tab"][data-id="calendar"]');
    const calm = async () => {
      await settle(p);
      await p.waitForFunction(() => !document.querySelector('.ach-toast'), null, { timeout: 15000 });
    };
    const edit = async (iso, fn) => {
      await calm();
      await p.click(`#view-progress .cal-cell[data-iso="${iso}"]`);
      await p.waitForSelector('.sheet.show [data-editor="sleep"]');
      await fn();
      await closeSheet(p);
    };
    // notti: 30 nov, 3 dic (già), 2 e 4 dicembre → 4 su 4
    await edit('2026-12-02', () => p.click('.sheet [data-action="sleep-set"][data-val="1"]'));
    await calm();
    await p.click('#view-progress .cal-cell[data-iso="2026-12-04"]');
    await p.waitForSelector('.sheet.show');
    await p.click('.sheet [data-action="sleep-set"][data-val="1"]');
    await closeSheet(p);
    // obiettivo del sonno + medaglie + livello nello stesso istante: un'unica celebrazione
    await p.waitForSelector('.overlay.show, .ach-toast.show');
    const cel = await p.textContent('.overlay.show, .ach-toast.show');
    assert.match(cel, /Sonno: 4 su 4/);
    assert.equal(await p.locator('.overlay, .ach-toast').count(), 1);
    if (await p.locator('.overlay.show').count()) await p.click('.overlay.show [data-action="ov-close"]');
    assert.equal((await M(p)).state.meta.seen.goals.includes('1:0:sleep'), true);
    // letture: 30 nov, 2, 3 (già), 1 e 4 dicembre → fase 1 completata
    await edit('2026-12-01', () => p.click('.sheet [data-action="min-add"][data-val="5"]'));
    await calm();
    await p.click('#view-progress .cal-cell[data-iso="2026-12-04"]');
    await p.waitForSelector('.sheet.show');
    await p.click('.sheet [data-action="min-add"][data-val="10"]');
    assert.equal(await p.locator('.overlay').count(), 0); // nessuna interruzione con la scheda aperta
    await closeSheet(p);
    await p.waitForSelector('.overlay.show .ov-phase');
    assert.match(await p.textContent('.overlay.show'), /Fase 1 completata[\s\S]*Inizio/);
    assert.equal(await p.locator('.overlay.show [data-action="ov-close"]').count(), 1);
    await shot('04-fase-completata', p);
    await p.click('.overlay [data-action="ov-close"]');
    await p.waitForTimeout(900);
    assert.equal(await p.locator('.overlay').count(), 0); // nessuna seconda schermata
    const m = await M(p);
    assert.equal(m.state.entries.read['2026-12-04'].sec, 600);
    await p.close();
    // lunedì 7: in Oggi solo un richiamo di una riga; il riepilogo completo è in Progressi
    const q = await at('2026-12-07T09:00:00+01:00');
    await settle(q);
    await q.waitForSelector('#view-today .tip-row');
    assert.match(await q.textContent('#view-today .tip-row'), /Settimana 1 conclusa · obiettivi raggiunti/);
    await q.click('#view-today .tip-row [data-action="open-week"]');
    await q.waitForSelector('.sheet.show .wk-hero');
    assert.match(await q.textContent('.sheet'), /Settimana 1 · Inizio[\s\S]*100%/);
    await shot('05-riepilogo-settimana', q);
    await closeSheet(q);
    await q.click('#view-today [data-action="recap-dismiss"]');
    assert.equal(await q.locator('#view-today [data-action="recap-dismiss"]').count(), 0);
    assert.match(await q.textContent('#view-today .week-mini'), /Settimana 2 · Costanza/);
    await q.click('.tab[data-tab="progress"]');
    assert.match((await q.$$eval('#view-progress .week-res', (e) => e.map((x) => x.textContent))).join(' '), /Settimana 1[\s\S]*4\/4 notti · 4\/4 letture/);
    await q.close();
  });

  for (const sat of ['2026-12-05', '2026-12-19', '2026-12-26']) {
    await step(`sabato ${sat.slice(8)} dicembre: sera libera e facoltativa, anche registrata domenica prima delle 5:00`, async () => {
      const p = await at(`${sat}T23:30:00+01:00`);
      await settle(p);
      assert.equal(await p.getAttribute('#view-today [data-card="sleep"]', 'data-status'), 'free');
      assert.match(await p.textContent('#view-today [data-card="sleep"]'), /Serata libera[\s\S]*Libera/);
      assert.equal(await p.locator('#view-today .routine-card, #view-today [data-routine]').count(), 0);
      // l'opportunità c'è, ma mai come azione dominante
      assert.equal(await p.locator('#view-today .act-sleep[data-action="bed-ask"]').count(), 0);
      assert.equal(await p.locator('#view-today .act-tonal-sleep[data-action="bed-ask"]').count(), 1);
      if (await p.locator('#view-today .insight').count()) assert.doesNotMatch(await p.textContent('#view-today .insight'), /notte in orario|routine/i);
      await p.close();
      const sunday = new Date(`${sat}T12:00:00`);
      sunday.setDate(sunday.getDate() + 1);
      const q = await at(`${sunday.toISOString().slice(0, 10)}T01:30:00+01:00`);
      await settle(q);
      assert.equal(await q.getAttribute('#view-today [data-card="sleep"]', 'data-status'), 'free');
      // nulla registrato il sabato: nessun fallimento
      assert.equal(await q.evaluate((d) => window.__mezzanotte.state.entries.sleep[d], sat), undefined);
      await q.close();
    });
  }

  await step('sabato 12 dicembre completato: +20 XP, gratificazione discreta, serie e calendario aggiornati', async () => {
    const p = await at('2026-12-12T23:30:00+01:00');
    await settle(p);
    const xp0 = (await M(p)).xp.total;
    const streak0 = await p.evaluate(() => window.__mezzanotte.computed.streaks.sleep.current);
    await shot('06-sabato', p);
    await p.click('#view-today [data-action="bed-ask"]');
    assert.match(await p.textContent('.sheet'), /Sabato libero: in orario vale comunque \+20 XP/);
    await p.click('[data-action="bed-confirm"]');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.sleep['2026-12-12']?.bed === '23:30');
    assert.match(await p.textContent('.toast.show'), /Hai rispettato il tuo obiettivo anche nel giorno libero/);
    assert.equal(await p.locator('.overlay').count(), 0); // gratificazione discreta, nessuna schermata
    assert.equal(await p.getAttribute('#view-today [data-card="sleep"]', 'data-status'), 'done');
    assert.match(await p.textContent('#view-today [data-card="sleep"]'), /Bonus/);
    const m = await M(p);
    assert.ok(m.xp.total >= xp0 + 20);
    assert.equal(await p.evaluate(() => window.__mezzanotte.computed.streaks.sleep.current), streak0 + 1);
    // obiettivo settimanale: il sabato è un extra, non una notte richiesta
    const hp = await p.evaluate(() => window.__mezzanotte.computed.current.habits.sleep);
    assert.equal(hp.bonus, 1);
    assert.equal(hp.eligible, 6);
    assert.match(await p.textContent('#view-today .week-mini'), /\+1/);
    await shot('06b-sabato-completato', p);
    await p.click('.tab[data-tab="progress"]');
    await p.click('[data-action="progress-tab"][data-id="calendar"]');
    assert.match(await p.getAttribute('#view-progress .cal-cell[data-iso="2026-12-12"]', 'aria-label'), /sonno: in orario anche di sabato \(bonus\)/);
    await p.close();
  });

  await step('eccezione programmata: in anticipo, una a settimana, simbolo dedicato, nessuna perdita di XP', async () => {
    const p = await at('2026-12-14T10:00:00+01:00');
    await settle(p);
    const xp0 = (await M(p)).xp.total;
    await p.click('#view-today [data-action="open-sleep"]');
    await p.waitForSelector('.sheet.show[data-type="sleep"]');
    assert.match(await p.textContent('.sheet'), /Eccezione programmata[\s\S]*una a settimana/);
    await p.click('.sheet .list-item[data-action="open-exception"]');
    await p.waitForSelector('.sheet.show[data-type="exception"]');
    assert.equal(await p.locator('.exc-day[data-iso="2026-12-19"]').count(), 0); // il sabato non serve
    await p.click('.exc-day[data-iso="2026-12-16"]');
    await p.click('[data-action="exc-reason"][data-v="Cena"]');
    assert.match(await p.textContent('.exc-impact'), /resta 5 notti su 5 disponibili/);
    await shot('15-eccezione', p);
    await p.click('[data-action="exc-save"]');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.sleep['2026-12-16']?.exc === true);
    assert.deepEqual((await day(p, '2026-12-16')).sleep, { exc: true, note: 'Cena' });
    assert.equal((await M(p)).xp.total, xp0); // nessuna perdita di XP
    assert.equal(await p.locator('#view-today .week-mini .wmd.exc').count(), 1); // simbolo dedicato, oro
    // seconda eccezione nella stessa settimana: non disponibile
    await p.click('#view-today [data-action="open-sleep"]');
    await p.click('.sheet .list-item[data-action="open-exception"]');
    await p.waitForSelector('.sheet.show[data-type="exception"]');
    assert.equal(await p.locator('.exc-day[data-iso="2026-12-17"]:disabled').count(), 1);
    assert.equal(await p.locator('.exc-day[data-iso="2026-12-22"]:not(:disabled)').count(), 1); // la settimana dopo sì
    await closeSheet(p);
    await p.close();
    // la sera dell'eccezione: niente routine, niente pressione; si può comunque andare a letto in orario
    const q = await at('2026-12-16T23:20:00+01:00');
    await settle(q);
    assert.equal(await q.getAttribute('#view-today [data-card="sleep"]', 'data-status'), 'excused');
    assert.match(await q.textContent('#view-today [data-card="sleep"]'), /Serata speciale · Cena[\s\S]*Eccezione/);
    assert.equal(await q.locator('#view-today .routine-card').count(), 0);
    await shot('16-sera-eccezione', q);
    await q.click('#view-today [data-action="bed-ask"]');
    assert.match(await q.textContent('.sheet'), /l'eccezione programmata si annulla/);
    const xp1 = (await M(q)).xp.total;
    await q.click('[data-action="bed-confirm"]');
    await q.waitForFunction(() => window.__mezzanotte.state.entries.sleep['2026-12-16']?.ok === true);
    assert.equal((await day(q, '2026-12-16')).sleep.exc, undefined);
    assert.match(await q.textContent('.toast.show'), /Eccezione annullata/);
    assert.ok((await M(q)).xp.total >= xp1 + 20);
    await q.close();
    // programmata per la settimana 4 (6/6) e poi annullata: target adattato e ripristinato
    const r = await at('2026-12-21T09:00:00+01:00');
    await settle(r);
    await r.click('#view-today [data-action="open-sleep"]');
    await r.click('.sheet .list-item[data-action="open-exception"]');
    await r.click('.exc-day[data-iso="2026-12-23"]');
    assert.match(await r.textContent('.exc-impact'), /passa da 6 a 5 notti/);
    await r.click('[data-action="exc-save"]');
    await r.waitForFunction(() => window.__mezzanotte.state.entries.sleep['2026-12-23']?.exc === true);
    assert.equal(await r.evaluate(() => window.__mezzanotte.computed.current.habits.sleep.target), 5);
    await r.click('.tab[data-tab="goals"]');
    assert.match(await r.textContent('#view-goals .phase.current'), /Obiettivo adattato da 6 a 5 notti/);
    await r.click('.tab[data-tab="progress"]');
    await r.click('[data-action="progress-tab"][data-id="calendar"]');
    assert.equal(await r.locator('#view-progress .cal-cell[aria-label*="23 dicembre"] .mk.s-excused').count(), 1);
    await r.click('.tab[data-tab="today"]');
    await r.click('#view-today [data-action="open-sleep"]');
    await r.click('.sheet [data-action="exc-cancel"][data-iso="2026-12-23"]');
    await r.waitForFunction(() => !window.__mezzanotte.state.entries.sleep['2026-12-23']);
    assert.match(await r.textContent('.toast.show'), /Eccezione annullata/);
    assert.equal(await r.evaluate(() => window.__mezzanotte.computed.current.habits.sleep.target), 6);
    await closeSheet(r);
    await r.close();
  });

  await step('fase finale di 2 giorni, Giorno 30, poi una celebrazione e il bilancio', async () => {
    const p = await at('2026-12-29T21:00:00+01:00');
    await settle(p);
    assert.match(await p.textContent('#view-today .large-title'), /Giorno 30\s*di 30/);
    await p.click('.tab[data-tab="goals"]');
    assert.match(await p.textContent('#view-goals .phase.current'), /Finale[\s\S]*28–29 dic/);
    await p.close();
    const q = await at('2026-12-30T10:00:00+01:00');
    await q.waitForSelector('.overlay.show [data-action="ov-summary"]');
    assert.match(await q.textContent('.overlay.show'), /Percorso completato/);
    await q.click('.overlay.show [data-action="ov-summary"]');
    await q.waitForSelector('.sheet.show[data-type="summary"]');
    const sum = await q.textContent('.sheet');
    assert.match(sum, /Bilancio del percorso 1/);
    assert.match(sum, /30 nov – 29 dic · 30 giorni/);
    assert.match(sum, /Parte solo se lo scegli tu/);
    await shot('07-bilancio', q);
    await closeSheet(q);
    const m = await M(q);
    assert.equal(m.state.meta.seen.achievements.includes('trenta-giorni'), true);
    assert.equal(m.state.journeys.length, 1); // nessun nuovo percorso senza consenso
    assert.match(await q.textContent('#view-today'), /Percorso completato/);
    await q.close();
  });

  await step('coerenza: XP, livello, settimana e calendario uguali in tutte le sezioni', async () => {
    const p = await at('2026-12-09T19:00:00+01:00');
    await settle(p);
    const c = await p.evaluate(() => {
      const k = window.__mezzanotte.computed;
      return { xp: k.xp.total, wk: k.blocks.find((b) => b.key === '1:1').habits, lv: k.level.n, toNext: k.level.toNext };
    });
    const xpTxt = c.xp.toLocaleString('it-IT').replace('.', '\\.');
    assert.match(await p.textContent('#view-today [data-xp]'), new RegExp(`^${xpTxt}$`));
    assert.match(await p.textContent('#view-today .xp-r'), new RegExp(`${c.toNext} XP al livello ${c.lv + 1}`));
    await p.click('.tab[data-tab="profile"]');
    assert.match(await p.textContent('#view-profile .level-hero'), new RegExp(`${xpTxt}\\s*XP totali · livello ${c.lv}`));
    assert.match(await p.textContent('#view-profile .level-hero'), new RegExp(`ne mancano ${c.toNext} al livello ${c.lv + 1}`));
    assert.equal(await p.locator('#view-profile .ach-cell').count(), 14);
    assert.ok(await p.locator('#view-profile .ach-cell .medal-art.on').count() >= 3);
    assert.match(await p.textContent('#view-profile'), /Giorni di prova[\s\S]*4 giorni \(22–25 nov\)/);
    await shot('08-profilo', p);
    await p.click('#view-profile .ach-cell.on');
    await p.waitForSelector('.sheet.show .ach-detail');
    assert.match(await p.textContent('.sheet'), /Sbloccata (lunedì|martedì|mercoledì|giovedì|venerdì|sabato|domenica) \d+ (novembre|dicembre)/);
    await closeSheet(p);
    await p.click('.tab[data-tab="goals"]');
    assert.match(await p.textContent('#view-goals .phase.current'), new RegExp(`Notti in orario\\s*${c.wk.sleep.done}/${c.wk.sleep.target}[\\s\\S]*Giorni di lettura\\s*${c.wk.read.done}/${c.wk.read.target}`));
    await shot('10-obiettivi', p);
    await p.click('.tab[data-tab="progress"]');
    await p.waitForTimeout(900);
    assert.match(await p.textContent('#view-progress .metrics'), /Notti rispettate[\s\S]*Giorni di lettura[\s\S]*Minuti di lettura[\s\S]*Costanza/);
    await shot('11-progressi', p);
    await p.click('[data-action="progress-tab"][data-id="calendar"]');
    // calendario: i marcatori «fatto» coincidono con gli stati del motore
    const cal = await p.$$eval('#view-progress .cal-cell[data-iso]', (els) => els.map((e) => [e.dataset.iso, e.querySelectorAll('.s-done').length]));
    const eng = await p.evaluate(() => {
      const out = {};
      for (const d of window.__mezzanotte.computed.days) out[d.iso] = Object.values(d.status).filter((x) => x === 'done').length;
      return out;
    });
    for (const [iso, n] of cal) assert.equal(n, eng[iso] ?? 0, iso);
    assert.match(await p.getAttribute('#view-progress .cal-cell[data-iso="2026-12-05"]', 'aria-label'), /sonno: sera libera/);
    await shot('12-calendario', p);
    await p.click('.tab[data-tab="today"]');
    await shot('13-oggi', p);
    const shade = await p.evaluate(() => { const r = document.querySelector('.status-shade').getBoundingClientRect(); return { top: r.top, h: r.height, pos: getComputedStyle(document.querySelector('.status-shade')).position }; });
    assert.equal(shade.pos, 'fixed');
    assert.equal(shade.top, 0);
    assert.ok(shade.h >= 59);
    await p.close();
  });

  await step('accessibilità: aree di tocco ≥ 44 px, missioni sopra la barra, focus nelle finestre, Esc chiude', async () => {
    const p = await at('2026-12-09T23:38:00+01:00');
    await settle(p);
    const small = async () => p.evaluate(() => [...document.querySelectorAll('.view.active button, .view.active summary, .view.active input, .tabbar button, .sheet button, .sheet input')]
      .filter((el) => { const b = el.getBoundingClientRect(); return b.width && !el.classList.contains('switch') && (b.width < 44 || b.height < 44); })
      .map((el) => `${el.className}:${Math.round(el.getBoundingClientRect().width)}x${Math.round(el.getBoundingClientRect().height)}`));
    for (const t of ['today', 'goals', 'progress', 'profile']) {
      await p.click(`.tab[data-tab="${t}"]`);
      assert.deepEqual(await small(), [], t);
    }
    await p.click('.tab[data-tab="today"]');
    const ok = await p.evaluate(() => {
      const tab = document.querySelector('.tabbar').getBoundingClientRect().top;
      return [...document.querySelectorAll('#view-today .mission .m-actions .act:first-child')].map((b) => b.getBoundingClientRect().bottom <= tab);
    });
    assert.deepEqual(ok, [true, true]);
    await p.click('#view-today [data-action="open-sleep"]');
    await p.waitForSelector('.sheet.show');
    assert.deepEqual(await small(), []);
    assert.equal(await p.evaluate(() => document.querySelector('#app').hasAttribute('inert')), true);
    await p.keyboard.press('Escape');
    await p.waitForSelector('.sheet', { state: 'detached' });
    assert.equal(await p.evaluate(() => document.querySelector('#app').hasAttribute('inert')), false);
    assert.equal(await p.evaluate(() => document.activeElement?.dataset.action), 'open-sleep');
    await p.close();
  });

  let backupPath;
  await step('esportazione e importazione (anche di backup 1.x e delle prove)', async () => {
    const p = await at('2026-12-09T19:00:00+01:00');
    await settle(p);
    await p.click('.tab[data-tab="profile"]');
    await p.evaluate(() => { navigator.canShare = () => false; });
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('[data-action="export"]')]);
    assert.match(dl.suggestedFilename(), /^mezzanotte-backup-2026-12-09\.json$/);
    backupPath = path.join(www, 'backup.json');
    await dl.saveAs(backupPath);
    const data = JSON.parse(await readFile(backupPath, 'utf8'));
    assert.equal(data.version, 4);
    assert.equal(data.trial.entries.read['2026-11-24'].sec, 1200);
    assert.equal(data.entries.read['2026-12-04'].sec, 600);
    assert.ok(data.entries.read['2026-12-02'].sec >= 310);
    assert.deepEqual(data.entries.sleep['2026-11-30'], { ok: true, bed: '23:47' });
    // importa un backup 1.x: le prove restano separate
    const old = path.join(www, 'old.json');
    await writeFile(old, v1raw);
    await p.setInputFiles('#import-file', old);
    await p.waitForSelector('.dialog-wrap.show');
    await p.click('.dialog-wrap .actions button.strong');
    await p.waitForFunction(() => window.__mezzanotte.state.trial?.entries.read['2026-11-24']?.sec === 1200 && !window.__mezzanotte.state.entries.read['2026-12-04']);
    // file non valido: errore, dati invariati
    const bad = path.join(www, 'bad.json');
    await writeFile(bad, '{"ciao":1}');
    await p.setInputFiles('#import-file', bad);
    await p.waitForSelector('.dialog-wrap.show');
    assert.match(await p.textContent('.dialog-wrap.show'), /non è un backup/);
    await p.click('.dialog-wrap .actions button');
    // ripristina il backup 4.0
    await p.setInputFiles('#import-file', backupPath);
    await p.waitForSelector('.dialog-wrap.show .actions button.strong');
    await p.click('.dialog-wrap.show .actions button.strong');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.read['2026-12-04']?.sec === 600);
    await p.close();
  });

  await step('funzionamento offline e salvataggio dopo il riavvio', async () => {
    const p = await at('2026-12-09T20:00:00+01:00');
    await settle(p);
    await ctx.setOffline(true);
    await p.reload();
    await p.waitForSelector('#view-today.active .mission');
    await settle(p);
    await p.click('#view-today [data-card="read"] [data-action="quick-read"]');
    await p.waitForFunction(() => window.__mezzanotte.state.entries.read['2026-12-09']?.sec >= 300);
    await p.reload();
    await p.waitForFunction(() => window.__mezzanotte?.state.entries.read['2026-12-09']?.sec === 300);
    await ctx.setOffline(false);
    await p.close();
  });

  await step('livello e medaglie insieme: una sola schermata, nessuna notifica in più', async () => {
    const c2 = await browser.newContext(IPHONE);
    const p5 = await c2.newPage();
    watch(p5);
    await p5.clock.install({ time: new Date('2026-12-09T18:00:00+01:00') });
    const raw = JSON.parse(await readFile(backupPath, 'utf8'));
    raw.meta.seen.level = 1;
    raw.meta.seen.achievements = [];
    await p5.addInitScript((s) => localStorage.setItem('mezzanotte:v2', s), JSON.stringify(raw));
    await p5.goto(BASE);
    await p5.waitForSelector('.overlay.show .ov-emblem');
    const txt = await p5.textContent('.overlay.show');
    assert.match(txt, /Nuovo livello/);
    assert.match(txt, /Medaglia sbloccata/);
    await p5.waitForTimeout(1200);
    await shot('14-livello', p5);
    await p5.click('.overlay [data-action="ov-close"]');
    await p5.waitForTimeout(1500);
    assert.equal(await p5.locator('.overlay, .ach-toast').count(), 0);
    assert.ok(Object.keys((await M(p5)).state.meta.unlocked).length >= 3); // date di sblocco salvate
    // la sera nessuna schermata a tutto schermo: solo una notifica compatta
    const c4 = await browser.newContext(IPHONE);
    const p7 = await c4.newPage();
    watch(p7);
    await p7.clock.install({ time: new Date('2026-12-09T23:10:00+01:00') });
    await p7.addInitScript((s) => localStorage.setItem('mezzanotte:v2', s), JSON.stringify(raw));
    await p7.goto(BASE);
    await p7.waitForSelector('.ach-toast.show');
    assert.match(await p7.textContent('.ach-toast'), /Buonanotte/);
    assert.equal(await p7.locator('.overlay').count(), 0);
    await c4.close();
    await c2.close();
  });

  await step('rientro dopo giorni di assenza: bentornato positivo, recupero facoltativo', async () => {
    const c5 = await browser.newContext(IPHONE);
    const p8 = await c5.newPage();
    watch(p8);
    await p8.clock.install({ time: new Date('2026-12-12T10:00:00+01:00') });
    const raw = JSON.parse(await readFile(backupPath, 'utf8'));
    raw.meta.lastOpen = '2026-12-06';
    await p8.addInitScript((s) => localStorage.setItem('mezzanotte:v2', s), JSON.stringify(raw));
    await p8.goto(BASE);
    await settle(p8);
    const tip = await p8.textContent('#view-today .tip-back');
    assert.match(tip, /Bentornato[\s\S]*riparti con 5 minuti di lettura/);
    const xp = (await M(p8)).xp.total;
    await p8.click('[data-action="away-dismiss"]');
    assert.equal(await p8.locator('#view-today .tip-back').count(), 0);
    assert.equal((await M(p8)).xp.total, xp); // nulla tolto
    await c5.close();
  });

  await step('nuovo utente: onboarding e primo percorso, con movimento ridotto', async () => {
    const c3 = await browser.newContext({ ...IPHONE, reducedMotion: 'reduce' });
    const p6 = await c3.newPage();
    watch(p6);
    await p6.clock.install({ time: new Date('2027-01-11T08:00:00+01:00') });
    await p6.goto(BASE);
    await p6.waitForSelector('#onboarding');
    await p6.click('[data-action="start"]');
    await p6.waitForSelector('#view-today.active .mission');
    assert.equal(await p6.evaluate(() => document.documentElement.classList.contains('reduce-motion')), true);
    assert.equal(await p6.locator('.overlay').count(), 0);
    assert.match(await p6.textContent('#view-today .large-title'), /Giorno 1/);
    await p6.click('#view-today [data-card="read"] [data-action="quick-read"]');
    await p6.waitForFunction(() => window.__mezzanotte.state.entries.read['2027-01-11']?.sec === 300);
    assert.equal((await M(p6)).xp.total, 20);
    await p6.click('.toast.show button');
    await p6.waitForFunction(() => !window.__mezzanotte.state.entries.read['2027-01-11']);
    assert.equal((await M(p6)).xp.total, 0);
    await c3.close();
  });

  await step('aggiornamento 4.0 → 4.1: dati, XP, medaglie e inizio del percorso invariati, copia di sicurezza', async () => {
    const c6 = await browser.newContext(IPHONE);
    const p9 = await c6.newPage();
    watch(p9);
    await p9.clock.install({ time: new Date('2026-12-05T10:00:00+01:00') });
    const raw = JSON.parse(await readFile(backupPath, 'utf8'));
    raw.meta.seen.welcome = '4.0.0';
    const txt = JSON.stringify(raw);
    await p9.addInitScript((d) => { if (!localStorage.getItem('mezzanotte:v2')) localStorage.setItem('mezzanotte:v2', d); }, txt);
    await p9.goto(BASE);
    await p9.waitForSelector('.overlay.show .welcome');
    assert.match(await p9.textContent('.overlay.show'), /Mezzanotte 4\.1[\s\S]*Sabato facoltativo, ma premiato[\s\S]*Eccezione programmata/);
    const s = (await M(p9)).state;
    assert.deepEqual(s.entries, raw.entries);
    assert.deepEqual(s.journeys.map((j) => j.start), ['2026-11-30']);
    assert.deepEqual(s.meta.seen.achievements, raw.meta.seen.achievements);
    assert.equal(await p9.evaluate(() => localStorage.getItem('mezzanotte:backup-pre-4.1')), txt);
    await c6.close();
  });

  await step('nessun errore JavaScript', async () => {
    assert.deepEqual(errors, []);
  });

  await ctx.close();
  console.log(`\n${passed} verifiche end-to-end superate`);
} finally {
  await browser.close();
  server.kill();
}
