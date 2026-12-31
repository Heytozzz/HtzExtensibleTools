// Draws the wheel: same satin finish and arrow as HtzRoulette
import { deltaText } from './core.js';

export const PALETTES = {
  red: { name: 'Rojo', accent: '#e5483f', on: '#fff', tones: ['#bc151c', '#ee3c21'] },
  pink: { name: 'Rosa', accent: '#e556a0', on: '#fff', tones: ['#d2228b', '#ef5190'] },
  purple: { name: 'Morado', accent: '#a262e0', on: '#fff', tones: ['#6d2cc9', '#a956e6'] },
  blue: { name: 'Azul', accent: '#4a8be0', on: '#fff', tones: ['#1c56ce', '#3690ed'] },
  cyan: { name: 'Cian', accent: '#3fb8d4', on: '#0b1a20', tones: ['#0d80ab', '#1abdd1'] },
  green: { name: 'Verde', accent: '#45c480', on: '#0b1f12', tones: ['#148556', '#2ab25e'] },
  yellow: { name: 'Amarillo', accent: '#e8bd42', on: '#1a1400', tones: ['#e98d0c', '#f8c226'] },
};
const TAU = Math.PI * 2;

// Angle of the wheel (the arrow is on the right, at angle 0) after `elapsed` ms of a spin
export function spinAngle(spin, elapsed) {
  const p = Math.min(1, Math.max(0, elapsed / spin.ms));
  const from = spin.from * TAU;
  const end = -spin.at * TAU;
  const to = from + TAU * 6 + ((((end - from) % TAU) + TAU) % TAU);
  return from + (to - from) * (1 - (1 - p) ** 4);
}

export function drawWheel(canvas, segs, rot, palette) {
  const size = canvas.clientWidth;
  if (!size) return;
  const { accent, tones } = PALETTES[palette] || PALETTES.red;
  const d = Math.min(2, window.devicePixelRatio || 1) * 1.25;
  const px = Math.round(size * d);
  if (canvas.width !== px) canvas.width = canvas.height = px;
  const g = canvas.getContext('2d');
  g.setTransform(d, 0, 0, d, 0, 0);
  g.clearRect(0, 0, size, size);
  g.translate(size / 2, size / 2);
  const R = size * 0.435;
  const k = R / 200;
  const disc = (r, fill) => { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.fillStyle = fill; g.fill(); };
  const ring = (r, w, c) => { g.beginPath(); g.arc(0, 0, r, 0, TAU); g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
  const light = (r, ...stops) => {
    const q = g.createLinearGradient(-r / 2, -r, r / 2, r);
    stops.forEach(([at, c]) => q.addColorStop(at, c));
    return q;
  };
  const steel = (r) => light(r, [0, '#6d6a7c'], [0.35, '#2b2836'], [0.65, '#17151f'], [1, '#4b4858']);
  disc(R + 20 * k, steel(R));
  disc(R + 7 * k, '#0c0a13');
  ring(R + 5 * k, 1.5 * k, accent);

  const total = segs.reduce((a, s) => a + s.weight, 0);
  if (!total) disc(R, '#3a3446');
  let a = rot;
  segs.forEach((s, i) => {
    const slice = (s.weight / total) * TAU;
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R, a, a + slice); g.closePath();
    const clash = segs.length % 2 === 1 && segs.length > 1 && i === segs.length - 1; // it would touch a slice of its own tone
    g.fillStyle = s.min < 0 ? '#3a3446' : tones[i % 2];
    g.fill();
    if (clash && s.min > 0) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fill(); }
    g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,.38)'; g.stroke();
    const f = Math.min(25 * k, slice * R * 0.62);
    g.save();
    g.rotate(a + slice / 2);
    g.textAlign = 'right'; g.textBaseline = 'middle';
    g.font = `700 ${f}px "DM Sans", "Segoe UI", sans-serif`;
    const text = deltaText(s.min * 60);
    g.fillStyle = 'rgba(0,0,0,.4)'; g.fillText(text, R - 14 * k, 1.5);
    g.fillStyle = '#fff'; g.fillText(text, R - 14 * k, 0);
    g.restore();
    a += slice;
  });
  disc(R, light(R, [0, 'rgba(255,255,255,.11)'], [0.45, 'rgba(255,255,255,0)'], [1, 'rgba(0,0,0,.15)']));
  disc(28 * k, steel(28 * k));
  disc(20 * k, '#241f30');
  ring(20 * k, 1.5 * k, accent);
  g.beginPath(); g.moveTo(R - 14 * k, 0); g.lineTo(R + 20 * k, -13 * k); g.lineTo(R + 20 * k, 13 * k); g.closePath();
  g.fillStyle = '#f4f2f8'; g.fill();
}
