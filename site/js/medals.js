// MEZZANOTTE 4 — medaglie premium ed emblema del livello (SVG locale, nessuna immagine esterna).
// Ogni medaglia unisce un metallo satinato (bordo) e uno smalto (faccia): oro champagne,
// argento spazzolato, rame, platino; smalto lavanda, smeraldo, notte, grafite. L'oro pieno è
// riservato ai traguardi più importanti.
import { I } from './icons.js';

// light → mid → dark → riflesso: quattro toni per una finitura satinata, non specchiata
export const METALS = {
  gold: { tones: ['#fbf1d6', '#e9c47e', '#a77c35', '#f3dca5'], ink: '#f6e2b0', deep: '#5c4118' },
  silver: { tones: ['#ffffff', '#cdd2db', '#7d8492', '#eef1f5'], ink: '#eef1f6', deep: '#3d424d' },
  copper: { tones: ['#ffe0cc', '#cf8660', '#7a3d22', '#f2b694'], ink: '#ffd7bf', deep: '#4a210f' },
  platinum: { tones: ['#ffffff', '#e3e7ee', '#9aa3b1', '#f4f6fa'], ink: '#ffffff', deep: '#4b5361' },
  locked: { tones: ['#3a3f4c', '#2a2e39', '#1a1d25', '#353a46'], ink: 'rgba(236,239,247,.42)', deep: '#0c0e13' },
};
export const ENAMELS = {
  lavender: ['#cfc6ff', '#7563e6', '#3a2f8f'],
  emerald: ['#9cebcd', '#1f9a6d', '#0b4a33'],
  midnight: ['#3a4290', '#171c4d', '#080a1f'],
  graphite: ['#4a505e', '#232733', '#10131a'],
  gold: ['#f8e4ae', '#d2a656', '#8d6526'],
  aurora: ['#c9bfff', '#7c8ee0', '#2fae83'],
  locked: ['#20242e', '#171a22', '#0f1117'],
};

// Definizioni dei gradienti, inserite una sola volta nel documento (app.js → #svg-defs).
export function medalDefs() {
  const metals = Object.entries(METALS).map(([k, m]) => `
    <linearGradient id="mm-${k}" x1="0.1" y1="0" x2="0.9" y2="1">
      <stop offset="0" stop-color="${m.tones[0]}"/><stop offset=".28" stop-color="${m.tones[1]}"/>
      <stop offset=".55" stop-color="${m.tones[3]}"/><stop offset=".78" stop-color="${m.tones[1]}"/><stop offset="1" stop-color="${m.tones[2]}"/></linearGradient>
    <linearGradient id="mb-${k}" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${m.tones[0]}" stop-opacity=".9"/><stop offset="1" stop-color="${m.tones[2]}"/></linearGradient>`).join('');
  const enamels = Object.entries(ENAMELS).map(([k, e]) => `
    <radialGradient id="me-${k}" cx=".36" cy=".3" r=".9"><stop offset="0" stop-color="${e[0]}"/><stop offset=".55" stop-color="${e[1]}"/><stop offset="1" stop-color="${e[2]}"/></radialGradient>`).join('');
  return `${metals}${enamels}
    <linearGradient id="m-sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <linearGradient id="lv-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3d2"/><stop offset=".5" stop-color="#e9c47e"/><stop offset="1" stop-color="#b48a42"/></linearGradient>
    <linearGradient id="lv-leaf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f7e2ad"/><stop offset=".6" stop-color="#d7ab5d"/><stop offset="1" stop-color="#8f6a2c"/></linearGradient>
    <radialGradient id="lv-face" cx=".4" cy=".3" r=".9"><stop offset="0" stop-color="#262c4a"/><stop offset="1" stop-color="#0b0d1a"/></radialGradient>`;
}

function poly(n, r, rot = 0) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (Math.PI * 2 * i) / n;
    pts.push(`${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`);
  }
  return `<polygon points="${pts.join(' ')}"/>`;
}

// esagono e ottagono con angoli leggermente smussati: più «oggetto», meno icona piatta
function roundedPoly(n, r, rot, k = 0.14) {
  const P = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (Math.PI * 2 * i) / n;
    P.push([50 + r * Math.cos(a), 50 + r * Math.sin(a)]);
  }
  let d = '';
  for (let i = 0; i < n; i++) {
    const p = P[i];
    const prev = P[(i - 1 + n) % n];
    const next = P[(i + 1) % n];
    const a = [p[0] + (prev[0] - p[0]) * k, p[1] + (prev[1] - p[1]) * k];
    const b = [p[0] + (next[0] - p[0]) * k, p[1] + (next[1] - p[1]) * k];
    d += `${i ? 'L' : 'M'}${a[0].toFixed(2)} ${a[1].toFixed(2)} Q${p[0].toFixed(2)} ${p[1].toFixed(2)} ${b[0].toFixed(2)} ${b[1].toFixed(2)} `;
  }
  return `<path d="${d}Z"/>`;
}

function scallop(r, bumps = 16, depth = 2.6) {
  let d = '';
  const steps = bumps * 8;
  for (let i = 0; i <= steps; i++) {
    const a = (Math.PI * 2 * i) / steps - Math.PI / 2;
    const rr = r - depth / 2 + (depth / 2) * Math.cos(a * bumps);
    d += `${i ? 'L' : 'M'}${(50 + rr * Math.cos(a)).toFixed(2)} ${(50 + rr * Math.sin(a)).toFixed(2)}`;
  }
  return `<path d="${d}Z"/>`;
}

function shield(scale) {
  const k = scale / 46;
  const p = (x, y) => `${(50 + (x - 50) * k).toFixed(2)} ${(50 + (y - 50) * k).toFixed(2)}`;
  return `<path d="M${p(50, 4)} C${p(64, 11)} ${p(78, 13)} ${p(90, 13)} C${p(91, 52)} ${p(78, 82)} ${p(50, 96)} C${p(22, 82)} ${p(9, 52)} ${p(10, 13)} C${p(22, 13)} ${p(36, 11)} ${p(50, 4)} Z"/>`;
}

function shapeAt(shape, r) {
  if (shape === 'hexagon') return roundedPoly(6, r, -Math.PI / 2);
  if (shape === 'octagon') return roundedPoly(8, r, Math.PI / 8, 0.12);
  if (shape === 'scallop') return scallop(r);
  if (shape === 'shield') return shield(r);
  if (shape === 'triangle') return poly(3, r, -Math.PI / 2);
  return `<circle cx="50" cy="50" r="${r}"/>`;
}

// «gold-midnight» → metallo + smalto. Le chiavi della 3.1 restano leggibili.
const LEGACY = { bronze: 'copper-graphite', silver: 'silver-midnight', gold: 'gold-midnight', lavender: 'silver-lavender', emerald: 'silver-emerald', copper: 'copper-emerald', rose: 'gold-graphite', pearl: 'copper-lavender', midnight: 'gold-lavender', steel: 'platinum-midnight', platinum: 'gold-gold', malachite: 'platinum-emerald', obsidian: 'platinum-lavender', aurora: 'gold-aurora' };
export function finish(material) {
  const key = LEGACY[material] || material || 'silver-midnight';
  const [metal, enamel] = key.split('-');
  return { metal: METALS[metal] ? metal : 'silver', enamel: ENAMELS[enamel] ? enamel : 'midnight' };
}

// Medaglia: bordo metallico satinato, smussatura, smalto, filetto, icona incisa in rilievo, riflesso.
// Bloccata: grafite con l'arco del progresso reale.
export function medal(a, size = 64, { progress = true } = {}) {
  const on = !!a.unlocked;
  const f = on ? finish(a.medal.material) : { metal: 'locked', enamel: 'locked' };
  const m = METALS[f.metal];
  const shape = a.medal.shape;
  const ink = on && f.enamel === 'gold' ? '#4a3510' : m.ink;
  const glyph = (I[a.icon] || I.spark);
  const icon = (dx, dy, color, op = 1) => glyph.replace('<svg ', `<svg x="${31 + dx}" y="${31 + dy}" width="38" height="38" style="color:${color};opacity:${op}" `);
  const showProg = !on && progress && a.ratio > 0;
  const prog = showProg
    ? (() => {
      const r = 48;
      const c = 2 * Math.PI * r;
      return `<circle cx="50" cy="50" r="${r}" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="2.4"/><circle cx="50" cy="50" r="${r}" fill="none" stroke="rgba(233,196,126,.75)" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="${(c * Math.min(1, a.ratio)).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/>`;
    })()
    : '';
  const R = showProg ? 42 : 46;
  const s = R / 46;
  return `<span class="medal-art ${on ? 'on' : 'locked'} mt-${f.metal}" style="--s:${size}px" aria-hidden="true">
    <svg viewBox="0 0 100 100" width="${size}" height="${size}">
      ${prog}
      <g fill="url(#mm-${f.metal})">${shapeAt(shape, R)}</g>
      <g fill="url(#mb-${f.metal})">${shapeAt(shape, 42.5 * s)}</g>
      <g fill="url(#me-${f.enamel})">${shapeAt(shape, 38.5 * s)}</g>
      <g fill="none" stroke="${on ? m.tones[0] : 'rgba(255,255,255,.08)'}" stroke-opacity="${on ? 0.55 : 1}" stroke-width=".9">${shapeAt(shape, 35 * s)}</g>
      ${on ? icon(0, 1.1, m.deep, 0.55) : ''}
      ${icon(0, 0, ink)}
      ${on ? `<g fill="url(#m-sheen)">${shapeAt(shape, 38.5 * s)}</g>` : ''}
    </svg></span>`;
}

// ---------- Emblema del livello ----------
// Corona d'alloro: coppie di foglie lungo due rami simmetrici, più piccole verso l'alto.
function laurel(cx, cy, R, from, to, count, leaf = 7) {
  let out = '';
  for (let side = -1; side <= 1; side += 2) {
    let stem = '';
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const th = (from + (to - from) * t) * (Math.PI / 180);
      const x = cx - side * R * Math.cos(th);
      const y = cy + R * Math.sin(th);
      stem += `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)} `;
      const size = leaf * (1 - t * 0.42);
      // direzione del ramo (verso la punta) e foglie a V ai due lati
      const dir = Math.atan2(R * Math.cos(th), side * R * Math.sin(th)) * (180 / Math.PI);
      for (const k of [-1, 1]) {
        const a = dir + k * 34;
        const ox = x + Math.cos((a * Math.PI) / 180) * size * 0.75;
        const oy = y + Math.sin((a * Math.PI) / 180) * size * 0.75;
        out += `<ellipse cx="${ox.toFixed(2)}" cy="${oy.toFixed(2)}" rx="${size.toFixed(2)}" ry="${(size * 0.4).toFixed(2)}" transform="rotate(${a.toFixed(1)} ${ox.toFixed(2)} ${oy.toFixed(2)})"/>`;
      }
    }
    out += `<path d="${stem}" fill="none" stroke="url(#lv-gold)" stroke-width="1.3" stroke-linecap="round" opacity=".8"/>`;
  }
  return out;
}

// variant 'wreath' (intestazione di Oggi) oppure 'shield' (Profilo, celebrazione del livello)
export function levelEmblem(n, size = 56, variant = 'wreath') {
  const num = String(n);
  const fs = num.length > 1 ? 30 : 36;
  if (variant === 'shield') {
    return `<span class="emblem shield" style="--s:${size}px" aria-hidden="true"><svg viewBox="0 0 120 120" width="${size}" height="${size}">
      <g fill="url(#lv-leaf)">${laurel(60, 62, 52, 82, 228, 8, 8)}</g>
      <g transform="translate(19 9) scale(.82)">
        <g fill="url(#mm-gold)">${shield(46)}</g>
        <g fill="url(#mb-gold)">${shield(41.5)}</g>
        <g fill="url(#lv-face)">${shield(37.5)}</g>
        <g fill="none" stroke="#f3dca5" stroke-opacity=".5" stroke-width="1">${shield(34)}</g>
        <g fill="url(#m-sheen)">${shield(37.5)}</g>
      </g>
      <text x="60" y="38" text-anchor="middle" class="em-k">LIVELLO</text>
      <text x="60" y="${num.length > 1 ? 73 : 75}" text-anchor="middle" class="em-n" font-size="${num.length > 1 ? 30 : 38}" fill="url(#lv-gold)">${num}</text>
    </svg></span>`;
  }
  return `<span class="emblem wreath" style="--s:${size}px" aria-hidden="true"><svg viewBox="0 0 100 100" width="${size}" height="${size}">
    <g fill="url(#lv-leaf)">${laurel(50, 52, 40, 82, 222, 7, 7.5)}</g>
    <text x="50" y="${50 + fs * 0.36}" text-anchor="middle" class="em-n" font-size="${fs + 6}" fill="url(#lv-gold)">${num}</text>
  </svg></span>`;
}
