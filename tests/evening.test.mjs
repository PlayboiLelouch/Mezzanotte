// Test 4.0: registrazione esplicita del sonno, convenzione della mezzanotte, routine serale,
// timer al secondo, XP senza duplicazioni e rendering di tutte le schermate (senza browser).
// Eseguiti anche con fusi orari diversi (vedi package.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../site/js/core.js';
import * as S from '../site/js/store.js';
import * as E from '../site/js/engine.js';
import * as N from '../site/js/evening.js';
import * as M from '../site/js/messages.js';
import * as V from '../site/js/views.js';
import { medal, levelEmblem, finish } from '../site/js/medals.js';

const at = (iso, hm) => {
  const [y, m, d] = iso.split('-').map(Number);
  const [h, mi] = hm.split(':').map(Number);
  return new Date(y, m - 1, d, h, mi, 0, 0);
};
const START = '2026-11-30'; // percorso ufficiale: lunedì 30 novembre 2026
const official = () => S.startJourney(S.createState(), START);
const sleepH = (s) => S.habitById(s, 'sleep');
const readH = (s) => S.habitById(s, 'read');

// ---------- Convenzione della mezzanotte ----------
test('«A letto ora»: notte logica e orario reale (21:40, 23:59, 00:00, 00:01, 04:59, 05:00)', () => {
  assert.deepEqual(N.bedNow(at('2026-12-09', '21:40')), { iso: '2026-12-09', time: '21:40', ok: true });
  assert.deepEqual(N.bedNow(at('2026-12-09', '23:59')), { iso: '2026-12-09', time: '23:59', ok: true });
  assert.deepEqual(N.bedNow(at('2026-12-10', '00:00')), { iso: '2026-12-09', time: '00:00', ok: true });
  assert.deepEqual(N.bedNow(at('2026-12-10', '00:01')), { iso: '2026-12-09', time: '00:01', ok: false });
  assert.deepEqual(N.bedNow(at('2026-12-10', '04:59')), { iso: '2026-12-09', time: '04:59', ok: false });
  // alle 5:00 cambia il giorno logico: la notte di ieri non si tocca più per errore
  assert.equal(N.bedNow(at('2026-12-10', '05:00')).iso, '2026-12-10');
});

test('sonno: lo stato deriva dall\'orario confermato, stesso esito in calendario, XP e backup', () => {
  let s = official();
  const iso = '2026-12-09'; // mercoledì
  const before = E.compute(s, '2026-12-10').xp.total;
  // tocco anticipato senza conferma: nessuna scrittura (l'app apre solo la scheda) → nessun dato, nessun XP
  assert.equal(s.entries.sleep[iso], undefined);
  // conferma reale alle 21:40
  const b = N.bedNow(at(iso, '21:40'));
  s = S.setEntry(s, 'sleep', b.iso, { bed: b.time });
  assert.equal(E.status(s, sleepH(s), iso, '2026-12-10'), 'done');
  const after = E.compute(s, '2026-12-10').xp.total;
  assert.equal(after - before, E.XP.habit);
  // ripetere la conferma non duplica gli XP
  s = S.setEntry(s, 'sleep', b.iso, { bed: b.time });
  assert.equal(E.compute(s, '2026-12-10').xp.total, after);
  // 00:01 è in ritardo, 00:00 in orario
  s = S.setEntry(s, 'sleep', iso, { bed: '00:01' });
  assert.equal(E.status(s, sleepH(s), iso, '2026-12-10'), 'missed');
  assert.equal(E.compute(s, '2026-12-10').xp.total, before);
  s = S.setEntry(s, 'sleep', iso, { bed: '00:00' });
  assert.equal(E.status(s, sleepH(s), iso, '2026-12-10'), 'done');
  // annullamento: si torna allo stato precedente
  s = S.setEntry(s, 'sleep', iso, { ok: null, bed: null, hours: null });
  assert.equal(s.entries.sleep[iso], undefined);
  // il backup conserva orario ed esito
  s = S.setEntry(s, 'sleep', iso, { bed: '23:38' });
  const back = S.importPayload(S.exportPayload(s));
  assert.deepEqual(back.entries.sleep[iso], s.entries.sleep[iso]);
});

test('sabato sera libero anche se registrato domenica prima delle 5:00', () => {
  let s = official();
  const b = N.bedNow(at('2026-12-06', '01:30')); // domenica 6, ore 1:30 → notte di sabato 5
  assert.equal(b.iso, '2026-12-05');
  assert.equal(b.ok, false);
  s = S.setEntry(s, 'sleep', b.iso, { bed: b.time });
  assert.equal(E.status(s, sleepH(s), '2026-12-05', '2026-12-06'), 'free');
  // domenica sera torna a contare
  assert.equal(E.status(s, sleepH(s), '2026-12-06', '2026-12-06'), 'pending');
});

test('nessuna dichiarazione del futuro', () => {
  const t = '2026-12-09';
  // di giorno la notte di oggi è in attesa
  assert.equal(N.isFutureBedtime(t, '22:30', at(t, '10:00')), true);
  assert.equal(N.isFutureBedtime(t, '23:00', at(t, '21:40')), true);
  assert.equal(N.isFutureBedtime(t, '21:30', at(t, '21:40')), false);
  assert.equal(N.isFutureBedtime(t, '23:50', at('2026-12-10', '00:30')), false);
  assert.equal(N.isFutureBedtime(t, '01:00', at('2026-12-10', '00:30')), true);
  assert.equal(N.isFutureBedtime('2026-12-08', '23:00', at(t, '10:00')), false);
  assert.equal(N.isFutureBedtime('2026-12-10', '22:00', at(t, '23:00')), true);
  // «entro mezzanotte» per stanotte solo con la conferma; «dopo» solo a mezzanotte passata
  assert.equal(N.canDeclare(t, true, at(t, '21:40')), false);
  assert.equal(N.canDeclare(t, false, at(t, '23:50')), false);
  assert.equal(N.canDeclare(t, false, at('2026-12-10', '00:20')), true);
  assert.equal(N.canDeclare('2026-12-08', true, at(t, '10:00')), true);
  assert.equal(N.canDeclare('2026-12-10', true, at(t, '10:00')), false);
});

// ---------- Routine serale ----------
test('routine serale: un solo passaggio alla volta', () => {
  const d = '2026-12-09';
  const r = (hm, o) => N.routineStep(at(d, hm), o);
  assert.equal(r('21:00').id, 'before');
  assert.equal(r('21:00').title, 'Routine serale tra 2 ore e 15 minuti');
  assert.equal(r('23:14').title, 'Routine serale tra 1 minuto');
  assert.equal(r('22:15').title, 'Routine serale tra 1 ora');
  assert.equal(r('23:15').title, 'Non iniziare nuovi lavori');
  assert.equal(r('23:29').id, 'stop');
  assert.equal(r('23:30').title, 'Chiudi i progetti');
  assert.equal(r('23:30').sub, 'Annota da dove ripartire domani.');
  assert.equal(r('23:44').id, 'close');
  assert.equal(r('23:45').title, 'Preparati per dormire');
  assert.match(r('23:45', { readDone: false }).sub, /5 minuti/);
  assert.doesNotMatch(r('23:45', { readDone: true }).sub, /lettura|bastano/);
  assert.equal(N.routineStep(at('2026-12-10', '00:30')).title, 'Riposa adesso. Domani riparti');
  // dopo mezzanotte nessun invito a leggere: prima il sonno
  assert.doesNotMatch(N.routineStep(at('2026-12-10', '00:30'), { readDone: false }).sub, /lettura|bastano/);
  assert.equal(r('23:40', { free: true }).title, 'Serata libera');
  assert.equal(r('23:40', { bedDone: true }).id, 'done');
  assert.equal(r('23:20', { enabled: false }).card, false);
  assert.equal(r('23:20').card, true);
  assert.equal(r('22:00').card, false);
});

// ---------- Timer di lettura ----------
test('timer: tempo dai timestamp, pausa, ripresa, secondi effettivi', () => {
  const t0 = 1_000_000;
  let t = { habit: 'read', iso: '2026-12-09', acc: 0, since: t0 };
  assert.equal(N.timerSeconds(t, t0 + 4 * 60_000 + 30_000), 270);
  t = N.pauseTimer(t, t0 + 120_000); // pausa dopo 2 minuti (anche a schermo bloccato)
  assert.equal(N.timerSeconds(t, t0 + 999_999), 120);
  t = N.resumeTimer(t, t0 + 500_000);
  assert.equal(N.timerSeconds(t, t0 + 650_000), 270);
  assert.equal(N.clock(340), '05:40');
  assert.equal(N.clock(3725), '1:02:05');
  assert.equal(N.secLabel(270), '4 min 30 s');
  assert.equal(N.secLabel(300), '5 min');
  // cambio del giorno logico durante la lettura
  assert.equal(N.timerCrossesDay({ iso: '2026-12-09' }, at('2026-12-10', '04:30')), false);
  assert.equal(N.timerCrossesDay({ iso: '2026-12-09' }, at('2026-12-10', '05:00')), true);
});

test('lettura: 4 min 30 s non bastano, due sessioni da 2:30 sì; il tocco rapido non somma', () => {
  let s = official();
  const iso = '2026-12-09';
  s = S.setEntry(s, 'read', iso, { sec: 270 });
  assert.equal(E.status(s, readH(s), iso, iso), 'pending');
  s = S.setEntry(s, 'read', iso, { sec: 150 });
  s = S.setEntry(s, 'read', iso, { sec: S.entrySeconds(s.entries.read[iso]) + 150 });
  assert.equal(s.entries.read[iso].sec, 300);
  assert.equal(E.status(s, readH(s), iso, iso), 'done');
  const xp = E.compute(s, iso).xp.total;
  // «Ho letto 5 minuti» ripetuto: porta al massimo all'obiettivo, mai oltre
  const quick = (st) => S.setEntry(st, 'read', iso, { sec: Math.max(S.entrySeconds(st.entries.read[iso]), 300) });
  s = quick(quick(s));
  assert.equal(s.entries.read[iso].sec, 300);
  assert.equal(E.compute(s, iso).xp.total, xp);
  // correzione: gli XP si ricalcolano
  s = S.setEntry(s, 'read', iso, { sec: 120 });
  assert.equal(E.compute(s, iso).xp.total, xp - E.XP.habit);
});

// ---------- Fase finale e totali ----------
test('fase finale di due giorni e totali del percorso 22/23/115', () => {
  const s = official();
  const c = E.compute(s, '2026-12-28');
  const fin = c.blocks.find((b) => b.kind === 'final');
  assert.equal(fin.from, '2026-12-28');
  assert.equal(fin.to, '2026-12-29');
  assert.deepEqual([fin.targets.sleep, fin.targets.read], [2, 2]);
  const tot = E.journeyTotals(s, c);
  assert.deepEqual([tot.nightsTarget, tot.readsTarget, tot.minutesTarget], [22, 23, 115]);
});

// ---------- Medaglie ----------
test('medaglie: 14 identificatori invariati, finiture distinte, oro per i traguardi principali', () => {
  const ids = ['primo-passo', 'prima-giornata', 'tre-notti', 'sette-letture', 'prima-settimana', 'ora-di-lettura', 'dieci-giornate', 'ripartenza', 'settimana-sonno', 'quattro-settimane', 'trenta-giorni', 'dieci-ore', 'cinquanta-notti', 'cento-giornate'];
  assert.deepEqual(E.ACHIEVEMENTS.map((a) => a.id), ids);
  const golds = E.ACHIEVEMENTS.filter((a) => finish(a.medal.material).metal === 'gold').map((a) => a.id);
  assert.ok(golds.includes('trenta-giorni') && golds.includes('prima-settimana'));
  assert.ok(!golds.includes('primo-passo'));
  assert.equal(finish('bronze').metal, 'copper'); // chiavi 3.1 ancora leggibili
  const html = medal({ ...E.ACHIEVEMENTS[0], unlocked: false, ratio: 0.5 }, 60);
  assert.match(html, /mt-locked/);
  assert.match(levelEmblem(3, 60), /3<\/text>/);
});

// ---------- Rendering di tutte le schermate (nessun browser) ----------
function ctxAt(state, now, extra = {}) {
  const today = D.logicalToday(now);
  const c = E.compute(state, today);
  return {
    state, c, today, now,
    ui: { tab: 'today', progressTab: 'overview', calMonth: { y: now.getFullYear(), m: now.getMonth() }, historyLimit: 45, away: null, draft: { name: '', type: 'check', min: 10, perWeek: 4, icon: 'run', color: 'gold' }, routineOpen: true },
    timer: null, proposals: E.proposals(state, c), message: M.topMessage(state, c, now),
    standalone: true, ios: true, swReady: true, version: '4.0.0', hapticNote: '', systemReduce: false, ...extra,
  };
}
function tenDays() {
  let s = official();
  for (let i = 0; i < 9; i++) {
    const d = D.addDays(START, i);
    if (i % 4 !== 3) s = S.setEntry(s, 'sleep', d, { bed: i % 3 ? '23:40' : '00:15' });
    if (i !== 2) s = S.setEntry(s, 'read', d, { sec: 300 + i * 70 });
  }
  return s;
}

test('tutte le schermate e le schede si generano senza errori (preparazione, giorno 1, giorno 10, notte, finale)', () => {
  const scenes = [
    [official(), at('2026-11-28', '10:00')],
    [official(), at('2026-11-30', '08:30')],
    [tenDays(), at('2026-12-09', '08:52')],
    [tenDays(), at('2026-12-09', '23:38')],
    [tenDays(), at('2026-12-10', '00:40')],
    [tenDays(), at('2026-12-12', '23:20')], // sabato
    [tenDays(), at('2026-12-30', '09:00')],
  ];
  for (const [s, now] of scenes) {
    const x = ctxAt(s, now);
    const views = [V.viewToday(x), V.viewGoals(x), V.viewProgress(x), V.viewProfile(x)];
    for (const tab of ['calendar', 'history']) views.push(V.viewProgress({ ...x, ui: { ...x.ui, progressTab: tab } }));
    const sheets = [V.sheetBed(x), V.sheetSleep(x), V.sheetDay(x, x.today, 'sleep'), V.sheetDay(x, D.addDays(x.today, -1), 'read'), V.sheetTimer(x),
      V.sheetTimer({ ...x, timer: { habit: 'read', iso: x.today, acc: 200_000, since: null } }), V.sheetAchievement(x, 'primo-passo'),
      V.sheetHabit(x, 'sleep'), V.sheetHabit(x, 'read'), V.sheetReminders(x), V.sheetWhatsNew(x), V.sheetCatchup({ ...x, ui: { ...x.ui, away: { days: [D.addDays(x.today, -1)] } } }),
      V.overlayWelcome(x), V.sheetSummary(x, E.journeySummary(s, x.c.journey, x.today))];
    if (x.c.current) sheets.push(V.sheetWeek(x, x.c.current.key));
    for (const html of [...views, ...sheets]) {
      assert.equal(typeof html, 'string');
      assert.doesNotMatch(html, /undefined|NaN|\[object Object\]/, `${now.toISOString()}: ${html.match(/.{0,80}(undefined|NaN|\[object Object\]).{0,40}/)?.[0]}`);
    }
  }
});

test('Home: nessun «A letto ora» di giorno, evidenziato dopo le 23:15, routine a un passo', () => {
  const s = tenDays();
  const day = V.viewToday(ctxAt(s, at('2026-12-09', '08:52')));
  assert.doesNotMatch(day, /data-action="bed-ask"/);
  assert.match(day, /Ho letto 5 minuti/);
  assert.match(day, /Routine alle 23:15/);
  const eve = V.viewToday(ctxAt(s, at('2026-12-09', '22:00')));
  assert.match(eve, /act-tonal-sleep" data-action="bed-ask"/);
  assert.match(eve, /Routine serale tra 1 ora e 15 minuti/);
  const late = V.viewToday(ctxAt(s, at('2026-12-09', '23:38')));
  assert.match(late, /act-sleep" data-action="bed-ask"/);
  assert.match(late, /Chiudi i progetti/);
  assert.equal((late.match(/class="routine-card/g) || []).length, 1);
  const sat = V.viewToday(ctxAt(s, at('2026-12-12', '23:40')));
  assert.match(sat, /Serata libera/);
  assert.doesNotMatch(sat, /routine-card/);
  // riepilogo della settimana precedente: solo un richiamo di una riga (il dettaglio è in Progressi)
  const monday = V.viewToday(ctxAt(s, at('2026-12-07', '09:00')));
  assert.match(monday, /Settimana 1 conclusa/);
  assert.doesNotMatch(monday, /class="recap/);
});

test('Celebrazioni: più eventi in una sola schermata', () => {
  const s = tenDays();
  const x = ctxAt(s, at('2026-12-09', '20:00'));
  const html = V.overlayCelebration(x, { main: { type: 'level', level: 3 }, extras: [{ type: 'achievement', a: { ...E.ACHIEVEMENTS[4], unlocked: true, ratio: 1 } }, { type: 'milestone', m: 60 }] });
  assert.equal((html.match(/data-action="ov-close"/g) || []).length, 1);
  assert.match(html, /Prima settimana riuscita/);
  assert.match(html, /1 h di lettura/);
  const toast = V.rewardToast([{ type: 'level', level: 3 }, { type: 'achievement', a: { ...E.ACHIEVEMENTS[0], unlocked: true, ratio: 1 } }], true);
  assert.match(toast, /Buonanotte/);
});
