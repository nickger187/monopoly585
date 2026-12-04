import { FIELDS, GROUPS, BUYABLE, groupMembers, JAIL_FINE } from './data.js';
import { ser, applySnapshot } from './net.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel) => document.querySelector(sel);

function fieldColor(f) {
  if (f.type === 'street') return GROUPS[f.group].color;
  if (f.type === 'station') return '#37474f';
  if (f.type === 'utility') return '#78909c';
  return '#999';
}

export class UI {
  constructor(view) {
    this.view = view;
    this.pending = null;
    this.logOpen = true;
    this.net = null;        // NetClient, wenn dieser Rechner Mitspieler in einer Online-Lobby ist
    this.fixedSeat = null;  // Online: Kamera bleibt immer am eigenen Platz
  }

  // Aktionen (Bauen, Hypothek, Handel): lokal direkt, online über den Gastgeber
  async doAction(kind, ...args) {
    const g = this.game;
    if (this.net) {
      const res = await this.net.act(kind, ser(g, args));
      applySnapshot(g, res.snap);
      this.refresh();
      if (res.error) this.toast(res.error);
      return res.value;
    }
    if (kind === 'trade') return g.proposeTrade(args[0]);
    return g[kind](...args);
  }

  attach(game) {
    this.game = game;
    $('#hud').classList.remove('hidden');
    $('#btn-log').onclick = () => { this.logOpen = !this.logOpen; $('#log').classList.toggle('hidden', !this.logOpen); };
    $('#btn-cam').onclick = (e) => { this.view.autoCam = !this.view.autoCam; e.currentTarget.classList.toggle('off', !this.view.autoCam); };
    const speeds = [1, 2, 4, 0.5];
    let si = 0;
    $('#btn-speed').onclick = (e) => { si = (si + 1) % speeds.length; this.view.speed = speeds[si]; e.currentTarget.textContent = `⏩ ${speeds[si]}×`; };
    $('#btn-help').onclick = () => this.showRules();
    this.view.onFieldClick = (idx) => this.showField(idx);
    this.refresh();
  }

  // ---------- Allgemein ----------
  log(msg) {
    const el = $('#log');
    const d = document.createElement('div');
    d.textContent = msg;
    el.appendChild(d);
    while (el.children.length > 250) el.removeChild(el.firstChild);
    el.scrollTop = el.scrollHeight;
  }

  toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), 2500);
  }

  moneyFx(p, amount) {
    const card = document.querySelector(`.pcard[data-id="${p.id}"]`);
    this.refresh();
    if (!card || !amount) return;
    const fx = document.createElement('div');
    fx.className = `fx ${amount > 0 ? 'plus' : 'minus'}`;
    fx.textContent = `${amount > 0 ? '+' : '−'}${Math.abs(amount)} €`;
    card.appendChild(fx);
    setTimeout(() => fx.remove(), 1400);
  }

  beep(ok = true) {
    try {
      this.audio = this.audio || new (window.AudioContext || window.webkitAudioContext)();
      const a = this.audio;
      const tones = ok ? [[1046, 0], [1568, 0.12]] : [[220, 0], [180, 0.15]];
      tones.forEach(([freq, at]) => {
        const o = a.createOscillator(); const gn = a.createGain();
        o.type = ok ? 'sine' : 'square';
        o.frequency.value = freq;
        gn.gain.setValueAtTime(0.0001, a.currentTime + at);
        gn.gain.exponentialRampToValueAtTime(0.15, a.currentTime + at + 0.01);
        gn.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + 0.11);
        o.connect(gn).connect(a.destination);
        o.start(a.currentTime + at); o.stop(a.currentTime + at + 0.13);
      });
    } catch (e) { /* kein Audio verfügbar */ }
  }

  // Zahlung per Kartenlesegerät: Der zahlende Spieler zieht seine Karte durch den Schlitz.
  swipeCard(p, amount, creditor, reason = '', opts = {}) {
    const auto = p.ai || !!(opts && opts.auto);
    return new Promise((resolve) => {
      const num = String(4000 + p.id * 1111).slice(-4);
      const m = this.modal(`<div class="reader-wrap">
        <div class="reader-title"><span style="color:${p.color}">${esc(p.name)}</span> bezahlt ${amount} €${creditor ? ` an <span style="color:${creditor.color}">${esc(creditor.name)}</span>` : ' an die Bank'}${reason ? `<small>${esc(reason)}</small>` : ''}</div>
        <div class="reader">
          <div class="slot-back"></div>
          <div class="ccard" style="--c:${p.color}">
            <div class="cc-bank">STADTBARON BANK</div><div class="cc-chip"></div>
            <div class="cc-num">•••• •••• •••• ${num}</div><div class="cc-name">${esc(p.name.toUpperCase())}</div>
            <div class="cc-stripe"></div>
          </div>
          <div class="reader-body">
            <div class="lcd"><div class="lcd-amt">−${amount},00 €</div><div class="lcd-msg">${auto ? 'Karte wird gelesen…' : 'Karte durchziehen ➜'}</div></div>
            <div class="leds"><span></span><span></span><span></span></div>
          </div>
        </div>
        ${auto ? '' : '<div class="reader-hint">Ziehe die Karte mit der Maus von links nach rechts durch den Schlitz.</div>'}
      </div>`, { cls: 'reader-modal' });
      const card = m.querySelector('.ccard');
      const msg = m.querySelector('.lcd-msg');
      const lcd = m.querySelector('.lcd');
      const START = -150; const END = 330; // Pixelweg der Karte
      let x = START;
      const setX = (v) => { x = v; card.style.transform = `translateX(${v}px)`; };
      setX(START);
      const success = () => {
        lcd.classList.add('ok');
        msg.textContent = '✔ Zahlung erfolgreich';
        m.querySelectorAll('.leds span').forEach((s) => s.classList.add('on'));
        this.beep(true);
        setTimeout(() => { m.close(); resolve(); }, auto ? 550 : 750);
      };
      if (auto) {
        const dur = Math.max(450, Math.min(900, (this.game?.aiDelay ?? 600) * 1.2));
        card.style.transition = `transform ${dur}ms cubic-bezier(.45,0,.55,1)`;
        setTimeout(() => setX(END), 250);
        setTimeout(success, 250 + dur);
        return;
      }
      let drag = null;
      card.onpointerdown = (e) => {
        try { card.setPointerCapture(e.pointerId); } catch (err) { /* ignorieren */ }
        card.style.transition = 'none';
        drag = { sx: e.clientX, x0: x, t0: performance.now() };
        msg.textContent = 'Lese Karte…';
        lcd.classList.remove('err');
      };
      card.onpointermove = (e) => {
        if (!drag) return;
        setX(Math.max(START, Math.min(END, drag.x0 + e.clientX - drag.sx)));
      };
      card.onpointerup = () => {
        if (!drag) return;
        const dt = performance.now() - drag.t0;
        drag = null;
        if (x >= END - 5) {
          if (dt < 110) {
            msg.textContent = 'Zu schnell! Nochmal';
          } else { success(); return; }
        } else msg.textContent = 'Bitte ganz durchziehen';
        lcd.classList.add('err');
        this.beep(false);
        card.style.transition = 'transform .35s ease';
        setX(START);
      };
    });
  }

  modal(html, { clear = false, cls = '' } = {}) {
    const bg = document.createElement('div');
    bg.className = `modal-bg${clear ? ' clear' : ''}`;
    bg.innerHTML = `<div class="modal ${cls}">${html}</div>`;
    $('#modal-root').appendChild(bg);
    bg.close = () => bg.remove();
    return bg;
  }

  setCurrent(p) {
    this.view.setActive(p.id);
    // Eigene Perspektive: Kamera wechselt zum Sitzplatz des menschlichen Spielers am Zug.
    // Bei Computerzügen bleibt die Sicht des letzten Menschen (außer es spielen nur Computer).
    const humans = this.game.players.filter((x) => !x.ai && !x.bankrupt);
    if (this.fixedSeat !== null) {
      this.view.viewSeat(this.fixedSeat);
    } else if (!p.ai || humans.length === 0) {
      if (this.view.currentSeat !== p.seat && humans.length > 1) this.toast(`🪑 Platzwechsel: ${p.name} ist dran`);
      this.view.viewSeat(p.seat);
    }
    this.refresh();
  }

  refresh() {
    const g = this.game;
    if (!g) return;
    // Spielerkarten
    const wrap = $('#players');
    wrap.innerHTML = g.players.map((p) => {
      const chips = FIELDS.filter((f) => BUYABLE(f) && g.props[f.index].owner === p.id)
        .map((f) => `<span class="chip${g.props[f.index].mortgaged ? ' m' : ''}" style="background:${fieldColor(f)}" title="${esc(f.name)}"></span>`).join('');
      const badges = [];
      if (p.ai) badges.push('🤖 Computer');
      if (p.inJail) badges.push(`🔒 im Gefängnis (${p.jailTurns}/3)`);
      if (p.jailCards.length) badges.push(`🎫 ${p.jailCards.length} Freikarte`);
      if (p.bankrupt) badges.push('💥 bankrott');
      return `<div class="pcard${g.current === p.id ? ' active' : ''}${p.bankrupt ? ' bankrupt' : ''}" data-id="${p.id}" style="--c:${p.color}">
        <div class="row1"><span class="dot"></span><span class="name">${esc(p.name)}${this.myId === p.id ? ' <small style="color:#ffcc80">(Du)</small>' : ''}</span><span class="money">${p.money} €</span></div>
        <div class="row2">${chips}</div>
        ${badges.length ? `<div class="badges">${badges.join(' · ')}</div>` : ''}
      </div>`;
    }).join('');
    wrap.querySelectorAll('.pcard').forEach((el) => { el.onclick = () => this.showPlayer(g.players[+el.dataset.id]); });
    $('#bank').innerHTML = `🏦 Bank: 🏠 ${g.bank.houses} Häuser · 🏨 ${g.bank.hotels} Hotels`;
    this.renderActions();
  }

  renderActions() {
    const g = this.game;
    const p = g.cur;
    const info = $('#turn-info');
    const acts = $('#actions');
    info.innerHTML = `<span class="dot" style="background:${p.color}"></span>${esc(p.name)} ist am Zug · Feld: ${esc(FIELDS[p.pos].name)}`;
    if (p.ai || !this.pending || this.pending.p !== p) {
      acts.innerHTML = p.ai ? '<span class="thinking">Computer spielt</span>' : `<span class="thinking">${esc(p.name)} ist dran</span>`;
      return;
    }
    const ph = this.pending.phase;
    const btns = [];
    if (ph === 'roll') btns.push('<button class="btn big primary" data-a="roll">🎲 Würfeln</button>');
    if (ph === 'jail') {
      btns.push('<button class="btn primary" data-a="roll">🎲 Pasch versuchen</button>');
      btns.push(`<button class="btn gold" data-a="pay" ${p.money < JAIL_FINE ? 'disabled' : ''}>💶 ${JAIL_FINE} € zahlen</button>`);
      if (p.jailCards.length) btns.push('<button class="btn green" data-a="card">🎫 Freikarte</button>');
    }
    if (ph === 'end') btns.push('<button class="btn big green" data-a="end">✔ Zug beenden</button>');
    btns.push('<button class="btn" data-a="manage">🏗 Verwalten</button>');
    btns.push('<button class="btn" data-a="trade">🤝 Handeln</button>');
    acts.innerHTML = btns.join('');
    acts.querySelectorAll('button').forEach((b) => {
      b.onclick = () => {
        const a = b.dataset.a;
        if (a === 'manage') return this.openManage(p);
        if (a === 'trade') return this.openTrade(p);
        const pend = this.pending;
        this.pending = null;
        this.renderActions();
        pend.resolve(a);
      };
    });
  }

  waitAction(p, phase) {
    return new Promise((resolve) => {
      this.pending = { p, phase, resolve };
      this.renderActions();
    });
  }

  // ---------- Urkunden ----------
  deedHTML(idx) {
    const g = this.game;
    const f = FIELDS[idx];
    const pr = g.props[idx];
    let rows = '';
    let head = '';
    if (f.type === 'street') {
      const gr = GROUPS[f.group];
      head = `<div class="head" style="background:${gr.color}"><small>${esc(gr.name.toUpperCase())}</small><b>${esc(f.name)}</b></div>`;
      const r = f.rent;
      rows = `<tr><td>Miete</td><td>${r[0]} €</td></tr>
        <tr><td>Mit kompletter Gruppe</td><td>${r[0] * 2} €</td></tr>
        <tr><td>Mit 1 Haus</td><td>${r[1]} €</td></tr>
        <tr><td>Mit 2 Häusern</td><td>${r[2]} €</td></tr>
        <tr><td>Mit 3 Häusern</td><td>${r[3]} €</td></tr>
        <tr><td>Mit 4 Häusern</td><td>${r[4]} €</td></tr>
        <tr><td>Mit Hotel</td><td>${r[5]} €</td></tr>
        <tr class="sep"><td>Hauskosten</td><td>${gr.house} €</td></tr>
        <tr><td>Hotel</td><td>${gr.house} € + 4 Häuser</td></tr>`;
    } else if (f.type === 'station') {
      head = `<div class="head" style="background:#37474f"><small>BAHNHOF</small><b>🚂 ${esc(f.name)}</b></div>`;
      rows = `<tr><td>Miete</td><td>25 €</td></tr><tr><td>2 Bahnhöfe</td><td>50 €</td></tr>
        <tr><td>3 Bahnhöfe</td><td>100 €</td></tr><tr><td>4 Bahnhöfe</td><td>200 €</td></tr>`;
    } else {
      head = `<div class="head" style="background:#607d8b"><small>VERSORGUNGSWERK</small><b>${f.icon} ${esc(f.name)}</b></div>`;
      rows = '<tr><td colspan="2">Besitzt man ein Werk: 4 × Augenzahl.<br>Besitzt man beide: 10 × Augenzahl.</td></tr>';
    }
    rows += `<tr class="sep"><td>Kaufpreis</td><td>${f.price} €</td></tr><tr><td>Hypothekenwert</td><td>${f.mortgage} €</td></tr>`;
    let owner = '<div class="owner">Gehört der Bank</div>';
    if (pr.owner !== null) {
      const o = g.players[pr.owner];
      const b = f.type === 'street' && pr.houses ? ` · ${pr.houses === 5 ? '🏨 Hotel' : `${'🏠'.repeat(pr.houses)}`}` : '';
      owner = `<div class="owner" style="color:${o.color}">Besitzer: ${esc(o.name)}${b}</div>`;
      if (pr.mortgaged) owner += '<div class="mort">MIT HYPOTHEK BELASTET</div>';
      else if (pr.owner !== null) owner += `<div class="owner">Aktuelle Miete: ${f.type === 'utility' ? (g.countType(pr.owner, 'utility') === 2 ? '10' : '4') + ' × Augen' : `${g.rentFor(idx)} €`}</div>`;
    }
    return `<div class="deed">${head}<table>${rows}</table>${owner}</div>`;
  }

  showField(idx) {
    const f = FIELDS[idx];
    let body;
    if (BUYABLE(f)) body = this.deedHTML(idx);
    else {
      const desc = {
        go: 'Jedes Mal, wenn du über START ziehst oder darauf landest, erhältst du 200 €.',
        jail: 'Hier sitzt man im Gefängnis – oder ist nur zu Besuch. Raus kommst du mit einem Pasch, 50 € Kaution oder einer Freikarte.',
        parking: 'Ein ruhiges Plätzchen. Hier passiert nichts.',
        gotojail: 'Gehe direkt ins Gefängnis. Du kommst nicht über START.',
        chance: 'Ziehe eine Glück-Karte.',
        chest: 'Ziehe eine Stadtkasse-Karte.',
        tax: `Zahle ${f.amount} € an die Bank.`,
      }[f.type];
      body = `<p style="max-width:280px">${desc}</p>`;
    }
    const m = this.modal(`<button class="close-x">✕</button><h2>${esc(f.name)}</h2>${body}`, { clear: true });
    m.querySelector('.close-x').onclick = () => m.close();
    setTimeout(() => { if (m.isConnected) m.close(); }, 9000);
  }

  showPlayer(p) {
    const g = this.game;
    const list = FIELDS.filter((f) => BUYABLE(f) && g.props[f.index].owner === p.id)
      .map((f) => {
        const pr = g.props[f.index];
        return `<div class="mrow${pr.mortgaged ? ' mortgaged' : ''}"><span class="sw" style="background:${fieldColor(f)}"></span>
          <span class="nm">${esc(f.name)}</span><span class="hs">${pr.houses === 5 ? '🏨' : '🏠'.repeat(pr.houses)}</span></div>`;
      }).join('') || '<p>Keine Grundstücke.</p>';
    const m = this.modal(`<button class="close-x">✕</button><h2 style="color:${p.color}">${esc(p.name)}</h2>
      <p>Bargeld: <b>${p.money} €</b> · Gesamtvermögen: <b>${g.netWorth(p)} €</b>${p.jailCards.length ? ` · 🎫 ${p.jailCards.length}` : ''}</p>
      <div style="width:min(420px,88vw)">${list}</div>`);
    m.querySelector('.close-x').onclick = () => m.close();
    m.onclick = (e) => { if (e.target === m) m.close(); };
  }

  // ---------- Entscheidungen ----------
  askBuy(p, f) {
    return new Promise((resolve) => {
      const m = this.modal(`<h2>${esc(p.name)}: Kaufen?</h2>${this.deedHTML(f.index)}
        <div class="btns"><button class="btn big green" data-b="1">Kaufen für ${f.price} €</button>
        <button class="btn big" data-b="0">🔨 Versteigern</button></div>
        <p style="text-align:center;color:#9fb0c2;font-size:13px;margin-bottom:0">Kontostand: ${p.money} €</p>`);
      m.querySelectorAll('[data-b]').forEach((b) => { b.onclick = () => { m.close(); resolve(b.dataset.b === '1'); }; });
    });
  }

  showCard(deck, card, p, opts = {}) {
    return new Promise((resolve) => {
      const color = deck === 'chance' ? '#2e7d32' : '#1565c0';
      const m = this.modal(`<div class="cardwrap"><div class="evcard" style="--c:${color}">
          <div class="face"><div class="t">${deck === 'chance' ? '🍀 GLÜCK' : '🏛️ STADTKASSE'}</div><div class="x">${esc(card.text)}</div></div>
          <div class="back">${deck === 'chance' ? '🍀' : '🏛️'}</div></div></div>
        <div class="btns"><button class="btn primary">OK</button></div>`);
      let done = false;
      const fin = () => { if (done) return; done = true; m.close(); resolve(); };
      m.querySelector('button').onclick = fin;
      if (p.ai || (opts && opts.auto)) setTimeout(fin, Math.max(1800, this.game.aiDelay * 3.5));
    });
  }

  // ---------- Versteigerung ----------
  auctionStart(f) {
    this.auctionEl = this.modal(`<div class="auction"><h2>🔨 Versteigerung</h2>${this.deedHTML(f.index)}
      <div class="high">Gebot: 0 €</div><div class="who">Noch kein Gebot</div><div class="turn"></div><div class="btns"></div></div>`);
  }

  auctionUpdate(f, high, bidder, msg) {
    if (!this.auctionEl) return;
    this.auctionEl.querySelector('.high').textContent = `Gebot: ${high} €`;
    this.auctionEl.querySelector('.who').innerHTML = `${bidder ? `Höchstbietend: <b style="color:${bidder.color}">${esc(bidder.name)}</b> · ` : ''}${esc(msg)}`;
  }

  auctionBid(p, f, high) {
    return new Promise((resolve) => {
      const el = this.auctionEl;
      el.querySelector('.turn').innerHTML = `<span style="color:${p.color}">${esc(p.name)}</span> ist dran (${p.money} €)`;
      const steps = [10, 50, 100];
      const box = el.querySelector('.btns');
      box.innerHTML = steps.map((s) => `<button class="btn green" data-v="${high + s}" ${high + s > p.money ? 'disabled' : ''}>${high + s} €</button>`).join('')
        + `<input type="number" min="${high + 1}" max="${p.money}" value="${Math.min(p.money, high + 20)}" />
           <button class="btn" data-c="1">Bieten</button><button class="btn primary" data-v="0">Aussteigen</button>`;
      const done = (v) => { box.innerHTML = ''; el.querySelector('.turn').textContent = ''; resolve(v); };
      box.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => done(+b.dataset.v); });
      box.querySelector('[data-c]').onclick = () => {
        const v = Math.floor(+box.querySelector('input').value);
        if (v > high && v <= p.money) done(v); else this.toast(`Gebot muss zwischen ${high + 1} € und ${p.money} € liegen.`);
      };
    });
  }

  auctionEnd() {
    if (this.auctionEl) { const el = this.auctionEl; this.auctionEl = null; setTimeout(() => el.close(), 900); }
  }

  // ---------- Verwalten ----------
  openManage(p, debt = null) {
    const g = this.game;
    return new Promise((resolve) => {
      const m = this.modal('<div class="manage"></div>');
      const render = () => {
        const owned = FIELDS.filter((f) => BUYABLE(f) && g.props[f.index].owner === p.id);
        const rows = owned.map((f) => {
          const pr = g.props[f.index];
          const isStreet = f.type === 'street';
          const hc = isStreet ? GROUPS[f.group].house : 0;
          const b = [];
          if (isStreet && !debt) b.push(`<button class="btn sm green" data-a="build" data-i="${f.index}" ${g.canBuild(p, f.index) ? '' : 'disabled'} title="${hc} €">+ ${pr.houses === 4 ? 'Hotel' : 'Haus'}</button>`);
          if (isStreet) b.push(`<button class="btn sm" data-a="sell" data-i="${f.index}" ${g.canSell(p, f.index) ? '' : 'disabled'} title="+${hc / 2} €">− Verkaufen</button>`);
          if (pr.mortgaged) b.push(`<button class="btn sm gold" data-a="unm" data-i="${f.index}" ${g.canUnmortgage(p, f.index) && !debt ? '' : 'disabled'}>Ablösen ${g.unmortgageCost(f.index)} €</button>`);
          else b.push(`<button class="btn sm" data-a="mort" data-i="${f.index}" ${g.canMortgage(p, f.index) ? '' : 'disabled'}>Hypothek +${f.mortgage} €</button>`);
          return `<div class="mrow${pr.mortgaged ? ' mortgaged' : ''}"><span class="sw" style="background:${fieldColor(f)}"></span>
            <span class="nm">${esc(f.name)}<small>${isStreet ? `Miete ${g.rentFor(f.index)} €` : ''}</small></span>
            <span class="hs">${pr.houses === 5 ? '🏨' : '🏠'.repeat(pr.houses)}</span>${b.join('')}</div>`;
        }).join('') || '<p>Du besitzt noch keine Grundstücke.</p>';
        const debtBox = debt ? `<div class="debt">Du musst ${debt.amount} € zahlen${debt.creditor ? ` an ${esc(debt.creditor.name)}` : ''}.<br>
          Bargeld: ${p.money} € · Maximal erzielbar: ${g.liquidValue(p)} €</div>` : '';
        const btns = debt
          ? `<button class="btn big green" data-a="paydebt" ${p.money >= debt.amount ? '' : 'disabled'}>💶 Bezahlen</button>
             <button class="btn big primary" data-a="bankrupt">💥 Bankrott erklären</button>`
          : '<button class="btn big" data-a="close">Schließen</button>';
        m.querySelector('.manage').innerHTML = `<h2 style="color:${p.color}">🏗 ${esc(p.name)} – Besitz verwalten</h2>${debtBox}
          <p style="color:#9fb0c2;font-size:13px;margin-top:0">Bargeld: <b style="color:#fff">${p.money} €</b>. Häuser nur auf kompletten Farbgruppen ohne Hypothek, gleichmäßig bauen. Verkauf zum halben Preis.</p>
          ${rows}<div class="btns">${btns}</div>`;
        m.querySelectorAll('[data-a]').forEach((b) => {
          b.onclick = async () => {
            const i = +b.dataset.i;
            switch (b.dataset.a) {
              case 'build':
                if (!g.canBuild(p, i)) break;
                m.style.display = 'none';
                await this.swipeCard(p, GROUPS[FIELDS[i].group].house, null, `${g.props[i].houses === 4 ? 'Hotel' : 'Haus'} auf ${FIELDS[i].name}`);
                m.style.display = '';
                await this.doAction('build', p, i);
                break;
              case 'sell': await this.doAction('sell', p, i); break;
              case 'mort': await this.doAction('mortgage', p, i); break;
              case 'unm':
                if (!g.canUnmortgage(p, i)) break;
                m.style.display = 'none';
                await this.swipeCard(p, g.unmortgageCost(i), null, `Hypothek ablösen: ${FIELDS[i].name}`);
                m.style.display = '';
                await this.doAction('unmortgage', p, i);
                break;
              case 'close': m.close(); resolve('closed'); return;
              case 'paydebt': m.close(); resolve('paid'); return;
              case 'bankrupt':
                if (!confirm(`${p.name}: Wirklich Bankrott erklären?`)) return;
                m.close(); resolve('bankrupt'); return;
              default: break;
            }
            render();
          };
        });
      };
      render();
    });
  }

  raiseFunds(p, amount, creditor) {
    this.toast(`${p.name} muss Geld beschaffen!`);
    return this.openManage(p, { amount, creditor });
  }

  // ---------- Handel ----------
  openTrade(p) {
    const g = this.game;
    const others = g.activePlayers().filter((o) => o.id !== p.id);
    if (!others.length) return;
    const m = this.modal('<div class="trade"></div>');
    let partner = others[0];
    const render = () => {
      const list = (pl, side) => FIELDS.filter((f) => BUYABLE(f) && g.props[f.index].owner === pl.id).map((f) => {
        const ok = g.tradeable(pl, f.index);
        return `<label class="it" style="${ok ? '' : 'opacity:.4'}"><input type="checkbox" data-s="${side}" value="${f.index}" ${ok ? '' : 'disabled'}/>
          <span class="sw" style="background:${fieldColor(f)}"></span>${esc(f.name)}${g.props[f.index].mortgaged ? ' (Hyp.)' : ''}</label>`;
      }).join('') || '<i style="color:#9fb0c2">Keine Grundstücke</i>';
      m.querySelector('.trade').innerHTML = `<h2>🤝 Handel vorschlagen</h2>
        <div style="margin-bottom:10px">Handelspartner: <select id="tp">${others.map((o) => `<option value="${o.id}" ${o === partner ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>
        <div class="cols">
          <div class="col"><h3 style="color:${p.color}">Du gibst (${esc(p.name)})</h3>${list(p, 'give')}
            <div class="money">Geld: <input type="number" id="gm" min="0" max="${p.money}" value="0"/> € (max ${p.money})</div>
            ${p.jailCards.length ? `<div class="money">Freikarten: <input type="number" id="gc" min="0" max="${p.jailCards.length}" value="0"/></div>` : ''}</div>
          <div class="col"><h3 style="color:${partner.color}">Du bekommst (${esc(partner.name)})</h3>${list(partner, 'get')}
            <div class="money">Geld: <input type="number" id="pm" min="0" max="${partner.money}" value="0"/> € (max ${partner.money})</div>
            ${partner.jailCards.length ? `<div class="money">Freikarten: <input type="number" id="pc" min="0" max="${partner.jailCards.length}" value="0"/></div>` : ''}</div>
        </div>
        <p style="font-size:12px;color:#9fb0c2">Grundstücke mit Gebäuden in ihrer Farbgruppe können nicht gehandelt werden. Wer ein Grundstück mit Hypothek übernimmt, zahlt sofort 10 % Zinsen.</p>
        <div class="btns"><button class="btn big green" id="tsend">Angebot machen</button><button class="btn big" id="tclose">Abbrechen</button></div>`;
      m.querySelector('#tp').onchange = (e) => { partner = g.players[+e.target.value]; render(); };
      m.querySelector('#tclose').onclick = () => m.close();
      m.querySelector('#tsend').onclick = async () => {
        const val = (id) => Math.max(0, Math.floor(+(m.querySelector(id)?.value || 0)));
        const o = {
          from: p.id, to: partner.id,
          give: [...m.querySelectorAll('[data-s=give]:checked')].map((c) => +c.value),
          get: [...m.querySelectorAll('[data-s=get]:checked')].map((c) => +c.value),
          giveMoney: val('#gm'), getMoney: val('#pm'), giveCards: val('#gc'), getCards: val('#pc'),
        };
        if (!g.validTrade(o)) { this.toast('Ungültiges Angebot.'); return; }
        m.close();
        const ok = await this.doAction('trade', o);
        this.toast(ok ? `${partner.name} nimmt an! 🤝` : `${partner.name} lehnt ab.`);
      };
    };
    render();
  }

  tradeSummary(o) {
    const g = this.game;
    const side = (props, money, cards) => {
      const parts = props.map((i) => `<span style="color:${fieldColor(FIELDS[i])}">■</span> ${esc(FIELDS[i].name)}`);
      if (money) parts.push(`💶 ${money} €`);
      if (cards) parts.push(`🎫 ${cards} Freikarte(n)`);
      return parts.length ? parts.join('<br>') : '<i>nichts</i>';
    };
    const a = g.players[o.from];
    const b = g.players[o.to];
    return `<div class="cols"><div class="col"><h3 style="color:${a.color}">${esc(a.name)} gibt</h3>${side(o.give, o.giveMoney, o.giveCards)}</div>
      <div class="col"><h3 style="color:${b.color}">${esc(b.name)} gibt</h3>${side(o.get, o.getMoney, o.getCards)}</div></div>`;
  }

  askTrade(o) {
    const g = this.game;
    return new Promise((resolve) => {
      const b = g.players[o.to];
      const m = this.modal(`<div class="trade"><h2>🤝 Handelsangebot an <span style="color:${b.color}">${esc(b.name)}</span></h2>
        ${this.tradeSummary(o)}<div class="btns"><button class="btn big green" data-r="1">Annehmen</button><button class="btn big primary" data-r="0">Ablehnen</button></div></div>`);
      m.querySelectorAll('[data-r]').forEach((x) => { x.onclick = () => { m.close(); resolve(x.dataset.r === '1'); }; });
    });
  }

  // ---------- Ende / Regeln ----------
  gameOver(winner) {
    this.pending = null;
    $('#actions').innerHTML = '';
    this.modal(`<div class="winner"><div class="crown">👑</div><h2>${winner ? `${esc(winner.name)} gewinnt!` : 'Spiel beendet'}</h2>
      <p>${winner ? `Mit einem Vermögen von ${this.game.netWorth(winner)} € ist ${esc(winner.name)} der neue Stadtbaron.` : ''}</p>
      <div class="btns"><button class="btn big primary" onclick="location.href = location.pathname">Neues Spiel</button></div></div>`);
  }

  showRules() {
    const m = this.modal(`<div class="rules"><button class="close-x">✕</button><h2>📖 Spielregeln</h2>
      <h3>Ziel</h3>Kaufe Grundstücke, baue Häuser und Hotels und treibe deine Mitspieler in den Bankrott. Wer als Letzter übrig bleibt, gewinnt.
      <h3>Zug</h3>Würfle mit zwei Würfeln und ziehe vorwärts. Bei einem Pasch darfst du nochmal würfeln – beim dritten Pasch in Folge geht es direkt ins Gefängnis. Über START gibt es 200 €.
      <h3>Grundstücke</h3>Landest du auf einem freien Grundstück, kannst du es kaufen. Tust du es nicht, wird es versteigert – alle dürfen mitbieten. Auf fremden Grundstücken zahlst du Miete. Besitzt jemand eine ganze Farbgruppe, verdoppelt sich die Miete unbebauter Straßen.
      <h3>Bahnhöfe & Werke</h3>Bahnhöfe: 25/50/100/200 € je nach Anzahl. Werke: 4× Augenzahl, mit beiden Werken 10×.
      <h3>Bauen</h3>Mit einer kompletten Farbgruppe (ohne Hypothek) darfst du Häuser bauen – gleichmäßig verteilt. Nach 4 Häusern folgt ein Hotel. Die Bank hat nur 32 Häuser und 12 Hotels. Gebäude werden zum halben Preis an die Bank zurückverkauft.
      <h3>Hypotheken</h3>Unbebaute Grundstücke kannst du für den halben Kaufpreis beleihen. Darauf gibt es keine Miete. Ablösen kostet den Hypothekenwert plus 10 %.
      <h3>Gefängnis</h3>Raus kommst du mit einem Pasch (max. 3 Versuche), 50 € Kaution oder einer Freikarte. Nach dem dritten Fehlversuch musst du 50 € zahlen und ziehst die gewürfelte Augenzahl. Im Gefängnis kassierst du weiterhin Miete.
      <h3>Bankrott</h3>Kannst du eine Schuld nicht begleichen, obwohl du alles verkauft und beliehen hast, bist du bankrott. Dein Besitz geht an den Gläubiger – oder wird bei Schulden an die Bank versteigert.
      <h3>Handel</h3>Du kannst in deinem Zug jederzeit Grundstücke, Geld und Freikarten mit anderen tauschen.</div>`);
    m.querySelector('.close-x').onclick = () => m.close();
    m.onclick = (e) => { if (e.target === m) m.close(); };
  }
}
