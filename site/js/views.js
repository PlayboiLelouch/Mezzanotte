// MEZZANOTTE 4 — modelli HTML delle schermate (nessuna logica di stato qui).
import * as D from './core.js';
import * as S from './store.js';
import * as E from './engine.js';
import * as N from './evening.js';
import { I } from './icons.js';
import { medal, levelEmblem } from './medals.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
export const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
export const nf = (n) => Number(n).toLocaleString('it-IT');
const pct = (v) => (v === null || v === undefined ? '—' : `${Math.round(v * 100)}%`);

// ---------- Memoria per animazioni fluide tra un rendering e l'altro ----------
export const animMemory = new Map();

export function ring(id, size, stroke, value, cls, { round = true } = {}) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const to = circ * (1 - Math.min(1, Math.max(0, value)));
  const from = animMemory.has(id) ? animMemory.get(id) : circ;
  return `<circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"/>
    <circle class="ring-bar ${cls}" data-anim="${id}" data-to="${to.toFixed(2)}" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"
      stroke-dasharray="${circ.toFixed(2)}" style="stroke-dashoffset:${Number(from).toFixed(2)}" ${round ? 'stroke-linecap="round"' : ''} transform="rotate(-90 ${size / 2} ${size / 2})"/>`;
}

export function bar(id, value, cls, label = '') {
  const v = Math.min(1, Math.max(0, value || 0));
  const to = Math.round(v * 1000) / 10;
  const from = animMemory.has(id) ? animMemory.get(id) : 0;
  const aria = label ? `role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(v * 100)}"` : 'aria-hidden="true"';
  return `<div class="bar" ${aria}><i class="${cls}" data-anim="${id}" data-to="${to}" data-kind="width" style="width:${from}%"></i></div>`;
}

const icon = (name) => I[name] || I.spark;
const phaseName = (b) => (b?.phase ? E.PHASES[b.phase - 1].name : 'Mantenimento');
const blockLabel = (b) => (b.kind === 'phase' ? `Settimana ${b.idx + 1}` : b.kind === 'final' ? 'Finale' : `Mantenimento ${b.idx - 4}`);
const shortBlock = (b) => (b.kind === 'phase' ? `S${b.idx + 1}` : b.kind === 'final' ? 'F' : `M${b.idx - 4}`);
const unit = (h, n) => (h.id === 'sleep' ? D.plural(n, 'notte', 'notti') : h.id === 'read' ? D.plural(n, 'lettura', 'letture') : D.plural(n, 'giorno', 'giorni'));
const minOf = (sec) => Math.floor((sec || 0) / 60);

function header(title, right = '', sub = '') {
  return `<header class="page-head"><div>${sub ? `<div class="eyebrow">${sub}</div>` : ''}<h1 class="large-title">${title}</h1></div>${right}</header>`;
}

// Stato con testo oltre al colore (mai un cerchio vuoto che sembri un pulsante)
const CHIP = {
  done: ['done', 'Fatto'], pending: ['pending', 'In attesa'], missed: ['late', 'Dopo le 00:00'], free: ['free', 'Libera'], excused: ['exc', 'Eccezione'],
  partial: ['partial', 'Parziale'], unlogged: ['unlogged', 'Non registrato'], future: ['future', 'Futuro'], inactive: ['future', '—'],
};
function chip(st, text) {
  const [cls, def] = CHIP[st] || CHIP.pending;
  const ic = st === 'done' ? I.check : st === 'free' ? I.minus : st === 'excused' ? I.exc : '';
  return `<span class="chip chip-${cls}">${ic}${esc(text || def)}</span>`;
}

// ---------- OGGI ----------
export function routineState(ctx) {
  const { state, today, now } = ctx;
  const sleep = S.habitById(state, 'sleep');
  const read = S.habitById(state, 'read');
  const st = E.status(state, sleep, today, today);
  return N.routineStep(now, {
    free: st === 'free',
    excused: st === 'excused',
    readDone: E.status(state, read, today, today) === 'done',
    bedDone: st === 'done' || st === 'missed' || ((st === 'free' || st === 'excused') && !!state.entries.sleep[today]?.bed),
    enabled: sleep.config.routine,
  });
}

function routineCard(ctx, step) {
  const { ui, now } = ctx;
  const open = !!ui.routineOpen;
  const cur = N.ROUTINE_STEPS.findIndex((s) => s.id === step.id);
  return `<section class="routine-card ${open ? 'open' : ''}" aria-label="Routine serale">
    <button class="rc-main" data-action="routine-toggle" aria-expanded="${open}" aria-controls="rc-steps">
      <span class="rc-icon">${I.clock}</span>
      <span class="rc-text"><small>Routine serale · <span data-clock>${D.nowTime(now)}</span></small><b data-rt>${esc(step.title)}</b>${step.sub ? `<span data-rs>${esc(step.sub)}</span>` : ''}</span>
      <span class="rc-chev">${I.chevR}</span>
    </button>
    <ol class="rc-steps" id="rc-steps" ${open ? '' : 'hidden'}>${N.ROUTINE_STEPS.map((s, i) => `<li class="${i < cur ? 'past' : i === cur ? 'now' : ''}"><b>${s.t}</b><span>${esc(s.label)}</span>${i === cur ? '<em>adesso</em>' : ''}</li>`).join('')}</ol>
  </section>`;
}

function sleepMission(ctx, h) {
  const { state, today, now } = ctx;
  const iso = today;
  const st = E.status(state, h, iso, today);
  const e = state.entries.sleep[iso] || {};
  const hour = now.getHours();
  const evening = hour >= 18 || hour < D.DAY_CUTOFF_HOUR;
  const strong = N.nightOffsetNow(now) >= -45; // dalle 23:15 «A letto ora» è l'azione principale
  const step = routineState(ctx);
  const sat = E.isFreeDay(h, iso);
  let sub = `A letto entro le ${h.config.deadline}`;
  let meta = '';
  let chipTxt = null;
  let chipSt = st;
  if (st === 'free') {
    // sabato: libero, ma andare a letto in orario vale comunque
    sub = e.bed ? `A letto alle ${e.bed} · sera libera` : 'Serata libera';
    meta = e.bed ? `${I.moon}<span>Nessuna conseguenza: il sabato è libero</span>` : `${I.star}<span>Facoltativo: entro le 00:00 vale +20 XP</span>`;
  } else if (st === 'excused') {
    sub = e.note ? `Serata speciale · ${esc(e.note)}` : 'Serata speciale programmata';
    meta = e.bed ? `${I.clock}<span>A letto alle ${e.bed} · nessuna conseguenza</span>` : `${I.heart}<span>Serie intatta, nessun XP stasera</span>`;
  } else if (st === 'done') {
    sub = e.bed ? `A letto alle ${e.bed} · in orario` : 'Entro mezzanotte';
    meta = sat ? `${I.star}<span>Anche nel giorno libero</span>` : e.hours ? `${I.clock}<span>${D.formatHours(e.hours)} di sonno</span>` : '';
    chipTxt = sat ? 'Bonus' : 'In orario';
  } else if (st === 'missed') {
    sub = e.bed ? `A letto alle ${e.bed}` : 'Dopo mezzanotte';
    meta = `${I.heart}<span>Una notte non cancella nulla. Domani riparti.</span>`;
  } else if (step.id === 'before' && evening) {
    meta = `${I.clock}<span data-routine>${esc(step.title)}</span>`;
  } else if (hour < D.DAY_CUTOFF_HOUR && !step.card) {
    meta = `${I.clock}<span>Dopo mezzanotte: registra l'orario reale</span>`;
  } else if (!step.card) {
    meta = `${I.calendar}<span>${h.config.routine ? 'Routine alle 23:15' : 'Routine serale disattivata'}</span>`;
  }
  let actions;
  if (st === 'pending' && evening) {
    actions = `<button class="act ${strong ? 'act-sleep' : 'act-tonal-sleep'}" data-action="bed-ask" data-iso="${iso}">${I.bed}A letto ora</button>
      <button class="act act-quiet" data-action="open-sleep">Dettagli</button>`;
  } else if ((st === 'free' || st === 'excused') && evening && !e.bed) {
    // opportunità facoltativa: mai in evidenza come un obbligo
    actions = `<button class="act act-tonal-sleep" data-action="bed-ask" data-iso="${iso}">${I.bed}${st === 'excused' ? 'Vado a letto in orario' : 'A letto ora'}</button>
      <button class="act act-quiet" data-action="open-sleep">Dettagli</button>`;
  } else if (st === 'done' || st === 'missed' || ((st === 'free' || st === 'excused') && e.bed)) {
    actions = `<button class="act act-quiet" data-action="open-day" data-iso="${iso}" data-focus="sleep">${I.edit}Modifica</button><button class="act act-quiet" data-action="open-sleep">Dettagli</button>`;
  } else {
    actions = null; // di giorno la notte è in attesa: nessuna azione principale, solo i dettagli
  }
  // la notte di ieri ancora da registrare: dichiarazione esplicita di una notte passata
  const y = D.addDays(today, -1);
  const ys = E.status(state, h, y, today);
  const yRow = ys === 'pending' && hour >= D.DAY_CUTOFF_HOUR
    ? `<div class="m-yesterday" role="group" aria-label="Registra la notte di ieri"><span>Ieri sera?</span>
        <button class="mini" data-action="sleep-set" data-iso="${y}" data-val="1">Entro le 00:00</button>
        <button class="mini" data-action="sleep-set" data-iso="${y}" data-val="0">Dopo</button>
        <button class="mini icon" data-action="open-day" data-iso="${y}" data-focus="sleep" aria-label="Inserisci l'orario di ieri sera">${I.clock}</button></div>`
    : '';
  const label = st === 'done' && sat ? 'in orario anche nel giorno libero' : CHIP[chipSt]?.[1] || '';
  return `<article class="mission c-sleep st-${st}${sat && st === 'done' ? ' bonus' : ''}" data-card="sleep" data-status="${st}" aria-label="Sonno: ${esc(label)}">
    <div class="m-top">
      <span class="m-icon">${I.moon}</span>
      <div class="m-text"><h2>Sonno</h2><p class="m-sub">${sub}</p>${meta && actions ? `<p class="m-meta">${meta}</p>` : ''}</div>
      ${chip(chipSt, chipTxt)}
    </div>
    ${actions ? `<div class="m-actions">${actions}</div>` : `<div class="m-foot"><p class="m-meta">${meta}</p><button class="act act-quiet slim" data-action="open-sleep">Dettagli${I.chevR}</button></div>`}
    ${yRow}
  </article>`;
}

function readMission(ctx, h) {
  const { state, today, timer } = ctx;
  const iso = today;
  const st = E.status(state, h, iso, today);
  const sec = S.entrySeconds(state.entries.read[iso]);
  const goal = E.goalMinOn(h, iso);
  const running = timer && timer.habit === 'read';
  const done = st === 'done';
  const sub = sec % 60 && !done
    ? `${N.secLabel(sec)} / ${goal} min oggi`
    : `${minOf(sec)} / ${goal} min oggi`;
  const meta = h.config.book ? `<p class="m-meta">${I.bookOpen}<span class="book">${esc(h.config.book)}</span></p>` : '';
  let actions;
  if (running) {
    actions = `<button class="act act-read live" data-action="open-timer"><span class="dot"></span><span data-timer>${N.clock(N.timerSeconds(timer))}</span>&nbsp;· in lettura</button>
      <button class="act act-quiet icon" data-action="open-day" data-iso="${iso}" data-focus="read" aria-label="Inserisci i minuti a mano">${I.edit}</button>`;
  } else if (done) {
    actions = `<button class="act act-quiet" data-action="open-timer">${I.play}Timer</button>
      <button class="act act-quiet" data-action="open-day" data-iso="${iso}" data-focus="read">${I.edit}Modifica</button>`;
  } else {
    actions = `<button class="act act-read" data-action="quick-read" data-iso="${iso}">Ho letto ${goal} minuti</button>
      <button class="act act-quiet" data-action="open-timer">${I.play}Timer</button>
      <button class="act act-quiet icon" data-action="open-day" data-iso="${iso}" data-focus="read" aria-label="Inserisci i minuti a mano">${I.edit}</button>`;
  }
  return `<article class="mission c-read st-${st}" data-card="read" data-status="${st}" aria-label="Lettura: ${done ? 'fatto' : 'da fare'}">
    <div class="m-top">
      <span class="m-icon">${I.book}</span>
      <div class="m-text"><h2>Lettura</h2><p class="m-sub ${done ? 'ok' : ''}">${sub}</p>${meta}</div>
      ${chip(done ? 'done' : 'pending', done ? 'Fatto' : 'Da fare')}
    </div>
    <div class="m-actions">${actions}</div>
  </article>`;
}

// abitudini aggiunte dopo il primo percorso: scheda compatta con un'azione esplicita
function extraMission(ctx, h) {
  const { state, today } = ctx;
  const st = E.status(state, h, today, today);
  const done = st === 'done';
  const sec = S.entrySeconds(state.entries[h.id]?.[today]);
  const sub = h.type === 'duration' ? `${minOf(sec)} / ${E.goalMinOn(h, today)} min oggi` : `${h.config.perWeek} volte a settimana`;
  const act = done
    ? `<button class="act act-quiet" data-action="open-day" data-iso="${today}" data-focus="${h.id}">${I.edit}Modifica</button>`
    : `<button class="act act-tonal" data-action="habit-check" data-habit="${h.id}" data-iso="${today}">${h.type === 'duration' ? `Fatto: ${E.goalMinOn(h, today)} minuti` : 'Fatto'}</button>`;
  return `<article class="mission c-${h.color} st-${st}" data-card="${h.id}" data-status="${st}">
    <div class="m-top"><span class="m-icon">${icon(h.icon)}</span><div class="m-text"><h2>${esc(h.name)}</h2><p class="m-sub">${sub}</p></div>${chip(done ? 'done' : 'pending', done ? 'Fatto' : 'Da fare')}</div>
    <div class="m-actions">${act}</div></article>`;
}

// Stato sintetico di un giorno per il mini calendario: simbolo + testo per VoiceOver.
export function dayMark(ctx, d) {
  const { state, today } = ctx;
  const info = E.dayInfo(state, d, today);
  const sleep = S.habitById(state, 'sleep');
  const sat = sleep && E.isFreeDay(sleep, d);
  const label = cap(D.formatDateLong(d));
  const exc = E.isExcused(state, d);
  const satDone = sat && info.status.sleep === 'done';
  if (d > today) {
    if (exc) return { cls: 'exc future', glyph: I.exc, text: `${label}: eccezione programmata` };
    return { cls: sat ? 'free future' : 'future', glyph: sat ? '–' : '', text: `${label}: ${sat ? 'sera libera, ' : ''}giorno futuro` };
  }
  if (info.total === 0 && !Object.values(info.status).some((s) => s !== 'inactive')) {
    if (exc || sat) return { cls: exc ? 'exc' : 'free', glyph: exc ? I.exc : '–', text: `${label}: ${exc ? 'eccezione programmata' : 'sera libera'}` };
    return { cls: 'off', glyph: '', text: `${label}: fuori dal percorso` };
  }
  if (info.complete) return { cls: `complete${satDone ? ' bonus' : ''}`, glyph: I.check, text: `${label}: giornata completa${satDone ? ', sonno in orario anche nel giorno libero' : exc ? ', con eccezione programmata' : ''}` };
  if (exc && !info.done) return { cls: `exc${d === today ? ' today' : ''}`, glyph: I.exc, text: `${label}: eccezione programmata` };
  if (d === today) return { cls: `today ${info.done ? 'part' : ''} ${sat ? 'free' : ''}`, glyph: sat && !info.done ? '–' : info.done ? '<i class="half"></i>' : '', text: `${label}: oggi, ${info.done} di ${info.total}${sat ? ', sera libera' : ''}` };
  if (info.done > 0) return { cls: 'part', glyph: '<i class="half"></i>', text: `${label}: ${info.done} di ${info.total}` };
  const unlogged = Object.values(info.status).some((s) => s === 'unlogged' || s === 'pending');
  return { cls: unlogged ? 'unlogged' : 'miss', glyph: unlogged ? '?' : '×', text: `${label}: ${unlogged ? 'non registrato' : 'non fatto'}` };
}

function weekMini(ctx) {
  const { state, c, today } = ctx;
  const b = c.current;
  if (!b) return '';
  const days = D.rangeISO(b.from, b.nominalTo);
  const goals = Object.entries(b.habits).filter(([hid]) => hid === 'sleep' || hid === 'read').map(([hid, hp]) => {
    const h = S.habitById(state, hid);
    const extra = hid === 'sleep' && hp.bonus ? `<em class="wm-bonus" title="Notti in orario di sabato">+${hp.bonus}</em>` : '';
    return `<span class="wm-goal c-${h.color} ${hp.ok ? 'ok' : ''}">${icon(h.icon)}${hid === 'sleep' ? 'Sonno' : 'Lettura'} <b>${hp.done}<small>/${hp.target}</small></b>${extra}${hp.ok ? I.check : ''}</span>`;
  }).join('');
  const marks = days.map((d) => {
    const m = d <= b.to ? dayMark(ctx, d) : { cls: 'off', glyph: '', text: '' };
    return `<span class="wmd ${m.cls}" title="${esc(m.text)}"><small aria-hidden="true">${D.WEEKDAYS_INITIAL[D.weekday(d)]}</small><span class="wm-dot" aria-hidden="true">${m.glyph}</span><span class="sr">${esc(m.text)}</span></span>`;
  }).join('');
  const left = b.daysLeft === 1 ? 'ultimo giorno' : `${b.daysLeft} giorni rimasti`;
  return `<button class="week-mini" data-action="open-week" data-key="${b.key}" aria-label="${esc(`${blockLabel(b)}, ${phaseName(b)}. Apri i dettagli della settimana`)}">
    <div class="wm-head"><span><b>${blockLabel(b)}</b> · ${phaseName(b)}</span><span class="wm-left">${b.achieved ? `<span class="gold-txt">${I.check}Obiettivi raggiunti</span>` : left}</span></div>
    <div class="wm-goals">${goals}</div>
    <div class="wm-days" style="--n:${days.length}">${marks}</div>
  </button>`;
}

// Testo che spiega sabato bonus, eccezione e obiettivo adattato (mai un cambio silenzioso).
export function sleepWeekNote(hp) {
  if (!hp) return '';
  const parts = [];
  if (hp.reducedFrom) parts.push(`Obiettivo adattato da ${hp.reducedFrom} a ${hp.target} ${D.plural(hp.target, 'notte', 'notti')}: con l'eccezione programmata restano ${hp.eligible} ${D.plural(hp.eligible, 'notte disponibile', 'notti disponibili')}.`);
  else if (hp.excused) parts.push(`Un'eccezione programmata, esclusa dalle notti richieste: l'obiettivo resta ${hp.target} su ${hp.eligible}.`);
  if (hp.bonus) parts.push(`${hp.bonus === 1 ? 'Una notte' : `${hp.bonus} notti`} in orario anche di sabato: un extra, non richiesto.`);
  return parts.join(' ');
}

export function nextAchievement(c) {
  return c.achievements.filter((a) => !a.unlocked).sort((a, b) => b.ratio - a.ratio || a.target - b.target)[0] || null;
}

function nextRow(ctx) {
  const a = nextAchievement(ctx.c);
  if (!a) return '';
  return `<button class="next-row" data-action="open-achievement" data-id="${a.id}" aria-label="Prossimo traguardo: ${esc(a.title)}, ${a.value} su ${a.target}">
    <span class="nr-ico">${I.trophy}</span>
    <span class="nr-text"><span class="nr-line"><b>${esc(a.title)}</b><span class="nr-num">${nf(a.value)}/${nf(a.target)}</span></span>${bar(`nr-${a.id}`, a.ratio, 'fill-gold')}</span>
    <span class="nr-chev">${I.chevR}</span></button>`;
}

// Un solo suggerimento alla volta, solo quando è utile.
function todayTip(ctx, evening) {
  const { state, c, today, ui } = ctx;
  if (ui.away) {
    return `<section class="tip tip-back surface" aria-label="Bentornato">
      <p><b>Bentornato.</b> ${nf(c.xp.total)} XP e livello ${c.level.n} sono ancora qui. Recupera solo ciò che ricordi con certezza, oppure riparti con 5 minuti di lettura.</p>
      <div class="tip-actions"><button class="act act-quiet" data-action="open-catchup">Recupera</button><button class="act act-tonal-read" data-action="away-dismiss">Riparti da oggi</button></div></section>`;
  }
  if (c.journeyState === 'completed' || c.journeyState === 'ended') {
    return `<button class="tip-row gold" data-action="open-summary" data-journey="${c.journey.id}">${I.mountain}<span><b>${c.journeyState === 'completed' ? 'Percorso completato' : 'Percorso concluso'}</b> · guarda il bilancio</span>${I.chevR}</button>`;
  }
  // richiamo discreto e temporaneo della settimana appena conclusa (il riepilogo completo è in Progressi)
  const cur = c.current;
  if (cur) {
    const prev = c.blocks[c.blocks.indexOf(cur) - 1];
    if (prev && prev.timing === 'past' && prev.journeyId === cur.journeyId && D.diffDays(cur.from, today) <= 1 && !state.meta.seen.recaps.includes(prev.key)) {
      return `<div class="tip-row ${prev.achieved ? 'gold' : ''}"><button class="tr-main" data-action="open-week" data-key="${prev.key}">${prev.achieved ? I.trophy : I.chart}<span><b>${blockLabel(prev)} conclusa</b> · ${prev.achieved ? 'obiettivi raggiunti' : 'vedi com\'è andata'}</span></button>
        <button class="tr-x" data-action="recap-dismiss" data-key="${prev.key}" aria-label="Nascondi il riepilogo">${I.x}</button></div>`;
    }
  }
  if (evening) return '';
  if (ctx.proposals[0]) {
    return `<button class="tip-row" data-action="goto" data-tab="goals">${I.heart}<span><b>Una proposta per te</b> · decidi tu negli Obiettivi</span>${I.chevR}</button>`;
  }
  const m = ctx.message;
  if (!m || m.priority < 40) return '';
  return `<p class="insight t-${m.tone}"><span class="in-ico">${icon(m.icon)}</span><span class="insight-text">${esc(m.text)}</span></p>`;
}

function todayHead(ctx) {
  const { c, today } = ctx;
  const lv = c.level;
  const title = c.journeyState === 'active' ? `Giorno ${c.journeyDay} <span class="of">di 30</span>` : 'Oggi';
  return `<header class="today-head">
    <div class="th-row">
      <div class="th-text"><p class="th-date">${cap(D.formatDateLong(today))}</p><h1 class="large-title">${title}</h1></div>
      <button class="emblem-btn" data-action="goto" data-tab="profile" aria-label="Livello ${lv.n}, ${esc(lv.title)}. Apri il profilo">${levelEmblem(lv.n, 60)}</button>
    </div>
    <div class="xp-line"><span class="xp-l"><b>${esc(lv.title)}</b> · <b class="gold-txt"><span data-xp>${nf(c.xp.total)}</span> XP</b></span><span class="xp-r">${nf(lv.toNext)} XP al livello ${lv.n + 1}</span></div>
    ${bar('xp-today', lv.progress, 'fill-gold', `Avanzamento del livello ${lv.n}`)}
  </header>`;
}

function viewPrep(ctx) {
  const { state, c, today, now } = ctx;
  const j = c.journey;
  const n = D.diffDays(today, j.start);
  const startDate = D.parseISO(j.start);
  startDate.setHours(D.DAY_CUTOFF_HOUR, 0, 0, 0);
  const mins = Math.max(0, Math.round((startDate - now) / 60000));
  const plan = c.blocks.filter((b) => b.journeyId === j.id && b.kind !== 'maintenance');
  const book = S.habitById(state, 'read').config.book;
  return `${header(n === 1 ? 'Si parte domani' : `Si parte ${D.WEEKDAYS_LONG[D.weekday(j.start)]}`, '', cap(D.formatDateLong(today)))}
    <section class="prep surface">
      <div class="prep-count" data-prep="${startDate.getTime()}">${prepCount(mins)}</div>
      <div class="prep-text"><b>Giorno 1: ${D.formatDateLong(j.start)}</b><span class="live" data-prep-line="${startDate.getTime()}">${prepLine(mins)}</span><span>La prima giornata inizia alle 5:00.</span></div>
      <p class="prep-note">Fino ad allora nulla viene conteggiato: niente errori, niente assenze. È il momento di preparare il terreno.</p>
    </section>
    <div class="section-head"><h2>Le tue due abitudini</h2></div>
    <div class="intro">
      <div class="intro-h c-sleep"><span class="m-icon">${I.moon}</span><div><b>A letto entro mezzanotte</b><span>Obiettivo: 4 → 5 → 5 → 6 notti su 6, poi 2 su 2. Il sabato sera è libero. Conta quando vai a letto, non quando ti addormenti.</span></div></div>
      <div class="intro-h c-read"><span class="m-icon">${I.book}</span><div><b>Almeno 5 minuti di lettura</b><span>Obiettivo: 4 → 5 → 6 → 6 giorni su 7, poi 2 su 2. Un tocco o il timer: conta solo la lettura vera.</span></div></div>
    </div>
    <div class="section-head"><h2>Il percorso</h2><span>${D.formatRange(j.start, E.journeyEnd(j))}</span></div>
    <div class="list">${plan.map((b) => `<div class="list-item plan-row"><span class="pr-n">${b.phase <= 4 ? b.phase : I.mountain}</span><span class="lbl">${b.phase <= 4 ? `Fase ${b.phase} · ` : ''}${E.PHASES[b.phase - 1].name}<small>${D.formatRange(b.from, b.to)}</small></span><span class="val">${b.targets.sleep} notti · ${b.targets.read} letture</span></div>`).join('')}</div>
    <div class="section-head"><h2>Prepara il terreno</h2></div>
    <div class="list">
      <button class="list-item" data-action="open-habit" data-id="read"><span class="li-icon c-read">${I.book}</span><span class="lbl">Scegli il libro<small>${book ? esc(book) : 'Tienilo vicino al letto'}</small></span>${I.chevR}</button>
      <button class="list-item" data-action="open-reminders"><span class="li-icon c-sky">${I.bell}</span><span class="lbl">Imposta i promemoria di iOS<small>Routine serale alle 23:15 e lettura</small></span>${I.chevR}</button>
    </div>`;
}

// Conto alla rovescia unico: numero grande + resto (es. "3 giorni" · "e 11 h 24 min").
export function prepCount(mins) {
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (mins <= 0) return '<b>0</b><span>si parte</span>';
  if (d) return `<b>${d}</b><span>${D.plural(d, 'giorno', 'giorni')}</span>`;
  if (h) return `<b>${h}</b><span>${D.plural(h, 'ora', 'ore')}</span>`;
  return `<b>${m}</b><span>minuti</span>`;
}

export function prepLine(mins) {
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (mins <= 0) return 'Si comincia adesso';
  if (d) return `${d === 1 ? 'Manca' : 'Mancano'} ${d} ${D.plural(d, 'giorno', 'giorni')}, ${h} h e ${String(m).padStart(2, '0')} min`;
  if (h) return `Mancano ${h} h e ${String(m).padStart(2, '0')} min`;
  return `Mancano ${m} min`;
}

export function viewToday(ctx) {
  const { state, c, today, now } = ctx;
  if (c.journeyState === 'upcoming') return viewPrep(ctx);
  const step = routineState(ctx);
  const evening = now.getHours() >= 21 || now.getHours() < D.DAY_CUTOFF_HOUR;
  const habits = E.visibleHabits(state, today).filter((h) => E.habitActiveOn(h, today) || h.type === 'bedtime');
  const sleep = habits.find((h) => h.id === 'sleep');
  const read = habits.find((h) => h.id === 'read');
  const others = habits.filter((h) => h.id !== 'sleep' && h.id !== 'read');
  return `${todayHead(ctx)}
    ${todayTip(ctx, evening || step.card)}
    ${step.card ? routineCard(ctx, step) : ''}
    <div class="missions">
      ${sleep ? sleepMission(ctx, sleep) : ''}
      ${read ? readMission(ctx, read) : ''}
      ${others.map((h) => extraMission(ctx, h)).join('')}
    </div>
    ${weekMini(ctx)}
    ${nextRow(ctx)}`;
}

// ---------- OBIETTIVI ----------
function phaseItem(ctx, b) {
  const { state } = ctx;
  const p = E.PHASES[b.phase - 1];
  const st = b.timing === 'past' ? (b.achieved ? 'done' : 'closed') : b.timing === 'current' ? 'current' : 'next';
  const stTxt = { done: 'Completata', closed: 'Conclusa', current: 'In corso', next: 'Da iniziare' }[st];
  const node = st === 'done' ? `<span class="node done">${I.check}</span>` : st === 'current' ? '<span class="node current"><i></i></span>' : `<span class="node ${st}"></span>`;
  const name = `${b.phase <= 4 ? `Fase ${b.phase} · ` : ''}${p.name}`;
  const targets = Object.entries(b.habits).map(([hid, hp]) => {
    const h = S.habitById(state, hid);
    const n = b.timing === 'future' ? `${hp.target}` : `${hp.done}/${hp.target}`;
    return `<span class="pg ${hp.ok ? 'ok' : ''}"><i class="dot-${h.color}"></i>${n} ${unit(h, hp.target)}${hp.ok ? I.check : ''}</span>`;
  }).join('');
  if (st === 'current') {
    const bars = Object.entries(b.habits).map(([hid, hp]) => {
      const h = S.habitById(state, hid);
      return `<div class="ph-bar"><span>${icon(h.icon)}${hid === 'sleep' ? 'Notti in orario' : hid === 'read' ? 'Giorni di lettura' : esc(h.name)}</span><span class="num ${hp.ok ? 'ok' : ''}">${hp.done}<small>/${hp.target}</small></span>${bar(`ph-${b.key}-${hid}`, hp.done / hp.target, `fill-${h.color}`, `${h.name}: ${hp.done} su ${hp.target}`)}</div>`;
    }).join('');
    return `<li class="phase current">${node}<div class="ph-body ph-open">
      <div class="ph-top"><b>${name}</b><span>${D.formatRange(b.from, b.to)}</span></div>
      <p class="ph-goal">${p.goal}</p>${bars}
      ${sleepWeekNote(b.habits.sleep) ? `<p class="ph-note">${sleepWeekNote(b.habits.sleep)}</p>` : ''}
      <p class="ph-left">${b.achieved ? 'Obiettivi della fase raggiunti: ogni giorno in più è margine.' : b.daysLeft === 1 ? 'Ultimo giorno della fase' : `${b.daysLeft} giorni alla fine della fase`}</p></div></li>`;
  }
  const detail = b.timing === 'future'
    ? `<p>${p.goal}</p><p class="muted small">Obiettivo: ${Object.entries(b.habits).map(([hid, hp]) => `${hp.target} ${unit(S.habitById(state, hid), hp.target)}`).join(' e ')} su ${D.diffDays(b.from, b.to) + 1} giorni.</p>`
    : `<p>${b.achieved ? 'Tutti gli obiettivi raggiunti.' : 'Ogni giorno fatto resta nella costanza e negli XP.'}${b.habits.read ? ` ${b.habits.read.minutes} minuti di lettura.` : ''}</p><button class="link" data-action="open-week" data-key="${b.key}">Vedi il riepilogo</button>`;
  return `<li class="phase ${st}">${node}<details class="ph-body"><summary><span class="ph-top"><b>${name}</b><span>${D.formatRange(b.from, b.to)}</span></span>
      <span class="ph-goals">${targets}<span class="pg st">${stTxt}</span></span></summary>
      <div class="ph-detail">${detail}</div></details></li>`;
}

export function viewGoals(ctx) {
  const { state, c, today } = ctx;
  const j = c.journey;
  const jb = c.blocks.filter((b) => b.journeyId === j.id && b.kind !== 'maintenance');
  const day = c.journeyState === 'active' ? c.journeyDay : c.journeyState === 'upcoming' ? 0 : 30;
  const ended = c.journeyState === 'completed' || c.journeyState === 'ended';
  const tot = E.journeyTotals(state, c);
  const next = nextAchievement(c);
  const firstDone = state.journeys.length > 1 || ended;
  const habits = E.visibleHabits(state, today);
  const statusTxt = { upcoming: `Inizia ${D.formatDateLong(j.start)}`, active: `Giorno ${c.journeyDay} di 30`, completed: 'Completato', ended: 'Concluso' }[c.journeyState];
  return `${header('Obiettivi')}
    <section class="journey surface">
      <div class="j-top"><div><b class="j-title">Percorso di 30 giorni</b><span class="muted small">${D.formatRange(j.start, E.journeyEnd(j))}</span></div><span class="j-status">${statusTxt}</span></div>
      <div class="j-metrics">
        <div class="jm"><span class="jm-k">Giorni trascorsi</span><span class="jm-v">${day}<small> / 30</small></span>${bar('journey-time', day / 30, 'fill-time', `Giorni trascorsi: ${day} su 30`)}</div>
        <div class="jm"><span class="jm-k">Obiettivi raggiunti</span><span class="jm-v gold-txt">${c.journeyGoals.done}<small> / ${c.journeyGoals.total}</small></span>${bar('journey-goals', c.journeyGoals.total ? c.journeyGoals.done / c.journeyGoals.total : 0, 'fill-gold', `Obiettivi settimanali raggiunti: ${c.journeyGoals.done} su ${c.journeyGoals.total}`)}</div>
      </div>
      ${tot ? `<div class="j-totals">
        <div><b class="c-sleep-t">${tot.nights}<small>/${tot.nightsTarget}</small></b><span>notti in orario</span></div>
        <div><b class="c-read-t">${tot.reads}<small>/${tot.readsTarget}</small></b><span>giorni di lettura</span></div>
        <div><b>${tot.minutes}<small>/${tot.minutesTarget}</small></b><span>minuti letti</span></div>
      </div>` : ''}
      <p class="foot">Il tempo che passa e i risultati sono misure diverse: conta solo quello che fai davvero.</p>
      ${ended ? `<button class="btn btn-gold" data-action="open-summary" data-journey="${j.id}">${I.mountain}Il tuo bilancio</button>` : ''}
    </section>
    <div class="section-head"><h2>Le fasi</h2></div>
    <ol class="phases surface">${jb.map((b) => phaseItem(ctx, b)).join('')}</ol>
    ${ctx.proposals.map((p) => proposalCard(ctx, p)).join('')}
    ${next ? `<div class="section-head"><h2>Prossimo traguardo</h2><button class="link" data-action="goto" data-tab="profile" data-anchor="achievements">Tutte le medaglie</button></div>
    <button class="next-ach surface" data-action="open-achievement" data-id="${next.id}">${medal(next, 58)}
      <span class="na-text"><b>${esc(next.title)}</b><small>${esc(next.desc)}</small>${bar(`na-${next.id}`, next.ratio, 'fill-gold')}<span class="na-num">${nf(next.value)} / ${nf(next.target)}</span></span></button>` : ''}
    <div class="section-head"><h2>Abitudini</h2></div>
    <div class="list">
      ${habits.map((h) => `<button class="list-item" data-action="open-habit" data-id="${h.id}"><span class="li-icon c-${h.color}">${icon(h.icon)}</span><span class="lbl">${esc(h.name)}<small>${habitRule(h, today)}</small></span>${I.chevR}</button>`).join('')}
      <button class="list-item" data-action="new-habit"><span class="li-icon ${firstDone ? 'c-gold' : 'c-muted'}">${firstDone ? I.plus : I.lock}</span><span class="lbl">Nuova abitudine<small>${firstDone ? 'Facoltativa: frequenza e obiettivo personali' : 'Si sblocca al termine del primo percorso: una cosa alla volta'}</small></span>${I.chevR}</button>
    </div>`;
}

function proposalCard(ctx, p) {
  const { state } = ctx;
  const h = S.habitById(state, p.habitId);
  let title;
  let text;
  let yes;
  if (p.type === 'reduce') {
    title = 'Una settimana più leggera?';
    text = `Nelle ultime due settimane: ${p.history.join(' e ')} ${h.id === 'sleep' ? 'notti' : 'giorni'}. Per questa settimana puoi puntare a ${p.to} ${unit(h, p.to)} invece di ${p.from}. Dalla prossima torni al piano normale. Decidi tu.`;
    yes = `Sì, ${p.to} questa settimana`;
  } else if (p.type === 'read-up') {
    title = 'La lettura è un\'abitudine solida';
    text = `Da due settimane leggi quasi ogni giorno, in media più del doppio dell'obiettivo. Vuoi portare il minimo a ${p.to} minuti al giorno? Puoi sempre tornare indietro.`;
    yes = `Sì, ${p.to} minuti`;
  } else {
    title = 'Più ore di sonno?';
    text = `Nelle ultime due settimane hai dormito con regolarità almeno ${D.formatHours(p.from)}. Vuoi alzare l'obiettivo a ${D.formatHours(p.to)}? La sveglia resta alle ${S.habitById(state, 'sleep').config.wake}.`;
    yes = `Sì, ${D.formatHours(p.to)}`;
  }
  return `<section class="proposal surface" data-proposal="${esc(p.key)}">
    <div class="p-head"><span class="p-icon">${p.type === 'reduce' ? I.heart : I.trend}</span><b>${title}</b></div>
    <p>${text}</p>
    <div class="p-actions"><button class="act act-quiet" data-action="proposal" data-key="${esc(p.key)}" data-val="0">No, mantieni</button><button class="act act-sleep" data-action="proposal" data-key="${esc(p.key)}" data-val="1">${yes}</button></div>
  </section>`;
}

export function habitRule(h, today) {
  if (h.type === 'bedtime') return `A letto entro le ${h.config.deadline} · ${h.config.freeWeekdays.includes(6) ? 'sabato libero' : 'tutti i giorni'}`;
  if (h.type === 'duration') return `Almeno ${E.goalMinOn(h, today)} minuti al giorno${h.config.perWeek ? ` · ${h.config.perWeek} giorni a settimana` : ''}`;
  return `${h.config.perWeek} giorni a settimana`;
}

// ---------- PROGRESSI ----------
function bedChart(ctx) {
  const { state, today } = ctx;
  const W = 330, H = 150, L = 40, R = 8, T = 10, B = 22;
  const from = D.maxISO(D.addDays(today, -27), E.trackingStart(state) || today);
  const dates = D.rangeISO(from, today);
  const span = Math.max(dates.length - 1, 13);
  const minOff = -150, maxOff = 120;
  const x = (i) => L + (i / span) * (W - L - R);
  const y = (off) => T + ((Math.min(maxOff, Math.max(minOff, off)) - minOff) / (maxOff - minOff)) * (H - T - B);
  const pts = dates.map((d, i) => ({ i, d, bed: state.entries.sleep[d]?.bed })).filter((p) => p.bed);
  if (pts.length < 3) return `<p class="chart-empty">Il grafico degli orari compare dopo 3 notti con l'orario registrato${pts.length ? ` (ora ${pts.length})` : ''}. L'orario è facoltativo.</p>`;
  const grid = [-120, -60, 0, 60].map((o) => `<line x1="${L}" x2="${W - R}" y1="${y(o)}" y2="${y(o)}" class="${o === 0 ? 'mid' : 'grid'}"/>
    <text class="chart-label ${o === 0 ? 'mid' : ''}" x="${L - 7}" y="${y(o) + 3.5}" text-anchor="end">${D.offsetToTime(o)}</text>`).join('');
  let path = '';
  pts.forEach((p, k) => { path += `${k ? 'L' : 'M'}${x(p.i).toFixed(1)} ${y(D.bedtimeOffset(p.bed)).toFixed(1)} `; });
  const dots = pts.map((p) => {
    const ok = D.bedtimeOnTime(p.bed);
    const cls = D.isSaturday(p.d) ? 'sat' : ok ? 'ok' : 'late';
    const cx = x(p.i).toFixed(1);
    const cy = y(D.bedtimeOffset(p.bed)).toFixed(1);
    return cls === 'late' ? `<rect class="pt late" x="${cx - 3.4}" y="${cy - 3.4}" width="6.8" height="6.8" rx="1"/>` : `<circle class="pt ${cls}" cx="${cx}" cy="${cy}" r="3.6"/>`;
  }).join('');
  const last = dates.length - 1;
  const xl = [...new Set([0, last])].map((i) => `<text class="chart-label" x="${x(i)}" y="${H - 5}" text-anchor="${i === 0 ? 'start' : 'end'}">${i === last ? 'oggi' : D.formatDayMonth(dates[i])}</text>`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Orari a letto, ultime 4 settimane">${grid}<path d="${path}" class="line-sleep"/>${dots}${xl}</svg>
    <div class="legend"><span><i class="lg-dot sleep"></i>Entro le 00:00</span><span><i class="lg-sq late"></i>Dopo</span><span><i class="lg-dot sat"></i>Sabato libero</span><span><i class="lg-line"></i>Mezzanotte</span></div></div>`;
}

function readChart(ctx) {
  const { state, today } = ctx;
  const h = S.habitById(state, 'read');
  const W = 330, H = 140, L = 30, R = 8, T = 10, B = 22;
  const dates = D.rangeISO(D.maxISO(D.addDays(today, -27), E.trackingStart(state) || today), today);
  const mins = dates.map((d) => S.entrySeconds(state.entries.read[d]) / 60);
  const withMin = mins.filter((m) => m > 0).length;
  if (withMin < 3) return `<p class="chart-empty">Il grafico della lettura compare dopo 3 giorni con minuti registrati${withMin ? ` (ora ${withMin})` : ''}.</p>`;
  const maxV = Math.max(20, Math.ceil(Math.max(...mins) / 10) * 10);
  const bw = (W - L - R) / Math.max(dates.length, 14);
  const y = (v) => T + (1 - v / maxV) * (H - T - B);
  const ticks = [0, maxV / 2, maxV].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text class="chart-label" x="${L - 7}" y="${y(v) + 3.5}" text-anchor="end">${Math.round(v)}</text>`).join('');
  const goal = E.goalMinOn(h, today);
  const goalLine = `<line x1="${L}" x2="${W - R}" y1="${y(goal)}" y2="${y(goal)}" class="goal-line"/>`;
  const bars = mins.map((m, i) => {
    if (!m) return '';
    const top = y(m);
    const hgt = Math.max(2, H - B - top);
    const ok = m * 60 >= E.goalMinOn(h, dates[i]) * 60;
    return `<rect class="${ok ? 'b-read' : 'b-partial'}" x="${(L + i * bw + bw * 0.2).toFixed(1)}" y="${top.toFixed(1)}" width="${(bw * 0.6).toFixed(1)}" height="${hgt.toFixed(1)}" rx="2.5"/>`;
  }).join('');
  const lastI = dates.length - 1;
  const xl = [...new Set([0, lastI])].map((i) => `<text class="chart-label" x="${L + i * bw + bw / 2}" y="${H - 5}" text-anchor="${i === 0 ? 'start' : 'end'}">${i === lastI ? 'oggi' : D.formatDayMonth(dates[i])}</text>`).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Minuti di lettura al giorno, ultime 4 settimane">${ticks}${goalLine}${bars}${xl}</svg>
    <div class="legend"><span class="unit">minuti al giorno</span><span><i class="lg-sq read"></i>Obiettivo raggiunto</span><span><i class="lg-sq part"></i>Meno di ${goal} min</span><span><i class="lg-line read"></i>${goal} min</span></div></div>`;
}

function streakTile(label, s, cls, unitOne, unitMany) {
  return `<div class="tile"><div class="k"><span class="${cls}">${I.flame}</span>${label}</div><div class="v">${s.current}<small>${D.plural(s.current, unitOne, unitMany)}</small></div><div class="s">Migliore: ${s.best}</div></div>`;
}

export const minLabel = (m) => (m < 60 ? `${m} min` : `${(m / 60).toLocaleString('it-IT', { maximumFractionDigits: 1 })} h`);

function readingLadder(total) {
  const ms = E.readingMilestone(total);
  const show = E.READING_MILESTONES.slice(0, Math.max(5, E.READING_MILESTONES.indexOf(ms.next) + 2));
  return `<div class="ladder">${show.map((m) => `<span class="${total >= m ? 'on' : m === ms.next ? 'next' : ''}">${total >= m ? I.check : ''}${minLabel(m)}</span>`).join('')}</div>
    <p class="foot">${ms.next ? `Prossimo traguardo di lettura: ${minLabel(ms.next)} (mancano ${ms.next - total} min).` : 'Tutti i traguardi di lettura raggiunti.'} Contano solo i minuti registrati.</p>`;
}

function weekCompare(ctx, cur) {
  const { c } = ctx;
  const prev = c.blocks[c.blocks.indexOf(cur) - 1];
  if (!prev || prev.timing !== 'past' || prev.kind !== 'phase' || cur.kind !== 'phase') return '';
  // confronto solo a settimana conclusa o a parità di giorni trascorsi (stesso giorno della settimana)
  const elapsed = D.diffDays(cur.from, ctx.today) + 1;
  if (cur.timing === 'current' && elapsed < 7) {
    const sameTo = D.addDays(prev.from, elapsed - 1);
    const st = ['sleep', 'read'].map((hid) => {
      const h = S.habitById(ctx.state, hid);
      let n = 0;
      for (let d = prev.from; d <= sameTo; d = D.addDays(d, 1)) if (E.status(ctx.state, h, d, ctx.today) === 'done') n++;
      return `${n} ${unit(h, n)}`;
    });
    return `<p class="foot left">Allo stesso punto della settimana precedente: ${st.join(' e ')}.</p>`;
  }
  return '';
}

function overview(ctx) {
  const { state, c } = ctx;
  if (c.journeyState === 'upcoming') {
    return `<section class="surface empty-state"><span class="p-icon">${I.calendar}</span><div><b>Le statistiche partono ${D.formatDateLong(c.journey.start)}</b><p>Fino ad allora nulla viene conteggiato.</p></div></section>`;
  }
  const anyEntry = ['sleep', 'read'].some((hid) => Object.keys(state.entries[hid] || {}).some((d) => d >= (E.trackingStart(state) || d)));
  if (!anyEntry) {
    return `<section class="surface empty-state"><span class="p-icon">${I.chart}</span><div><b>Le statistiche prenderanno forma dopo le prime registrazioni</b><p>Registra il sonno e la lettura dalla schermata Oggi: qui troverai notti, letture, minuti e costanza.</p></div></section>`;
  }
  const cons = c.consistency;
  const sp = c.perHabit.sleep;
  const rp = c.perHabit.read;
  const cur = c.current;
  const weeks = c.blocks.filter((b) => b.timing === 'past' || b.timing === 'current').reverse();
  const unlogged = c.days.filter((d) => Object.values(d.status).includes('unlogged')).length;
  const tot = E.journeyTotals(state, c);
  const sleepH = S.habitById(state, 'sleep');
  const satBonus = c.days.filter((d) => d.status.sleep === 'done' && E.isFreeDay(sleepH, d.iso)).length;
  const excN = c.days.filter((d) => d.status.sleep === 'excused').length;
  return `<div class="metrics">
      <div class="metric"><span class="mt-k">${I.moon}Notti rispettate</span><b class="c-sleep-t">${c.metrics.sleepDone}<small> su ${sp.resolved}</small></b><span class="ms">notti valide finora${satBonus ? ` · ${satBonus} di sabato` : ''}</span></div>
      <div class="metric"><span class="mt-k">${I.book}Giorni di lettura</span><b class="c-read-t">${c.metrics.readDone}<small> su ${rp.resolved}</small></b><span class="ms">giorni conclusi</span></div>
      <div class="metric"><span class="mt-k">${I.hourglass}Minuti di lettura</span><b>${nf(c.read.totalMinutes)}<small> min</small></b><span class="ms">${tot ? `obiettivo del percorso ${tot.minutesTarget} min` : 'in tutto'}</span></div>
      <div class="metric"><span class="mt-k">${I.target}Costanza</span><b class="gold-txt">${pct(cons.overall)}</b><span class="ms">rispetto agli obiettivi</span></div>
    </div>
    <p class="foot">La costanza confronta quello che hai fatto con gli obiettivi realistici dei giorni già trascorsi: i giorni futuri non contano.${unlogged ? ` ${unlogged} ${D.plural(unlogged, 'giorno non registrato conta', 'giorni non registrati contano')} come non fatti.` : ''}</p>
    ${cur ? `<div class="section-head"><h2>${blockLabel(cur)} · in corso</h2><span>${D.formatRange(cur.from, cur.to)}</span></div>
    <section class="surface week-now">
      ${Object.entries(cur.habits).map(([hid, hp]) => {
        const h = S.habitById(state, hid);
        return `<div class="ph-bar"><span>${icon(h.icon)}${hid === 'sleep' ? 'Verso l\'obiettivo del sonno' : hid === 'read' ? 'Verso l\'obiettivo di lettura' : esc(h.name)}</span><span class="num ${hp.ok ? 'ok' : ''}">${hp.done}<small>/${hp.target}</small></span>${bar(`wn-${hid}`, hp.done / hp.target, `fill-${h.color}`)}</div>`;
      }).join('')}
      ${sleepWeekNote(cur.habits.sleep) ? `<p class="ph-note">${sleepWeekNote(cur.habits.sleep)}</p>` : ''}
      <div class="wn-cons"><span>Costanza nei giorni trascorsi</span><b>${pct(cur.consistency)}</b></div>
      ${weekCompare(ctx, cur)}
    </section>` : ''}
    <div class="section-head"><h2>Settimane</h2></div>
    <div class="list">${weeks.map((b) => `<button class="list-item week-res" data-action="open-week" data-key="${b.key}"><span class="lbl">${blockLabel(b)}${b.timing === 'current' ? ' · in corso' : ''}<small>${D.formatRange(b.from, b.to)} · ${Object.entries(b.habits).map(([hid, hp]) => `${hp.done}/${hp.target} ${unit(S.habitById(state, hid), hp.target)}`).join(' · ')}</small></span>
      ${b.achieved ? `<span class="chip chip-done">${I.check}Raggiunti</span>` : b.timing === 'current' ? '<span class="chip chip-pending">In corso</span>' : '<span class="chip chip-unlogged">Non raggiunti</span>'}</button>`).join('')}</div>
    <div class="section-head"><h2>Sonno</h2></div>
    <section class="surface">
      <div class="stat-row">
        <div><b class="c-sleep-t">${c.metrics.sleepDone}</b><span>notti in orario</span></div>
        <div><b>${c.sleep.bedsLogged >= 2 ? c.sleep.avgBedTime : '—'}</b><span>ora media a letto${c.sleep.bedsLogged ? ` (${c.sleep.bedsLogged} orari)` : ''}</span></div>
        <div><b>${c.sleep.avgHours === null ? '—' : D.formatHours(c.sleep.avgHours)}</b><span>${c.sleep.hoursLogged ? `sonno medio (${c.sleep.hoursLogged} ${D.plural(c.sleep.hoursLogged, 'notte', 'notti')})` : 'ore non inserite'}</span></div>
      </div>
      ${bedChart(ctx)}
      <p class="foot">Le ore di sonno medie usano solo le ore inserite, mai gli orari di coricamento. Andare a letto in orario non equivale a dormire sette ore.</p>
    </section>
    <div class="section-head"><h2>Lettura</h2></div>
    <section class="surface">
      <div class="stat-row">
        <div><b class="c-read-t">${nf(c.read.totalMinutes)}</b><span>minuti in tutto</span></div>
        <div><b>${c.read.weekMinutes}</b><span>min questa settimana</span></div>
        <div><b>${c.read.bestDay}</b><span>min record</span></div>
      </div>
      ${readChart(ctx)}
      ${readingLadder(c.read.totalMinutes)}
    </section>
    <div class="section-head"><h2>Serie</h2></div>
    <div class="tiles three">
      ${streakTile('Sonno', c.streaks.sleep, 'c-sleep-t', 'notte', 'notti')}
      ${streakTile('Lettura', c.streaks.read, 'c-read-t', 'giorno', 'giorni')}
      ${streakTile('Complete', c.fullStreak, 'gold-txt', 'giorno', 'giorni')}
    </div>
    <p class="foot">Il sabato libero e le eccezioni programmate non interrompono la serie del sonno; un sabato in orario la allunga.${excN ? ` Eccezioni usate finora: ${excN}.` : ''} Le serie sono solo una delle misure: conta la costanza.</p>`;
}

const MARK_TXT = { done: 'fatto', missed: 'dopo le 00:00', partial: 'parziale', unlogged: 'non registrato', free: 'sera libera', excused: 'eccezione programmata', pending: 'da registrare', future: 'futuro', inactive: '' };
// stato del marcatore nel calendario: anche le eccezioni future sono visibili
const markStatus = (state, h, d, today) => {
  const st = E.status(state, h, d, today);
  return st === 'future' && h.id === 'sleep' && E.isExcused(state, d) ? 'excused' : st;
};
function calendar(ctx) {
  const { state, today, ui } = ctx;
  const { y, m } = ui.calMonth;
  const cells = D.monthGrid(y, m);
  const ts = E.trackingStart(state);
  const habits = state.habits.filter((h) => !h.archivedAt || h.archivedAt >= `${y}-${String(m + 1).padStart(2, '0')}-01`).slice(0, 3);
  const firstMonth = ts ? D.parseISO(ts) : D.parseISO(today);
  const canPrev = y > firstMonth.getFullYear() || (y === firstMonth.getFullYear() && m > firstMonth.getMonth());
  const tDate = D.parseISO(today);
  const canNext = y < tDate.getFullYear() || (y === tDate.getFullYear() && m < tDate.getMonth());
  let nights = 0;
  let reads = 0;
  let sec = 0;
  const html = cells.map((d) => {
    if (!d) return '<span class="cal-cell empty" aria-hidden="true"></span>';
    const inactive = !ts || d < ts || d > today;
    const info = E.dayInfo(state, d, today);
    if (d <= today && ts && d >= ts) {
      if (E.status(state, S.habitById(state, 'sleep'), d, today) === 'done') nights++;
      if (E.status(state, S.habitById(state, 'read'), d, today) === 'done') reads++;
      sec += S.entrySeconds(state.entries.read[d]);
    }
    const marks = habits.map((h) => {
      const s = markStatus(state, h, d, today);
      return `<i class="mk mk-${h.color} s-${s}"></i>`;
    }).join('');
    const desc = habits.map((h) => {
      const s = markStatus(state, h, d, today);
      const txt = s === 'done' && E.isFreeDay(h, d) ? 'in orario anche di sabato (bonus)' : MARK_TXT[s];
      return txt ? `${h.id === 'sleep' ? 'sonno' : h.id === 'read' ? 'lettura' : h.name}: ${txt}` : '';
    }).filter(Boolean).join(', ');
    const label = `${cap(D.formatDateLong(d))}${info.complete ? ', giornata completa' : ''}${desc ? `, ${desc}` : ''}`;
    const can = !inactive || (d <= today && Object.keys(info.status).some((k) => state.entries[k]?.[d]));
    return `<button class="cal-cell ${d === today ? 'today' : ''} ${info.complete ? 'complete' : ''} ${inactive ? 'off' : ''}" ${can ? `data-action="open-day" data-iso="${d}"` : 'disabled'} aria-label="${esc(label)}">
      <span class="n">${D.parseISO(d).getDate()}</span><span class="marks">${marks}</span></button>`;
  }).join('');
  return `<section class="surface cal">
    <div class="cal-head"><button class="icon-btn" data-action="cal-prev" ${canPrev ? '' : 'disabled'} aria-label="Mese precedente">${I.chevL}</button>
      <b>${cap(D.monthLabel(y, m))}</b><button class="icon-btn" data-action="cal-next" ${canNext ? '' : 'disabled'} aria-label="Mese successivo">${I.chevR}</button></div>
    <div class="cal-grid wk" aria-hidden="true">${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((x) => `<span>${x}</span>`).join('')}</div>
    <div class="cal-grid">${html}</div>
    <div class="cal-legend">
      <span><i class="mk mk-sleep s-done"></i><i class="mk mk-read s-done"></i>Fatto (sonno, lettura)</span>
      <span><i class="mk s-missed"></i>Saltato o in ritardo</span>
      <span><i class="mk s-unlogged"></i>Non registrato</span>
      <span><i class="mk s-free"></i>Sabato libero</span>
      <span><i class="mk s-excused"></i>Eccezione programmata</span>
      <span><i class="mk s-pending"></i>Oggi, da registrare</span>
      <span><i class="lg-cell"></i>Giornata completa</span>
    </div>
  </section>
  <div class="tiles three">
    <div class="tile"><div class="k">Notti in orario</div><div class="v c-sleep-t">${nights}</div></div>
    <div class="tile"><div class="k">Letture</div><div class="v c-read-t">${reads}</div></div>
    <div class="tile"><div class="k">Minuti</div><div class="v">${minOf(sec)}</div></div>
  </div>
  <p class="foot center">Tocca un giorno per registrarlo o correggerlo. I giorni futuri non contano.</p>`;
}

function historyList(ctx) {
  const { state, today, ui } = ctx;
  const ts = E.trackingStart(state);
  if (!ts || ts > today) return '<section class="surface empty-state"><span class="p-icon">' + I.calendar + '</span><div><b>Ancora nessun giorno</b><p>Lo storico parte dal primo giorno del percorso.</p></div></section>';
  const all = D.rangeISO(ts, today).reverse();
  const list = all.slice(0, ui.historyLimit);
  const sleepH = S.habitById(state, 'sleep');
  const readH = S.habitById(state, 'read');
  const rows = list.map((d) => {
    const info = E.dayInfo(state, d, today);
    const ss = E.status(state, sleepH, d, today);
    const e = state.entries.sleep[d] || {};
    const sat = E.isFreeDay(sleepH, d);
    const sTxt = ss === 'free' ? (e.bed ? `${e.bed} · libera` : 'Libera') : ss === 'excused' ? `Eccezione${e.note ? ` · ${e.note}` : ''}` : ss === 'done' ? `${e.bed || 'In orario'}${sat ? ' · bonus' : ''}` : ss === 'missed' ? (e.bed ? `${e.bed} · tardi` : 'Tardi') : ss === 'pending' ? 'Da registrare' : ss === 'unlogged' ? 'Non registrato' : '—';
    const rs = E.status(state, readH, d, today);
    const sec = S.entrySeconds(state.entries.read[d]);
    const rTxt = sec ? N.secLabel(sec) : rs === 'pending' ? 'Da fare' : 'Non registrato';
    return `<button class="hist" data-action="open-day" data-iso="${d}" aria-label="${esc(`${cap(D.formatDateLong(d))}. Sonno: ${sTxt}. Lettura: ${rTxt}${info.complete ? '. Giornata completa' : ''}`)}">
      <span class="d"><b>${cap(D.formatDateShort(d))}</b>${info.complete ? `<i class="gold-txt">${I.star}</i>` : ''}</span>
      <span class="v s-${ss}">${ss === 'excused' ? I.exc : I.moon}${esc(sTxt)}</span><span class="v r-${rs}">${I.book}${rTxt}</span></button>`;
  }).join('');
  return `<section class="surface hist-list">${rows}</section>
    ${all.length > list.length ? '<button class="btn btn-ghost" data-action="history-more">Mostra altri giorni</button>' : ''}`;
}

export function viewProgress(ctx) {
  const { ui } = ctx;
  const seg = [['overview', 'Panoramica'], ['calendar', 'Calendario'], ['history', 'Storico']];
  const body = ui.progressTab === 'calendar' ? calendar(ctx) : ui.progressTab === 'history' ? historyList(ctx) : overview(ctx);
  return `${header('Progressi')}
    <div class="segmented" role="tablist" aria-label="Vista">${seg.map(([id, l]) => `<button role="tab" aria-selected="${ui.progressTab === id}" class="${ui.progressTab === id ? 'on' : ''}" data-action="progress-tab" data-id="${id}">${l}</button>`).join('')}</div>
    <div class="seg-body">${body}</div>`;
}

// ---------- PROFILO ----------
function sw(on, action, label, extra = '') {
  return `<button class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(label)}" data-action="${action}" ${extra}><i></i></button>`;
}

export function sortedAchievements(c) {
  const on = c.achievements.filter((a) => a.unlocked);
  const off = c.achievements.filter((a) => !a.unlocked).sort((a, b) => b.ratio - a.ratio || a.target - b.target);
  return [...on, ...off];
}

export function viewProfile(ctx) {
  const { state, c, today } = ctx;
  const lv = c.level;
  const unlocked = c.achievements.filter((a) => a.unlocked).length;
  const lastExport = state.meta.lastExport ? D.toISO(new Date(state.meta.lastExport)) : null;
  const exportOld = !lastExport || D.diffDays(lastExport, today) > 30;
  const j = c.journey;
  const inLevel = c.xp.total - lv.floor;
  const span = lv.next - lv.floor;
  return `${header('Profilo')}
    <section class="level-hero surface">
      ${levelEmblem(lv.n, 136, 'shield')}
      <h2>${esc(lv.title)}</h2>
      <p class="lh-total"><b>${nf(c.xp.total)}</b> XP totali · livello ${lv.n}</p>
      ${bar('lv-hero', lv.progress, 'fill-gold', `Livello ${lv.n}: ${inLevel} XP su ${span}`)}
      <p class="lh-next">${nf(inLevel)} / ${nf(span)} XP in questo livello · ne mancano ${nf(lv.toNext)} al livello ${lv.n + 1}</p>
    </section>
    <div class="summary3">
      <div><b class="c-sleep-t">${c.metrics.sleepDone}</b><span>notti in orario</span></div>
      <div><b class="c-read-t">${c.metrics.readDone}</b><span>giorni di lettura</span></div>
      <div><b class="gold-txt">${c.journeyGoals.done}</b><span>obiettivi raggiunti</span></div>
    </div>
    <p class="foot">+${E.XP.habit} XP per abitudine, +${E.XP.fullDay} per giornata completa, +${E.XP.weekGoal} per obiettivo settimanale. Calcolati dalle registrazioni: correggerle non li duplica.</p>

    <div class="section-head" id="achievements"><h2>Medaglie</h2><span>${unlocked} di ${c.achievements.length}</span></div>
    <div class="ach-grid">${sortedAchievements(c).map((a) => `<button class="ach-cell ${a.unlocked ? 'on' : ''}" data-action="open-achievement" data-id="${a.id}" aria-label="${esc(`${a.title}: ${a.unlocked ? 'sbloccata' : `${a.value} su ${a.target}`}`)}">${medal(a, 60)}<span class="ac-t">${esc(a.title)}</span><span class="ac-p">${a.unlocked ? 'Sbloccata' : `${nf(a.value)}/${nf(a.target)}`}</span></button>`).join('')}</div>

    <div class="section-head"><h2>Abitudini e promemoria</h2></div>
    <div class="list">
      ${E.visibleHabits(state, today).map((h) => `<button class="list-item" data-action="open-habit" data-id="${h.id}"><span class="li-icon c-${h.color}">${icon(h.icon)}</span><span class="lbl">${esc(h.name)}<small>${habitRule(h, today)}</small></span>${I.chevR}</button>`).join('')}
      <button class="list-item" data-action="open-reminders"><span class="li-icon c-sky">${I.bell}</span><span class="lbl">Promemoria<small>Sveglie e promemoria nativi di iOS: routine alle 23:15 e lettura</small></span>${I.chevR}</button>
    </div>

    <div class="section-head"><h2>Percorso</h2></div>
    <div class="list">
      <label class="list-item"><span class="lbl">Inizio del percorso ${j.id}</span><input type="date" value="${j.start}" max="${D.addDays(today, 30)}" data-change="journey-start" aria-label="Data di inizio del percorso"></label>
      <button class="list-item" data-action="new-journey"><span class="lbl">Nuovo percorso<small>Chiude quello attuale: lo storico, gli XP e le medaglie restano</small></span>${I.chevR}</button>
    </div>

    <div class="section-head"><h2>Preferenze</h2></div>
    <div class="list">
      <div class="list-item"><span class="li-icon c-muted">${I.sound}</span><span class="lbl">Suoni<small>Brevi toni discreti, spenti all'inizio</small></span>${sw(state.settings.sound, 'toggle-sound', 'Suoni')}</div>
      <div class="list-item"><span class="li-icon c-muted">${I.haptic}</span><span class="lbl">Feedback aptico<small>${ctx.hapticNote}</small></span>${sw(state.settings.haptics, 'toggle-haptics', 'Feedback aptico')}</div>
      <div class="list-item"><span class="li-icon c-muted">${I.motion}</span><span class="lbl">Riduci animazioni<small>${ctx.systemReduce ? 'Attivo nelle impostazioni di iOS' : 'Altrimenti segue le impostazioni di iOS'}</small></span>${sw(state.settings.motion === 'reduce', 'toggle-motion', 'Riduci animazioni')}</div>
    </div>

    <div class="section-head"><h2>Dati</h2></div>
    <div class="list">
      <button class="list-item" data-action="export"><span class="li-icon c-sleep">${I.share}</span><span class="lbl">Esporta un backup<small>${lastExport ? `Ultimo: ${D.formatDateShort(lastExport)}` : 'Mai esportato'}${exportOld ? ' · consigliato una volta al mese' : ''}</small></span>${I.chevR}</button>
      <button class="list-item" data-action="import"><span class="li-icon c-read">${I.download}</span><span class="lbl">Importa da file<small>Accetta anche i backup delle versioni precedenti</small></span>${I.chevR}</button>
      <button class="list-item" data-action="import-text"><span class="li-icon c-muted">${I.paste}</span><span class="lbl">Incolla un backup</span>${I.chevR}</button>
      <button class="list-item" data-action="copy-backup"><span class="li-icon c-muted">${I.copy}</span><span class="lbl">Copia il backup negli appunti</span>${I.chevR}</button>
      ${(() => { const t = S.trialSummary(state); return t && t.days ? `<div class="list-item"><span class="li-icon c-muted">${I.shield}</span><span class="lbl">Giorni di prova<small>${t.days} ${D.plural(t.days, 'giorno', 'giorni')} (${D.formatRange(t.from, t.to)}) conservati a parte: esclusi da percorso, XP e statistiche, inclusi nei backup</small></span></div>` : ''; })()}
    </div>

    <div class="section-head"><h2>App</h2></div>
    <div class="list">
      <button class="list-item" data-action="install-help"><span class="li-icon c-muted">${I.phone}</span><span class="lbl">Schermata Home</span><span class="val">${ctx.standalone ? 'Installata' : 'Come installare'}</span>${I.chevR}</button>
      <div class="list-item"><span class="li-icon c-muted">${I.shield}</span><span class="lbl">Dati e offline<small>Tutto resta su questo iPhone. Nessun account, nessun server.</small></span><span class="val"><span class="status-dot ${ctx.swReady ? '' : 'off'}"></span>${ctx.swReady ? 'Offline pronto' : 'In preparazione'}</span></div>
      <button class="list-item" data-action="whats-new"><span class="li-icon c-muted">${I.info}</span><span class="lbl">Versione</span><span class="val">${ctx.version}</span>${I.chevR}</button>
    </div>
    <div class="list"><button class="list-item danger" data-action="reset"><span class="lbl">Cancella tutti i dati</span></button></div>
    <input type="file" id="import-file" accept="application/json,.json,text/plain" hidden>`;
}

// ---------- Schede (bottom sheet) ----------
function sheetHead(title, sub) {
  return `<div class="grabber" aria-hidden="true"></div><div class="sheet-head"><div><h2 id="sheet-title">${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div><button class="close-btn" data-action="close-sheet" aria-label="Chiudi">${I.x}</button></div>`;
}

// Conferma del coricamento: nulla viene registrato finché non si tocca «Sì, registra».
export function sheetBed(ctx) {
  const { now } = ctx;
  const b = N.bedNow(now);
  return `<div class="grabber" aria-hidden="true"></div>
    <div class="confirm">
      <div class="cf-head"><span class="cf-icon">${I.bed}</span><h2 id="sheet-title">Stai andando a letto?</h2></div>
      <p>Registra l'orario solo quando sei davvero a letto.</p>
      <button class="btn btn-primary" data-action="bed-confirm"><span>Sì, registra le <span data-now-time>${b.time}</span></span></button>
      <button class="btn btn-ghost" data-action="close-sheet">Non ancora</button>
      <p class="cf-note" data-bed-note>${bedNote(now, ctx.state)}</p>
      <button class="link center-link" data-action="open-day" data-iso="${b.iso}" data-focus="sleep">Ero già a letto prima? Inserisci l'orario</button>
    </div>`;
}

export function bedNote(now, state = null) {
  const b = N.bedNow(now);
  const night = `notte di ${D.WEEKDAYS_LONG[D.weekday(b.iso)]}`;
  if (D.isSaturday(b.iso)) return b.ok ? `Sabato libero: in orario vale comunque +20 XP e allunga la serie (${night}).` : `Sabato libero: dopo le 00:00 nessuna conseguenza (${night}).`;
  if (state && E.isExcused(state, b.iso)) return b.ok ? `In orario: l'eccezione programmata si annulla e la notte vale come sempre (${night}).` : `Resta un'eccezione programmata: nessuna conseguenza (${night}).`;
  return b.ok ? `Risulterà in orario (${night}).` : `Dopo le 00:00: risulterà in ritardo (${night}). Nessuna penalità, domani riparti.`;
}

// Dettagli del sonno: stanotte, notti passate da registrare o correggere, routine.
export function sheetSleep(ctx) {
  const { state, today, now } = ctx;
  const h = S.habitById(state, 'sleep');
  const st = E.status(state, h, today, today);
  const e = state.entries.sleep[today] || {};
  const nights = D.rangeISO(D.maxISO(D.addDays(today, -7), E.trackingStart(state) || today), D.addDays(today, -1)).reverse();
  const sat = E.isFreeDay(h, today);
  const stTxt = st === 'done' ? `A letto ${e.bed ? `alle ${e.bed}` : 'entro mezzanotte'} · in orario${sat ? ' anche nel giorno libero' : ''}` : st === 'missed' ? `${e.bed ? `A letto alle ${e.bed}` : 'Dopo mezzanotte'} · in ritardo` : st === 'free' ? (e.bed ? `A letto alle ${e.bed} · sera libera` : 'Sera libera · facoltativo, entro le 00:00 vale +20 XP') : st === 'excused' ? `Eccezione programmata${e.note ? ` · ${esc(e.note)}` : ''}` : 'In attesa: si registra quando vai a letto';
  const canBed = st === 'pending' || ((st === 'free' || st === 'excused') && !e.bed);
  const recordedTonight = typeof e.ok === 'boolean';
  const step = routineState(ctx);
  const cur = N.ROUTINE_STEPS.findIndex((s) => s.id === step.id);
  return `${sheetHead('Sonno', `A letto entro le ${h.config.deadline} · sabato facoltativo`)}
    <section class="sl-now">
      <div class="sl-row"><span class="m-icon c-sleep">${I.moon}</span><div><b>Stanotte · ${D.WEEKDAYS_LONG[D.weekday(today)]}</b><span>${stTxt}</span></div>${chip(st, st === 'done' ? (sat ? 'Bonus' : 'In orario') : null)}</div>
      <div class="sl-acts">
        ${canBed ? `<button class="act ${st === 'pending' ? 'act-sleep' : 'act-tonal-sleep'}" data-action="bed-ask" data-iso="${today}">${I.bed}${st === 'excused' ? 'Vado a letto in orario' : 'A letto ora'}</button>` : ''}
        <button class="act act-quiet" data-action="open-day" data-iso="${today}" data-focus="sleep">${recordedTonight ? `${I.edit}Modifica` : `${I.clock}Inserisci l'orario`}</button>
        ${recordedTonight ? `<button class="act act-quiet" data-action="sleep-clear" data-iso="${today}">Annulla la registrazione</button>` : ''}
      </div>
    </section>
    ${exceptionSection(ctx)}
    ${nights.length ? `<div class="section-head"><h2>Registra una notte passata</h2></div>
    <div class="list">${nights.map((d) => {
      const s = E.status(state, h, d, today);
      const x = state.entries.sleep[d] || {};
      const t = s === 'done' ? `${x.bed || 'Entro le 00:00'}${x.hours ? ` · ${D.formatHours(x.hours)}` : ''}` : s === 'missed' ? `${x.bed || 'Dopo le 00:00'}${x.hours ? ` · ${D.formatHours(x.hours)}` : ''}` : s === 'excused' ? esc(x.note || 'Senza motivazione') : s === 'free' && x.bed ? x.bed : null;
      const bonus = s === 'done' && E.isFreeDay(h, d);
      return `<button class="list-item" data-action="open-day" data-iso="${d}" data-focus="sleep"><span class="lbl">${cap(D.formatDateShort(d))}${t ? `<small>${t}</small>` : ''}</span>${chip(s, s === 'done' ? (bonus ? 'Bonus' : 'In orario') : s === 'pending' ? 'Da registrare' : null)}${I.chevR}</button>`;
    }).join('')}</div>` : ''}
    ${h.config.routine ? `<div class="section-head"><h2>Routine serale</h2></div>
    <ol class="rc-steps static">${N.ROUTINE_STEPS.map((s, i) => `<li class="${step.card && i < cur ? 'past' : step.card && i === cur ? 'now' : ''}"><b>${s.t}</b><span>${esc(s.label)}</span></li>`).join('')}</ol>` : ''}
    <p class="foot left">Conta l'ora in cui vai a letto, non quella in cui ti addormenti. Le ore di sonno sono facoltative: andare a letto entro mezzanotte non garantisce di aver dormito sette ore. ${now.getHours() < D.DAY_CUTOFF_HOUR ? 'Fino alle 4:59 la notte appartiene a ieri sera.' : ''}</p>`;
}

// Eccezione programmata nella scheda del sonno: una a settimana, programmabile in anticipo, annullabile.
function exceptionSection(ctx) {
  const { state, today } = ctx;
  const upcoming = Object.keys(state.entries.sleep || {}).filter((d) => d >= today && E.isExcused(state, d)).sort();
  const rows = upcoming.map((d) => {
    const x = state.entries.sleep[d];
    return `<div class="list-item exc-row"><span class="li-icon c-gold">${I.exc}</span><span class="lbl">${d === today ? 'Stanotte' : cap(D.formatDateLong(d))}<small>${x.note ? esc(x.note) : 'Senza motivazione'}</small></span><button class="act act-quiet" data-action="exc-cancel" data-iso="${d}" aria-label="Annulla l'eccezione di ${esc(D.formatDateLong(d))}">Annulla</button></div>`;
  }).join('');
  return `<div class="section-head"><h2>Eccezione programmata</h2><span>una a settimana</span></div>
    <div class="list">${rows}
      <button class="list-item" data-action="open-exception"><span class="li-icon c-gold">${I.plus}</span><span class="lbl">Programma un'eccezione<small>Compleanni, cene, eventi, festività: la notte non conta, la serie resta intatta</small></span>${I.chevR}</button>
    </div>`;
}

const EXC_REASONS = ['Compleanno', 'Cena', 'Evento', 'Festività', 'Altro impegno'];

export function sheetException(ctx) {
  const { state, today, ui } = ctx;
  const draft = ui.excDraft || { iso: null, note: '' };
  const days = D.rangeISO(today, D.addDays(today, 13)).filter((d) => !D.isSaturday(d));
  const items = days.map((d) => {
    const chk = E.exceptionCheck(state, d, today);
    const on = draft.iso === d;
    const short = chk.ok ? (d === today ? 'stanotte' : '') : E.isExcused(state, d) ? 'già programmata' : chk.existing ? 'settimana occupata' : 'già registrata';
    return `<button class="exc-day ${on ? 'on' : ''}" data-action="exc-pick" data-iso="${d}" ${chk.ok ? '' : 'disabled'} aria-pressed="${on}" aria-label="${esc(`${cap(D.formatDateLong(d))}${short ? `, ${short}` : ''}`)}">
      <small>${D.WEEKDAYS_SHORT[D.weekday(d)]}</small><b>${D.parseISO(d).getDate()}</b><span>${short || '&nbsp;'}</span></button>`;
  }).join('');
  let impact = '';
  if (draft.iso) {
    const sim = E.compute(S.setException(state, draft.iso, draft.note), today);
    const b = sim.blocks.find((x) => draft.iso >= x.from && draft.iso <= x.to);
    const hp = b?.habits.sleep;
    if (hp) {
      impact = hp.reducedFrom
        ? `Quella settimana restano ${hp.eligible} notti disponibili: l'obiettivo passa da ${hp.reducedFrom} a ${hp.target} notti.`
        : `L'obiettivo di quella settimana resta ${hp.target} ${D.plural(hp.target, 'notte', 'notti')} su ${hp.eligible} disponibili.`;
    }
  }
  return `${sheetHead('Eccezione programmata', 'Per una serata speciale, decisa in anticipo')}
    <div class="exc-days" role="group" aria-label="Scegli la notte">${items}</div>
    <div class="field col"><label for="exc-note">Motivo <small>facoltativo</small></label>
      <div class="exc-reasons">${EXC_REASONS.map((r) => `<button class="mini ${draft.note === r ? 'on gold' : ''}" data-action="exc-reason" data-v="${r}" aria-pressed="${draft.note === r}">${r}</button>`).join('')}</div>
      <input class="text-input" id="exc-note" type="text" maxlength="60" placeholder="Es. compleanno di Marco" value="${esc(EXC_REASONS.includes(draft.note) ? '' : draft.note)}" data-change="exc-note" enterkeyhint="done"></div>
    ${impact ? `<p class="exc-impact">${I.info}<span>${impact}</span></p>` : ''}
    <ul class="exc-rules">
      <li>${I.check}<span>Nessuna perdita di XP e la serie positiva non si interrompe.</span></li>
      <li>${I.minus}<span>Quella notte il sonno non assegna XP.</span></li>
      <li>${I.book}<span>La lettura resta invariata.</span></li>
      <li>${I.moon}<span>Se vai comunque a letto entro le 00:00, l'eccezione si annulla e la notte vale come sempre.</span></li>
    </ul>
    <button class="btn btn-gold" data-action="exc-save" ${draft.iso ? '' : 'disabled'}>${draft.iso ? `Programma per ${D.formatDateShort(draft.iso)}` : 'Scegli una notte'}</button>`;
}

function stepper(action, attrs, value, unitTxt, label) {
  return `<div class="stepper" aria-label="${esc(label)}">
    <button class="round-btn" data-action="${action}" ${attrs} data-val="-1" aria-label="Diminuisci">${I.minus}</button>
    <div class="st-val"><b>${value}</b><small>${unitTxt}</small></div>
    <button class="round-btn" data-action="${action}" ${attrs} data-val="1" aria-label="Aumenta">${I.plus}</button></div>`;
}

function sleepEditor(ctx, h, iso) {
  const { state, today, now } = ctx;
  const e = state.entries.sleep[iso] || {};
  const st = E.status(state, h, iso, today);
  const free = st === 'free';
  const tonight = iso === today;
  const recorded = typeof e.ok === 'boolean';
  const afterMid = N.nightOffsetNow(now) > 0;
  const exc = E.isExcused(state, iso);
  const excBox = exc
    ? `<div class="exc-box"><span class="exc-ic">${I.exc}</span><div><b>Eccezione programmata</b><span>${e.note ? `${esc(e.note)} · ` : ''}nessun XP per il sonno, la serie resta intatta. Andando a letto entro le 00:00 si annulla da sola.</span></div>
        <button class="act act-quiet" data-action="exc-cancel" data-iso="${iso}">Annulla</button></div>`
    : !recorded && E.exceptionCheck(state, iso, today).ok
      ? `<button class="link exc-link" data-action="open-exception" data-iso="${iso}">${I.exc}Programma un'eccezione per questa notte</button>`
      : '';
  let choice;
  if (tonight) {
    // la notte di oggi non si dichiara in anticipo: solo «A letto ora» (con conferma) o un orario già passato
    choice = recorded
      ? `<div class="sl-result ${e.ok ? 'ok' : 'late'}">${e.ok ? I.check : I.clock}<span>${e.ok ? 'In orario' : 'Dopo mezzanotte'}${e.bed ? ` · a letto alle ${e.bed}` : ''}</span></div>`
      : `<button class="btn btn-primary" data-action="bed-ask" data-iso="${iso}">${I.bed}Sto andando a letto ora</button>
         ${afterMid ? `<button class="btn btn-ghost" data-action="sleep-set" data-iso="${iso}" data-val="0">Dopo mezzanotte, senza orario</button>` : ''}`;
  } else {
    choice = `<div class="seg2" role="group" aria-label="A letto entro mezzanotte?">
      <button class="${e.ok === true ? 'on' : ''}" data-action="sleep-set" data-iso="${iso}" data-val="1" aria-pressed="${e.ok === true}">Entro le 00:00</button>
      <button class="${e.ok === false ? 'on late' : ''}" data-action="sleep-set" data-iso="${iso}" data-val="0" aria-pressed="${e.ok === false}">Dopo le 00:00</button>
    </div>`;
  }
  return `<section class="ed c-sleep" data-editor="sleep">
    <div class="ed-title"><span class="m-icon sm">${I.moon}</span><b>Sonno</b><span class="muted small">${free || E.isFreeDay(h, iso) ? 'sera libera' : exc ? 'eccezione' : tonight ? 'stanotte' : `notte di ${D.WEEKDAYS_LONG[D.weekday(iso)]}`}</span></div>
    ${E.isFreeDay(h, iso) ? '<p class="note-free">Il sabato sera è libero. Se vai a letto entro le 00:00 guadagni comunque 20 XP e allunghi la serie; se fai tardi o non registri nulla, non cambia niente.</p>' : ''}
    ${excBox}
    ${choice}
    <div class="field"><label for="bed-${iso}">${tonight && !recorded ? 'Ero già a letto alle' : 'Orario a letto'} <small>facoltativo · quando vai a letto, non quando ti addormenti</small></label>
      <div class="field-r">${e.bed ? `<button class="link" data-action="clear-bed" data-iso="${iso}">Rimuovi</button>` : ''}<input class="time-input" id="bed-${iso}" type="time" value="${e.bed || ''}" data-change="bed" data-iso="${iso}"></div></div>
    ${tonight ? '' : `<div class="field"><label>Ore di sonno <small>facoltative · durata effettiva, obiettivo ${D.formatHours(h.config.hoursGoal)}</small></label>
      <div class="field-r">${e.hours ? `<button class="link" data-action="hours-clear" data-iso="${iso}">Rimuovi</button>` : ''}
        <div class="mini-step"><button data-action="hours-step" data-iso="${iso}" data-val="-0.5" aria-label="Meno mezz'ora">${I.minus}</button><b>${e.hours ? D.formatHours(e.hours) : '—'}</b><button data-action="hours-step" data-iso="${iso}" data-val="0.5" aria-label="Più mezz'ora">${I.plus}</button></div></div></div>`}
    ${recorded ? `<button class="link danger-link" data-action="sleep-clear" data-iso="${iso}">Cancella la registrazione di questa notte</button>` : ''}
  </section>`;
}

function durationEditor(ctx, h, iso) {
  const { state, today } = ctx;
  const sec = S.entrySeconds(state.entries[h.id]?.[iso]);
  const min = minOf(sec);
  const goal = E.goalMinOn(h, iso);
  const ok = sec >= goal * 60;
  return `<section class="ed c-${h.color}" data-editor="${h.id}">
    <div class="ed-title"><span class="m-icon sm">${icon(h.icon)}</span><b>${esc(h.name)}</b><span class="muted small">obiettivo ${goal} min</span></div>
    <div class="stepper">
      <button class="round-btn" data-action="min-step" data-habit="${h.id}" data-iso="${iso}" data-val="-5" aria-label="Togli 5 minuti">${I.minus}</button>
      <div class="st-val" aria-live="polite"><b class="${ok ? 'ok' : ''}">${min}</b><small>${sec % 60 ? `min e ${sec % 60} s` : 'minuti'}${ok ? ' · obiettivo raggiunto' : ''}</small></div>
      <button class="round-btn" data-action="min-step" data-habit="${h.id}" data-iso="${iso}" data-val="5" aria-label="Aggiungi 5 minuti">${I.plus}</button>
    </div>
    <div class="quick">${[5, 10, 15, 30].map((m) => `<button data-action="min-add" data-habit="${h.id}" data-iso="${iso}" data-val="${m}" aria-label="Aggiungi ${m} minuti">+${m}</button>`).join('')}</div>
    <div class="field"><label for="min-${h.id}-${iso}">Minuti esatti</label><input class="num-input" id="min-${h.id}-${iso}" type="number" inputmode="numeric" min="0" max="1440" value="${min || ''}" placeholder="0" data-change="min" data-habit="${h.id}" data-iso="${iso}"></div>
    ${h.id === 'read' ? `<div class="field"><label for="book">Libro <small>facoltativo</small></label><input class="text-input" id="book" type="text" maxlength="120" placeholder="Titolo" value="${esc(h.config.book)}" data-change="book" enterkeyhint="done"></div>` : ''}
    ${iso === today && h.id === 'read' ? `<button class="btn btn-read" data-action="open-timer">${I.play}Timer di lettura</button>` : ''}
  </section>`;
}

function checkEditor(ctx, h, iso) {
  const e = ctx.state.entries[h.id]?.[iso];
  return `<section class="ed c-${h.color}" data-editor="${h.id}">
    <div class="ed-title"><span class="m-icon sm">${icon(h.icon)}</span><b>${esc(h.name)}</b></div>
    <div class="seg2"><button class="${e?.done === true ? 'on' : ''}" data-action="check-set" data-habit="${h.id}" data-iso="${iso}" data-val="1" aria-pressed="${e?.done === true}">Fatto</button><button class="${e?.done === false ? 'on late' : ''}" data-action="check-set" data-habit="${h.id}" data-iso="${iso}" data-val="0" aria-pressed="${e?.done === false}">Non fatto</button></div>
  </section>`;
}

export function sheetDay(ctx, iso, focus) {
  const { state, today } = ctx;
  const j = state.journeys.find((x) => iso >= x.start && iso <= E.journeyEnd(x));
  const num = j ? D.diffDays(j.start, iso) + 1 : null;
  const habits = E.activeHabits(state, iso);
  const ordered = focus ? [...habits.filter((h) => h.id === focus), ...habits.filter((h) => h.id !== focus)] : habits;
  const xp = E.xpForDay(state, iso, today);
  const info = E.dayInfo(state, iso, today);
  const sub = `${cap(D.formatDateLong(iso))}${iso === today ? ' · oggi' : ''}${num ? ` · giorno ${num}` : ''}`;
  return `${sheetHead(iso === today ? 'Oggi' : iso === D.addDays(today, -1) ? 'Ieri' : cap(D.formatDateShort(iso)), sub)}
    <div class="day-xp ${info.complete ? 'complete' : ''}"><span>${info.complete ? `${I.check}Giornata completa` : `${info.done} di ${info.total} abitudini`}</span><b>+${xp} XP</b></div>
    ${ordered.map((h) => (h.type === 'bedtime' ? sleepEditor(ctx, h, iso) : h.type === 'duration' ? durationEditor(ctx, h, iso) : checkEditor(ctx, h, iso))).join('')}
    <button class="btn btn-primary" data-action="close-sheet">Fatto</button>`;
}

// Timer immersivo: nero, luce smeraldo discreta, nessun XP o medaglia durante la sessione.
export function sheetTimer(ctx) {
  const { state, timer, today, c } = ctx;
  const h = S.habitById(state, 'read');
  const iso = timer?.iso || today;
  const goal = E.goalMinOn(h, iso);
  const already = S.entrySeconds(state.entries.read[iso]);
  const running = !!(timer && timer.since);
  const tot = E.journeyTotals(state, c);
  const journeySec = tot ? (c.blocks.filter((b) => b.journeyId === c.journey.id && b.kind !== 'maintenance').reduce((a, b) => a + (b.habits.read?.seconds || 0), 0)) : 0;
  const size = 248;
  const r = (size - 10) / 2;
  const circ = 2 * Math.PI * r;
  const sessionSec = timer ? N.timerSeconds(timer) : 0;
  const reached = already + sessionSec >= goal * 60;
  return `<div class="reader ${running ? 'is-running' : ''} ${timer ? 'has-session' : ''}">
    <div class="rd-top">
      <button class="rd-back" data-action="close-sheet" aria-label="${timer ? 'Chiudi: il timer continua' : 'Chiudi'}">${I.chevL}</button>
      <h2 id="sheet-title">Lettura</h2><span class="rd-spacer"></span>
    </div>
    <button class="rd-book" data-action="open-habit" data-id="read">${I.book}<span>${h.config.book ? esc(h.config.book) : 'Aggiungi il libro (facoltativo)'}</span>${I.chevR}</button>
    <div class="t-ring rd-ring ${reached ? 'reached' : ''}" role="timer" aria-label="Tempo di lettura">
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">
        <circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="7"/>
        <circle class="ring-bar fill-read-s" data-timer-ring data-goal="${goal * 60}" data-already="${already}" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="7" stroke-dasharray="${circ.toFixed(2)}" style="stroke-dashoffset:${(circ * (1 - Math.min(1, (already + sessionSec) / (goal * 60)))).toFixed(2)}" stroke-linecap="round" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>
      <div class="center"><span class="rd-ico">${I.bookOpen}</span><b data-timer>${N.clock(sessionSec)}</b><span class="rd-state" data-timer-label>${timerLabel(timer, reached, goal, already)}</span></div>
    </div>
    <div class="rd-controls">
      ${timer
        ? `<button class="rd-main" data-action="${running ? 'timer-pause' : 'timer-resume'}" aria-label="${running ? 'Metti in pausa' : 'Riprendi'}">${running ? I.pause : I.play}</button>
           <button class="btn btn-read rd-save" data-action="timer-finish">${I.check}Termina e salva</button>
           <button class="link center-link" data-action="timer-discard">Annulla la sessione</button>`
        : `<button class="rd-main go" data-action="timer-start" aria-label="Inizia a leggere">${I.play}</button>
           <p class="rd-hint">Puoi bloccare il telefono: il tempo continua.</p>
           ${already < goal * 60 ? `<button class="btn btn-ghost rd-save" data-action="quick-read" data-iso="${iso}">Ho già letto ${goal} minuti</button>` : ''}
           <button class="link center-link" data-action="open-day" data-iso="${iso}" data-focus="read">Inserisci i minuti a mano</button>`}
    </div>
    <div class="rd-stats">
      <div>${I.chart}<span>${iso === today ? 'Oggi' : cap(D.formatDateShort(iso))}</span><b data-live-min data-base="${already}">${minOf(already + sessionSec)} min</b></div>
      <div>${I.calendar}<span>Totali del percorso</span><b data-live-min data-base="${journeySec}">${minOf(journeySec + sessionSec)} min</b></div>
    </div>
  </div>`;
}

export function timerLabel(timer, reached, goal, already) {
  if (reached && timer) return `${I.check}<span>Obiettivo raggiunto</span>`;
  if (!timer) return already >= goal * 60 ? `${I.check}<span>Obiettivo di oggi raggiunto</span>` : `<span>Obiettivo ${goal} min</span>`;
  return timer.since ? '<span>In lettura</span>' : '<span>In pausa</span>';
}

export function sheetAchievement(ctx, id) {
  const { c, state, today } = ctx;
  const a = c.achievements.find((x) => x.id === id);
  if (!a) return '';
  const when = a.unlocked ? (state.meta.unlocked?.[id] || E.unlockDate(state, id, today)) : null;
  return `${sheetHead('Medaglia', '')}
    <div class="ach-detail ${a.unlocked ? 'on' : ''}"><div class="medal-big">${medal(a, 140)}</div>
      <h3>${esc(a.title)}</h3><p class="ad-req">${esc(a.desc)}</p>
      ${a.unlocked
        ? `<span class="chip chip-gold">${I.check}${when ? `Sbloccata ${D.formatDateLong(when)}` : 'Sbloccata'}</span>`
        : `<div class="ach-prog">${bar(`ad-${a.id}`, a.ratio, 'fill-gold', `Progresso: ${a.value} su ${a.target}`)}<span>${nf(a.value)} / ${nf(a.target)} · ${Math.round(a.ratio * 100)}%</span></div>`}
    </div>`;
}

export function sheetHabit(ctx, id) {
  const { state, today } = ctx;
  const h = S.habitById(state, id);
  if (!h) return '';
  if (h.type === 'bedtime') {
    return `${sheetHead('Sonno', 'A letto entro mezzanotte')}
      <div class="list">
        <div class="list-item"><span class="lbl">Obiettivo</span><span class="val">a letto entro le ${h.config.deadline}</span></div>
        <div class="list-item"><span class="lbl">Sera libera</span><span class="val">Sabato</span></div>
        <label class="list-item"><span class="lbl">Sveglia indicativa</span><input type="time" value="${h.config.wake}" data-change="wake" aria-label="Sveglia indicativa"></label>
        <div class="list-item"><span class="lbl">Ore di sonno<small>Obiettivo personale, facoltativo</small></span>
          <div class="mini-step"><button data-action="hours-goal" data-val="-0.5" aria-label="Meno mezz'ora">${I.minus}</button><b>${D.formatHours(h.config.hoursGoal)}</b><button data-action="hours-goal" data-val="0.5" aria-label="Più mezz'ora">${I.plus}</button></div></div>
        <div class="list-item"><span class="lbl">Routine serale<small>23:15 niente nuovi lavori · 23:30 chiudi i progetti · 23:45 preparati</small></span>${sw(h.config.routine, 'toggle-routine', 'Routine serale')}</div>
      </div>
      <p class="foot">La routine è una guida, non un obbligo: mostra un solo passaggio alla volta e non assegna né toglie XP.</p>
      <div class="section-head"><h2>Obiettivi settimanali</h2></div>
      <p class="foot left">Fase 1: 4 notti su 6 · fase 2: 5 · fase 3: 5 · fase 4: 6 su 6 · finale: 2 su 2. Non aumentano mai da soli.</p>`;
  }
  if (h.type === 'duration') {
    const goal = E.goalMinOn(h, today);
    const total = minOf(Object.values(state.entries[h.id] || {}).reduce((a, x) => a + S.entrySeconds(x), 0));
    return `${sheetHead(esc(h.name), `${nf(total)} minuti in tutto`)}
      <div class="list">
        <div class="list-item"><span class="lbl">Minimo giornaliero<small>Cambia solo da oggi in avanti: i giorni passati restano invariati</small></span>
          <div class="mini-step"><button data-action="goal-step" data-id="${h.id}" data-val="-5" aria-label="Meno 5 minuti">${I.minus}</button><b>${goal} min</b><button data-action="goal-step" data-id="${h.id}" data-val="5" aria-label="Più 5 minuti">${I.plus}</button></div></div>
        ${h.id === 'read' ? `<label class="list-item"><span class="lbl">Libro</span><input type="text" maxlength="120" placeholder="Titolo" value="${esc(h.config.book)}" data-change="book" enterkeyhint="done" aria-label="Titolo del libro"></label>` : ''}
      </div>
      <p class="foot">${h.id === 'read' ? 'L\'obiettivo non aumenta mai da solo: quando la lettura sarà consolidata, Mezzanotte ti proporrà un passo in più e deciderai tu.' : ''}</p>
      ${h.id !== 'read' ? `<div class="list"><button class="list-item danger" data-action="archive-habit" data-id="${h.id}"><span class="lbl">Archivia l'abitudine<small>Lo storico resta</small></span></button></div>` : ''}`;
  }
  return `${sheetHead(esc(h.name), habitRule(h, today))}
    <div class="list"><button class="list-item danger" data-action="archive-habit" data-id="${h.id}"><span class="lbl">Archivia l'abitudine<small>Lo storico resta</small></span></button></div>`;
}

export function sheetNewHabit(ctx) {
  const d = ctx.ui.draft;
  const icons = S.HABIT_ICONS.filter((x) => x !== 'moon' && x !== 'book');
  const colors = [['gold', 'oro'], ['sky', 'azzurro'], ['rose', 'rosa'], ['read', 'verde'], ['sleep', 'lavanda']];
  return `${sheetHead('Nuova abitudine', 'Una alla volta: meglio poche abitudini che reggono')}
    <div class="field"><label for="nh-name">Nome</label><input class="text-input" id="nh-name" type="text" maxlength="40" placeholder="Es. Allenamento" value="${esc(d.name)}" data-change="draft-name"></div>
    <div class="field"><label>Tipo</label><div class="seg2"><button class="${d.type === 'check' ? 'on' : ''}" data-action="draft" data-k="type" data-v="check">Fatto / non fatto</button><button class="${d.type === 'duration' ? 'on' : ''}" data-action="draft" data-k="type" data-v="duration">Minuti</button></div></div>
    ${d.type === 'duration' ? `<div class="field"><label>Minuti al giorno</label><div class="mini-step"><button data-action="draft-step" data-k="min" data-val="-5" aria-label="Meno">${I.minus}</button><b>${d.min} min</b><button data-action="draft-step" data-k="min" data-val="5" aria-label="Più">${I.plus}</button></div></div>` : ''}
    <div class="field"><label>Giorni a settimana</label><div class="mini-step"><button data-action="draft-step" data-k="perWeek" data-val="-1" aria-label="Meno">${I.minus}</button><b>${d.perWeek} su 7</b><button data-action="draft-step" data-k="perWeek" data-val="1" aria-label="Più">${I.plus}</button></div></div>
    <div class="field col"><label>Icona</label><div class="pick">${icons.map((i) => `<button class="pick-i ${d.icon === i ? 'on' : ''}" data-action="draft" data-k="icon" data-v="${i}" aria-label="Icona ${i}" aria-pressed="${d.icon === i}">${icon(i)}</button>`).join('')}</div></div>
    <div class="field col"><label>Colore</label><div class="pick">${colors.map(([col, name]) => `<button class="pick-c sw-${col} ${d.color === col ? 'on' : ''}" data-action="draft" data-k="color" data-v="${col}" aria-label="Colore ${name}" aria-pressed="${d.color === col}"></button>`).join('')}</div></div>
    <button class="btn btn-primary" data-action="create-habit">Aggiungi</button>`;
}

export function sheetReminders(ctx) {
  const r = ctx.state.settings.reminders;
  const sleep = S.habitById(ctx.state, 'sleep');
  return `${sheetHead('Promemoria', 'Gratuiti, affidabili, nativi di iOS')}
    <p class="note">Una web app su iPhone non può programmare notifiche locali senza un server esterno: Mezzanotte quindi non finge di farlo e non mostra notifiche finte. Le app di iOS lo fanno meglio, gratis e a telefono bloccato. Bastano due minuti.</p>
    <div class="guide">
      <div class="g-step"><span class="g-n">1</span><div><b>Routine serale con l'app Salute</b><p>Salute → Sfoglia → Sonno → Programma completo → orario di andare a letto <b>00:00</b>, sveglia <b>${sleep.config.wake}</b>. Imposta <b>Rilassamento: 45 minuti</b>: alle 23:15 iPhone attiva la modalità Riposo.</p></div></div>
      <div class="g-step"><span class="g-n">2</span><div><b>In alternativa, una sveglia</b><p>Orologio → Sveglie → + → <b>23:15</b> → Ripeti: tutti i giorni tranne sabato → Etichetta: <i>«Niente nuovi lavori»</i>.</p></div></div>
      <div class="g-step"><span class="g-n">3</span><div><b>Aprire Mezzanotte con un tocco</b><p>Comandi Rapidi → Automazione → + → Ora del giorno <b>23:30</b>, ogni giorno tranne sabato → Apri app → Safari, oppure aggiungi Mezzanotte al Dock.</p></div></div>
      <div class="g-step"><span class="g-n">4</span><div><b>Promemoria per la lettura</b><p>Promemoria → Nuovo → <i>«Leggi 5 minuti»</i> → Data e ora → <b>${r.reading}</b> → Ripeti: ogni giorno.</p>
        <label class="inline-time">Orario che preferisci <input type="time" value="${r.reading}" data-change="reading-reminder" aria-label="Orario del promemoria di lettura"></label></div></div>
    </div>`;
}

export function sheetCatchup(ctx) {
  const { state, today, ui } = ctx;
  const days = ui.away?.days || [];
  const sleepH = S.habitById(state, 'sleep');
  const readH = S.habitById(state, 'read');
  const rows = days.map((d) => {
    const ss = E.status(state, sleepH, d, today);
    const e = state.entries.sleep[d] || {};
    const rsec = S.entrySeconds(state.entries.read[d]);
    const goal = E.goalMinOn(readH, d);
    const rok = rsec >= goal * 60;
    return `<div class="cu-row"><b>${cap(D.formatDateShort(d))}</b>
      <div class="cu-acts">${ss === 'free' ? `<span class="chip chip-free">${I.minus}Libera</span>` : `<button class="mini ${e.ok === true ? 'on' : ''}" data-action="sleep-set" data-iso="${d}" data-val="1" aria-pressed="${e.ok === true}">${I.moon}In orario</button><button class="mini ${e.ok === false ? 'on late' : ''}" data-action="sleep-set" data-iso="${d}" data-val="0" aria-pressed="${e.ok === false}">Tardi</button>`}
      <button class="mini read ${rok ? 'on' : ''}" data-action="catchup-read" data-iso="${d}" aria-pressed="${rok}">${I.book}${rok ? `${minOf(rsec)} min` : 'Letto'}</button></div></div>`;
  }).join('');
  return `${sheetHead('Recupera', 'Registra solo quello che ricordi con certezza')}
    <div class="catchup">${rows || '<p class="muted">Nessun giorno da recuperare.</p>'}</div>
    <p class="foot left">Quello che non ricordi può restare vuoto: non toglie gli XP già guadagnati.</p>
    <button class="btn btn-primary" data-action="catchup-done">Fatto</button>`;
}

export function sheetSummary(ctx, sum) {
  const pctTxt = sum.consistency === null ? '—' : `${Math.round(sum.consistency * 100)}%`;
  const name = { sleep: 'A letto entro mezzanotte', read: 'Lettura quotidiana' };
  return `${sheetHead(`Bilancio del percorso ${sum.journey.id}`, `${D.formatRange(sum.from, sum.to)} · ${sum.days} giorni`)}
    <div class="sum-hero"><div class="sum-ring"><svg viewBox="0 0 132 132" width="132" height="132">${ring('sum', 132, 10, sum.consistency || 0, 'grad-mix')}</svg><div class="center"><b>${pctTxt}</b><span>costanza</span></div></div></div>
    <div class="tiles">
      <div class="tile"><div class="k">Notti in orario</div><div class="v c-sleep-t">${sum.nights}<small>/ ${sum.nightsEligible}</small></div>${sum.bonusNights || sum.exceptions ? `<div class="s">${sum.bonusNights ? `+${sum.bonusNights} di sabato` : ''}${sum.bonusNights && sum.exceptions ? ' · ' : ''}${sum.exceptions ? `${sum.exceptions} ${D.plural(sum.exceptions, 'eccezione', 'eccezioni')}` : ''}</div>` : ''}</div>
      <div class="tile"><div class="k">Minuti di lettura</div><div class="v c-read-t">${nf(sum.minutes)}</div></div>
      <div class="tile"><div class="k">Giorni di lettura</div><div class="v">${sum.readDays}<small>/ ${sum.days}</small></div></div>
      <div class="tile"><div class="k">Fasi riuscite</div><div class="v gold-txt">${sum.weeksAchieved}<small>/ ${sum.weeks.length}</small></div></div>
    </div>
    <div class="section-head"><h2>Abitudini costruite</h2></div>
    <div class="list">${['sleep', 'read'].map((id) => `<div class="list-item"><span class="li-icon ${sum.built.includes(id) ? 'c-gold' : 'c-muted'}">${sum.built.includes(id) ? I.check : I.clock}</span><span class="lbl">${name[id]}<small>${sum.built.includes(id) ? 'Costruita: rispettata in almeno 3 giorni su 4' : 'In costruzione: serve ancora un po\' di costanza'}</small></span></div>`).join('')}</div>
    ${sum.improvements.length ? `<div class="section-head"><h2>Dalla prima all'ultima settimana</h2></div>
    <div class="list">${sum.improvements.map((x) => `<div class="list-item"><span class="lbl">${x.label}</span><span class="val">${x.from}${x.unit} → <b>${x.to}${x.unit}</b></span></div>`).join('')}</div>` : ''}
    <div class="section-head"><h2>Prossimo percorso</h2></div>
    <section class="surface next-j"><b>${sum.next.title}</b><p>${sum.next.text}</p>
      <button class="btn btn-primary" data-action="start-next" data-plan="${sum.next.id}">Inizia da oggi</button></section>
    <p class="foot">Parte solo se lo scegli tu. Lo storico non viene mai cancellato: XP, livello e medaglie restano.</p>`;
}

export function sheetInstall(ctx) {
  return `${sheetHead(ctx.standalone ? 'App installata' : 'Installa su iPhone', '')}
    ${ctx.standalone ? '<p class="note">Stai già usando Mezzanotte dalla schermata Home, a schermo intero e anche offline.</p>' : `<div class="guide">
      <div class="g-step"><span class="g-n">1</span><div><b>Apri questa pagina in Safari</b></div></div>
      <div class="g-step"><span class="g-n">2</span><div><b>Tocca Condividi</b><p>Il quadrato con la freccia in basso.</p></div></div>
      <div class="g-step"><span class="g-n">3</span><div><b>Aggiungi alla schermata Home</b><p>Mezzanotte si aprirà a schermo intero e funzionerà anche senza connessione.</p></div></div></div>`}`;
}

const NEWS = (I0) => [
  [I0.moon, 'Sabato facoltativo, ma premiato', 'Resta libero. Se vai comunque a letto entro le 00:00: +20 XP, serie più lunga e giornata completa con la lettura.'],
  [I0.exc, 'Eccezione programmata', 'Una a settimana per compleanni, cene ed eventi: nessuna perdita, nessuna serie interrotta.'],
  [I0.bed, 'Sonno solo quando sei davvero a letto', '«A letto ora» chiede conferma e registra l\'orario reale. Niente più orari salvati in anticipo.'],
  [I0.clock, 'Routine serale, un passo alla volta', 'Dalle 23:15 un solo suggerimento utile, con i dettagli a portata di tocco.'],
  [I0.book, 'Timer al secondo', '4 minuti e 30 secondi non valgono più 5: contano i secondi effettivi, anche tra più sessioni.'],
  [I0.medal, 'Medaglie e livelli rinnovati', 'Metalli satinati e smalti, celebrazioni raggruppate in un\'unica schermata.'],
];

export function sheetWhatsNew(ctx) {
  return `${sheetHead(`Mezzanotte ${ctx.version}`, 'The Discipline Experience')}
    <div class="guide">${NEWS(I).map(([ic, t, p]) => `<div class="g-step"><span class="g-n">${ic}</span><div><b>${t}</b><p>${p}</p></div></div>`).join('')}
      <div class="g-step"><span class="g-n">${I.shield}</span><div><b>I tuoi dati</b><p>Migrati in sicurezza sul dispositivo, con una copia della versione precedente. Il percorso resta quello del 30 novembre.</p></div></div>
    </div>`;
}

// ---------- Celebrazioni ----------
// Una sola schermata per più eventi simultanei: risultato principale + dettagli secondari.
export function overlayCelebration(ctx, ev) {
  const { c, state } = ctx;
  const { main, extras } = ev;
  let art;
  let eyebrow;
  let title;
  let text;
  if (main.type === 'level') {
    art = `<div class="ov-emblem">${levelEmblem(main.level, 150, 'shield')}</div>`;
    eyebrow = 'Nuovo livello';
    title = esc(E.levelTitle(main.level));
    text = `${nf(c.xp.total)} XP guadagnati con abitudini reali, un giorno alla volta.`;
  } else if (main.type === 'phase') {
    const b = main.block;
    const p = E.PHASES[b.phase - 1];
    art = `<div class="ov-phase"><span>${b.phase <= 4 ? b.phase : I.mountain}</span></div>`;
    eyebrow = b.phase <= 4 ? `Fase ${b.phase} completata` : 'Finale completato';
    title = esc(p.name);
    text = Object.entries(b.habits).map(([hid, hp]) => `${hp.done}/${hp.target} ${unit(S.habitById(state, hid), hp.target)}`).join(' · ');
  } else {
    art = `<div class="ov-phase"><span>${I.mountain}</span></div>`;
    eyebrow = 'Percorso completato';
    title = '30 giorni';
    text = 'Hai mantenuto la parola data a te stesso. Il bilancio ti aspetta.';
  }
  const rows = extras.map((x) => {
    if (x.type === 'achievement') return `<li>${medal(x.a, 34)}<span><b>${esc(x.a.title)}</b><small>Medaglia sbloccata</small></span></li>`;
    if (x.type === 'goal') return `<li><span class="ov-ic c-${x.h.color}">${I.check}</span><span><b>${esc(x.h.name)}: ${x.hp.done} su ${x.hp.target}</b><small>Obiettivo settimanale · +${E.XP.weekGoal} XP</small></span></li>`;
    if (x.type === 'milestone') return `<li><span class="ov-ic c-read">${I.book}</span><span><b>${minLabel(x.m)} di lettura</b><small>Traguardo di lettura</small></span></li>`;
    if (x.type === 'level') return `<li><span class="ov-ic c-gold">${I.star}</span><span><b>Livello ${x.level} · ${esc(E.levelTitle(x.level))}</b><small>Nuovo livello</small></span></li>`;
    if (x.type === 'phase') return `<li><span class="ov-ic c-gold">${I.flag}</span><span><b>${esc(E.PHASES[x.block.phase - 1].name)}</b><small>Fase completata</small></span></li>`;
    return '';
  }).join('');
  return `<div class="ov-inner" role="document">
    ${art}
    <div class="eyebrow gold-txt">${eyebrow}</div>
    <h2 id="ov-title">${title}</h2>
    <p>${text}</p>
    ${rows ? `<ul class="ov-list" aria-label="Anche">${rows}</ul>` : ''}
    ${main.type === 'summary' ? '<button class="btn btn-gold" data-action="ov-summary">Vedi il bilancio</button><button class="btn btn-ghost" data-action="ov-close">Più tardi</button>' : '<button class="btn btn-gold" data-action="ov-close">Continua</button>'}
  </div>`;
}

// Notifica compatta (non blocca): un traguardo, oppure più traguardi raggruppati.
export function rewardToast(items, night = false) {
  if (items.length === 1 && !night) {
    const x = items[0];
    if (x.type === 'achievement') return `${medal(x.a, 44)}<span class="at-text"><small>Medaglia sbloccata</small><b>${esc(x.a.title)}</b></span>`;
    if (x.type === 'goal') return `<span class="gt-ring c-${x.h.color}"><i>${I.check}</i></span><span class="at-text"><small>Obiettivo settimanale · +${E.XP.weekGoal} XP</small><b>${esc(x.h.name)}: ${x.hp.done} su ${x.hp.target}</b></span>`;
    if (x.type === 'milestone') return `<span class="gt-ring c-read"><i>${I.book}</i></span><span class="at-text"><small>Traguardo di lettura</small><b>${minLabel(x.m)} di lettura in tutto</b></span>`;
  }
  const first = items[0];
  const lead = first.type === 'level' ? `Livello ${first.level} · ${esc(E.levelTitle(first.level))}`
    : first.type === 'phase' ? (first.block.phase <= 4 ? `Fase ${first.block.phase} completata` : 'Finale completato')
      : first.type === 'summary' ? 'Percorso completato'
        : `${items.length} nuovi traguardi`;
  const meds = items.filter((x) => x.type === 'achievement').slice(0, 3).map((x) => medal(x.a, 30)).join('');
  return `<span class="gt-ring c-gold"><i>${I.star}</i></span><span class="at-text"><small>${night ? 'Buonanotte · ne parliamo domani' : 'Traguardi raggiunti'}</small><b>${lead}</b></span>${meds ? `<span class="at-meds">${meds}</span>` : ''}`;
}

export function overlayWelcome(ctx) {
  const { state, c } = ctx;
  const j = c.journey;
  const trial = S.trialSummary(state);
  const upcoming = c.journeyState === 'upcoming';
  return `<div class="ov-inner welcome" role="document">
    <img class="ob-logo" src="icons/icon-180.png" alt="">
    <div class="eyebrow">Novità</div>
    <h2 id="ov-title">Mezzanotte ${ctx.version.split('.').slice(0, 2).join('.')}</h2>
    <div class="safe"><span>${I.shield}</span><p><b>Il tuo percorso è intatto.</b> ${upcoming ? 'Inizia' : 'È iniziato'} ${D.formatDateLong(j.start)} e termina il ${D.formatDayMonth(E.journeyEnd(j))}. Registrazioni, XP e medaglie sono stati conservati.</p></div>
    ${trial && trial.days ? `<div class="safe neutral"><span>${I.info}</span><p>I ${trial.days} ${D.plural(trial.days, 'giorno', 'giorni')} di prova restano conservati a parte.</p></div>` : ''}
    <ul class="wel-list">${NEWS(I).slice(0, 3).map(([ic, t]) => `<li>${ic}<span>${t}</span></li>`).join('')}</ul>
    <button class="btn btn-primary" data-action="ov-close">Continua</button></div>`;
}

export function sheetWeek(ctx, key) {
  const { state, c, today } = ctx;
  const b = c.blocks.find((x) => x.key === key);
  if (!b) return '';
  const xp = E.blockXp(state, b, today);
  const days = D.rangeISO(b.from, D.minISO(b.to, today));
  const beds = days.map((d) => state.entries.sleep[d]?.bed).filter(Boolean).map(D.bedtimeOffset);
  const full = days.filter((d) => E.dayInfo(state, d, today).complete).length;
  const rows = Object.entries(b.habits).map(([hid, hp]) => {
    const h = S.habitById(state, hid);
    return `<div class="list-item"><span class="li-icon c-${h.color}">${icon(h.icon)}</span><span class="lbl">${esc(h.name)}<small>${hp.done} su ${hp.target} ${unit(h, hp.target)}${h.type === 'duration' ? ` · ${hp.minutes} min` : ''}</small></span>${hp.ok ? `<span class="chip chip-done">${I.check}Raggiunto</span>` : `<span class="val">${hp.done}/${hp.target}</span>`}</div>`;
  }).join('');
  const marks = D.rangeISO(b.from, b.to).map((d) => {
    const m = dayMark(ctx, d);
    return `<span class="wmd ${m.cls}"><small aria-hidden="true">${D.WEEKDAYS_INITIAL[D.weekday(d)]}</small><span class="wm-dot" aria-hidden="true">${m.glyph}</span><span class="sr">${esc(m.text)}</span></span>`;
  }).join('');
  const missing = Object.entries(b.habits).filter(([, hp]) => !hp.ok);
  const note = b.achieved
    ? 'Tutti gli obiettivi raggiunti. Il margine che hai creato conta quanto i giorni perfetti.'
    : b.timing === 'current'
      ? `Settimana in corso: ${b.daysLeft === 1 ? 'resta un giorno' : `restano ${b.daysLeft} giorni`}.`
      : `Hai fatto ${missing.map(([hid, hp]) => `${hp.done} su ${hp.target} ${unit(S.habitById(state, hid), hp.target)}`).join(' e ')}. Ogni giorno fatto resta nella costanza: la settimana nuova riparte da zero.`;
  return `${sheetHead(`${blockLabel(b)}${b.phase ? ` · ${phaseName(b)}` : ''}`, `${D.formatRange(b.from, b.to)}`)}
    <div class="wm-days sheet-days" style="--n:${D.diffDays(b.from, b.to) + 1}">${marks}</div>
    <div class="wk-hero ${b.achieved ? 'won' : ''}"><div class="sum-ring"><svg viewBox="0 0 120 120" width="120" height="120">${ring(`wk-${b.key}`, 120, 10, b.consistency || 0, b.achieved ? 'gold' : 'grad-mix')}</svg><div class="center"><b>${b.consistency === null ? '—' : `${Math.round(b.consistency * 100)}%`}</b><span>costanza</span></div></div>
      <div class="wk-stats"><div><b class="gold-txt">+${nf(xp)}</b><span>XP</span></div><div><b>${full}</b><span>${D.plural(full, 'giornata completa', 'giornate complete')}</span></div><div><b>${beds.length >= 2 ? D.offsetToTime(beds.reduce((x, y) => x + y, 0) / beds.length) : '—'}</b><span>ora media a letto</span></div></div></div>
    <div class="list">${rows}</div>
    ${sleepWeekNote(b.habits.sleep) ? `<p class="ph-note">${sleepWeekNote(b.habits.sleep)}</p>` : ''}
    <p class="foot left">${note}</p>`;
}

// ---------- Primo avvio ----------
export function onboarding(ctx) {
  const hint = ctx.ios && !ctx.standalone
    ? `<p class="install-hint">Per installarla: in Safari tocca ${I.share} <b>Condividi</b>, poi <b>Aggiungi alla schermata Home</b>.</p>`
    : '';
  return `<div class="onboarding" id="onboarding"><div class="inner">
    <img class="ob-logo" src="icons/icon-180.png" alt="">
    <h1 class="ob-title">MEZZANOTTE</h1>
    <p class="ob-sub">Un sistema per costruire disciplina, una sera alla volta.</p>
    <div class="ob-rules">
      <div class="ob-rule c-sleep"><span class="m-icon">${I.moon}</span><div><b>A letto entro mezzanotte</b><span>Il sabato sera è libero. Conta quando vai a letto, non quando ti addormenti.</span></div></div>
      <div class="ob-rule c-read"><span class="m-icon">${I.book}</span><div><b>Almeno 5 minuti di lettura</b><span>Un tocco, oppure il timer. L'obiettivo non sale mai senza il tuo consenso.</span></div></div>
      <div class="ob-rule c-gold"><span class="m-icon">${I.target}</span><div><b>30 giorni, 4 fasi e un finale</b><span>Obiettivi realistici che crescono: 4 → 5 → 5 → 6 notti, 4 → 5 → 6 → 6 letture.</span></div></div>
    </div>
    <div class="ob-date"><label for="ob-start">Primo giorno</label><input id="ob-start" type="date" value="${ctx.today}"></div>
    <button class="btn btn-primary" data-action="start">Inizia il percorso</button>
    <button class="btn btn-ghost" data-action="import">Ripristina un backup</button>
    ${hint}
    <input type="file" id="import-file" accept="application/json,.json,text/plain" hidden>
  </div></div>`;
}
