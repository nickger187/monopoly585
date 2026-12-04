import { BoardView, SEAT_NAMES, seatAngle } from './scene.js';
import { UI } from './ui.js';
import { Game } from './game.js';
import { PLAYER_COLORS } from './data.js';
import { initOnline } from './online.js';

const view = new BoardView(document.getElementById('scene'));

// ---------- Startbildschirm ----------
const defaultNames = ['Anna', 'Ben', 'Clara', 'David', 'Emma', 'Felix'];
let count = 4;
const setupEl = document.getElementById('player-setup');
const countEl = document.getElementById('count-btns');
const state = defaultNames.map((n, i) => ({ name: n, ai: i !== 0, seat: 0 }));

// Plätze möglichst gleichmäßig um den Tisch verteilen
function defaultSeats() {
  state.slice(0, count).forEach((p, i) => { p.seat = Math.round((i * 8) / count) % 8; });
}

// Platz wählen – ist er belegt, tauschen die beiden Spieler
function chooseSeat(i, seat) {
  const other = state.slice(0, count).findIndex((p, k) => k !== i && p.seat === seat);
  if (other >= 0) state[other].seat = state[i].seat;
  state[i].seat = seat;
  renderSetup();
}

let selected = 0; // Spieler, der in der Karte einen Platz anklickt

function seatMapSVG() {
  const S = 170; const c = S / 2; const half = 42;
  let svg = `<svg id="seat-map" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
    <rect x="${c - half}" y="${c - half}" width="${half * 2}" height="${half * 2}" rx="4" fill="#d4e9d8" stroke="#1d2b26" stroke-width="3"/>
    <text x="${c + half - 3}" y="${c + half - 5}" font-size="9" text-anchor="end" fill="#c62828" font-weight="900">START</text>
    <text x="${c}" y="${c + 3}" font-size="9" text-anchor="middle" fill="#b3261e" font-weight="900">TISCH</text>`;
  for (let s = 0; s < 8; s++) {
    const th = seatAngle(s);
    const r = s % 2 === 0 ? 66 : 74;
    const x = c + Math.sin(th) * r; const y = c + Math.cos(th) * r;
    const who = state.slice(0, count).findIndex((p) => p.seat === s);
    const fill = who >= 0 ? PLAYER_COLORS[who] : '#2a3746';
    svg += `<circle class="seat" data-s="${s}" cx="${x}" cy="${y}" r="11" fill="${fill}"><title>${SEAT_NAMES[s]}</title></circle>`;
    if (who >= 0) svg += `<text x="${x}" y="${y + 4}" font-size="11" text-anchor="middle" fill="#fff" font-weight="900" pointer-events="none">${who + 1}</text>`;
  }
  return `${svg}</svg>`;
}

function renderSetup() {
  countEl.innerHTML = [2, 3, 4, 5, 6].map((n) => `<button class="${n === count ? 'on' : ''}" data-n="${n}">${n}</button>`).join('');
  countEl.querySelectorAll('button').forEach((b) => { b.onclick = () => { count = +b.dataset.n; selected = 0; defaultSeats(); renderSetup(); }; });
  setupEl.innerHTML = `<div class="seat-area"><div id="player-rows">${state.slice(0, count).map((p, i) => `
    <div class="prow"><span class="dot" style="background:${PLAYER_COLORS[i]};${i === selected ? 'outline:2px solid #fff;outline-offset:2px' : ''}" data-sel="${i}" title="Anklicken, dann Platz in der Karte wählen"></span>
      <input data-i="${i}" value="${p.name.replace(/"/g, '&quot;')}" maxlength="14" />
      <select data-i="${i}" class="kind"><option value="h" ${p.ai ? '' : 'selected'}>👤 Mensch</option><option value="c" ${p.ai ? 'selected' : ''}>🤖 Computer</option></select>
      <select data-i="${i}" class="seatsel" title="Sitzplatz">${SEAT_NAMES.map((n, s) => `<option value="${s}" ${p.seat === s ? 'selected' : ''}>🪑 ${n.split(' ')[0]}</option>`).join('')}</select>
    </div>`).join('')}</div>${seatMapSVG()}</div>
    <p class="hint" style="margin:4px 0 0;text-align:left">🪑 Sitzplatz wählen: Spieler-Punkt anklicken, dann einen Platz am Tisch. Belegte Plätze werden getauscht.</p>`;
  setupEl.querySelectorAll('input').forEach((el) => { el.oninput = () => { state[+el.dataset.i].name = el.value; }; });
  setupEl.querySelectorAll('select.kind').forEach((el) => { el.onchange = () => { state[+el.dataset.i].ai = el.value === 'c'; }; });
  setupEl.querySelectorAll('select.seatsel').forEach((el) => { el.onchange = () => chooseSeat(+el.dataset.i, +el.value); });
  setupEl.querySelectorAll('[data-sel]').forEach((el) => { el.onclick = () => { selected = +el.dataset.sel; renderSetup(); }; });
  setupEl.querySelectorAll('circle.seat').forEach((el) => { el.onclick = () => chooseSeat(selected, +el.dataset.s); });
}
defaultSeats();
renderSetup();

// Kamera dreht sich im Startbildschirm langsam ums Brett
let intro = true;
(function spin() {
  if (!intro) return;
  const t = performance.now() / 9000;
  const s = view.camDist();
  view.camera.position.set(Math.sin(t) * 15 * s, 11 * s, Math.cos(t) * 15 * s);
  view.controls.target.set(0, 0, 0);
  requestAnimationFrame(spin);
}());

initOnline(view, () => {
  intro = false;
  document.getElementById('setup').classList.add('hidden');
});

document.getElementById('start-btn').onclick = () => {
  const players = state.slice(0, count).map((p, i) => ({ name: (p.name || '').trim() || defaultNames[i], ai: p.ai, seat: p.seat }));
  intro = false;
  document.getElementById('setup').classList.add('hidden');
  const ui = new UI(view);
  const game = new Game({ players, aiDelay: +document.getElementById('ai-speed').value }, view, ui);
  view.updateProperty = (idx, anim) => view.syncProperty(idx, game, anim);
  view.setupPlayers(game.players);
  view.setupSeats(game.players);
  ui.attach(game);
  window.game = game; // zum Debuggen
  // Startperspektive: erster menschlicher Spieler (sonst Spieler 1)
  const first = game.players.find((p) => !p.ai) || game.players[0];
  view.viewSeat(first.seat, 1600).then(() => game.start());
};
