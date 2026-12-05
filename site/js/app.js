// MEZZANOTTE 4 — applicazione: persistenza sicura, azioni, rendering, celebrazioni.
import * as D from './core.js';
import * as S from './store.js';
import * as E from './engine.js';
import * as M from './messages.js';
import * as N from './evening.js';
import * as V from './views.js';
import * as FX from './fx.js';
import { I } from './icons.js';
import { medalDefs } from './medals.js';

const VERSION = '4.1.0';
const TIMER_KEY = 'mezzanotte:timer';
const KEY_BEFORE_RESET = 'mezzanotte:backup-prima-del-reset';
const DAY_DONE_MSG = 'Hai mantenuto la parola data a te stesso';
const SAT_BONUS_MSG = 'Hai rispettato il tuo obiettivo anche nel giorno libero';

const $ = (sel, root = document) => root.querySelector(sel);
const isStandalone = () => window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const systemReduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Persistenza: localStorage + copia in IndexedDB ----------
const idb = {
  open() {
    return new Promise((res, rej) => {
      if (!('indexedDB' in window)) return rej(new Error('no idb'));
      const r = indexedDB.open('mezzanotte', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  },
  async set(key, val) {
    try {
      const db = await this.open();
      await new Promise((res, rej) => {
        const tx = db.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(val, key);
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      });
      db.close();
    } catch { /* copia di sicurezza non disponibile */ }
  },
  async get(key) {
    try {
      const db = await this.open();
      const val = await new Promise((res, rej) => {
        const tx = db.transaction('kv', 'readonly');
        const g = tx.objectStore('kv').get(key);
        g.onsuccess = () => res(g.result);
        g.onerror = () => rej(g.error);
      });
      db.close();
      return val;
    } catch {
      return undefined;
    }
  },
};

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };

async function keepCopy(key, raw) {
  if (!raw || lsGet(key)) return;
  lsSet(key, raw);
  await idb.set(key, raw);
}

// Ordine di caricamento: formato 2+ → copia in IndexedDB → formato 1 (migrazione). Nulla viene cancellato.
async function loadState() {
  const tryParse = (raw) => { try { return S.migrate(JSON.parse(raw)); } catch { return null; } };
  let s = null;
  let source = 'new';
  const v2 = lsGet(S.KEY_V2) || (await idb.get(S.KEY_V2));
  if (v2) {
    s = tryParse(v2);
    if (s) {
      source = 'v2';
      // copie intatte prima di ogni migrazione di schema (punti di ripristino locali)
      try {
        const ver = JSON.parse(v2).version;
        if (ver < 3) await keepCopy(S.KEY_PRE_31, v2);
        if (ver < 4) await keepCopy(S.KEY_PRE_40, v2);
      } catch { /* ignora */ }
    }
  }
  const v1 = lsGet(S.KEY_V1) || (await idb.get(S.KEY_V1));
  if (!s && v1) {
    s = tryParse(v1);
    if (s) {
      source = 'v1';
      await keepCopy(S.KEY_PRE_MIGRATION, v1); // punto di ripristino dei dati originali
    }
  }
  if (s && source === 'v2' && v1) {
    try {
      const r = S.mergeNewerV1(s, JSON.parse(v1));
      if (r.merged) s = r.state;
    } catch { /* copia 1.x non leggibile: ignorata */ }
  }
  return { s: s || S.createState(), source };
}

let saveFailed = false;
function save() {
  state = S.setMeta(state, { v1MirrorAt: state.updatedAt });
  const json = JSON.stringify(state);
  const v1 = JSON.stringify(S.toV1(state));
  const ok = lsSet(S.KEY_V2, json) && lsSet(S.KEY_V1, v1);
  if (!ok && !saveFailed) toast('Spazio di archiviazione pieno: esporta un backup', I.info);
  saveFailed = !ok;
  idb.set(S.KEY_V2, json);
  idb.set(S.KEY_V1, v1);
}

// ---------- Timer di lettura (sopravvive a chiusura, blocco schermo e ricarica) ----------
function getTimer() {
  try {
    const t = JSON.parse(lsGet(TIMER_KEY) || 'null');
    if (!t || !D.isValidISO(t.iso)) return null;
    if ('startedAt' in t && !('acc' in t)) return { habit: 'read', iso: t.iso, acc: 0, since: t.startedAt }; // formato 1.x
    return { habit: 'read', iso: t.iso, acc: Number(t.acc) || 0, since: t.since ? Number(t.since) : null };
  } catch {
    return null;
  }
}
function setTimer(t) {
  try {
    if (t) localStorage.setItem(TIMER_KEY, JSON.stringify(t));
    else localStorage.removeItem(TIMER_KEY);
  } catch { /* ignora */ }
}

// ---------- Stato ----------
let state = S.createState();
let today = D.logicalToday();
let c = null;
const ui = {
  tab: 'today',
  progressTab: 'overview',
  calMonth: { y: new Date().getFullYear(), m: new Date().getMonth() },
  sheet: null,
  historyLimit: 45,
  away: null,
  draft: null,
  lastXp: null,
  pop: null,
  dayDone: false,
  satBonus: false,
  excDraft: null,
  glow: false,
  routineOpen: false,
  routineKey: null,
  saving: false,
  timerGoalNotified: false,
};

function compute() {
  c = E.compute(state, today);
  return c;
}

function ctx() {
  const now = new Date();
  return {
    state, c, today, now, ui, timer: getTimer(),
    proposals: c ? E.proposals(state, c) : [],
    message: c && state.journeys.length ? M.topMessage(state, c, now) : null,
    standalone: isStandalone(), ios: isIOS(),
    swReady: 'serviceWorker' in navigator && !!navigator.serviceWorker.controller,
    version: VERSION,
    hapticNote: FX.hapticSupported() ? (isIOS() ? 'Su iPhone richiede iOS 18 o successivo' : 'Vibrazione breve dove supportata') : 'Non supportato da questo dispositivo',
    systemReduce: systemReduce(),
  };
}

// ---------- Modifiche con feedback ----------
function commit(next, fb = null) {
  const prev = c;
  const prevState = state;
  state = next;
  save();
  compute();
  if (fb) feedback(prevState, prev, fb);
  render();
  celebrate();
}

// A) abitudine completata: microanimazione breve e +XP. B) giornata completa: le schede si illuminano.
function feedback(prevState, prev, { el, habit, iso }) {
  if (!habit || !iso) return;
  const h = S.habitById(state, habit);
  const before = E.status(prevState, h, iso, today);
  const after = E.status(state, h, iso, today);
  if (before !== 'done' && after === 'done') {
    const dayBefore = E.dayInfo(prevState, iso, today).complete;
    const dayAfter = E.dayInfo(state, iso, today).complete;
    const gained = c.xp.total - prev.xp.total;
    ui.pop = habit;
    if (E.isFreeDay(h, iso)) ui.satBonus = true;
    if (dayAfter && !dayBefore) {
      ui.dayDone = true;
      ui.glow = iso === today;
      FX.haptic('success');
      FX.sound('full');
    } else {
      FX.haptic('light');
      FX.sound('done');
    }
    if (gained > 0 && el && el.isConnected) FX.floatText(el, `+${gained} XP`, `t-${h.color}`);
  } else if (before !== after) {
    FX.haptic('light');
  }
}

// ---------- Celebrazioni ----------
// Gli eventi simultanei diventano UNA sola schermata (livello, fase, bilancio) o UNA sola notifica.
// Mai durante una sessione di lettura; la sera nessuna schermata a tutto schermo.
const overlayQueue = [];
let overlayOpen = false;
const toastQueue = [];
let achToastOpen = false;

function markAllSeen() {
  compute();
  state = S.setMeta(state, {
    seen: {
      achievements: c.achievements.filter((a) => a.unlocked).map((a) => a.id),
      level: Math.max(state.meta.seen.level, c.level.n),
      phases: c.blocks.filter((b) => b.phase && b.achieved && b.timing !== 'future').map((b) => b.key),
      goals: [...goalKeys(), ...E.readingMilestone(c.read.totalMinutes).reached.map((m) => `lettura:${m}`)],
    },
  });
}

function goalKeys() {
  const out = [];
  for (const b of c.blocks) {
    if (b.timing === 'future') continue;
    for (const [hid, hp] of Object.entries(b.habits)) if (hp.ok) out.push(`${b.key}:${hid}`);
  }
  return out;
}

const isNight = (now = new Date()) => now.getHours() >= 22 || now.getHours() < D.DAY_CUTOFF_HOUR;

function celebrate() {
  if (!state.journeys.length || !state.meta.seen.welcome) return;
  if (ui.sheet?.type === 'timer') return; // durante la lettura nessuna celebrazione: arriva alla chiusura del timer
  const seen = state.meta.seen;
  const phases = c.blocks.filter((b) => b.phase && b.achieved && b.timing !== 'future' && !seen.phases.includes(b.key));
  const achs = c.achievements.filter((a) => a.unlocked && !seen.achievements.includes(a.id));
  const levelUp = c.level.n > seen.level ? c.level.n : null;
  const j = c.journey;
  const summary = j && c.journeyState === 'completed' && !seen.summaries.includes(String(j.id));
  const goals = goalKeys().filter((k) => !seen.goals.includes(k));
  const phaseKeys = new Set(phases.map((b) => b.key));
  const milestones = E.readingMilestone(c.read.totalMinutes).reached.filter((m) => !seen.goals.includes(`lettura:${m}`));
  if (!phases.length && !achs.length && !levelUp && !summary && !goals.length && !milestones.length) return;
  const unlocked = { ...(state.meta.unlocked || {}) };
  for (const a of achs) if (!unlocked[a.id]) unlocked[a.id] = today;
  state = S.setMeta(state, {
    unlocked,
    seen: {
      phases: [...seen.phases, ...phases.map((b) => b.key)],
      achievements: [...seen.achievements, ...achs.map((a) => a.id)],
      level: Math.max(seen.level, c.level.n),
      summaries: summary ? [...seen.summaries, String(j.id)] : seen.summaries,
      goals: [...seen.goals, ...goals, ...milestones.map((m) => `lettura:${m}`)],
    },
  });
  save();
  const majors = [];
  if (summary) majors.push({ type: 'summary', journey: j.id });
  for (const b of phases) majors.push({ type: 'phase', block: b });
  if (levelUp) majors.push({ type: 'level', level: levelUp });
  const minors = [];
  for (const a of achs) minors.push({ type: 'achievement', a });
  for (const k of goals) {
    const bkey = k.slice(0, k.lastIndexOf(':'));
    const hid = k.slice(k.lastIndexOf(':') + 1);
    if (phaseKeys.has(bkey)) continue; // la fase completa ha già la sua schermata
    const b = c.blocks.find((x) => x.key === bkey);
    const h = S.habitById(state, hid);
    if (b && h) minors.push({ type: 'goal', h, hp: b.habits[hid], key: bkey });
  }
  if (milestones.length) minors.push({ type: 'milestone', m: milestones[milestones.length - 1] });
  if (majors.length && !isNight()) {
    const main = majors.find((x) => x.type === 'summary') || majors.find((x) => x.type === 'phase') || majors[0];
    overlayQueue.push({ celebration: { main, extras: [...majors.filter((x) => x !== main), ...minors] } });
  } else {
    const items = [...majors, ...minors];
    const one = items.length === 1 ? items[0] : null;
    toastQueue.push({
      html: V.rewardToast(items, majors.length > 0),
      action: one?.type === 'achievement' ? 'open-achievement' : one?.type === 'goal' ? 'open-week' : 'goto',
      id: one?.a?.id, key: one?.key, tab: one ? null : 'profile',
      cls: one && one.type !== 'achievement' ? 'goal-toast' : '',
    });
  }
  nextOverlay();
  nextAchToast();
}

function setBackgroundInert(on) {
  for (const el of [$('#app'), ...document.querySelectorAll('.status-shade')]) {
    if (!el) continue;
    if (on) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }
}

let overlayReturn = null;
function nextOverlay() {
  // le celebrazioni a schermo intero non interrompono una scheda aperta: compaiono alla chiusura
  if (overlayOpen || !overlayQueue.length || ui.sheet) return;
  const item = overlayQueue.shift();
  overlayOpen = true;
  overlayReturn = document.activeElement;
  const wrap = document.createElement('div');
  wrap.className = `overlay ${item.cls || (item.celebration ? `ov-${item.celebration.main.type}-wrap` : '')}`;
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-labelledby', 'ov-title');
  wrap.innerHTML = item.celebration ? V.overlayCelebration(ctx(), item.celebration) : item.html;
  document.body.appendChild(wrap);
  setBackgroundInert(true);
  requestAnimationFrame(() => {
    wrap.classList.add('show');
    wrap.querySelector('.btn')?.focus({ preventScroll: true });
  });
  if (item.celebration) {
    FX.haptic('success');
    FX.sound(item.celebration.main.type === 'level' ? 'level' : 'full');
  }
  const close = (then) => {
    wrap.classList.remove('show');
    setTimeout(() => wrap.remove(), 260);
    overlayOpen = false;
    setBackgroundInert(!!ui.sheet);
    if (overlayReturn?.isConnected) overlayReturn.focus({ preventScroll: true });
    if (then) then();
    setTimeout(() => { nextOverlay(); nextAchToast(); }, 160);
  };
  wrap._close = close;
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="ov-summary"]')) close(() => openSheet({ type: 'summary', journey: item.celebration.main.journey }));
    else if (e.target === wrap || e.target.closest('[data-action="ov-close"]')) close();
  });
}

function nextAchToast() {
  if (achToastOpen || overlayOpen || !toastQueue.length || ui.sheet?.type === 'timer') return;
  const t = toastQueue.shift();
  achToastOpen = true;
  const el = document.createElement('button');
  el.className = `ach-toast ${t.cls || ''}`;
  el.setAttribute('role', 'status');
  if (t.action) el.dataset.action = t.action;
  if (t.id) el.dataset.id = t.id;
  if (t.key) el.dataset.key = t.key;
  if (t.tab) {
    el.dataset.tab = t.tab;
    el.dataset.anchor = 'achievements';
  }
  el.innerHTML = t.html;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  FX.haptic('success');
  FX.sound('level');
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => { el.remove(); achToastOpen = false; nextAchToast(); }, 400);
  }, 3600);
}

// ---------- Rendering ----------
const TABS = [
  { id: 'today', label: 'Oggi', icon: I.today, view: V.viewToday },
  { id: 'goals', label: 'Obiettivi', icon: I.target, view: V.viewGoals },
  { id: 'progress', label: 'Progressi', icon: I.chart, view: V.viewProgress },
  { id: 'profile', label: 'Profilo', icon: I.person, view: V.viewProfile },
];

function shell() {
  $('#app').innerHTML = `${TABS.map((t) => `<section class="view" id="view-${t.id}" aria-label="${t.label}"><div class="view-inner"></div></section>`).join('')}
    <nav class="tabbar" aria-label="Sezioni">${TABS.map((t) => `<button class="tab" data-action="goto" data-tab="${t.id}">${t.icon}<span>${t.label}</span></button>`).join('')}</nav>`;
}

function render() {
  if (!state.journeys.length) {
    $('#app').classList.add('hidden');
    if (!$('#onboarding')) document.body.insertAdjacentHTML('beforeend', V.onboarding(ctx()));
    return;
  }
  $('#app').classList.remove('hidden');
  if (!c) compute();
  const x = ctx();
  for (const t of TABS) {
    const view = $(`#view-${t.id}`);
    const on = t.id === ui.tab;
    view.classList.toggle('active', on);
    view.setAttribute('aria-hidden', String(!on));
    if (on) $('.view-inner', view).innerHTML = t.view(x);
  }
  document.querySelectorAll('.tab').forEach((b) => {
    const on = b.dataset.tab === ui.tab;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (ui.sheet) renderSheet();
  runAnimations();
  afterRender();
  tick();
}

function afterRender() {
  const xpEl = document.querySelector('#view-today.active [data-xp]');
  if (xpEl && ui.lastXp !== null && ui.lastXp !== c.xp.total) {
    FX.countUp(xpEl, ui.lastXp, c.xp.total, V.nf);
    if (c.xp.total > ui.lastXp && !FX.reducedMotion()) {
      const head = document.querySelector('#view-today .today-head');
      head?.classList.remove('bump');
      void head?.offsetWidth;
      head?.classList.add('bump');
    }
  }
  ui.lastXp = c.xp.total;
  if (ui.pop) {
    document.querySelectorAll(`#view-today .mission[data-card="${ui.pop}"]`).forEach((m) => m.classList.add('pop'));
    ui.pop = null;
  }
  if (ui.glow) {
    ui.glow = false;
    const ms = document.querySelectorAll('#view-today .mission');
    ms.forEach((m) => m.classList.add('glow'));
    setTimeout(() => ms.forEach((m) => m.classList.remove('glow')), 1600);
  }
}

function runAnimations(root = document) {
  const els = root.querySelectorAll('[data-anim]');
  if (!els.length) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    els.forEach((el) => {
      const to = Number(el.dataset.to);
      if (el.dataset.kind === 'width') el.style.width = `${to}%`;
      else el.style.strokeDashoffset = to;
      V.animMemory.set(el.dataset.anim, to);
    });
  }));
}

function switchTab(id, anchor) {
  if (id === ui.tab && !anchor) {
    $(`#view-${id}`).scrollTo({ top: 0, behavior: FX.reducedMotion() ? 'auto' : 'smooth' });
    return;
  }
  ui.tab = id;
  const view = $(`#view-${id}`);
  view.scrollTop = 0;
  document.querySelectorAll('.view.enter').forEach((v) => v.classList.remove('enter'));
  view.classList.add('enter');
  setTimeout(() => view.classList.remove('enter'), 400);
  render();
  if (anchor) requestAnimationFrame(() => document.getElementById(anchor)?.scrollIntoView({ block: 'start', behavior: FX.reducedMotion() ? 'auto' : 'smooth' }));
  FX.haptic('light');
}

// ---------- Bottom sheet (focus gestito: entra nella scheda e torna al pulsante d'origine) ----------
let sheetOpener = null;
const OPENER_KEYS = ['action', 'iso', 'habit', 'id', 'key', 'focus', 'tab'];
function describe(el) {
  if (!el || !el.dataset || !el.dataset.action) return null;
  return OPENER_KEYS.filter((k) => el.dataset[k]).map((k) => `[data-${k}="${CSS.escape(el.dataset[k])}"]`).join('');
}

function openSheet(sheet) {
  const fresh = !ui.sheet;
  if (fresh) sheetOpener = describe(document.activeElement?.closest?.('[data-action]'));
  ui.sheet = sheet;
  if (!$('.sheet')) {
    document.body.insertAdjacentHTML('beforeend', '<div class="sheet-backdrop" data-action="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1"><div class="sheet-inner"></div></div>');
    attachSheetDrag($('.sheet'));
  }
  setBackgroundInert(true);
  renderSheet();
  $('.sheet').scrollTop = 0;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    $('.sheet-backdrop')?.classList.add('show');
    $('.sheet')?.classList.add('show');
    const title = $('#sheet-title');
    if (title) {
      title.setAttribute('tabindex', '-1');
      title.focus({ preventScroll: true });
    } else $('.sheet')?.focus({ preventScroll: true });
  }));
}

function renderSheet() {
  const s = ui.sheet;
  const inner = $('.sheet-inner');
  if (!s || !inner) return;
  const x = ctx();
  let html = '';
  if (s.type === 'day') html = V.sheetDay(x, s.iso, s.focus);
  else if (s.type === 'bed') html = V.sheetBed(x);
  else if (s.type === 'sleep') html = V.sheetSleep(x);
  else if (s.type === 'exception') html = V.sheetException(x);
  else if (s.type === 'timer') html = V.sheetTimer(x);
  else if (s.type === 'achievement') html = V.sheetAchievement(x, s.id);
  else if (s.type === 'habit') html = V.sheetHabit(x, s.id);
  else if (s.type === 'new-habit') html = V.sheetNewHabit(x);
  else if (s.type === 'reminders') html = V.sheetReminders(x);
  else if (s.type === 'catchup') html = V.sheetCatchup(x);
  else if (s.type === 'install') html = V.sheetInstall(x);
  else if (s.type === 'whats-new') html = V.sheetWhatsNew(x);
  else if (s.type === 'week') html = V.sheetWeek(x, s.key);
  else if (s.type === 'summary') {
    const j = state.journeys.find((y) => y.id === s.journey) || c.journey;
    html = V.sheetSummary(x, E.journeySummary(state, j, today));
  }
  // conserva il focus durante il rendering (campo di testo o pulsante equivalente)
  const active = document.activeElement;
  const inside = active && inner.contains(active);
  const keepId = inside && active.id ? active.id : null;
  const keepSel = inside && !keepId ? describe(active.closest('[data-action]')) : null;
  inner.innerHTML = html;
  $('.sheet').dataset.type = s.type;
  if (keepId) document.getElementById(keepId)?.focus({ preventScroll: true });
  else if (keepSel) (inner.querySelector(keepSel) || $('#sheet-title'))?.focus({ preventScroll: true });
  else if (inside) $('#sheet-title')?.focus({ preventScroll: true });
  runAnimations(inner);
  tick();
}

function closeSheet() {
  const sheet = $('.sheet');
  const bd = $('.sheet-backdrop');
  const wasType = ui.sheet?.type;
  ui.sheet = null;
  if (!sheet) return;
  if (document.activeElement && sheet.contains(document.activeElement)) document.activeElement.blur();
  sheet.style.transform = '';
  sheet.classList.remove('show');
  bd?.classList.remove('show');
  setTimeout(() => { if (!ui.sheet) { sheet.remove(); bd?.remove(); } }, 380);
  if (wasType === 'catchup') ui.away = null;
  setBackgroundInert(false);
  render();
  const back = sheetOpener ? document.querySelector(`#app ${sheetOpener}`) : null;
  sheetOpener = null;
  back?.focus({ preventScroll: true });
  if (wasType === 'timer') celebrate();
  setTimeout(() => { nextOverlay(); nextAchToast(); }, 400);
}

function attachSheetDrag(sheet) {
  let y0 = null;
  let dy = 0;
  sheet.addEventListener('touchstart', (e) => {
    if (sheet.scrollTop > 0 || e.target.closest('input, textarea') || sheet.dataset.type === 'timer') return;
    y0 = e.touches[0].clientY;
    dy = 0;
    sheet.style.transition = 'none';
  }, { passive: true });
  sheet.addEventListener('touchmove', (e) => {
    if (y0 === null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 0) sheet.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  sheet.addEventListener('touchend', () => {
    if (y0 === null) return;
    sheet.style.transition = '';
    if (dy > 110) closeSheet();
    else sheet.style.transform = '';
    y0 = null;
  });
}

// Tab resta dentro la finestra in primo piano; Esc la chiude.
function onKey(e) {
  const layer = $('.dialog-wrap') || $('.overlay.show') || (ui.sheet ? $('.sheet') : null);
  if (!layer) return;
  if (e.key === 'Escape') {
    if (layer.classList.contains('overlay')) layer._close?.();
    else if (layer.classList.contains('sheet')) closeSheet();
    return;
  }
  if (e.key !== 'Tab') return;
  const f = [...layer.querySelectorAll('button:not([disabled]), input, textarea, select, summary, [tabindex="0"]')].filter((x) => x.offsetParent !== null);
  if (!f.length) return;
  const first = f[0];
  const last = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === first || !layer.contains(document.activeElement))) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (document.activeElement === last || !layer.contains(document.activeElement))) {
    e.preventDefault();
    first.focus();
  }
}

// ---------- Dialog e toast ----------
function dialog({ title, text = '', actions, textarea = false }) {
  return new Promise((resolve) => {
    const back = document.activeElement;
    const wrap = document.createElement('div');
    wrap.className = 'dialog-wrap';
    wrap.innerHTML = `<div class="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t"><div class="body"><h3 id="dlg-t">${V.esc(title)}</h3>${text ? `<p>${text}</p>` : ''}
      ${textarea ? '<textarea placeholder="Incolla qui il backup…" spellcheck="false" aria-label="Backup"></textarea>' : ''}</div>
      <div class="actions ${actions.length > 2 ? 'stack' : ''}">${actions.map((a, i) => `<button data-i="${i}" class="${a.style || ''}">${V.esc(a.label)}</button>`).join('')}</div></div>`;
    document.body.appendChild(wrap);
    requestAnimationFrame(() => {
      wrap.classList.add('show');
      (wrap.querySelector('textarea') || wrap.querySelector('button.strong') || wrap.querySelector('button'))?.focus();
    });
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      e.stopPropagation();
      const a = actions[Number(b.dataset.i)];
      const val = textarea ? { value: a.value, text: $('textarea', wrap).value } : a.value;
      wrap.classList.remove('show');
      setTimeout(() => wrap.remove(), 220);
      if (back?.isConnected) back.focus({ preventScroll: true });
      resolve(val);
    });
  });
}

let toastTimer;
function toast(msg, icon = I.check, action) {
  let el = $('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.innerHTML = `<span class="ti">${icon}</span><span class="tm">${V.esc(msg)}</span>${action ? `<button>${V.esc(action.label)}</button>` : ''}`;
  if (action) $('button', el).onclick = () => { el.classList.remove('show'); action.run(); };
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), action ? 5000 : 2400);
}

// ---------- Registrazioni ----------
// Ogni registrazione è annullabile; la giornata completa mostra il suo messaggio (nessuna schermata).
function record(habitId, iso, patch, el, { undo = false, label } = {}) {
  const prevEntry = state.entries[habitId]?.[iso] ? { ...state.entries[habitId][iso] } : null;
  ui.dayDone = false;
  ui.satBonus = false;
  commit(S.setEntry(state, habitId, iso, patch), { el, habit: habitId, iso });
  const msg = ui.satBonus ? SAT_BONUS_MSG : ui.dayDone ? DAY_DONE_MSG : label;
  const ic = ui.satBonus || ui.dayDone ? I.star : I.check;
  ui.dayDone = false;
  ui.satBonus = false;
  if (undo) toast(msg || 'Registrato', ic, { label: 'Annulla', run: () => commit(S.restoreEntry(state, habitId, iso, prevEntry)) });
  else if (msg !== label) toast(msg, ic);
}

function checkHabit(habitId, iso, el) {
  const h = S.habitById(state, habitId);
  if (!h) return;
  const st = E.status(state, h, iso, today);
  if (st === 'done') {
    openSheet({ type: 'day', iso, focus: habitId });
    return;
  }
  if (h.type === 'bedtime') {
    // il sonno non si completa mai con un semplice tocco: serve la conferma esplicita
    openSheet({ type: 'bed', iso });
  } else if (h.type === 'duration') {
    const cur = S.entrySeconds(state.entries[habitId]?.[iso]);
    const goal = E.goalMinOn(h, iso) * 60;
    record(habitId, iso, { sec: Math.max(cur, goal) }, el, { undo: true, label: `${h.name}: ${N.secLabel(Math.max(cur, goal))}` });
  } else {
    record(habitId, iso, { done: true }, el, { undo: true, label: `${h.name}: fatto` });
  }
}

// ---------- Backup ----------
async function exportBackup() {
  const text = S.exportPayload(state);
  const name = `mezzanotte-backup-${D.toISO(new Date())}.json`;
  const file = new File([text], name, { type: 'application/json' });
  const done = () => {
    state = S.setMeta(state, { lastExport: new Date().toISOString() });
    save();
    render();
  };
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Backup MEZZANOTTE' });
      done();
      toast('Backup esportato');
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  done();
  toast('Backup scaricato');
}

async function applyImport(text) {
  let next;
  try {
    next = S.importPayload(text);
  } catch (err) {
    await dialog({ title: 'Importazione non riuscita', text: V.esc(err.message), actions: [{ label: 'OK', value: true, style: 'strong' }] });
    return;
  }
  const days = S.countEntries(next);
  const j = next.journeys[next.journeys.length - 1];
  const ok = !state.journeys.length || await dialog({
    title: 'Sostituire i dati attuali?',
    text: `Il backup contiene ${days} ${D.plural(days, 'giorno registrato', 'giorni registrati')}${j ? ` (percorso iniziato ${D.formatDateShort(j.start)})` : ''}. Prima di sostituirli, una copia dei dati attuali viene conservata su questo dispositivo.`,
    actions: [{ label: 'Annulla', value: false }, { label: 'Importa', value: true, style: 'strong' }],
  });
  if (!ok) return;
  if (state.journeys.length) {
    const cur = JSON.stringify(state);
    lsSet(KEY_BEFORE_RESET, cur);
    await idb.set(KEY_BEFORE_RESET, cur);
  }
  state = next;
  state = S.setMeta(state, { seen: { ...state.meta.seen, welcome: VERSION } });
  markAllSeen();
  save();
  $('#onboarding')?.remove();
  compute();
  ui.lastXp = c.xp.total;
  closeSheet();
  render();
  toast('Dati importati');
}

// ---------- Azioni ----------
const goalDialog = (n, unit) => dialog({
  title: `Nuovo minimo: ${n} ${unit}`,
  text: 'Vale da oggi in avanti. I giorni passati, gli XP e i traguardi già ottenuti non cambiano.',
  actions: [{ label: 'Annulla', value: false }, { label: 'Conferma', value: true, style: 'strong' }],
});

const secOf = (habit, iso) => S.entrySeconds(state.entries[habit]?.[iso]);
const sleepDeadline = () => S.habitById(state, 'sleep')?.config.deadline || '00:00';

const actions = {
  goto: (el) => switchTab(el.dataset.tab, el.dataset.anchor),
  'progress-tab': (el) => { ui.progressTab = el.dataset.id; FX.haptic('light'); render(); },
  'cal-prev': () => { const d = new Date(ui.calMonth.y, ui.calMonth.m - 1, 1); ui.calMonth = { y: d.getFullYear(), m: d.getMonth() }; render(); },
  'cal-next': () => { const d = new Date(ui.calMonth.y, ui.calMonth.m + 1, 1); ui.calMonth = { y: d.getFullYear(), m: d.getMonth() }; render(); },
  'history-more': () => { ui.historyLimit += 60; render(); },
  'open-day': (el) => openSheet({ type: 'day', iso: el.dataset.iso, focus: el.dataset.focus || null }),
  'open-sleep': () => openSheet({ type: 'sleep' }),
  'close-sheet': () => closeSheet(),
  'habit-check': (el) => checkHabit(el.dataset.habit, el.dataset.iso, el),
  'routine-toggle': () => { ui.routineOpen = !ui.routineOpen; render(); },
  // «A letto ora»: apre solo la conferma. Nessun dato e nessun XP finché non si conferma.
  'bed-ask': () => openSheet({ type: 'bed' }),
  'bed-confirm': (el) => {
    if (ui.sheet?.type !== 'bed') return; // doppio tocco: la registrazione è già avvenuta
    const b = N.bedNow(new Date(), sleepDeadline());
    ui.sheet = null;
    closeSheet();
    const exc = E.isExcused(state, b.iso);
    const label = D.isSaturday(b.iso) ? (b.ok ? SAT_BONUS_MSG : `A letto alle ${b.time}: sabato libero, nessuna conseguenza`)
      : exc ? (b.ok ? `Eccezione annullata: a letto alle ${b.time}, in orario` : `A letto alle ${b.time}: resta un'eccezione, nessuna conseguenza`)
        : b.ok ? `A letto alle ${b.time}: in orario` : `A letto alle ${b.time}: dopo mezzanotte`;
    record('sleep', b.iso, { bed: b.time }, el, { undo: true, label });
  },
  'sleep-set': (el) => {
    const iso = el.dataset.iso;
    const val = el.dataset.val === '1';
    if (!N.canDeclare(iso, val)) {
      toast(val ? 'Per stanotte tocca «A letto ora» quando sei davvero a letto' : 'Mezzanotte non è ancora passata', I.info);
      return;
    }
    const cur = state.entries.sleep[iso]?.ok;
    if (cur === val && ui.sheet) record('sleep', iso, { ok: null, bed: null }, el);
    else record('sleep', iso, { ok: val }, el, { undo: !ui.sheet || ui.sheet.type === 'catchup', label: val ? 'Notte registrata: entro mezzanotte' : 'Notte registrata: dopo mezzanotte' });
  },
  // eccezione programmata: al massimo una a settimana, mai per notti passate
  'open-exception': (el) => {
    const want = el.dataset.iso;
    const first = D.rangeISO(today, D.addDays(today, 13)).find((d) => E.exceptionCheck(state, d, today).ok) || null;
    ui.excDraft = { iso: want && E.exceptionCheck(state, want, today).ok ? want : first, note: '' };
    openSheet({ type: 'exception' });
  },
  'exc-pick': (el) => { ui.excDraft = { ...ui.excDraft, iso: el.dataset.iso }; renderSheet(); },
  'exc-reason': (el) => { const v = el.dataset.v; ui.excDraft = { ...ui.excDraft, note: ui.excDraft.note === v ? '' : v }; renderSheet(); },
  'exc-save': () => {
    const d = ui.excDraft;
    if (!d || !d.iso) return;
    const note = ($('#exc-note')?.value || '').trim() || d.note;
    const chk = E.exceptionCheck(state, d.iso, today);
    if (!chk.ok) { toast(chk.reason, I.info); return; }
    ui.excDraft = null;
    closeSheet();
    commit(S.setException(state, d.iso, note));
    toast(`Eccezione programmata: ${D.formatDateShort(d.iso)}`, I.exc, { label: 'Annulla', run: () => commit(S.clearException(state, d.iso)) });
  },
  'exc-cancel': (el) => {
    const iso = el.dataset.iso;
    const prev = state.entries.sleep[iso] ? { ...state.entries.sleep[iso] } : null;
    commit(S.clearException(state, iso));
    toast('Eccezione annullata: la notte torna a contare', I.moon, { label: 'Ripristina', run: () => commit(S.restoreEntry(state, 'sleep', iso, prev)) });
  },
  'sleep-clear': (el) => record('sleep', el.dataset.iso, { ok: null, bed: null, hours: null }, el, { undo: true, label: 'Registrazione della notte annullata' }),
  'clear-bed': (el) => record('sleep', el.dataset.iso, { bed: null }, el),
  'hours-step': (el) => {
    const iso = el.dataset.iso;
    const goal = S.habitById(state, 'sleep').config.hoursGoal;
    const cur = state.entries.sleep[iso]?.hours || 0;
    const next = cur ? cur + Number(el.dataset.val) : goal;
    record('sleep', iso, { hours: Math.min(12, Math.max(3, next)) }, el);
  },
  'hours-clear': (el) => record('sleep', el.dataset.iso, { hours: null }, el),
  'min-step': (el) => {
    const { habit, iso } = el.dataset;
    const curMin = secOf(habit, iso) / 60;
    const delta = Number(el.dataset.val);
    const next = delta > 0 ? Math.floor(curMin / 5) * 5 + 5 : Math.max(0, Math.ceil(curMin / 5) * 5 - 5);
    record(habit, iso, { sec: next ? next * 60 : null }, el);
  },
  'min-add': (el) => {
    const { habit, iso } = el.dataset;
    record(habit, iso, { sec: secOf(habit, iso) + Number(el.dataset.val) * 60 }, el);
  },
  'check-set': (el) => {
    const { habit, iso } = el.dataset;
    const val = el.dataset.val === '1';
    const cur = state.entries[habit]?.[iso]?.done;
    record(habit, iso, { done: cur === val ? null : val }, el);
  },
  'catchup-read': (el) => {
    const iso = el.dataset.iso;
    const goal = E.goalMinOn(S.habitById(state, 'read'), iso) * 60;
    record('read', iso, { sec: secOf('read', iso) >= goal ? null : goal }, el);
  },
  'catchup-done': () => { ui.away = null; closeSheet(); },
  'open-week': (el) => openSheet({ type: 'week', key: el.dataset.key }),
  'recap-dismiss': (el) => {
    state = S.setMeta(state, { seen: { ...state.meta.seen, recaps: [...state.meta.seen.recaps, el.dataset.key] } });
    save();
    render();
    $('#view-today .large-title')?.focus?.();
  },
  'open-catchup': () => openSheet({ type: 'catchup' }),
  'away-dismiss': () => { ui.away = null; render(); },
  // ---------- timer: tempo dai timestamp, secondi effettivi, nessun doppio salvataggio ----------
  'open-timer': () => openSheet({ type: 'timer' }),
  'timer-start': () => {
    if (getTimer()) return renderSheet();
    setTimer({ habit: 'read', iso: today, acc: 0, since: Date.now() });
    ui.timerGoalNotified = false;
    FX.haptic('light');
    render();
  },
  'timer-pause': () => {
    const t = getTimer();
    if (t) setTimer(N.pauseTimer(t));
    FX.haptic('light');
    render();
  },
  'timer-resume': () => {
    const t = getTimer();
    if (t) setTimer(N.resumeTimer(t));
    FX.haptic('light');
    render();
  },
  'timer-finish': async (el) => {
    if (ui.saving) return;
    ui.saving = true;
    try {
      let t = getTimer();
      if (!t) return render();
      t = N.pauseTimer(t); // il tempo si ferma mentre si sceglie
      setTimer(t);
      const sec = N.timerSeconds(t);
      if (sec < 1) {
        setTimer(null);
        render();
        return;
      }
      let iso = t.iso;
      if (N.timerCrossesDay(t)) {
        // la lettura è iniziata prima delle 5:00 di un altro giorno logico: decide l'utente, una sola volta
        iso = await dialog({
          title: 'A quale giorno va la lettura?',
          text: `La sessione di ${N.secLabel(sec)} è iniziata ${D.WEEKDAYS_LONG[D.weekday(t.iso)]} ed è terminata dopo le 5:00. Viene contata una sola volta.`,
          actions: [{ label: cap(D.formatDateShort(t.iso)), value: t.iso }, { label: `Oggi, ${D.formatDateShort(today)}`, value: today, style: 'strong' }],
        });
      }
      if (!getTimer()) return; // già salvata
      setTimer(null);
      ui.timerGoalNotified = false;
      ui.sheet = null;
      closeSheet();
      record('read', iso, { sec: secOf('read', iso) + sec }, el, { undo: true, label: `${N.secLabel(sec)} di lettura salvati` });
    } finally {
      ui.saving = false;
    }
  },
  'timer-discard': async () => {
    const t = getTimer();
    if (t && N.timerElapsed(t) > 60000) {
      const ok = await dialog({ title: 'Annullare la sessione?', text: 'Il tempo di questa sessione non verrà salvato.', actions: [{ label: 'No', value: false, style: 'strong' }, { label: 'Annulla sessione', value: true, style: 'destructive' }] });
      if (!ok) return;
    }
    setTimer(null);
    render();
  },
  // «Ho letto 5 minuti»: porta il giorno ad almeno l'obiettivo, mai oltre; ripetere il tocco non somma nulla
  'quick-read': (el) => {
    const iso = el.dataset.iso || today;
    if (getTimer()) return openSheet({ type: 'timer' });
    const goal = E.goalMinOn(S.habitById(state, 'read'), iso) * 60;
    if (secOf('read', iso) >= goal) return toast('Lettura di oggi già registrata', I.book);
    if (ui.sheet) {
      ui.sheet = null;
      closeSheet();
    }
    record('read', iso, { sec: goal }, el, { undo: true, label: `Lettura: ${goal / 60} minuti registrati` });
  },
  // proposte (mai applicate senza consenso)
  proposal: async (el) => {
    const key = el.dataset.key;
    const p = E.proposals(state, c).find((x) => x.key === key);
    if (!p) return;
    const yes = el.dataset.val === '1';
    let next = S.decideProposal(state, key, yes ? 'accepted' : 'declined', today);
    if (yes) {
      if (p.type === 'reduce') next = S.setJourneyAdjust(next, p.journeyId, p.blockIdx, p.habitId, p.to);
      if (p.type === 'read-up') next = S.setReadGoal(next, p.to, today);
      if (p.type === 'hours-up') next = S.updateHabit(next, 'sleep', (h) => { h.config.hoursGoal = p.to; return h; });
    }
    commit(next);
    toast(yes ? 'Obiettivo aggiornato' : 'Va bene, il piano resta invariato');
  },
  // percorso
  'open-summary': (el) => openSheet({ type: 'summary', journey: Number(el.dataset.journey) }),
  'start-next': async (el) => {
    const j = c.journey;
    const sum = E.journeySummary(state, j, today);
    const plan = sum.next.id === el.dataset.plan ? sum.next.plan : S.DEFAULT_PLAN;
    const ok = await dialog({ title: 'Iniziare il nuovo percorso oggi?', text: 'Lo storico, gli XP e le medaglie restano. Il nuovo percorso parte dal giorno 1.', actions: [{ label: 'Annulla', value: false }, { label: 'Inizia', value: true, style: 'strong' }] });
    if (!ok) return;
    closeSheet();
    commit(S.startJourney(state, today, plan));
    switchTab('today');
    toast('Nuovo percorso iniziato', I.flag);
  },
  'new-journey': async () => {
    const ok = await dialog({ title: 'Nuovo percorso', text: 'Il percorso attuale si chiude e ne inizia uno nuovo da oggi, con gli obiettivi 4 → 5 → 5 → 6. Lo storico, gli XP e le medaglie restano.', actions: [{ label: 'Annulla', value: false }, { label: 'Inizia', value: true, style: 'strong' }] });
    if (!ok) return;
    commit(S.startJourney(state, today));
    switchTab('today');
    toast('Nuovo percorso iniziato', I.flag);
  },
  // traguardi e abitudini
  'open-achievement': (el) => openSheet({ type: 'achievement', id: el.dataset.id }),
  'open-habit': (el) => openSheet({ type: 'habit', id: el.dataset.id }),
  'new-habit': async () => {
    const ended = ['completed', 'ended'].includes(c.journeyState) || state.journeys.length > 1;
    if (!ended) {
      await dialog({ title: 'Una cosa alla volta', text: 'Le nuove abitudini si sbloccano al termine del primo percorso di 30 giorni. Aggiungerne troppe insieme è la causa più comune di abbandono: prima rendi automatici sonno e lettura.', actions: [{ label: 'Ho capito', value: true, style: 'strong' }] });
      return;
    }
    ui.draft = { name: '', type: 'check', min: 10, perWeek: 4, icon: 'run', color: 'gold' };
    openSheet({ type: 'new-habit' });
  },
  draft: (el) => { ui.draft[el.dataset.k] = el.dataset.v; renderSheet(); },
  'draft-step': (el) => {
    const k = el.dataset.k;
    const lim = k === 'min' ? [5, 120] : [1, 7];
    ui.draft[k] = Math.min(lim[1], Math.max(lim[0], ui.draft[k] + Number(el.dataset.val)));
    renderSheet();
  },
  'create-habit': () => {
    const name = ($('#nh-name')?.value || ui.draft.name || '').trim();
    if (!name) { $('#nh-name')?.focus(); toast('Dai un nome all\'abitudine', I.info); return; }
    commit(S.addHabit(state, { ...ui.draft, name }, today));
    closeSheet();
    toast('Abitudine aggiunta', I.plus);
  },
  'archive-habit': async (el) => {
    const ok = await dialog({ title: 'Archiviare l\'abitudine?', text: 'Non comparirà più da domani. Lo storico, gli XP e le medaglie restano.', actions: [{ label: 'Annulla', value: false }, { label: 'Archivia', value: true, style: 'destructive' }] });
    if (!ok) return;
    closeSheet();
    commit(S.archiveHabit(state, el.dataset.id, D.addDays(today, 1)));
  },
  'goal-step': async (el) => {
    const id = el.dataset.id;
    const h = S.habitById(state, id);
    const cur = E.goalMinOn(h, today);
    const n = Math.min(60, Math.max(5, cur + Number(el.dataset.val)));
    if (n === cur) return;
    if (!(await goalDialog(n, 'minuti al giorno'))) return;
    commit(S.setDurationGoal(state, id, n, today));
  },
  'hours-goal': (el) => {
    commit(S.updateHabit(state, 'sleep', (h) => { h.config.hoursGoal = Math.min(9, Math.max(6, h.config.hoursGoal + Number(el.dataset.val))); return h; }));
  },
  'toggle-routine': () => commit(S.updateHabit(state, 'sleep', (h) => { h.config.routine = !h.config.routine; return h; })),
  'toggle-sound': () => { commit(S.setSettings(state, { sound: !state.settings.sound })); FX.configure(state.settings); FX.sound('done'); },
  'toggle-haptics': () => { commit(S.setSettings(state, { haptics: !state.settings.haptics })); FX.configure(state.settings); FX.haptic('light'); },
  'toggle-motion': () => { commit(S.setSettings(state, { motion: state.settings.motion === 'reduce' ? 'system' : 'reduce' })); FX.configure(state.settings); },
  'open-reminders': () => openSheet({ type: 'reminders' }),
  'install-help': () => openSheet({ type: 'install' }),
  'whats-new': () => openSheet({ type: 'whats-new' }),
  // dati
  export: () => exportBackup(),
  import: () => $('#import-file')?.click(),
  'import-text': async () => {
    const r = await dialog({ title: 'Incolla un backup', textarea: true, actions: [{ label: 'Annulla', value: false }, { label: 'Importa', value: true, style: 'strong' }] });
    if (r && r.value && r.text.trim()) applyImport(r.text);
  },
  'copy-backup': async () => {
    try {
      await navigator.clipboard.writeText(S.exportPayload(state));
      toast('Backup copiato negli appunti');
    } catch {
      toast('Copia non disponibile', I.info);
    }
  },
  reset: async () => {
    const ok = await dialog({
      title: 'Cancellare tutti i dati?',
      text: 'Progressi, XP e medaglie verranno eliminati da questo dispositivo. Esporta prima un backup se vuoi conservarli.',
      actions: [{ label: 'Annulla', value: false, style: 'strong' }, { label: 'Cancella', value: true, style: 'destructive' }],
    });
    if (!ok) return;
    const again = await dialog({ title: 'Sei sicuro?', text: 'L\'operazione non si può annullare dall\'app.', actions: [{ label: 'No', value: false, style: 'strong' }, { label: 'Sì, cancella', value: true, style: 'destructive' }] });
    if (!again) return;
    const cur = JSON.stringify(state);
    lsSet(KEY_BEFORE_RESET, cur);
    await idb.set(KEY_BEFORE_RESET, cur);
    state = S.createState();
    setTimer(null);
    V.animMemory.clear();
    save();
    compute();
    ui.sheet = null;
    $('.sheet')?.remove();
    $('.sheet-backdrop')?.remove();
    setBackgroundInert(false);
    ui.tab = 'today';
    render();
  },
  start: () => {
    const v = $('#ob-start')?.value;
    const start = D.isValidISO(v) ? v : today;
    state = S.startJourney(state, start);
    state = S.setMeta(state, { lastOpen: today, seen: { ...state.meta.seen, welcome: VERSION } });
    save();
    compute();
    ui.lastXp = c.xp.total;
    ui.tab = 'today';
    const ob = $('#onboarding');
    render();
    if (ob) {
      ob.classList.add('hide');
      setTimeout(() => ob.remove(), 450);
    }
    navigator.storage?.persist?.().catch(() => {});
  },
};
const cap = V.cap;

async function onChange(e) {
  const el = e.target;
  if (el.id === 'import-file') {
    const f = el.files && el.files[0];
    el.value = '';
    if (f) applyImport(await f.text());
    return;
  }
  const kind = el.dataset.change;
  if (!kind) return;
  if (kind === 'bed') {
    const v = el.value;
    const iso = el.dataset.iso;
    if (D.isValidTime(v)) {
      if (N.isFutureBedtime(iso, v)) {
        toast('Questo orario non è ancora arrivato: registralo quando sei davvero a letto', I.info);
        renderSheet();
        return;
      }
      record('sleep', iso, { bed: v }, el);
    } else if (!v) record('sleep', iso, { bed: null }, el);
  } else if (kind === 'min') {
    const n = Math.round(Number(el.value));
    record(el.dataset.habit, el.dataset.iso, { sec: Number.isFinite(n) && n > 0 ? Math.min(1440, n) * 60 : null }, el);
  } else if (kind === 'book') {
    commit(S.updateHabit(state, 'read', (h) => { h.config.book = el.value.trim().slice(0, 120); return h; }));
    toast('Libro salvato', I.book);
  } else if (kind === 'wake') {
    if (D.isValidTime(el.value)) commit(S.updateHabit(state, 'sleep', (h) => { h.config.wake = el.value; return h; }));
  } else if (kind === 'reading-reminder') {
    if (D.isValidTime(el.value)) commit(S.setSettings(state, { reminders: { reading: el.value } }));
  } else if (kind === 'exc-note') {
    if (ui.excDraft) ui.excDraft = { ...ui.excDraft, note: el.value.trim().slice(0, 60) };
  } else if (kind === 'draft-name') {
    ui.draft.name = el.value;
  } else if (kind === 'journey-start') {
    const v = el.value;
    const j = c.journey;
    if (!D.isValidISO(v) || v === j.start) return render();
    const ok = await dialog({
      title: 'Cambiare la data di inizio?',
      text: `Il percorso andrà dal ${D.formatDateShort(v)} al ${D.formatDateShort(D.addDays(v, 29))}. Le registrazioni restano tutte salvate.`,
      actions: [{ label: 'Annulla', value: false }, { label: 'Cambia', value: true, style: 'strong' }],
    });
    if (ok) {
      V.animMemory.clear();
      commit(S.setJourneyStart(state, v));
      toast('Data di inizio aggiornata');
    } else render();
  }
}

// ---------- Orologio: cambio di giorno, routine, conferma del sonno, timer ----------
function tick() {
  const now = new Date();
  const lt = D.logicalToday(now);
  if (lt !== today) {
    today = lt;
    state = S.setMeta(state, { lastOpen: today });
    save();
    compute();
    render();
    celebrate();
    return;
  }
  if (state.journeys.length && c && c.journeyState !== 'upcoming') {
    // la Home cambia aspetto solo ai passaggi della serata (18:00, 23:15, 23:30, 23:45, 00:00)
    const step = V.routineState({ state, today, now });
    const key = `${step.id}|${now.getHours() >= 18 || now.getHours() < D.DAY_CUTOFF_HOUR}|${N.nightOffsetNow(now) >= -45}|${now.getHours() >= 21}`;
    if (ui.routineKey !== null && ui.routineKey !== key) {
      ui.routineKey = key;
      render();
      return;
    }
    ui.routineKey = key;
    document.querySelectorAll('[data-routine]').forEach((n) => { if (n.textContent !== step.title) n.textContent = step.title; });
  }
  const hm = D.nowTime(now);
  document.querySelectorAll('[data-clock], [data-now-time]').forEach((n) => { if (n.textContent !== hm) n.textContent = hm; });
  document.querySelectorAll('[data-bed-note]').forEach((n) => { const t = V.bedNote(now, state); if (n.textContent !== t) n.textContent = t; });
  document.querySelectorAll('[data-prep-line]').forEach((n) => {
    const txt = V.prepLine(Math.max(0, Math.ceil((Number(n.dataset.prepLine) - now) / 60000)));
    if (n.textContent !== txt) n.textContent = txt;
  });
  document.querySelectorAll('[data-prep]').forEach((n) => {
    const html = V.prepCount(Math.max(0, Math.ceil((Number(n.dataset.prep) - now) / 60000)));
    if (n.innerHTML !== html) n.innerHTML = html;
  });
  const t = getTimer();
  if (t) {
    const sec = N.timerSeconds(t);
    const txt = N.clock(sec);
    document.querySelectorAll('[data-timer]').forEach((n) => { if (n.textContent !== txt) n.textContent = txt; });
    document.querySelectorAll('[data-live-min]').forEach((n) => { const v = `${Math.floor((Number(n.dataset.base) + sec) / 60)} min`; if (n.textContent !== v) n.textContent = v; });
    const ringEl = document.querySelector('[data-timer-ring]');
    if (ringEl) {
      const goal = Number(ringEl.dataset.goal);
      const already = Number(ringEl.dataset.already);
      const p = Math.min(1, (already + sec) / goal);
      const circ = Number(ringEl.getAttribute('stroke-dasharray'));
      ringEl.style.strokeDashoffset = String(circ * (1 - p));
      const reached = p >= 1;
      ringEl.closest('.t-ring')?.classList.toggle('reached', reached);
      const lbl = document.querySelector('[data-timer-label]');
      const html = V.timerLabel(t, reached, goal / 60, already);
      if (lbl && lbl.innerHTML !== html) lbl.innerHTML = html;
      // obiettivo raggiunto: un segnale discreto, la lettura continua (nessun XP durante la sessione)
      if (reached && !ui.timerGoalNotified && t.since) {
        ui.timerGoalNotified = true;
        FX.haptic('success');
        FX.sound('soft');
      }
    }
  }
}

// ---------- Service worker: aggiornamenti automatici e sicuri ----------
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    save();
    window.location.reload();
  });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    setInterval(check, 60 * 60 * 1000);
  }).catch(() => {});
}

// ---------- Avvio ----------
async function boot() {
  const { s, source } = await loadState();
  state = s;
  document.querySelector('#svg-defs defs')?.insertAdjacentHTML('beforeend', medalDefs());
  // un timer avviato prima dell'inizio del percorso non può contare: viene chiuso senza effetti
  const ts = E.trackingStart(state);
  const tmr = getTimer();
  if (tmr && (!ts || tmr.iso < ts)) setTimer(null);
  FX.configure(state.settings);
  shell();
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const fn = actions[el.dataset.action];
    if (fn) fn(el, e);
  });
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKey);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', () => FX.configure(state.settings));
  setInterval(tick, 1000);

  if (state.journeys.length) {
    compute();
    // rientro dopo qualche giorno: messaggio positivo e possibilità di recuperare
    const last = state.meta.lastOpen;
    if (last && D.diffDays(last, today) >= 3 && E.journeyState(state.journeys[state.journeys.length - 1], today) !== 'upcoming') {
      const ts2 = E.trackingStart(state);
      const from = D.maxISO(D.maxISO(last, D.addDays(today, -7)), ts2);
      const days = from <= D.addDays(today, -1) ? D.rangeISO(from, D.addDays(today, -1)).filter((d) => {
        const info = E.dayInfo(state, d, today);
        return Object.values(info.status).some((x) => x === 'unlogged' || x === 'pending' || x === 'partial');
      }).reverse() : [];
      if (days.length) ui.away = { days };
    }
    state = S.setMeta(state, { lastOpen: today });
    const prevWelcome = state.meta.seen.welcome;
    const firstRun = !prevWelcome;
    const upgraded = !firstRun && prevWelcome !== VERSION;
    if (String(prevWelcome).startsWith('4.0')) await keepCopy(S.KEY_PRE_41, lsGet(S.KEY_V2));
    if (firstRun) markAllSeen();
    if (prevWelcome !== VERSION) state = S.setMeta(state, { seen: { ...state.meta.seen, welcome: VERSION } });
    save();
    compute();
    ui.lastXp = c.xp.total;
    render();
    if (firstRun || upgraded) overlayQueue.push({ cls: 'ov-welcome-wrap', html: V.overlayWelcome(ctx()) });
    celebrate();
    nextOverlay();
    navigator.storage?.persist?.().catch(() => {});
  } else {
    render();
  }
  registerSW();
  window.__mezzanotte = { get state() { return state; }, get computed() { return c; }, store: S, engine: E, core: D, evening: N, version: VERSION, source };
}

boot();
