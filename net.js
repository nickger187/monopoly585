// Online-Mehrspieler über WebRTC (PeerJS). Kein eigener Server nötig:
// Der Browser des Gastgebers führt das Spiel, alle anderen verbinden sich direkt mit ihm.
import { FIELDS } from './data.js';

const PREFIX = 'stadtbaron-lued-';
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const FAIL = { disconnected: true };

export const makeCode = () => Array.from({ length: 5 }, () => ALPH[Math.floor(Math.random() * ALPH.length)]).join('');

function PeerClass() {
  const P = window.Peer || (window.peerjs && window.peerjs.Peer);
  if (!P) throw new Error('PeerJS konnte nicht geladen werden (Internetverbindung?)');
  return P;
}

function openPeer(id) {
  return new Promise((resolve, reject) => {
    const P = PeerClass();
    const peer = id ? new P(id) : new P();
    const fail = (e) => reject(e);
    peer.once('open', () => { peer.off('error', fail); resolve(peer); });
    peer.once('error', fail);
  });
}

// ---------- Serialisierung ----------
export function ser(game, args) {
  return args.map((a) => {
    if (a && typeof a === 'object') {
      if (game.players.includes(a)) return { __p: a.id };
      if (FIELDS.includes(a)) return { __f: a.index };
    }
    return a === undefined ? null : a;
  });
}

export function deser(game, args) {
  return args.map((a) => {
    if (a && typeof a === 'object' && '__p' in a) return game.players[a.__p];
    if (a && typeof a === 'object' && '__f' in a) return FIELDS[a.__f];
    return a;
  });
}

export function snapshot(g) {
  return {
    pl: g.players.map((p) => [p.money, p.pos, p.inJail, p.jailTurns, p.jailCards, p.bankrupt, p.ai]),
    pr: g.props.map((pr) => (pr ? [pr.owner, pr.houses, pr.mortgaged] : null)),
    bank: g.bank, cur: g.current, ph: g.phase, over: g.over,
  };
}

export function applySnapshot(g, s) {
  if (!s) return;
  s.pl.forEach((v, i) => {
    const p = g.players[i];
    [p.money, p.pos, p.inJail, p.jailTurns, p.jailCards, p.bankrupt, p.ai] = v;
  });
  s.pr.forEach((v, i) => {
    if (!v) return;
    const pr = g.props[i];
    [pr.owner, pr.houses, pr.mortgaged] = v;
  });
  g.bank = s.bank; g.current = s.cur; g.phase = s.ph; g.over = s.over;
}

// ---------- Gastgeber ----------
export class NetHost {
  constructor() {
    this.conns = new Map();
    this.pending = new Map();
    this.rid = 0;
    this.handlers = {};
  }

  async open() {
    for (let i = 0; i < 6; i++) {
      const code = makeCode();
      try {
        this.peer = await openPeer(PREFIX + code);
        this.code = code;
        break;
      } catch (e) {
        if (e.type !== 'unavailable-id') throw e;
      }
    }
    this.peer.on('connection', (conn) => this.accept(conn));
    this.peer.on('disconnected', () => { try { this.peer.reconnect(); } catch (e) { /* ignorieren */ } });
    return this.code;
  }

  accept(conn) {
    conn.on('open', () => {
      const cid = conn.peer;
      this.conns.set(cid, conn);
      conn.on('data', (m) => this.onData(cid, m));
      conn.on('close', () => this.drop(cid));
      conn.on('error', () => this.drop(cid));
    });
  }

  drop(cid) {
    if (!this.conns.has(cid)) return;
    this.conns.delete(cid);
    for (const [rid, p] of this.pending) {
      if (p.cid === cid) { this.pending.delete(rid); p.resolve(FAIL); }
    }
    this.handlers.leave?.(cid);
  }

  onData(cid, m) {
    if (m && m.t === 'reply') {
      const p = this.pending.get(m.rid);
      if (p && p.cid === cid) { this.pending.delete(m.rid); p.resolve(m.value); }
      return;
    }
    this.handlers.msg?.(cid, m);
  }

  send(cid, m) {
    const c = this.conns.get(cid);
    if (c && c.open) c.send(m);
  }

  broadcast(m, except) {
    for (const [cid, c] of this.conns) if (cid !== except && c.open) c.send(m);
  }

  ask(cid, m) {
    return new Promise((resolve) => {
      if (!this.conns.has(cid)) { resolve(FAIL); return; }
      const rid = ++this.rid;
      this.pending.set(rid, { cid, resolve });
      this.send(cid, { ...m, t: 'ask', rid });
    });
  }
}

// ---------- Mitspieler ----------
export class NetClient {
  constructor() {
    this.handlers = {};
    this.acts = new Map();
    this.rid = 0;
  }

  async join(code) {
    this.peer = await openPeer();
    this.id = this.peer.id;
    const conn = this.peer.connect(PREFIX + code.toUpperCase().trim(), { reliable: true, serialization: 'json' });
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('Zeitüberschreitung – stimmt der Code?')), 15000);
      conn.on('open', () => { clearTimeout(to); resolve(); });
      conn.on('error', (e) => { clearTimeout(to); reject(e); });
      this.peer.on('error', (e) => {
        clearTimeout(to);
        reject(e.type === 'peer-unavailable' ? new Error('Lobby nicht gefunden – stimmt der Code?') : e);
      });
    });
    this.conn = conn;
    conn.on('data', (m) => {
      if (m && m.t === 'actres') {
        const a = this.acts.get(m.rid);
        if (a) { this.acts.delete(m.rid); a(m); }
        return;
      }
      this.handlers.msg?.(m);
    });
    conn.on('close', () => this.handlers.close?.());
  }

  send(m) { if (this.conn && this.conn.open) this.conn.send(m); }

  act(kind, args) {
    return new Promise((resolve) => {
      const rid = ++this.rid;
      this.acts.set(rid, resolve);
      this.send({ t: 'act', rid, kind, args });
    });
  }
}

// ---------- Brücke Spiel <-> Netz (Gastgeber) ----------
// Erzeugt Stellvertreter für View und UI: Alles, was das Spiel anzeigt, wird an alle gesendet;
// Entscheidungen werden an den Rechner des jeweiligen Spielers weitergeleitet.
export function hostBridge(view, ui, net, ctx) {
  const ev = (target, name, args, except) => {
    net.broadcast({ t: 'ev', target, name, args: ser(ctx.game, args), snap: snapshot(ctx.game) }, except);
  };
  const pv = {};
  ['rollDice', 'moveToken', 'jumpToken', 'removeToken', 'focusPlayer', 'updateProperty', 'drawCardFx', 'setActive'].forEach((n) => {
    pv[n] = (...a) => { ev('view', n, a); return view[n](...a); };
  });
  const pu = {};
  ['log', 'toast', 'moneyFx', 'refresh', 'setCurrent', 'auctionStart', 'auctionUpdate', 'auctionEnd', 'gameOver'].forEach((n) => {
    pu[n] = (...a) => { ev('ui', n, a); return ui[n](...a); };
  });
  const route = async (owner, name, a, spectate = false) => {
    const cid = ctx.cidOf(owner.id);
    if (spectate) {
      ev('ui', name, [...a, { auto: true }], cid || undefined);
      if (!cid) return ui[name](...a);
      ui[name](...a, { auto: true });
    } else if (!cid) {
      return ui[name](...a);
    }
    const res = await net.ask(cid, { name, args: ser(ctx.game, a), snap: snapshot(ctx.game) });
    if (res === FAIL) return ctx.fallback(name, a);
    return res;
  };
  pu.waitAction = (p, phase) => route(p, 'waitAction', [p, phase]);
  pu.askBuy = (p, f) => route(p, 'askBuy', [p, f]);
  pu.auctionBid = (p, f, high, bidder) => route(p, 'auctionBid', [p, f, high, bidder]);
  pu.raiseFunds = (p, amount, creditor) => route(p, 'raiseFunds', [p, amount, creditor]);
  pu.askTrade = (o) => route(ctx.game.players[o.to], 'askTrade', [o]);
  pu.swipeCard = (p, amount, creditor, reason) => route(p, 'swipeCard', [p, amount, creditor, reason], true);
  pu.showCard = (deck, card, p) => route(p, 'showCard', [deck, card, p], true);
  return { view: pv, ui: pu };
}

// ---------- Mitspieler: eingehende Ereignisse abspielen ----------
export function runClient(net, game, view, ui) {
  let chain = Promise.resolve();
  const viewAdapter = {
    ...Object.fromEntries(['rollDice', 'moveToken', 'jumpToken', 'removeToken', 'focusPlayer', 'drawCardFx', 'setActive']
      .map((n) => [n, (...a) => view[n](...a)])),
    updateProperty: (idx, anim) => view.syncProperty(idx, game, anim),
  };
  net.handlers.msg = (m) => {
    if (m.t === 'ev') {
      chain = chain.then(async () => {
        applySnapshot(game, m.snap);
        const target = m.target === 'view' ? viewAdapter : ui;
        try { await target[m.name](...deser(game, m.args)); } catch (e) { console.error(m.name, e); }
      });
    } else if (m.t === 'ask') {
      chain = chain.then(() => {
        applySnapshot(game, m.snap);
        ui.refresh();
        Promise.resolve(ui[m.name](...deser(game, m.args)))
          .then((value) => net.send({ t: 'reply', rid: m.rid, value: value === undefined ? null : value }))
          .catch((e) => console.error(e));
      });
    }
  };
}
