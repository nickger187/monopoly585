import {
  FIELDS, GROUPS, BUYABLE, groupMembers, CHANCE_CARDS, CHEST_CARDS,
  START_MONEY, GO_SALARY, JAIL_FINE, JAIL_INDEX, BANK_HOUSES, BANK_HOTELS,
  PLAYER_COLORS, PLAYER_TOKENS,
} from './data.js';
import * as AI from './ai.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class Game {
  constructor(config, view, ui) {
    this.view = view;
    this.ui = ui;
    this.aiDelay = config.aiDelay ?? 600;
    this.players = config.players.map((p, i) => ({
      id: i,
      name: p.name,
      ai: !!p.ai,
      color: PLAYER_COLORS[i],
      token: PLAYER_TOKENS[i],
      seat: p.seat ?? i,
      money: START_MONEY,
      pos: 0,
      inJail: false,
      jailTurns: 0,
      jailCards: [], // 'chance' | 'chest'
      bankrupt: false,
    }));
    this.props = FIELDS.map((f) => (BUYABLE(f) ? { owner: null, houses: 0, mortgaged: false } : null));
    this.bank = { houses: BANK_HOUSES, hotels: BANK_HOTELS };
    this.decks = {
      chance: shuffle(CHANCE_CARDS.map((_, i) => i)),
      chest: shuffle(CHEST_CARDS.map((_, i) => i)),
    };
    this.current = 0;
    this.phase = 'idle'; // 'pre' | 'moving' | 'post' | 'idle'
    this.lastRoll = [0, 0];
    this.over = false;
  }

  get cur() { return this.players[this.current]; }
  activePlayers() { return this.players.filter((p) => !p.bankrupt); }
  log(msg) { this.ui.log(msg); }
  wait(p, ms) { return sleep(p && p.ai ? this.aiDelay * (ms / 600) : ms); }

  // ---------- Hauptschleife ----------
  async start() {
    this.current = Math.floor(Math.random() * this.players.length);
    this.log(`🎲 ${this.cur.name} beginnt.`);
    while (!this.over) {
      const p = this.cur;
      if (!p.bankrupt) await this.playTurn(p);
      if (this.checkGameOver()) break;
      do { this.current = (this.current + 1) % this.players.length; } while (this.cur.bankrupt);
    }
  }

  checkGameOver() {
    const alive = this.activePlayers();
    if (alive.length <= 1 && !this.over) {
      this.over = true;
      this.ui.gameOver(alive[0]);
      return true;
    }
    return this.over;
  }

  async playTurn(p) {
    this.ui.setCurrent(p);
    this.view.focusPlayer(p.id);
    let doubles = 0;
    let rollAgain = true;
    while (rollAgain && !p.bankrupt && !this.over) {
      rollAgain = false;
      this.phase = 'pre';
      this.ui.refresh();

      if (p.inJail) {
        const res = await this.jailTurn(p);
        if (res === 'stay' || p.bankrupt) break;
        if (res === 'moved') break; // nach Pasch aus dem Gefängnis kein weiterer Wurf
        // res === 'free' -> normal würfeln
      }

      if (p.ai) {
        await AI.preRoll(this, p);
        await this.wait(p, 500);
      } else {
        const a = await this.ui.waitAction(p, 'roll');
        if (a !== 'roll') continue;
      }
      if (p.bankrupt) break;

      const [d1, d2] = await this.rollDice();
      const isDouble = d1 === d2;
      this.log(`${p.name} würfelt ${d1} + ${d2} = ${d1 + d2}${isDouble ? ' (Pasch!)' : ''}`);
      if (isDouble) {
        doubles++;
        if (doubles === 3) {
          this.log(`🚔 Dritter Pasch in Folge – ${p.name} muss ins Gefängnis!`);
          await this.sendToJail(p);
          break;
        }
      }
      this.phase = 'moving';
      await this.moveBy(p, d1 + d2);
      await this.land(p, d1 + d2);
      if (p.inJail || p.bankrupt) break;
      if (isDouble) {
        rollAgain = true;
        this.ui.toast(`${p.name} darf nochmal würfeln!`);
      }
    }
    if (p.bankrupt || this.over) return;
    this.phase = 'post';
    this.ui.refresh();
    if (p.ai) {
      await AI.postTurn(this, p);
      await this.wait(p, 400);
    } else {
      await this.ui.waitAction(p, 'end');
    }
    this.phase = 'idle';
  }

  async jailTurn(p) {
    let choice;
    if (p.ai) {
      await this.wait(p, 500);
      choice = AI.jailChoice(this, p);
    } else {
      choice = await this.ui.waitAction(p, 'jail');
    }
    if (choice === 'card' && p.jailCards.length) {
      const deck = p.jailCards.shift();
      this.decks[deck].push(this.jailCardIndex(deck));
      this.log(`🔓 ${p.name} benutzt eine Freikarte.`);
      await this.releaseFromJail(p);
      return 'free';
    }
    if (choice === 'pay') {
      const ok = await this.pay(p, JAIL_FINE, null, 'Kaution');
      if (!ok) return 'stay';
      this.log(`🔓 ${p.name} zahlt ${JAIL_FINE} € Kaution.`);
      await this.releaseFromJail(p);
      return 'free';
    }
    // Würfeln für einen Pasch
    const [d1, d2] = await this.rollDice();
    p.jailTurns++;
    this.log(`${p.name} würfelt im Gefängnis ${d1} + ${d2}.`);
    if (d1 === d2) {
      this.log(`🔓 Pasch! ${p.name} ist frei.`);
      await this.releaseFromJail(p);
    } else if (p.jailTurns >= 3) {
      this.log(`${p.name} hat dreimal keinen Pasch – muss ${JAIL_FINE} € zahlen.`);
      const ok = await this.pay(p, JAIL_FINE, null, 'Kaution');
      if (!ok) return 'stay';
      await this.releaseFromJail(p);
    } else {
      this.ui.toast('Kein Pasch – du bleibst im Gefängnis.');
      return 'stay';
    }
    this.phase = 'moving';
    await this.moveBy(p, d1 + d2);
    await this.land(p, d1 + d2);
    return 'moved';
  }

  jailCardIndex(deck) {
    const cards = deck === 'chance' ? CHANCE_CARDS : CHEST_CARDS;
    return cards.findIndex((c) => c.a.type === 'jailfree');
  }

  async releaseFromJail(p) {
    p.inJail = false;
    p.jailTurns = 0;
    await this.view.jumpToken(p.id, JAIL_INDEX, false);
    this.ui.refresh();
  }

  async sendToJail(p) {
    p.inJail = true;
    p.jailTurns = 0;
    p.pos = JAIL_INDEX;
    await this.view.jumpToken(p.id, JAIL_INDEX, true);
    this.ui.refresh();
  }

  async rollDice() {
    const d1 = 1 + Math.floor(Math.random() * 6);
    const d2 = 1 + Math.floor(Math.random() * 6);
    this.lastRoll = [d1, d2];
    await this.view.rollDice(d1, d2);
    return [d1, d2];
  }

  // ---------- Bewegung ----------
  async moveBy(p, steps) {
    const from = p.pos;
    const to = (from + steps) % 40;
    await this.view.moveToken(p.id, from, steps);
    p.pos = to;
    if (from + steps >= 40) await this.passGo(p);
    this.ui.refresh();
  }

  async moveForwardTo(p, to) {
    const steps = (to - p.pos + 40) % 40;
    if (steps === 0) return;
    await this.moveBy(p, steps);
  }

  async moveBack(p, n) {
    const from = p.pos;
    await this.view.moveToken(p.id, from, -n);
    p.pos = (from - n + 40) % 40;
    this.ui.refresh();
  }

  async passGo(p) {
    p.money += GO_SALARY;
    this.log(`💰 ${p.name} kommt über START und erhält ${GO_SALARY} €.`);
    this.ui.moneyFx(p, GO_SALARY);
  }

  // ---------- Felder ----------
  async land(p, roll, opts = {}) {
    const f = FIELDS[p.pos];
    this.ui.refresh();
    if (BUYABLE(f)) return this.landProperty(p, f, roll, opts);
    switch (f.type) {
      case 'tax':
        this.log(`🧾 ${p.name} zahlt ${f.amount} € ${f.name}.`);
        await this.pay(p, f.amount, null, f.name);
        break;
      case 'chance':
      case 'chest':
        await this.drawCard(p, f.type, roll);
        break;
      case 'gotojail':
        this.log(`🚔 ${p.name} muss ins Gefängnis!`);
        await this.sendToJail(p);
        break;
      case 'parking':
        this.log(`🌳 ${p.name} macht Pause im Stadtpark.`);
        break;
      case 'jail':
        this.log(`👋 ${p.name} ist nur zu Besuch im Gefängnis.`);
        break;
      default:
        break;
    }
  }

  async landProperty(p, f, roll, opts) {
    const pr = this.props[f.index];
    if (pr.owner === null) {
      let buy = false;
      if (p.money >= f.price) {
        if (p.ai) { await this.wait(p, 500); buy = AI.shouldBuy(this, p, f.index); }
        else buy = await this.ui.askBuy(p, f);
      } else {
        this.ui.toast(`${p.name} kann ${f.name} nicht bezahlen – Versteigerung!`);
      }
      if (buy && p.money >= f.price) {
        await this.ui.swipeCard(p, f.price, null, `Kauf: ${f.name}`);
        p.money -= f.price;
        this.ui.moneyFx(p, -f.price);
        this.setOwner(f.index, p.id);
        this.log(`🏠 ${p.name} kauft ${f.name} für ${f.price} €.`);
      } else {
        await this.auction(f.index);
      }
      return;
    }
    if (pr.owner === p.id) return;
    const owner = this.players[pr.owner];
    if (pr.mortgaged) {
      this.log(`${f.name} ist mit einer Hypothek belastet – keine Miete.`);
      return;
    }
    let rent = this.rentFor(f.index, roll);
    if (f.type === 'station' && opts.stationDouble) rent *= 2;
    if (f.type === 'utility' && opts.utilityTen) {
      const [d1, d2] = await this.rollDice();
      rent = (d1 + d2) * 10;
      this.log(`${p.name} würfelt ${d1 + d2} → 10 × ${d1 + d2} = ${rent} €.`);
    }
    this.log(`💸 ${p.name} zahlt ${rent} € Miete an ${owner.name} (${f.name}).`);
    await this.pay(p, rent, owner, `Miete ${f.name}`);
  }

  rentFor(idx, roll) {
    const f = FIELDS[idx];
    const pr = this.props[idx];
    if (pr.owner === null) return 0;
    if (f.type === 'street') {
      if (pr.houses > 0) return f.rent[pr.houses];
      return this.ownsGroup(pr.owner, f.group) ? f.rent[0] * 2 : f.rent[0];
    }
    if (f.type === 'station') {
      const n = this.countType(pr.owner, 'station');
      return 25 * 2 ** (n - 1);
    }
    if (f.type === 'utility') {
      const n = this.countType(pr.owner, 'utility');
      return (roll || 7) * (n === 2 ? 10 : 4);
    }
    return 0;
  }

  countType(owner, type) {
    return FIELDS.filter((f) => f.type === type && this.props[f.index].owner === owner).length;
  }

  ownsGroup(owner, group) {
    return groupMembers(group).every((i) => this.props[i].owner === owner);
  }

  setOwner(idx, owner) {
    this.props[idx].owner = owner;
    this.view.updateProperty(idx);
    this.ui.refresh();
  }

  // ---------- Karten ----------
  async drawCard(p, deck, roll) {
    const cards = deck === 'chance' ? CHANCE_CARDS : CHEST_CARDS;
    const ci = this.decks[deck].shift();
    const card = cards[ci];
    this.log(`🃏 ${p.name} zieht eine ${deck === 'chance' ? 'Glück' : 'Stadtkasse'}-Karte: „${card.text}“`);
    this.view.drawCardFx(deck);
    await this.ui.showCard(deck, card, p);
    if (card.a.type === 'jailfree') {
      p.jailCards.push(deck);
      this.ui.refresh();
      return;
    }
    this.decks[deck].push(ci);
    await this.applyCard(p, card.a, roll);
  }

  async applyCard(p, a, roll) {
    switch (a.type) {
      case 'money':
        if (a.amount >= 0) { p.money += a.amount; this.ui.moneyFx(p, a.amount); }
        else await this.pay(p, -a.amount, null, 'Karte');
        break;
      case 'goto':
        await this.moveForwardTo(p, a.to);
        await this.land(p, roll);
        break;
      case 'back':
        await this.moveBack(p, a.n);
        await this.land(p, roll);
        break;
      case 'jail':
        await this.sendToJail(p);
        break;
      case 'repairs': {
        let total = 0;
        this.props.forEach((pr) => {
          if (pr && pr.owner === p.id) total += pr.houses === 5 ? a.hotel : pr.houses * a.house;
        });
        if (total > 0) {
          this.log(`${p.name} zahlt ${total} € für Reparaturen.`);
          await this.pay(p, total, null, 'Reparaturen');
        } else this.log(`${p.name} besitzt keine Gebäude – nichts zu zahlen.`);
        break;
      }
      case 'payEach':
        for (const o of this.activePlayers()) {
          if (o.id === p.id || p.bankrupt) continue;
          await this.pay(p, a.amount, o, 'Karte');
        }
        break;
      case 'collectEach':
        for (const o of this.activePlayers()) {
          if (o.id === p.id) continue;
          await this.pay(o, a.amount, p, 'Geburtstag');
        }
        break;
      case 'nearestStation': {
        let i = p.pos;
        do { i = (i + 1) % 40; } while (FIELDS[i].type !== 'station');
        await this.moveForwardTo(p, i);
        await this.land(p, roll, { stationDouble: true });
        break;
      }
      case 'nearestUtility': {
        let i = p.pos;
        do { i = (i + 1) % 40; } while (FIELDS[i].type !== 'utility');
        await this.moveForwardTo(p, i);
        await this.land(p, roll, { utilityTen: true });
        break;
      }
      default: break;
    }
    this.ui.refresh();
  }

  // ---------- Geld ----------
  liquidValue(p) {
    let v = p.money;
    this.props.forEach((pr, i) => {
      if (!pr || pr.owner !== p.id) return;
      const f = FIELDS[i];
      if (f.type === 'street' && pr.houses > 0) v += (pr.houses * GROUPS[f.group].house) / 2;
      if (!pr.mortgaged) v += f.mortgage;
    });
    return v;
  }

  netWorth(p) {
    let v = p.money;
    this.props.forEach((pr, i) => {
      if (!pr || pr.owner !== p.id) return;
      const f = FIELDS[i];
      v += pr.mortgaged ? f.price - f.mortgage : f.price;
      if (f.type === 'street') v += pr.houses * GROUPS[f.group].house;
    });
    return v;
  }

  // Zahlung von p an creditor (null = Bank). Gibt false zurück, wenn p bankrott geht.
  async pay(p, amount, creditor, reason = '') {
    if (amount <= 0 || p.bankrupt) return true;
    if (p.money < amount) {
      this.log(`⚠️ ${p.name} fehlen ${amount - p.money} € (${reason}).`);
      let res = 'paid';
      if (p.ai) AI.raiseFunds(this, p, amount);
      else res = await this.ui.raiseFunds(p, amount, creditor);
      if (p.money < amount || res === 'bankrupt') {
        await this.bankrupt(p, creditor);
        return false;
      }
    }
    await this.ui.swipeCard(p, amount, creditor && !creditor.bankrupt ? creditor : null, reason);
    p.money -= amount;
    this.ui.moneyFx(p, -amount);
    if (creditor && !creditor.bankrupt) {
      creditor.money += amount;
      this.ui.moneyFx(creditor, amount);
    }
    this.ui.refresh();
    return true;
  }

  async bankrupt(p, creditor) {
    this.log(`💥 ${p.name} ist bankrott!${creditor ? ` Alles geht an ${creditor.name}.` : ''}`);
    // Gebäude an die Bank verkaufen
    this.props.forEach((pr, i) => {
      if (pr && pr.owner === p.id && pr.houses > 0) {
        const f = FIELDS[i];
        p.money += (pr.houses * GROUPS[f.group].house) / 2;
        if (pr.houses === 5) this.bank.hotels++; else this.bank.houses += pr.houses;
        pr.houses = 0;
        this.view.updateProperty(i);
      }
    });
    p.bankrupt = true;
    const owned = this.props.map((pr, i) => (pr && pr.owner === p.id ? i : -1)).filter((i) => i >= 0);
    if (creditor) {
      creditor.money += Math.max(0, p.money);
      for (const i of owned) {
        const pr = this.props[i];
        if (pr.mortgaged) creditor.money -= Math.round(FIELDS[i].mortgage * 0.1);
        this.setOwner(i, creditor.id);
      }
      creditor.jailCards.push(...p.jailCards);
    } else {
      for (const i of owned) {
        this.props[i].mortgaged = false;
        this.setOwner(i, null);
      }
      for (const d of p.jailCards) this.decks[d].push(this.jailCardIndex(d));
    }
    p.jailCards = [];
    p.money = 0;
    this.view.removeToken(p.id);
    this.ui.refresh();
    if (!creditor && this.activePlayers().length > 1) {
      for (const i of owned) await this.auction(i);
    }
    this.checkGameOver();
  }

  // ---------- Versteigerung ----------
  async auction(idx) {
    const f = FIELDS[idx];
    const active = this.activePlayers().slice();
    // Reihenfolge ab dem aktuellen Spieler
    const n = this.players.length;
    active.sort((a, b) => ((a.id - this.current + n) % n) - ((b.id - this.current + n) % n));
    let high = 0;
    let bidder = null;
    this.log(`🔨 Versteigerung: ${f.name}`);
    this.ui.auctionStart(f);
    let bidding = active.slice();
    const others = () => bidding.filter((x) => x !== bidder);
    let guard = 0;
    while (others().length > 0 && guard++ < 1000) {
      for (const pl of bidding.slice()) {
        if (!bidding.includes(pl) || bidder === pl) continue;
        if (bidder && others().length === 0) break;
        let bid = 0;
        if (pl.money > high) {
          if (pl.ai) { await sleep(Math.min(this.aiDelay, 450)); bid = AI.auctionBid(this, pl, idx, high); }
          else bid = await this.ui.auctionBid(pl, f, high, bidder);
        }
        if (bid > high && bid <= pl.money) {
          high = bid; bidder = pl;
          this.ui.auctionUpdate(f, high, bidder, `${pl.name} bietet ${bid} €`);
        } else {
          bidding = bidding.filter((x) => x !== pl);
          this.ui.auctionUpdate(f, high, bidder, `${pl.name} steigt aus`);
        }
      }
    }
    this.ui.auctionEnd();
    if (bidder) {
      await this.ui.swipeCard(bidder, high, null, `Versteigerung: ${f.name}`);
      bidder.money -= high;
      this.ui.moneyFx(bidder, -high);
      this.setOwner(idx, bidder.id);
      this.log(`🔨 ${bidder.name} ersteigert ${f.name} für ${high} €.`);
    } else {
      this.log(`Niemand bietet – ${f.name} bleibt bei der Bank.`);
    }
    this.ui.refresh();
  }

  // ---------- Bauen / Hypotheken ----------
  canBuild(p, idx) {
    const f = FIELDS[idx];
    const pr = this.props[idx];
    if (!pr || f.type !== 'street' || pr.owner !== p.id || pr.houses >= 5) return false;
    const members = groupMembers(f.group);
    if (!this.ownsGroup(p.id, f.group)) return false;
    if (members.some((i) => this.props[i].mortgaged)) return false;
    const min = Math.min(...members.map((i) => this.props[i].houses));
    if (pr.houses !== min) return false;
    if (p.money < GROUPS[f.group].house) return false;
    if (pr.houses === 4) return this.bank.hotels > 0;
    return this.bank.houses > 0;
  }

  build(p, idx) {
    if (!this.canBuild(p, idx)) return false;
    const f = FIELDS[idx];
    const pr = this.props[idx];
    const cost = GROUPS[f.group].house;
    p.money -= cost;
    this.ui.moneyFx(p, -cost);
    if (pr.houses === 4) { this.bank.houses += 4; this.bank.hotels--; }
    else this.bank.houses--;
    pr.houses++;
    this.log(`🔨 ${p.name} baut ${pr.houses === 5 ? 'ein Hotel' : 'ein Haus'} auf ${f.name}.`);
    this.view.updateProperty(idx, true);
    this.ui.refresh();
    return true;
  }

  canSell(p, idx) {
    const f = FIELDS[idx];
    const pr = this.props[idx];
    if (!pr || f.type !== 'street' || pr.owner !== p.id || pr.houses === 0) return false;
    const max = Math.max(...groupMembers(f.group).map((i) => this.props[i].houses));
    return pr.houses === max;
  }

  sell(p, idx) {
    if (!this.canSell(p, idx)) return false;
    const f = FIELDS[idx];
    const pr = this.props[idx];
    const half = GROUPS[f.group].house / 2;
    if (pr.houses === 5) {
      const back = Math.min(4, this.bank.houses);
      this.bank.hotels++;
      this.bank.houses -= back;
      const refund = half * (5 - back);
      pr.houses = back;
      p.money += refund;
      this.ui.moneyFx(p, refund);
      this.log(`${p.name} verkauft das Hotel auf ${f.name}${back < 4 ? ` (Häusermangel: nur ${back} Häuser zurück)` : ''}.`);
    } else {
      pr.houses--;
      this.bank.houses++;
      p.money += half;
      this.ui.moneyFx(p, half);
      this.log(`${p.name} verkauft ein Haus auf ${f.name}.`);
    }
    this.view.updateProperty(idx);
    this.ui.refresh();
    return true;
  }

  canMortgage(p, idx) {
    const f = FIELDS[idx];
    const pr = this.props[idx];
    if (!pr || pr.owner !== p.id || pr.mortgaged) return false;
    if (f.type === 'street' && groupMembers(f.group).some((i) => this.props[i].houses > 0)) return false;
    return true;
  }

  mortgage(p, idx) {
    if (!this.canMortgage(p, idx)) return false;
    const f = FIELDS[idx];
    this.props[idx].mortgaged = true;
    p.money += f.mortgage;
    this.ui.moneyFx(p, f.mortgage);
    this.log(`🏦 ${p.name} nimmt eine Hypothek auf ${f.name} auf (+${f.mortgage} €).`);
    this.view.updateProperty(idx);
    this.ui.refresh();
    return true;
  }

  unmortgageCost(idx) { return Math.round(FIELDS[idx].mortgage * 1.1); }

  canUnmortgage(p, idx) {
    const pr = this.props[idx];
    return !!pr && pr.owner === p.id && pr.mortgaged && p.money >= this.unmortgageCost(idx);
  }

  unmortgage(p, idx) {
    if (!this.canUnmortgage(p, idx)) return false;
    const cost = this.unmortgageCost(idx);
    this.props[idx].mortgaged = false;
    p.money -= cost;
    this.ui.moneyFx(p, -cost);
    this.log(`🏦 ${p.name} löst die Hypothek auf ${FIELDS[idx].name} ab (−${cost} €).`);
    this.view.updateProperty(idx);
    this.ui.refresh();
    return true;
  }

  // ---------- Handel ----------
  tradeable(p, idx) {
    const pr = this.props[idx];
    if (!pr || pr.owner !== p.id) return false;
    const f = FIELDS[idx];
    if (f.type === 'street' && groupMembers(f.group).some((i) => this.props[i].houses > 0)) return false;
    return true;
  }

  validTrade(o) {
    const a = this.players[o.from];
    const b = this.players[o.to];
    if (a.bankrupt || b.bankrupt) return false;
    if (o.giveMoney > a.money || o.getMoney > b.money) return false;
    if (o.giveCards > a.jailCards.length || o.getCards > b.jailCards.length) return false;
    if (!o.give.every((i) => this.tradeable(a, i))) return false;
    if (!o.get.every((i) => this.tradeable(b, i))) return false;
    return o.give.length + o.get.length + o.giveMoney + o.getMoney + o.giveCards + o.getCards > 0;
  }

  // Bietet einen Handel an. Gibt true zurück, wenn angenommen.
  async proposeTrade(o) {
    if (!this.validTrade(o)) return false;
    const b = this.players[o.to];
    let accept;
    if (b.ai) {
      await sleep(Math.min(500, this.aiDelay));
      accept = AI.evaluateTrade(this, b, o);
    } else {
      accept = await this.ui.askTrade(o);
    }
    if (!accept) {
      this.log(`❌ ${b.name} lehnt den Handel ab.`);
      return false;
    }
    this.executeTrade(o);
    return true;
  }

  executeTrade(o) {
    const a = this.players[o.from];
    const b = this.players[o.to];
    a.money += o.getMoney - o.giveMoney;
    b.money += o.giveMoney - o.getMoney;
    const moveProp = (i, to) => {
      this.setOwner(i, to.id);
      if (this.props[i].mortgaged) {
        const fee = Math.round(FIELDS[i].mortgage * 0.1);
        to.money -= fee;
        this.log(`${to.name} zahlt ${fee} € Zinsen für die übernommene Hypothek (${FIELDS[i].name}).`);
      }
    };
    o.give.forEach((i) => moveProp(i, b));
    o.get.forEach((i) => moveProp(i, a));
    for (let k = 0; k < o.giveCards; k++) b.jailCards.push(a.jailCards.shift());
    for (let k = 0; k < o.getCards; k++) a.jailCards.push(b.jailCards.shift());
    this.log(`🤝 Handel zwischen ${a.name} und ${b.name} abgeschlossen.`);
    this.ui.refresh();
  }
}
