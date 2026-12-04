// Online-Lobby: erstellen, per Code/Link beitreten, Plätze wählen, Spiel starten
import { NetHost, NetClient, hostBridge, runClient, snapshot, deser } from './net.js';
import { Game } from './game.js';
import { UI } from './ui.js';
import { PLAYER_COLORS } from './data.js';
import { SEAT_NAMES, seatAngle } from './scene.js';
import * as AI from './ai.js';

const MAX = 6;
const SEAT_PREF = [0, 4, 2, 6, 1, 5, 3, 7];
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cleanName = (n) => String(n || '').replace(/[<>]/g, '').trim().slice(0, 14);

function status(msg, err = false) {
  const el = $('#on-status');
  el.textContent = msg;
  el.classList.toggle('err', err);
}

function copy(text, btn) {
  const done = () => { const t = btn.textContent; btn.textContent = '✔ Kopiert'; setTimeout(() => { btn.textContent = t; }, 1400); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done);
  else {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove(); done();
  }
}

function seatSVG(slots, clickable) {
  const S = 170; const c = S / 2; const half = 42;
  let svg = `<svg id="seat-map" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
    <rect x="${c - half}" y="${c - half}" width="${half * 2}" height="${half * 2}" rx="4" fill="#d4e9d8" stroke="#1d2b26" stroke-width="3"/>
    <text x="${c + half - 3}" y="${c + half - 5}" font-size="9" text-anchor="end" fill="#c62828" font-weight="900">START</text>
    <text x="${c}" y="${c + 3}" font-size="9" text-anchor="middle" fill="#b3261e" font-weight="900">TISCH</text>`;
  for (let s = 0; s < 8; s++) {
    const th = seatAngle(s);
    const r = s % 2 === 0 ? 66 : 74;
    const x = c + Math.sin(th) * r; const y = c + Math.cos(th) * r;
    const who = slots.findIndex((p) => p.seat === s);
    svg += `<circle class="seat" data-s="${s}" cx="${x}" cy="${y}" r="11" fill="${who >= 0 ? PLAYER_COLORS[who] : '#2a3746'}" style="${clickable ? '' : 'cursor:default'}"><title>${SEAT_NAMES[s]}</title></circle>`;
    if (who >= 0) svg += `<text x="${x}" y="${y + 4}" font-size="11" text-anchor="middle" fill="#fff" font-weight="900" pointer-events="none">${who + 1}</text>`;
  }
  return `${svg}</svg>`;
}

function freeSeat(slots) {
  return SEAT_PREF.find((s) => !slots.some((p) => p.seat === s)) ?? 0;
}

function setSeat(slots, id, seat) {
  const me = slots.find((s) => s.id === id);
  if (!me || seat < 0 || seat > 7) return;
  const other = slots.find((s) => s !== me && s.seat === seat);
  if (other) other.seat = me.seat;
  me.seat = seat;
}

// Gemeinsame Lobby-Ansicht für Gastgeber und Mitspieler
function renderLobby({ lobby, code, me, isHost, onSeat, onAddAI, onRemoveAI, onStart, onSpeed }) {
  const pane = $('#lobby-pane');
  const link = `${location.origin}${location.pathname}?lobby=${code}`;
  const rows = lobby.slots.map((s, i) => {
    const mine = s.id === me;
    const editable = mine || (isHost && s.kind === 'ai');
    const tag = s.kind === 'host' ? '👑 Gastgeber' : s.kind === 'ai' ? '🤖 Computer' : '🌐 Gast';
    return `<div class="lrow${mine ? ' me' : ''}"><span class="dot" style="background:${PLAYER_COLORS[i]}"></span>
      <span class="nm">${esc(s.name)}<small>${tag}${mine ? ' · Du' : ''}</small></span>
      <select data-id="${esc(s.id)}" ${editable ? '' : 'disabled'} title="Sitzplatz">${SEAT_NAMES.map((n, k) => `<option value="${k}" ${s.seat === k ? 'selected' : ''}>🪑 ${n.split(' ')[0]}</option>`).join('')}</select>
      ${isHost && s.kind === 'ai' ? `<button class="btn sm" data-rm="${esc(s.id)}">✕</button>` : ''}</div>`;
  }).join('');
  const hostCtl = isHost ? `
      <button class="btn" id="lb-ai" ${lobby.slots.length >= MAX ? 'disabled' : ''}>➕ Computer</button>
      <select id="lb-speed" class="txt" style="padding:7px"><option value="900" ${lobby.aiDelay === 900 ? 'selected' : ''}>KI gemütlich</option><option value="600" ${lobby.aiDelay === 600 ? 'selected' : ''}>KI normal</option><option value="250" ${lobby.aiDelay === 250 ? 'selected' : ''}>KI schnell</option></select>
      <button class="btn big primary" id="lb-start" style="margin-left:auto" ${lobby.slots.length < 2 ? 'disabled' : ''}>▶ Spiel starten</button>`
    : '<span class="thinking" style="margin-left:auto">Warte auf den Gastgeber</span>';
  pane.innerHTML = `
    <div class="lobby-code"><div class="lbl">Lobby-Code – teile ihn mit deinen Freunden</div><div class="big">${code}</div>
      <div class="linkrow"><input class="txt" readonly value="${esc(link)}" /><button class="btn" id="cp-link">🔗 Link kopieren</button><button class="btn" id="cp-code">📋 Code</button></div></div>
    <div class="seat-area"><div style="flex:1">${rows}
      <p class="hint" style="text-align:left;margin:6px 0 0">${lobby.slots.length}/${MAX} Spieler · 🪑 Platz wählen: Auswahl oder Kreis in der Tischkarte anklicken.</p></div>
      ${seatSVG(lobby.slots, true)}</div>
    <div class="lobby-actions">${hostCtl}</div>`;
  pane.querySelector('#cp-link').onclick = (e) => copy(link, e.currentTarget);
  pane.querySelector('#cp-code').onclick = (e) => copy(code, e.currentTarget);
  pane.querySelectorAll('select[data-id]').forEach((el) => { el.onchange = () => onSeat(el.dataset.id, +el.value); });
  pane.querySelectorAll('circle.seat').forEach((el) => { el.onclick = () => onSeat(me, +el.dataset.s); });
  pane.querySelectorAll('[data-rm]').forEach((el) => { el.onclick = () => onRemoveAI(el.dataset.rm); });
  if (isHost) {
    pane.querySelector('#lb-ai').onclick = onAddAI;
    pane.querySelector('#lb-start').onclick = onStart;
    pane.querySelector('#lb-speed').onchange = (e) => onSpeed(+e.target.value);
  }
}

function showLobbyPane() {
  $('#online-pane').classList.add('hidden');
  $('#local-pane').classList.add('hidden');
  $('.tabs').classList.add('hidden');
  $('#lobby-pane').classList.remove('hidden');
}

// Ersatzentscheidung, wenn ein Mitspieler die Verbindung verliert
function fallback(game, name, a) {
  const p = a[0];
  switch (name) {
    case 'waitAction': return a[1] === 'end' ? 'end' : 'roll';
    case 'askBuy': return AI.shouldBuy(game, p, a[1].index);
    case 'auctionBid': return 0;
    case 'raiseFunds': AI.raiseFunds(game, p, a[1]); return 'paid';
    case 'askTrade': return false;
    default: return undefined;
  }
}

// ---------- Gastgeber ----------
async function createLobby(view, name, onBegin) {
  status('Lobby wird erstellt …');
  const net = new NetHost();
  let code;
  try { code = await net.open(); } catch (e) { status(`Fehler: ${e.message || e.type}`, true); return; }
  const lobby = { slots: [{ id: 'host', name, kind: 'host', seat: 0 }], aiDelay: 600 };
  let started = false;
  let game = null;
  let aiCount = 0;
  const aiNames = ['Computer Kalle', 'Computer Lotte', 'Computer Mats', 'Computer Nele', 'Computer Otto'];

  const push = () => {
    renderLobby({
      lobby, code, me: 'host', isHost: true,
      onSeat: (id, seat) => { setSeat(lobby.slots, id, seat); push(); },
      onAddAI: () => {
        if (lobby.slots.length >= MAX) return;
        lobby.slots.push({ id: `ai-${++aiCount}`, name: aiNames[(aiCount - 1) % aiNames.length], kind: 'ai', seat: freeSeat(lobby.slots) });
        push();
      },
      onRemoveAI: (id) => { lobby.slots = lobby.slots.filter((s) => s.id !== id); push(); },
      onSpeed: (v) => { lobby.aiDelay = v; push(); },
      onStart: () => start(),
    });
    for (const s of lobby.slots) if (s.kind === 'remote') net.send(s.id, { t: 'lobby', lobby, code });
  };

  const handleAct = async (cid, m) => {
    const pid = lobby.slots.findIndex((s) => s.id === cid);
    const p = game.players[pid];
    const args = deser(game, m.args || []);
    const myTurn = game.cur === p && (game.phase === 'pre' || game.phase === 'post');
    let value = false; let error = null;
    try {
      switch (m.kind) {
        case 'build': case 'unmortgage':
          if (myTurn) value = game[m.kind](p, +args[1]); else error = 'Nur in deinem Zug möglich.';
          break;
        case 'sell': case 'mortgage':
          value = game[m.kind](p, +args[1]);
          break;
        case 'trade':
          if (myTurn) value = await game.proposeTrade({ ...args[0], from: pid }); else error = 'Handeln nur in deinem Zug.';
          break;
        default: error = 'Unbekannte Aktion';
      }
    } catch (e) { console.error(e); error = 'Aktion fehlgeschlagen'; }
    net.send(cid, { t: 'actres', rid: m.rid, value, error, snap: snapshot(game) });
  };

  net.handlers.msg = (cid, m) => {
    if (!m || typeof m !== 'object') return;
    if (!started) {
      if (m.t === 'hello') {
        if (lobby.slots.length >= MAX) { net.send(cid, { t: 'full' }); return; }
        if (!lobby.slots.some((s) => s.id === cid)) {
          lobby.slots.push({ id: cid, name: cleanName(m.name) || 'Gast', kind: 'remote', seat: freeSeat(lobby.slots) });
        }
        push();
      } else if (m.t === 'seat') {
        setSeat(lobby.slots, cid, +m.seat);
        push();
      }
      return;
    }
    if (m.t === 'act' && game) handleAct(cid, m);
  };

  net.handlers.leave = (cid) => {
    if (!started) { lobby.slots = lobby.slots.filter((s) => s.id !== cid); push(); return; }
    const pid = lobby.slots.findIndex((s) => s.id === cid);
    if (pid < 0 || !game) return;
    const p = game.players[pid];
    if (!p.bankrupt) {
      p.ai = true;
      game.log(`📴 ${p.name} hat die Verbindung verloren – ein Computer übernimmt.`);
      game.ui.refresh();
    }
  };

  const start = async () => {
    if (started || lobby.slots.length < 2) return;
    started = true;
    const players = lobby.slots.map((s) => ({ name: s.name, ai: s.kind === 'ai', seat: s.seat }));
    lobby.slots.forEach((s, i) => { if (s.kind === 'remote') net.send(s.id, { t: 'start', players, you: i, aiDelay: lobby.aiDelay, code }); });
    const ui = new UI(view);
    const ctx = {};
    const bridge = hostBridge(view, ui, net, ctx);
    game = new Game({ players, aiDelay: lobby.aiDelay }, bridge.view, bridge.ui);
    ctx.game = game;
    ctx.cidOf = (pid) => {
      const s = lobby.slots[pid];
      return s.kind === 'remote' && net.conns.has(s.id) && !game.players[pid].ai ? s.id : null;
    };
    ctx.fallback = (name, a) => fallback(game, name, a);
    view.updateProperty = (idx, anim) => view.syncProperty(idx, game, anim);
    view.setupPlayers(game.players);
    view.setupSeats(game.players);
    ui.myId = 0;
    ui.fixedSeat = players[0].seat;
    ui.attach(game);
    bridge.ui.refresh();
    window.game = game;
    onBegin();
    await view.viewSeat(ui.fixedSeat, 1600);
    game.log(`🌐 Online-Spiel mit ${players.length} Spielern gestartet.`);
    game.start();
  };

  showLobbyPane();
  push();
}

// ---------- Mitspieler ----------
async function joinLobby(view, code, name, onBegin) {
  status('Verbinde mit der Lobby …');
  const net = new NetClient();
  try { await net.join(code); } catch (e) { status(e.message || 'Verbindung fehlgeschlagen', true); return; }
  net.send({ t: 'hello', name });
  let started = false;
  net.handlers.msg = (m) => {
    if (m.t === 'full') { status('Die Lobby ist voll (max. 6 Spieler).', true); return; }
    if (m.t === 'lobby') {
      showLobbyPane();
      renderLobby({ lobby: m.lobby, code: m.code, me: net.id, isHost: false, onSeat: (id, seat) => net.send({ t: 'seat', seat }) });
      return;
    }
    if (m.t === 'start' && !started) {
      started = true;
      const ui = new UI(view);
      ui.net = net;
      const game = new Game({ players: m.players, aiDelay: m.aiDelay }, null, ui);
      ui.myId = m.you;
      ui.fixedSeat = m.players[m.you].seat;
      view.updateProperty = (idx, anim) => view.syncProperty(idx, game, anim);
      view.setupPlayers(game.players);
      view.setupSeats(game.players);
      ui.attach(game);
      window.game = game;
      runClient(net, game, view, ui);
      onBegin();
      view.viewSeat(ui.fixedSeat, 1600);
    }
  };
  net.handlers.close = () => {
    if (!started) { status('Verbindung zur Lobby getrennt.', true); return; }
    const m = document.createElement('div');
    m.className = 'modal-bg';
    m.innerHTML = '<div class="modal" style="text-align:center"><h2>📴 Verbindung zum Gastgeber verloren</h2><p>Das Spiel läuft im Browser des Gastgebers. Ohne ihn geht es leider nicht weiter.</p><div class="btns"><button class="btn big primary">Zum Startbildschirm</button></div></div>';
    m.querySelector('button').onclick = () => { location.href = location.pathname; };
    $('#modal-root').appendChild(m);
  };
}

export function initOnline(view, onBegin) {
  const nameEl = $('#on-name');
  const codeEl = $('#on-code');
  nameEl.value = localStorage.getItem('stadtbaron-name') || '';
  const getName = () => {
    const n = cleanName(nameEl.value);
    if (!n) { status('Bitte gib zuerst deinen Namen ein.', true); nameEl.focus(); return null; }
    localStorage.setItem('stadtbaron-name', n);
    return n;
  };
  $('#tab-local').onclick = () => {
    $('#tab-local').classList.add('on'); $('#tab-online').classList.remove('on');
    $('#local-pane').classList.remove('hidden'); $('#online-pane').classList.add('hidden');
  };
  $('#tab-online').onclick = () => {
    $('#tab-online').classList.add('on'); $('#tab-local').classList.remove('on');
    $('#online-pane').classList.remove('hidden'); $('#local-pane').classList.add('hidden');
  };
  let busy = false;
  $('#btn-create').onclick = async () => {
    const n = getName(); if (!n || busy) return;
    busy = true; await createLobby(view, n, onBegin); busy = false;
  };
  const join = async () => {
    const n = getName(); if (!n || busy) return;
    const code = codeEl.value.toUpperCase().trim();
    if (code.length !== 5) { status('Der Code hat 5 Zeichen.', true); return; }
    busy = true; await joinLobby(view, code, n, onBegin); busy = false;
  };
  $('#btn-join').onclick = join;
  codeEl.onkeydown = (e) => { if (e.key === 'Enter') join(); };
  codeEl.oninput = () => { codeEl.value = codeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); };

  // Beitrittslink: ?lobby=CODE
  const param = new URLSearchParams(location.search).get('lobby');
  if (param) {
    $('#tab-online').onclick();
    codeEl.value = param.toUpperCase().slice(0, 5);
    status(nameEl.value ? 'Klicke auf „Beitreten“.' : 'Gib deinen Namen ein und klicke auf „Beitreten“.');
    (nameEl.value ? $('#btn-join') : nameEl).focus();
  }
}
