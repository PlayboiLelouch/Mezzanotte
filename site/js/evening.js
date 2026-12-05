// MEZZANOTTE — logica serale pura (nessun DOM): registrazione esplicita del sonno,
// routine serale contestuale e attribuzione delle sessioni di lettura al giorno logico.
import * as D from './core.js';

export const ROUTINE_START = 23 * 60 + 15; // 23:15
export const BED_HIGHLIGHT = ROUTINE_START; // da qui «A letto ora» diventa l'azione principale

const minutesOf = (now) => now.getHours() * 60 + now.getMinutes();

// Minuti rispetto alla mezzanotte della notte logica corrente (negativi prima, positivi dopo).
// Dalle 5:00 in poi la notte di oggi non è ancora iniziata: tutto è riferito alla mezzanotte che verrà.
export function nightOffsetNow(now = new Date()) {
  const m = minutesOf(now);
  return now.getHours() < D.DAY_CUTOFF_HOUR ? m : m - 1440;
}

// Registrazione «A letto ora»: notte logica (fino alle 4:59 è quella di ieri sera), orario reale, esito.
export function bedNow(now = new Date(), deadline = '00:00') {
  const time = D.nowTime(now);
  return { iso: D.logicalToday(now), time, ok: D.bedtimeOnTime(time, deadline) };
}

// Un orario per la notte di oggi che non è ancora arrivato non può essere dichiarato.
export function isFutureBedtime(iso, time, now = new Date()) {
  if (!D.isValidISO(iso) || !D.isValidTime(time)) return true;
  const today = D.logicalToday(now);
  if (iso > today) return true;
  if (iso < today) return false;
  return D.bedtimeOffset(time) > nightOffsetNow(now);
}

// Esito entro/dopo dichiarato senza orario: solo per notti già iniziate (o passate).
// Di giorno la notte di oggi è ancora in attesa; dopo mezzanotte «entro» non è più possibile per stanotte.
export function canDeclare(iso, ok, now = new Date()) {
  const today = D.logicalToday(now);
  if (iso > today) return false;
  if (iso < today) return true;
  const off = nightOffsetNow(now);
  if (ok) return false; // «entro mezzanotte» per stanotte si registra solo con «A letto ora» o con l'orario
  return off > 0; // «dopo mezzanotte» per stanotte solo quando la mezzanotte è passata
}

// «2 ore e 5 minuti», «1 ora», «45 minuti»
export function durationWords(min) {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  const r = m % 60;
  const hs = h ? `${h} ${h === 1 ? 'ora' : 'ore'}` : '';
  const ms = r ? `${r} ${r === 1 ? 'minuto' : 'minuti'}` : '';
  if (hs && ms) return `${hs} e ${ms}`;
  return hs || ms || 'meno di un minuto';
}

// Un solo passaggio utile per il momento corrente. Nessun XP, nessuna penalità.
// free: sera libera (sabato, valutato sul giorno logico); readDone: lettura di oggi completata;
// bedDone: notte di oggi già registrata.
export function routineStep(now = new Date(), { free = false, excused = false, readDone = true, bedDone = false, enabled = true } = {}) {
  const h = now.getHours();
  const m = minutesOf(now);
  const afterMidnight = h < D.DAY_CUTOFF_HOUR;
  if (bedDone) return { id: 'done', card: false, title: 'Buonanotte', sub: 'La notte è registrata. Domani riparti.' };
  if (excused) return { id: 'exc', card: false, title: 'Eccezione programmata', sub: 'Goditi la serata: la serie resta intatta.' };
  if (free) return { id: 'free', card: false, title: 'Serata libera', sub: 'Facoltativo: a letto entro le 00:00 vale comunque +20 XP.' };
  if (!enabled) return { id: 'off', card: false, title: 'A letto entro le 00:00', sub: '' };
  if (afterMidnight) return { id: 'rest', card: true, title: 'Riposa adesso. Domani riparti', sub: 'Registra l\'orario quando sei a letto.' };
  if (m < ROUTINE_START) {
    const left = ROUTINE_START - m;
    return { id: 'before', card: false, title: `Routine serale tra ${durationWords(left)}`, sub: '', left };
  }
  const toMidnight = 1440 - m;
  if (m < 23 * 60 + 30) return { id: 'stop', card: true, title: 'Non iniziare nuovi lavori', sub: 'Porta a termine solo ciò che hai già in mano.' };
  if (m < 23 * 60 + 45) return { id: 'close', card: true, title: 'Chiudi i progetti', sub: 'Annota da dove ripartire domani.' };
  return {
    id: 'prepare',
    card: true,
    title: 'Preparati per dormire',
    sub: readDone ? `Mancano ${durationWords(toMidnight)} a mezzanotte.` : 'Se non hai ancora letto, bastano 5 minuti a letto.',
  };
}

export const ROUTINE_STEPS = [
  { id: 'stop', t: '23:15', label: 'Non iniziare nuovi lavori' },
  { id: 'close', t: '23:30', label: 'Chiudi i progetti, annota da dove ripartire' },
  { id: 'prepare', t: '23:45', label: 'Preparati per dormire' },
  { id: 'rest', t: '00:00', label: 'A letto' },
];

// ---------- Timer di lettura ----------
// Stato: { habit, iso, acc (ms accumulati), since (timestamp di ripresa o null se in pausa) }.
// Il tempo deriva sempre dai timestamp, mai dal numero di tick: sopravvive a blocco schermo e ricarica.
export const timerElapsed = (t, nowMs = Date.now()) => (t ? Math.max(0, t.acc + (t.since ? nowMs - t.since : 0)) : 0);
export const timerSeconds = (t, nowMs = Date.now()) => Math.floor(timerElapsed(t, nowMs) / 1000);

// La sessione è iniziata in un giorno logico diverso da quello attuale?
export function timerCrossesDay(t, now = new Date()) {
  return !!t && t.iso !== D.logicalToday(now);
}

export function pauseTimer(t, nowMs = Date.now()) {
  if (!t || !t.since) return t;
  return { ...t, acc: timerElapsed(t, nowMs), since: null };
}

export function resumeTimer(t, nowMs = Date.now()) {
  if (!t || t.since) return t;
  return { ...t, since: nowMs };
}

// mm:ss (oltre l'ora h:mm:ss)
export function clock(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

// «4 min 30 s», «5 min», «40 s»
export function secLabel(sec) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (!m) return `${r} s`;
  return r ? `${m} min ${r} s` : `${m} min`;
}
