// Einfache, aber solide KI für Computerspieler
import { FIELDS, GROUPS, groupMembers, BUYABLE } from './data.js';

const unownedCount = (g) => g.props.filter((pr) => pr && pr.owner === null).length;

function ownersAfter(g, o) {
  const own = g.props.map((pr) => (pr ? pr.owner : null));
  o.give.forEach((i) => { own[i] = o.to; });
  o.get.forEach((i) => { own[i] = o.from; });
  return own;
}

function groupsCompleted(own, pid) {
  return Object.keys(GROUPS).filter((gr) => groupMembers(gr).every((i) => own[i] === pid));
}

// Würde der Kauf von idx für pid eine Gruppe komplettieren?
function completes(g, pid, idx) {
  const f = FIELDS[idx];
  if (f.type === 'street') return groupMembers(f.group).every((i) => i === idx || g.props[i].owner === pid);
  if (f.type === 'station' || f.type === 'utility') return g.countType(pid, f.type) >= 1;
  return false;
}

// Würde idx einem Gegner die Gruppe vervollständigen?
function blocks(g, pid, idx) {
  const f = FIELDS[idx];
  if (f.type !== 'street') return false;
  const others = groupMembers(f.group).filter((i) => i !== idx).map((i) => g.props[i].owner);
  return others.every((o) => o !== null && o !== pid && o === others[0]);
}

export function shouldBuy(g, p, idx) {
  const f = FIELDS[idx];
  if (p.money < f.price) return false;
  if (completes(g, p.id, idx) || blocks(g, p.id, idx)) return true;
  const reserve = unownedCount(g) > 14 ? 60 : 150;
  return p.money - f.price >= reserve;
}

export function auctionBid(g, p, idx, high) {
  const f = FIELDS[idx];
  let factor = 0.9;
  if (completes(g, p.id, idx)) factor = 1.7;
  else if (blocks(g, p.id, idx)) factor = 1.35;
  else if (f.type === 'station') factor = 1.1;
  const limit = Math.min(Math.round(f.price * factor * (0.9 + Math.random() * 0.2)), p.money - 40);
  const step = high < 100 ? 10 : high < 300 ? 20 : 50;
  const bid = Math.max(high + step, 10);
  return bid <= limit ? bid : 0;
}

export function jailChoice(g, p) {
  const early = unownedCount(g) >= 6;
  if (!early) return 'roll'; // Spätes Spiel: im Gefängnis bleiben ist sicher
  if (p.jailCards.length) return 'card';
  if (p.money >= 300) return 'pay';
  return 'roll';
}

export function raiseFunds(g, p, amount) {
  let guard = 0;
  while (p.money < amount && guard++ < 200) {
    // 1. Häuser verkaufen (teuerste Gebäude zuerst)
    const sellable = FIELDS.filter((f) => g.canSell(p, f.index))
      .sort((a, b) => g.props[b.index].houses - g.props[a.index].houses);
    if (sellable.length) { g.sell(p, sellable[0].index); continue; }
    // 2. Hypotheken: zuerst Grundstücke ohne Gruppe
    const mort = FIELDS.filter((f) => g.canMortgage(p, f.index))
      .sort((a, b) => {
        const sa = a.type === 'street' && g.ownsGroup(p.id, a.group) ? 1 : 0;
        const sb = b.type === 'street' && g.ownsGroup(p.id, b.group) ? 1 : 0;
        return sa - sb || a.mortgage - b.mortgage;
      });
    if (mort.length) { g.mortgage(p, mort[0].index); continue; }
    break;
  }
  return p.money >= amount;
}

// Für Spieler pid: Gruppen, in denen genau eine Straße fehlt, die ein anderer besitzt
function nearSets(g, pid) {
  const res = [];
  for (const gr of Object.keys(GROUPS)) {
    const mem = groupMembers(gr);
    const missing = mem.filter((i) => g.props[i].owner !== pid);
    if (missing.length !== 1) continue;
    const owner = g.props[missing[0]].owner;
    if (owner === null || g.players[owner].bankrupt) continue;
    res.push({ group: gr, missing: missing[0], owner });
  }
  return res;
}

export async function preRoll(g, p) {
  p._tradeTries = p._tradeTries || {};
  if (Math.random() > 0.4) return;
  const mine = nearSets(g, p.id);
  // 1. Tausch, bei dem beide eine Farbgruppe vervollständigen
  for (const a of mine) {
    const owner = g.players[a.owner];
    if (!g.tradeable(owner, a.missing)) continue;
    const theirs = nearSets(g, owner.id).filter((b) => b.owner === p.id && b.group !== a.group && g.tradeable(p, b.missing));
    for (const b of theirs) {
      const key = `swap${a.missing}-${b.missing}`;
      if ((p._tradeTries[key] || 0) >= 2) continue;
      p._tradeTries[key] = (p._tradeTries[key] || 0) + 1;
      const diff = FIELDS[a.missing].price - FIELDS[b.missing].price;
      const giveMoney = Math.max(0, Math.min(p.money - 100, Math.round((diff + 40) / 10) * 10));
      const getMoney = diff < -60 ? Math.min(owner.money, Math.round(-diff / 20) * 10) : 0;
      g.log(`🤝 ${p.name} schlägt ${owner.name} einen Tausch vor: ${FIELDS[b.missing].name} gegen ${FIELDS[a.missing].name}.`);
      await g.proposeTrade({ from: p.id, to: owner.id, give: [b.missing], get: [a.missing], giveMoney, getMoney, giveCards: 0, getCards: 0 });
      return;
    }
  }
  // 2. Fehlende Straße kaufen, mit steigenden Angeboten
  for (const a of mine) {
    const owner = g.players[a.owner];
    if (!g.tradeable(owner, a.missing)) continue;
    const tries = p._tradeTries[a.missing] || 0;
    if (tries >= 3) continue;
    const price = FIELDS[a.missing].price;
    const offer = Math.round([price * 1.5, price + 350, price + 550][tries] / 10) * 10;
    if (p.money - offer < 150) continue;
    p._tradeTries[a.missing] = tries + 1;
    g.log(`🤝 ${p.name} bietet ${owner.name} ${offer} € für ${FIELDS[a.missing].name}.`);
    await g.proposeTrade({ from: p.id, to: owner.id, give: [], get: [a.missing], giveMoney: offer, getMoney: 0, giveCards: 0, getCards: 0 });
    return;
  }
}

export async function postTurn(g, p) {
  // Hypotheken ablösen, wenn genug Geld da ist
  for (const f of FIELDS) {
    if (!BUYABLE(f)) continue;
    const pr = g.props[f.index];
    if (pr.owner === p.id && pr.mortgaged && p.money - g.unmortgageCost(f.index) > 400) g.unmortgage(p, f.index);
  }
  // Häuser bauen, gleichmäßig, mit Reserve
  const reserve = 180;
  let guard = 0;
  while (guard++ < 60) {
    const options = FIELDS.filter((f) => g.canBuild(p, f.index) && p.money - GROUPS[f.group].house >= reserve);
    if (!options.length) break;
    // Bevorzugt Gruppen mit hoher Miete pro Haus, Häuser bis 3 zuerst
    options.sort((a, b) => {
      const ha = g.props[a.index].houses; const hb = g.props[b.index].houses;
      if ((ha < 3) !== (hb < 3)) return ha < 3 ? -1 : 1;
      return b.rent[Math.min(ha + 1, 5)] - a.rent[Math.min(hb + 1, 5)];
    });
    g.build(p, options[0].index);
    await new Promise((r) => setTimeout(r, Math.min(250, g.aiDelay / 2)));
  }
}

function propValue(g, idx, own, pid) {
  const f = FIELDS[idx];
  let v = f.price;
  if (g.props[idx].mortgaged) v -= f.mortgage * 1.1;
  if (f.type === 'street' && groupMembers(f.group).every((i) => own[i] === pid)) v += f.price * 1.5;
  return v;
}

export function evaluateTrade(g, b, o) {
  const before = g.props.map((pr) => (pr ? pr.owner : null));
  const after = ownersAfter(g, o);
  let gain = o.giveMoney + o.giveCards * 50;
  let loss = o.getMoney + o.getCards * 50;
  o.give.forEach((i) => { gain += propValue(g, i, after, b.id); });
  o.get.forEach((i) => { loss += propValue(g, i, before, b.id); });
  const bNew = groupsCompleted(after, b.id).length - groupsCompleted(before, b.id).length;
  const aNew = groupsCompleted(after, o.from).length - groupsCompleted(before, o.from).length;
  gain += bNew * 450;
  loss += aNew * 450;
  if (b.money - o.getMoney < 0) return false;
  return gain >= loss * 1.05;
}
