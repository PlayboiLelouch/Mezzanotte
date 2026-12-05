// Test 4.1: sabato facoltativo ma premiato, eccezione programmata (una a settimana),
// coerenza di XP, serie, obiettivi settimanali, calendario e backup. Eseguiti in più fusi orari.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../site/js/core.js';
import * as S from '../site/js/store.js';
import * as E from '../site/js/engine.js';
import * as N from '../site/js/evening.js';
import * as M from '../site/js/messages.js';
import * as V from '../site/js/views.js';

const START = '2026-11-30'; // percorso ufficiale
const official = () => S.startJourney(S.createState(), START);
const log = (s, list) => list.reduce((st, [hid, iso, patch]) => S.setEntry(st, hid, iso, patch), s);
const sleepH = (s) => S.habitById(s, 'sleep');
const st = (s, iso, today) => E.status(s, sleepH(s), iso, today);
const at = (iso, hm) => {
  const [y, m, d] = iso.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi);
};
const block = (c, iso) => c.blocks.find((b) => iso >= b.from && iso <= b.to);

// settimana 1 (30 nov – 6 dic): notti lun–ven in orario, sabato 5 dicembre da provare
function weekOne() {
  let s = official();
  for (const d of ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']) s = S.setEntry(s, 'sleep', d, { bed: '23:30' });
  return s;
}

// ---------- Sabato ----------
test('sabato completato: +20 XP, statistiche, traguardi, serie più lunga, giornata completa con la lettura', () => {
  let s = weekOne();
  const today = '2026-12-06';
  const before = E.compute(s, today);
  assert.equal(st(s, '2026-12-05', today), 'free');
  s = S.setEntry(s, 'sleep', '2026-12-05', { bed: '23:50' });
  assert.equal(st(s, '2026-12-05', today), 'done');
  const after = E.compute(s, today);
  assert.equal(after.xp.total - before.xp.total, E.XP.habit);
  assert.equal(after.metrics.sleepDone, before.metrics.sleepDone + 1);
  assert.equal(after.streaks.sleep.current, before.streaks.sleep.current + 1); // la serie si allunga
  // con la lettura: bonus della giornata completa
  const withRead = E.compute(S.setEntry(s, 'read', '2026-12-05', { sec: 300 }), today);
  assert.equal(withRead.xp.total - after.xp.total, E.XP.habit + E.XP.fullDay);
  assert.equal(E.dayInfo(S.setEntry(s, 'read', '2026-12-05', { sec: 300 }), '2026-12-05', today).complete, true);
  // l'obiettivo settimanale non include il sabato: 5 notti richieste su 6, il sabato è un extra
  const b = block(after, '2026-12-05');
  assert.equal(b.habits.sleep.target, 4);
  assert.equal(b.habits.sleep.done, 5);
  assert.equal(b.habits.sleep.bonus, 1);
  assert.equal(b.habits.sleep.eligible, 6);
});

test('sabato libero: tardi o nulla registrato non è un fallimento e non interrompe la serie', () => {
  const s0 = weekOne();
  const today = '2026-12-07';
  const late = S.setEntry(s0, 'sleep', '2026-12-05', { bed: '01:30' });
  const sunday = (s) => S.setEntry(s, 'sleep', '2026-12-06', { bed: '23:40' });
  for (const s of [s0, late]) {
    assert.equal(st(s, '2026-12-05', today), 'free');
    const c = E.compute(sunday(s), today);
    assert.equal(c.streaks.sleep.current, 6); // lun–ven + domenica: il sabato non rompe nulla
    assert.equal(c.xp.habits, E.compute(sunday(s0), today).xp.habits);
  }
  // giornata del sabato completa con la sola lettura, come prima
  const r = S.setEntry(late, 'read', '2026-12-05', { sec: 300 });
  assert.equal(E.dayInfo(r, '2026-12-05', today).complete, true);
});

test('sabato dopo mezzanotte: registrazione di domenica alle 00:30 resta sulla notte di sabato', () => {
  const b = N.bedNow(at('2026-12-06', '00:30'));
  assert.equal(b.iso, '2026-12-05');
  assert.equal(b.ok, false);
  let s = S.setEntry(weekOne(), 'sleep', b.iso, { bed: b.time });
  assert.equal(st(s, '2026-12-05', '2026-12-06'), 'free');
  const ok = N.bedNow(at('2026-12-06', '00:00'));
  s = S.setEntry(s, 'sleep', ok.iso, { bed: ok.time });
  assert.equal(st(s, '2026-12-05', '2026-12-06'), 'done');
});

// ---------- Eccezione programmata ----------
test('eccezione: notte esclusa dalle richieste, nessun XP, serie intatta, lettura invariata', () => {
  let s = official();
  const today = '2026-12-08'; // martedì della settimana 2 (obiettivo 5/6)
  s = log(s, [['sleep', '2026-12-07', { bed: '23:40' }], ['sleep', '2026-12-08', { bed: '23:30' }]]);
  assert.equal(E.exceptionCheck(s, '2026-12-09', today).ok, true);
  s = S.setException(s, '2026-12-09', 'Cena');
  assert.deepEqual(s.entries.sleep['2026-12-09'], { exc: true, note: 'Cena' });
  const c = E.compute(s, today);
  const b = block(c, '2026-12-09');
  assert.equal(b.habits.sleep.eligible, 5);
  assert.equal(b.habits.sleep.target, 5); // ancora raggiungibile: target originale
  assert.equal(b.habits.sleep.reducedFrom, null);
  assert.equal(b.habits.sleep.excused, 1);
  assert.equal(b.habits.read.target, 5); // lettura invariata
  // la sera dell'eccezione e il giorno dopo
  const t2 = '2026-12-10';
  const s2 = S.setEntry(S.setEntry(s, 'sleep', '2026-12-10', { bed: '23:20' }), 'read', '2026-12-09', { sec: 300 });
  assert.equal(st(s2, '2026-12-09', t2), 'excused');
  const c2 = E.compute(s2, t2);
  assert.equal(c2.streaks.sleep.current, 3); // lun, mar, (eccezione), gio
  assert.equal(E.xpForDay(s2, '2026-12-09', t2), E.XP.habit + E.XP.fullDay); // solo lettura + giornata completa, niente sonno
  // XP già accumulati invariati
  const plain = E.compute(S.setEntry(log(official(), [['sleep', '2026-12-07', { bed: '23:40' }], ['sleep', '2026-12-08', { bed: '23:30' }]]), 'sleep', '2026-12-10', { bed: '23:20' }), t2);
  assert.equal(c2.xp.habits - E.XP.habit, plain.xp.habits); // differenza = solo la lettura del 9
});

test('eccezione: target adattato solo se diventa impossibile (fase 4: 6/6 → 5/5; finale 2/2 → 1/1)', () => {
  let s = official();
  s = S.setException(s, '2026-12-23');
  const c = E.compute(s, '2026-12-21');
  const b = block(c, '2026-12-23');
  assert.equal(b.habits.sleep.target, 5);
  assert.equal(b.habits.sleep.reducedFrom, 6);
  assert.match(V.sleepWeekNote(b.habits.sleep), /adattato da 6 a 5 notti/);
  s = S.setException(s, '2026-12-28');
  const fin = E.compute(s, '2026-12-28').blocks.find((x) => x.kind === 'final');
  assert.equal(fin.habits.sleep.target, 1);
  assert.equal(fin.habits.sleep.reducedFrom, 2);
  assert.equal(E.journeyTotals(s, E.compute(s, '2026-12-28')).nightsTarget, 22 - 2);
});

test('eccezione: massimo una a settimana, in anticipo, mai passata, mai di sabato o già registrata', () => {
  let s = official();
  const today = '2026-12-08';
  assert.equal(E.exceptionCheck(s, '2026-12-07', today).ok, false); // passata
  assert.equal(E.exceptionCheck(s, '2026-12-12', today).ok, false); // sabato
  assert.equal(E.exceptionCheck(s, '2026-12-16', today).ok, true); // programmabile in anticipo
  s = S.setException(s, '2026-12-10', 'Compleanno');
  const second = E.exceptionCheck(s, '2026-12-11', today);
  assert.equal(second.ok, false);
  assert.match(second.reason, /Massimo una a settimana/);
  assert.equal(E.exceptionCheck(s, '2026-12-14', today).ok, true); // settimana successiva
  s = S.setEntry(s, 'sleep', '2026-12-08', { bed: '23:00' });
  assert.equal(E.exceptionCheck(s, '2026-12-08', '2026-12-08').ok, false); // già registrata
});

test('eccezione: annullamento e «vado comunque a letto in orario»', () => {
  let s = S.setException(official(), '2026-12-09', 'Evento');
  const today = '2026-12-09';
  // annullata: la notte torna normale e il target torna quello originale
  const back = S.clearException(s, '2026-12-09');
  assert.equal(back.entries.sleep['2026-12-09'], undefined);
  assert.equal(st(back, '2026-12-09', today), 'pending');
  assert.equal(block(E.compute(back, today), '2026-12-09').habits.sleep.eligible, 6);
  // a letto in orario la sera dell'eccezione: l'eccezione decade, +20 XP
  const before = E.compute(s, '2026-12-10').xp.total;
  const b = N.bedNow(at('2026-12-09', '23:45'));
  const ok = S.setEntry(s, 'sleep', b.iso, { bed: b.time });
  assert.equal(ok.entries.sleep['2026-12-09'].exc, undefined);
  assert.equal(st(ok, '2026-12-09', '2026-12-10'), 'done');
  assert.equal(E.compute(ok, '2026-12-10').xp.total - before, E.XP.habit);
  // dopo mezzanotte (00:40 di giovedì): resta un'eccezione, nessuna penalità
  const lateB = N.bedNow(at('2026-12-10', '00:40'));
  assert.equal(lateB.iso, '2026-12-09');
  const late = S.setEntry(s, 'sleep', lateB.iso, { bed: lateB.time });
  assert.equal(st(late, '2026-12-09', '2026-12-10'), 'excused');
  assert.equal(late.entries.sleep['2026-12-09'].bed, '00:40');
  assert.equal(E.compute(late, '2026-12-10').xp.total, before);
});

test('eccezione e sabato: backup, bilancio, calendario e storico coerenti', () => {
  let s = weekOne();
  s = S.setEntry(s, 'sleep', '2026-12-05', { bed: '23:55' });
  s = S.setException(s, '2026-12-09', 'Festività');
  const back = S.importPayload(S.exportPayload(s));
  assert.deepEqual(back.entries.sleep['2026-12-09'], { exc: true, note: 'Festività' });
  assert.deepEqual(back.entries.sleep['2026-12-05'], { ok: true, bed: '23:55' });
  const today = '2026-12-30';
  const sum = E.journeySummary(s, s.journeys[0], today);
  assert.equal(sum.bonusNights, 1);
  assert.equal(sum.exceptions, 1);
  assert.ok(sum.nights <= sum.nightsEligible);
  // copia 1.x: l'eccezione non diventa un «fatto»
  assert.equal(S.toV1(s).days['2026-12-09']?.sleep, undefined);
  // rendering
  const now = at('2026-12-10', '10:00');
  const c = E.compute(s, '2026-12-10');
  const x = { state: s, c, today: '2026-12-10', now, ui: { progressTab: 'calendar', calMonth: { y: 2026, m: 11 }, historyLimit: 45, routineOpen: false, excDraft: { iso: '2026-12-16', note: 'Cena' } }, timer: null, proposals: [], message: null, standalone: true, ios: true, swReady: true, version: '4.1.0', hapticNote: '', systemReduce: false };
  const cal = V.viewProgress(x);
  assert.match(cal, /Mercoledì 9 dicembre[^"]*sonno: eccezione programmata/);
  assert.match(cal, /Sabato 5 dicembre[^"]*sonno: in orario anche di sabato \(bonus\)/);
  assert.match(cal, /s-excused/);
  const hist = V.viewProgress({ ...x, ui: { ...x.ui, progressTab: 'history' } });
  assert.match(hist, /Eccezione · Festività/);
  assert.match(hist, /23:55 · bonus/);
  const exc = V.sheetException(x);
  assert.match(exc, /Programma per/);
  assert.match(exc, /L'obiettivo di quella settimana resta 5 notti su 5 disponibili/);
  assert.doesNotMatch(exc + cal + hist, /undefined|NaN/);
});

test('Home: sabato facoltativo e sera dell\'eccezione senza appesantire', () => {
  let s = weekOne();
  const mk = (st0, now) => {
    const today = D.logicalToday(now);
    const c = E.compute(st0, today);
    return V.viewToday({ state: st0, c, today, now, ui: { routineOpen: false }, timer: null, proposals: [], message: M.topMessage(st0, c, now), standalone: true, ios: true, swReady: true, version: '4.1.0', hapticNote: '', systemReduce: false });
  };
  const sat = mk(s, at('2026-12-05', '22:30'));
  assert.match(sat, /Serata libera/);
  assert.match(sat, /act-tonal-sleep" data-action="bed-ask"/); // facoltativo: mai l'azione dominante
  assert.match(sat, /Facoltativo: entro le 00:00 vale \+20 XP/);
  assert.doesNotMatch(sat, /routine-card/);
  s = S.setEntry(s, 'sleep', '2026-12-05', { bed: '23:30' });
  const satDone = mk(s, at('2026-12-05', '23:31'));
  assert.match(satDone, /Bonus/);
  assert.match(satDone, /Anche nel giorno libero/);
  s = S.setException(s, '2026-12-09', 'Cena');
  const exc = mk(s, at('2026-12-09', '23:20'));
  assert.match(exc, /Serata speciale · Cena/);
  assert.match(exc, /chip-exc/);
  assert.match(exc, /Vado a letto in orario/);
  assert.doesNotMatch(exc, /routine-card/);
  assert.match(V.bedNote(at('2026-12-09', '23:20'), s), /l'eccezione programmata si annulla/);
  assert.match(V.bedNote(at('2026-12-05', '23:20'), s), /vale comunque \+20 XP/);
});
