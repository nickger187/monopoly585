import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FIELDS, GROUPS, JAIL_INDEX } from './data.js';

// Brett-Geometrie (Welteinheiten)
const C = 1.6;            // Eckfeld-Größe
const W = 1.0;            // Feldbreite
const L = C + 4.5 * W;    // halbe Brettlänge (6.1)
const D = C;              // Feldtiefe
const BAND = 0.34;        // Farbband-Tiefe
const S = 4096 / (2 * L); // Canvas-Pixel pro Einheit

// 8 Sitzplätze rund um den Tisch (0 = Süden/START-Seite, dann alle 45°)
export const SEAT_NAMES = ['Süden (START-Seite)', 'Südosten', 'Osten (Wilhelmstraße-Seite)', 'Nordosten', 'Norden (Stadtpark-Seite)', 'Nordwesten', 'Westen (Gefängnis-Seite)', 'Südwesten'];
export const seatAngle = (s) => (s * Math.PI) / 4;
const seatCardDist = (s) => (s % 2 === 0 ? L + 1.0 : Math.SQRT2 * L + 1.0);

function deedCanvas(f) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 352;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fbf8ef';
  ctx.fillRect(0, 0, 256, 352);
  ctx.strokeStyle = '#1d2b26'; ctx.lineWidth = 4; ctx.strokeRect(6, 6, 244, 340);
  const color = f.type === 'street' ? GROUPS[f.group].color : f.type === 'station' ? '#37474f' : '#607d8b';
  ctx.fillStyle = color;
  ctx.fillRect(14, 14, 228, 78);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.font = '700 13px "Segoe UI", sans-serif';
  ctx.fillText(f.type === 'street' ? GROUPS[f.group].name.toUpperCase() : f.type === 'station' ? 'BAHNHOF' : 'VERSORGUNGSWERK', 128, 34);
  ctx.font = '900 21px "Segoe UI", sans-serif';
  const words = f.name.toUpperCase();
  const lines = ctx.measureText(words).width > 215 ? wrapText(ctx, words, 215) : [words];
  lines.slice(0, 2).forEach((ln, i) => ctx.fillText(ln, 128, (lines.length > 1 ? 58 : 66) + i * 22));
  ctx.fillStyle = '#1d2b26';
  ctx.font = '600 17px "Segoe UI", sans-serif';
  const row = (y, a, b) => { ctx.textAlign = 'left'; ctx.fillText(a, 22, y); ctx.textAlign = 'right'; ctx.fillText(b, 234, y); };
  if (f.type === 'street') {
    row(122, 'Miete', `${f.rent[0]} €`);
    ['1 Haus', '2 Häuser', '3 Häuser', '4 Häuser', 'Hotel'].forEach((t, i) => row(148 + i * 25, t, `${f.rent[i + 1]} €`));
    row(285, 'Hauskosten', `${GROUPS[f.group].house} €`);
  } else if (f.type === 'station') {
    ['1 Bahnhof', '2 Bahnhöfe', '3 Bahnhöfe', '4 Bahnhöfe'].forEach((t, i) => row(130 + i * 30, t, `${25 * 2 ** i} €`));
    ctx.textAlign = 'center'; ctx.font = '60px "Segoe UI Emoji", sans-serif'; ctx.fillText('🚂', 128, 300);
  } else {
    ctx.textAlign = 'center';
    ctx.fillText('1 Werk: 4 × Augen', 128, 135);
    ctx.fillText('2 Werke: 10 × Augen', 128, 165);
    ctx.font = '60px "Segoe UI Emoji", sans-serif'; ctx.fillText(f.icon, 128, 260);
  }
  ctx.textAlign = 'center';
  ctx.font = '700 15px "Segoe UI", sans-serif';
  ctx.fillText(`Hypothek ${f.mortgage} €`, 128, 330);
  return cv;
}

const easeOut = (k) => 1 - (1 - k) ** 3;
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);

export function fieldInfo(i) {
  const side = Math.floor(i / 10);
  const k = i % 10;
  const e = L - C / 2;
  if (k === 0) {
    const corners = [[e, e], [-e, e], [-e, -e], [e, -e]];
    const [x, z] = corners[side];
    return { x, z, corner: true, inw: { x: -Math.sign(x), z: -Math.sign(z) }, rot: [0, Math.PI / 2, Math.PI, -Math.PI / 2][side] };
  }
  const t = L - C - (k - 0.5) * W;
  switch (side) {
    case 0: return { x: t, z: e, inw: { x: 0, z: -1 }, rot: 0 };
    case 1: return { x: -e, z: t, inw: { x: 1, z: 0 }, rot: Math.PI / 2 };
    case 2: return { x: -t, z: -e, inw: { x: 0, z: 1 }, rot: Math.PI };
    default: return { x: e, z: -t, inw: { x: -1, z: 0 }, rot: -Math.PI / 2 };
  }
}

function pointToField(x, z) {
  if (Math.abs(x) > L || Math.abs(z) > L) return -1;
  const inner = L - C;
  if (z > inner) {
    if (x > inner) return 0;
    if (x < -inner) return 10;
    return Math.ceil((inner - x) / W);
  }
  if (z < -inner) {
    if (x < -inner) return 20;
    if (x > inner) return 30;
    return 20 + Math.ceil((x + inner) / W);
  }
  if (x < -inner) return 10 + Math.ceil((inner - z) / W);
  if (x > inner) return 30 + Math.ceil((z + inner) / W);
  return -1;
}

// ---------- Canvas-Texturen ----------
function wrapText(ctx, text, maxW) {
  const words = text.split(/[\s]+/);
  const lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  // Lange Einzelwörter mit Bindestrich trennen
  return lines.flatMap((l) => (ctx.measureText(l).width > maxW && l.includes('-') ? l.split('-').map((s, i, a) => (i < a.length - 1 ? `${s}-` : s)) : [l]));
}

function drawBoardCanvas() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 4096;
  const ctx = cv.getContext('2d');
  const px = (v) => v * S;
  // Hintergrund
  ctx.fillStyle = '#d4e9d8';
  ctx.fillRect(0, 0, 4096, 4096);
  const font = (w, size) => `${w} ${Math.round(px(size))}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
  const emoji = (size) => `${Math.round(px(size))}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;

  FIELDS.forEach((f, i) => {
    const info = fieldInfo(i);
    const cx = px(info.x + L);
    const cy = px(info.z + L);
    ctx.save();
    ctx.translate(cx, cy);
    if (info.corner) {
      ctx.rotate(info.rot);
      const h = px(C / 2);
      ctx.fillStyle = '#f6f2e4';
      ctx.fillRect(-h, -h, 2 * h, 2 * h);
      ctx.strokeStyle = '#1d2b26';
      ctx.lineWidth = 6;
      ctx.strokeRect(-h, -h, 2 * h, 2 * h);
      if (f.type === 'jail') {
        const cs = px(C * 0.68);
        ctx.fillStyle = '#f7a440';
        ctx.fillRect(-h, -h, cs, cs);
        ctx.strokeRect(-h, -h, cs, cs);
        ctx.save();
        ctx.translate(-h + cs / 2, -h + cs / 2);
        ctx.rotate(-Math.PI / 4);
        ctx.fillStyle = '#1d2b26';
        ctx.textAlign = 'center';
        ctx.font = font('900', 0.16);
        ctx.fillText('GEFÄNGNIS', 0, px(-0.22));
        ctx.font = emoji(0.32);
        ctx.fillText('🔒', 0, px(0.2));
        ctx.restore();
        // Gitterstäbe
        ctx.strokeStyle = 'rgba(29,43,38,0.55)';
        ctx.lineWidth = 8;
        for (let b = 1; b < 6; b++) {
          ctx.beginPath();
          ctx.moveTo(-h + (cs * b) / 6, -h + 10);
          ctx.lineTo(-h + (cs * b) / 6, -h + cs - 10);
          ctx.stroke();
        }
        ctx.fillStyle = '#1d2b26';
        ctx.font = font('800', 0.15);
        ctx.textAlign = 'center';
        ctx.save();
        ctx.translate(h - px(C * 0.16), -h + cs / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('NUR ZU', 0, 0);
        ctx.restore();
        ctx.fillText('BESUCH', -h + cs / 2, h - px(C * 0.1));
      } else {
        ctx.rotate(-Math.PI / 4);
        ctx.textAlign = 'center';
        ctx.fillStyle = '#1d2b26';
        if (f.type === 'go') {
          ctx.font = font('900', 0.36);
          ctx.fillStyle = '#c62828';
          ctx.fillText('START', 0, px(0.05));
          ctx.font = font('700', 0.12);
          ctx.fillStyle = '#1d2b26';
          ctx.fillText('200 € beim Überqueren', 0, px(-0.3));
          ctx.fillStyle = '#c62828';
          ctx.beginPath();
          const ay = px(0.3);
          ctx.moveTo(px(0.55), ay);
          ctx.lineTo(px(0.25), ay - px(0.15));
          ctx.lineTo(px(0.25), ay - px(0.06));
          ctx.lineTo(px(-0.55), ay - px(0.06));
          ctx.lineTo(px(-0.55), ay + px(0.06));
          ctx.lineTo(px(0.25), ay + px(0.06));
          ctx.lineTo(px(0.25), ay + px(0.15));
          ctx.closePath();
          ctx.fill();
        } else if (f.type === 'parking') {
          ctx.font = font('900', 0.2);
          ctx.fillText('STADTPARK', 0, px(-0.3));
          ctx.font = emoji(0.5);
          ctx.fillText('🌳', 0, px(0.25));
        } else if (f.type === 'gotojail') {
          ctx.font = font('900', 0.15);
          ctx.fillText('AB INS', 0, px(-0.38));
          ctx.fillText('GEFÄNGNIS!', 0, px(-0.2));
          ctx.font = emoji(0.48);
          ctx.fillText('👮', 0, px(0.32));
        }
      }
      ctx.restore();
      return;
    }
    ctx.rotate(info.rot);
    const w = px(W / 2);
    const d = px(D / 2);
    ctx.fillStyle = '#f6f2e4';
    ctx.fillRect(-w, -d, 2 * w, 2 * d);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1d2b26';
    const maxW = px(W * 0.86);
    const drawName = (y, size = 0.115) => {
      ctx.font = font('800', size);
      const lines = wrapText(ctx, f.name.toUpperCase(), maxW);
      lines.forEach((ln, k) => ctx.fillText(ln, 0, y + k * px(size * 1.15)));
    };
    const drawPrice = (txt) => {
      ctx.font = font('700', 0.12);
      ctx.fillText(txt, 0, d - px(0.1));
    };
    if (f.type === 'street') {
      ctx.fillStyle = GROUPS[f.group].color;
      ctx.fillRect(-w, -d, 2 * w, px(BAND));
      ctx.fillStyle = '#1d2b26';
      ctx.fillRect(-w, -d + px(BAND) - 3, 2 * w, 6);
      drawName(-d + px(BAND + 0.2));
      drawPrice(`${f.price} €`);
    } else if (f.type === 'station') {
      drawName(-d + px(0.22));
      ctx.font = emoji(0.42);
      ctx.fillText('🚂', 0, px(0.25));
      drawPrice(`${f.price} €`);
    } else if (f.type === 'utility') {
      drawName(-d + px(0.22));
      ctx.font = emoji(0.42);
      ctx.fillText(f.icon, 0, px(0.25));
      drawPrice(`${f.price} €`);
    } else if (f.type === 'chance') {
      ctx.font = font('900', 0.17);
      ctx.fillText('GLÜCK', 0, -d + px(0.28));
      ctx.font = emoji(0.6);
      ctx.fillText('🍀', 0, px(0.4));
    } else if (f.type === 'chest') {
      ctx.font = font('900', 0.13);
      ctx.fillText('STADTKASSE', 0, -d + px(0.26));
      ctx.font = emoji(0.55);
      ctx.fillText('🏛️', 0, px(0.4));
    } else if (f.type === 'tax') {
      drawName(-d + px(0.24), 0.11);
      ctx.font = emoji(0.4);
      ctx.fillText(f.name === 'Luxussteuer' ? '💎' : '🧾', 0, px(0.3));
      drawPrice(`Zahle ${f.amount} €`);
    }
    ctx.strokeStyle = '#1d2b26';
    ctx.lineWidth = 6;
    ctx.strokeRect(-w, -d, 2 * w, 2 * d);
    ctx.restore();
  });

  // Innenfeld-Rand
  ctx.strokeStyle = '#1d2b26';
  ctx.lineWidth = 10;
  ctx.strokeRect(px(C), px(C), px(2 * L - 2 * C), px(2 * L - 2 * C));
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 4096 - 14, 4096 - 14);

  // Logo in der Mitte
  ctx.save();
  ctx.translate(2048, 2048);
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = '#b3261e';
  const bw = px(5.2); const bh = px(1.15);
  ctx.beginPath();
  ctx.roundRect(-bw / 2, -bh / 2, bw, bh, 40);
  ctx.fill();
  ctx.lineWidth = 16;
  ctx.strokeStyle = '#fff';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font('900', 0.72);
  ctx.fillText('STADTBARON', 0, px(0.04));
  ctx.fillStyle = '#1d2b26';
  ctx.font = font('800', 0.26);
  ctx.fillText('LÜDENSCHEID · STADT DES LICHTS', 0, px(0.95));
  ctx.restore();

  // Kartenablagen
  const deckSpot = (x, z, rot, label, color) => {
    ctx.save();
    ctx.translate(px(x + L), px(z + L));
    ctx.rotate(rot);
    ctx.setLineDash([30, 20]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 10;
    ctx.strokeRect(-px(0.8), -px(0.5), px(1.6), px(1.0));
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.font = font('900', 0.14);
    ctx.textAlign = 'center';
    ctx.fillText(label, 0, px(0.7));
    ctx.restore();
  };
  deckSpot(-2.3, -2.3, -Math.PI / 4, 'GLÜCK', '#2e7d32');
  deckSpot(2.3, 2.3, -Math.PI / 4, 'STADTKASSE', '#1565c0');
  return cv;
}

function diceFaceTexture(n) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#fbfbf7';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#c62828';
  const pip = (x, y) => { ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.fill(); };
  const a = 32; const b = 64; const c = 96;
  const map = {
    1: [[b, b]], 2: [[a, a], [c, c]], 3: [[a, a], [b, b], [c, c]],
    4: [[a, a], [c, a], [a, c], [c, c]], 5: [[a, a], [c, a], [b, b], [a, c], [c, c]],
    6: [[a, a], [c, a], [a, b], [c, b], [a, c], [c, c]],
  };
  if (n !== 1) ctx.fillStyle = '#1d2b26';
  map[n].forEach(([x, y]) => pip(x, y));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function cardTexture(type) {
  const cv = document.createElement('canvas');
  cv.width = 320; cv.height = 200;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = type === 'chance' ? '#43a047' : '#1e88e5';
  ctx.fillRect(0, 0, 320, 200);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, 300, 180);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '72px "Segoe UI Emoji", sans-serif';
  ctx.fillText(type === 'chance' ? '🍀' : '🏛️', 160, 85);
  ctx.font = 'bold 30px "Segoe UI", sans-serif';
  ctx.fillText(type === 'chance' ? 'GLÜCK' : 'STADTKASSE', 160, 160);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function woodTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1024;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#5b3a24';
  ctx.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 260; i++) {
    const y = Math.random() * 1024;
    ctx.strokeStyle = `rgba(${30 + Math.random() * 40},${15 + Math.random() * 20},5,${0.15 + Math.random() * 0.25})`;
    ctx.lineWidth = 1 + Math.random() * 4;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 1024; x += 64) ctx.lineTo(x, y + Math.sin(x / 140 + i) * 6);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- Spielfiguren ----------
function makeToken(index, color) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.3 });
  const pts = [
    [0, 0], [0.19, 0], [0.2, 0.04], [0.16, 0.07], [0.1, 0.12], [0.07, 0.22], [0.065, 0.3], [0.1, 0.33], [0.06, 0.36], [0, 0.36],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), mat);
  g.add(body);
  let top;
  switch (index) {
    case 0: { // Krone
      top = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.08, 24, 1, true), mat);
      ring.material = mat.clone(); ring.material.side = THREE.DoubleSide;
      top.add(ring);
      for (let k = 0; k < 5; k++) {
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 8), mat);
        const a = (k / 5) * Math.PI * 2;
        sp.position.set(Math.cos(a) * 0.11, 0.08, Math.sin(a) * 0.11);
        top.add(sp);
      }
      top.position.y = 0.41;
      break;
    }
    case 1: top = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), mat); top.rotation.set(0.6, 0.6, 0); top.position.y = 0.46; break;
    case 2: top = new THREE.Mesh(new THREE.OctahedronGeometry(0.11), mat); top.position.y = 0.48; break;
    case 3: top = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.03, 12, 32), mat); top.position.y = 0.47; break;
    case 4: {
      top = new THREE.Group();
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.16, 16), mat);
      top.add(c);
      for (let k = 0; k < 4; k++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.05), mat);
        const a = (k / 4) * Math.PI * 2;
        b.position.set(Math.cos(a) * 0.07, 0.1, Math.sin(a) * 0.07);
        top.add(b);
      }
      top.position.y = 0.44;
      break;
    }
    default: {
      const sh = new THREE.Shape();
      for (let k = 0; k < 10; k++) {
        const r = k % 2 ? 0.055 : 0.13;
        const a = (k / 10) * Math.PI * 2 + Math.PI / 2;
        if (k === 0) sh.moveTo(Math.cos(a) * r, Math.sin(a) * r); else sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 });
      geo.center();
      top = new THREE.Mesh(geo, mat);
      top.position.y = 0.5;
    }
  }
  g.add(top);
  g.userData.top = top;
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  g.scale.setScalar(1.15);
  return g;
}

export class BoardView {
  constructor(container) {
    this.container = container;
    this.tweens = [];
    this.tokens = [];
    this.buildings = new Map(); // idx -> {group, count}
    this.markers = new Map();
    this.followTarget = new THREE.Vector3();
    this.autoCam = true;
    this.followFactor = 0.2;
    this.seatBase = new THREE.Vector3();
    this.deedMeshes = new Map();
    this.currentSeat = null;
    this.speed = 1;
    this.onFieldClick = null;
    this.onFieldHover = null;
    this.initScene();
  }

  initScene() {
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.setSize(window.innerWidth, window.innerHeight);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    this.container.appendChild(r.domElement);

    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color('#1b2430');
    scene.fog = new THREE.Fog('#1b2430', 30, 60);

    const cam = this.camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 200);
    cam.position.set(0, 13, 12.5);
    const ctl = this.controls = new OrbitControls(cam, r.domElement);
    ctl.enableDamping = true;
    ctl.maxPolarAngle = Math.PI / 2.15;
    ctl.minDistance = 4;
    ctl.maxDistance = 40;
    ctl.target.set(0, 0, 0.8);
    ctl.addEventListener('start', () => { this.userCamTime = performance.now(); });

    scene.add(new THREE.HemisphereLight('#fff8ec', '#3a3020', 0.9));
    const sun = new THREE.DirectionalLight('#fff3dd', 2.2);
    sun.position.set(-8, 16, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -13; sc.right = 13; sc.top = 13; sc.bottom = -13; sc.near = 1; sc.far = 45;
    sun.shadow.bias = -0.0004;
    scene.add(sun);
    const fill = new THREE.PointLight('#88aaff', 0.6, 40);
    fill.position.set(8, 6, -8);
    scene.add(fill);

    // Tisch
    const table = new THREE.Mesh(
      new THREE.CircleGeometry(26, 64),
      new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.75 }),
    );
    table.rotation.x = -Math.PI / 2;
    table.position.y = -0.32;
    table.receiveShadow = true;
    scene.add(table);

    // Brett
    const boardTex = new THREE.CanvasTexture(drawBoardCanvas());
    boardTex.colorSpace = THREE.SRGBColorSpace;
    boardTex.anisotropy = r.capabilities.getMaxAnisotropy();
    const side = new THREE.MeshStandardMaterial({ color: '#7a1f1a', roughness: 0.5 });
    const top = new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.65 });
    const board = this.board = new THREE.Mesh(new THREE.BoxGeometry(2 * L, 0.3, 2 * L), [side, side, top, side, side, side]);
    board.position.y = -0.15;
    board.receiveShadow = true;
    board.castShadow = true;
    scene.add(board);

    // Hover-Markierung
    this.hover = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, depthWrite: false }),
    );
    this.hover.rotation.x = -Math.PI / 2;
    this.hover.position.y = 0.004;
    this.hover.visible = false;
    scene.add(this.hover);

    // Kartenstapel
    this.decks = {};
    [['chance', -2.3, -2.3], ['chest', 2.3, 2.3]].forEach(([type, x, z]) => {
      const tex = cardTexture(type);
      const edge = new THREE.MeshStandardMaterial({ color: '#f1efe6' });
      const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
      const geo = new THREE.BoxGeometry(1.5, 0.22, 0.92);
      const deck = new THREE.Mesh(geo, [edge, edge, faceMat, edge, edge, edge]);
      deck.position.set(x, 0.11, z);
      deck.rotation.y = Math.PI / 4;
      deck.castShadow = true;
      deck.receiveShadow = true;
      scene.add(deck);
      this.decks[type] = { mesh: deck, faceMat, edge };
    });

    // Würfel
    const faceMats = [2, 5, 1, 6, 3, 4].map((n) => new THREE.MeshStandardMaterial({ map: diceFaceTexture(n), roughness: 0.35 }));
    this.dice = [0, 1].map((k) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), faceMats);
      m.castShadow = true;
      m.position.set(k ? 0.45 : -0.45, 0.25, 1.3);
      scene.add(m);
      return m;
    });

    // Interaktion
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    let downPos = null;
    r.domElement.addEventListener('pointerdown', (e) => { downPos = [e.clientX, e.clientY]; });
    r.domElement.addEventListener('pointerup', (e) => {
      if (!downPos || Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 5) return;
      const idx = this.pickField(e);
      if (idx >= 0 && this.onFieldClick) this.onFieldClick(idx);
    });
    r.domElement.addEventListener('pointermove', (e) => {
      const idx = this.pickField(e);
      if (idx >= 0) {
        const info = fieldInfo(idx);
        this.hover.visible = true;
        this.hover.position.x = info.x;
        this.hover.position.z = info.z;
        const along = info.corner ? C : W;
        const isX = info.corner || info.inw.z !== 0;
        this.hover.scale.set(isX ? along : D, isX ? (info.corner ? C : D) : W, 1);
        r.domElement.style.cursor = 'pointer';
      } else {
        this.hover.visible = false;
        r.domElement.style.cursor = '';
      }
      if (this.onFieldHover) this.onFieldHover(idx, e);
    });

    window.addEventListener('resize', () => {
      cam.aspect = window.innerWidth / window.innerHeight;
      cam.updateProjectionMatrix();
      r.setSize(window.innerWidth, window.innerHeight);
    });

    this.clock = new THREE.Clock();
    const loop = () => {
      requestAnimationFrame(loop);
      this.update();
      r.render(scene, cam);
    };
    loop();
  }

  pickField(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.mouse, this.camera);
    const hit = this.raycaster.intersectObject(this.board)[0];
    if (!hit || hit.point.y < -0.01) return -1;
    return pointToField(hit.point.x, hit.point.z);
  }

  update() {
    const now = performance.now();
    this.tweens = this.tweens.filter((tw) => {
      const k = Math.min(1, (now - tw.t0) / tw.dur);
      tw.fn(k);
      if (k >= 1) { tw.resolve(); return false; }
      return true;
    });
    // Kamera folgt sanft
    const userActive = this.userCamTime && now - this.userCamTime < 4000;
    if (this.autoCam && !userActive && !this.camTweening) {
      const tgt = this.controls.target;
      const delta = this.followTarget.clone().sub(tgt).multiplyScalar(0.04);
      tgt.add(delta);
      this.camera.position.add(delta);
    }
    // Leichtes Schweben der aktuellen Figur
    const t = now / 1000;
    this.tokens.forEach((tk, i) => {
      if (!tk) return;
      tk.userData.top.rotation.y = t * (i === this.activeId ? 1.6 : 0.4);
      if (tk.userData.ring) tk.userData.ring.material.opacity = i === this.activeId ? 0.55 + Math.sin(t * 4) * 0.25 : 0;
    });
    this.controls.update();
  }

  tween(dur, fn) {
    return new Promise((resolve) => {
      this.tweens.push({ t0: performance.now(), dur: Math.max(1, dur / this.speed), fn, resolve });
    });
  }

  // ---------- Spieler ----------
  setupPlayers(players) {
    players.forEach((p) => {
      const tk = makeToken(p.id, p.color);
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.24, 0.3, 32),
        new THREE.MeshBasicMaterial({ color: p.color, transparent: true, opacity: 0, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.01;
      tk.add(ring);
      tk.userData.ring = ring;
      const pos = this.slotPos(0, p.id, false);
      tk.position.copy(pos);
      this.scene.add(tk);
      this.tokens[p.id] = tk;
    });
  }

  slotPos(idx, pid, inJail) {
    const info = fieldInfo(idx);
    const v = new THREE.Vector3(info.x, 0, info.z);
    if (idx === JAIL_INDEX) {
      // Ecke unten links: Zelle liegt Richtung +x / −z
      if (inJail) {
        v.x += 0.26 + ((pid % 3) - 1) * 0.22;
        v.z += -0.26 + (Math.floor(pid / 3) - 0.5) * 0.26;
      } else {
        const slots = [[-0.55, -0.6], [-0.55, -0.2], [-0.55, 0.2], [-0.1, 0.55], [0.28, 0.55], [0.64, 0.55]];
        v.x += slots[pid][0];
        v.z += slots[pid][1];
      }
      return v;
    }
    if (info.corner) {
      v.x += ((pid % 3) - 1) * 0.36;
      v.z += (Math.floor(pid / 3) - 0.5) * 0.4;
      return v;
    }
    const tan = { x: -info.inw.z, z: info.inw.x };
    const col = (pid % 2) - 0.5;
    const row = Math.floor(pid / 2);
    const depth = 0.2 - row * 0.3;
    v.x += tan.x * col * 0.42 + info.inw.x * depth;
    v.z += tan.z * col * 0.42 + info.inw.z * depth;
    return v;
  }

  setActive(pid) { this.activeId = pid; }

  // ---------- Sitzplätze & Perspektive ----------
  setFollow(x, z) {
    this.followTarget.set(this.seatBase.x + x * this.followFactor, 0, this.seatBase.z + z * this.followFactor);
  }

  camDist() {
    const aspect = window.innerWidth / window.innerHeight;
    return Math.min(1.9, Math.max(1, 1.35 / aspect));
  }

  async viewSeat(seat, dur = 1400) {
    if (this.currentSeat === seat) return;
    this.currentSeat = seat;
    const th = seatAngle(seat);
    const d = this.camDist();
    const u = { x: Math.sin(th), z: Math.cos(th) };
    this.seatBase.set(u.x * 2.2, 0, u.z * 2.2);
    this.followTarget.copy(this.seatBase);
    const cam = this.camera.position;
    const a0 = Math.atan2(cam.x, cam.z);
    let diff = th - a0;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    const r0 = Math.hypot(cam.x, cam.z); const r1 = 14.5 * d;
    const y0 = cam.y; const y1 = 9.5 * d;
    const t0 = this.controls.target.clone();
    this.camTweening = true;
    this.userCamTime = 0;
    await this.tween(dur, (k) => {
      const e = easeInOut(k);
      const a = a0 + diff * e;
      const r = r0 + (r1 - r0) * e;
      cam.set(Math.sin(a) * r, y0 + (y1 - y0) * e + Math.sin(k * Math.PI) * 2, Math.cos(a) * r);
      this.controls.target.lerpVectors(t0, this.seatBase, e);
    });
    this.camTweening = false;
  }

  setupSeats(players) {
    this.seatOf = {};
    players.forEach((p) => {
      this.seatOf[p.id] = p.seat;
      // Namensschild vor dem Platz
      const cv = document.createElement('canvas');
      cv.width = 512; cv.height = 96;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.roundRect(4, 4, 504, 88, 40); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = '900 52px "Segoe UI", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(p.name, 256, 50);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.45), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6 }));
      const th = seatAngle(p.seat);
      const dist = seatCardDist(p.seat) + 2.5;
      plate.position.set(Math.sin(th) * dist, -0.31, Math.cos(th) * dist);
      plate.rotation.set(-Math.PI / 2, th, 0, 'YXZ');
      plate.receiveShadow = true;
      this.scene.add(plate);
      p._plate = plate;
    });
  }

  // ---------- Besitzurkunden vor den Spielern ----------
  layoutDeeds(game) {
    const order = ['brown', 'lightblue', 'pink', 'orange', 'red', 'yellow', 'green', 'darkblue', 'station', 'utility'];
    const want = new Map();
    game.players.forEach((p) => {
      if (p.bankrupt) return;
      const owned = FIELDS.filter((f) => game.props[f.index] && game.props[f.index].owner === p.id);
      const cols = order.map((key) => owned.filter((f) => (f.group || f.type) === key)).filter((c) => c.length);
      const th = seatAngle(p.seat);
      const u = { x: Math.sin(th), z: Math.cos(th) };
      const tan = { x: Math.cos(th), z: -Math.sin(th) };
      const base = seatCardDist(p.seat);
      const spacing = cols.length > 8 ? 1.05 : 1.15;
      cols.forEach((col, ci) => {
        const off = (ci - (cols.length - 1) / 2) * spacing;
        col.forEach((f, k) => {
          const dist = base + k * 0.4;
          want.set(f.index, {
            x: u.x * dist + tan.x * off, z: u.z * dist + tan.z * off, y: -0.31 + 0.006 * (k + 1), th,
            flipped: game.props[f.index].mortgaged,
          });
        });
      });
    });
    // Vorhandene Karten anpassen / entfernen
    for (const [idx, mesh] of this.deedMeshes) {
      if (!want.has(idx)) {
        this.deedMeshes.delete(idx);
        const info = fieldInfo(idx);
        this.flyDeed(mesh, { x: info.x, z: info.z, y: 0.3, th: 0, flipped: false }).then(() => this.scene.remove(mesh));
      }
    }
    for (const [idx, t] of want) {
      let mesh = this.deedMeshes.get(idx);
      if (!mesh) {
        mesh = this.makeDeedMesh(idx);
        const info = fieldInfo(idx);
        mesh.position.set(info.x, 0.05, info.z);
        mesh.rotation.set(0, t.th, 0, 'YXZ');
        mesh.userData.t = null;
        this.scene.add(mesh);
        this.deedMeshes.set(idx, mesh);
      }
      const key = `${t.x.toFixed(3)},${t.z.toFixed(3)},${t.y.toFixed(3)},${t.flipped}`;
      if (mesh.userData.t !== key) {
        mesh.userData.t = key;
        this.flyDeed(mesh, t);
      }
    }
  }

  flyDeed(mesh, t) {
    const p0 = mesh.position.clone();
    const ry0 = mesh.rotation.y;
    const rz0 = mesh.rotation.z;
    let dRy = t.th - ry0;
    while (dRy > Math.PI) dRy -= 2 * Math.PI;
    while (dRy < -Math.PI) dRy += 2 * Math.PI;
    const rz1 = t.flipped ? Math.PI : 0;
    const dist = Math.hypot(t.x - p0.x, t.z - p0.z);
    const h = Math.min(3, 0.6 + dist * 0.25);
    const id = (mesh.userData.flyId || 0) + 1;
    mesh.userData.flyId = id;
    return this.tween(dist < 0.01 ? 500 : 650 + dist * 40, (k) => {
      if (mesh.userData.flyId !== id) return; // neuere Bewegung hat Vorrang
      const e = easeInOut(k);
      mesh.position.set(p0.x + (t.x - p0.x) * e, p0.y + (t.y - p0.y) * e + Math.sin(k * Math.PI) * (dist < 0.01 ? 0.5 : h), p0.z + (t.z - p0.z) * e);
      mesh.rotation.y = ry0 + dRy * e;
      mesh.rotation.z = rz0 + (rz1 - rz0) * e;
    });
  }

  makeDeedMesh(idx) {
    if (!this.deedBackMat) {
      const cv = document.createElement('canvas');
      cv.width = 256; cv.height = 352;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#7a1f1a'; ctx.fillRect(0, 0, 256, 352);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 8; ctx.strokeRect(14, 14, 228, 324);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
      ctx.translate(256, 352); ctx.rotate(Math.PI); // Rückseite liegt nach dem Umdrehen richtig herum
      ctx.font = '900 34px "Segoe UI", sans-serif';
      ctx.fillText('HYPOTHEK', 128, 170);
      ctx.font = '700 20px "Segoe UI", sans-serif';
      ctx.fillText('STADTBARON BANK', 128, 205);
      const tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.deedBackMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 });
      this.deedEdgeMat = new THREE.MeshStandardMaterial({ color: '#efeadb' });
    }
    const f = FIELDS[idx];
    const tex = new THREE.CanvasTexture(deedCanvas(f));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const e = this.deedEdgeMat;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.012, 1.34),
      [e, e, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }), this.deedBackMat, e, e]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  focusPlayer(pid) {
    const tk = this.tokens[pid];
    if (!tk) return;
    this.setFollow(tk.position.x, tk.position.z);
  }

  async moveToken(pid, from, steps) {
    const tk = this.tokens[pid];
    const dir = Math.sign(steps);
    const n = Math.abs(steps);
    const hopDur = n > 12 ? 120 : 210;
    let cur = from;
    for (let s = 0; s < n; s++) {
      const next = (cur + dir + 40) % 40;
      const a = tk.position.clone();
      const b = s === n - 1 ? this.slotPos(next, pid, false) : new THREE.Vector3(fieldInfo(next).x, 0, fieldInfo(next).z);
      await this.tween(hopDur, (k) => {
        const e = easeInOut(k);
        tk.position.lerpVectors(a, b, e);
        tk.position.y = Math.sin(k * Math.PI) * 0.45;
      });
      this.setFollow(tk.position.x, tk.position.z);
      cur = next;
    }
    // kleines Aufsetzen
    await this.tween(140, (k) => { tk.scale.setScalar(1.15 * (1 - Math.sin(k * Math.PI) * 0.12)); });
  }

  async jumpToken(pid, idx, inJail) {
    const tk = this.tokens[pid];
    const a = tk.position.clone();
    const b = this.slotPos(idx, pid, inJail);
    const h = Math.max(1, a.distanceTo(b) * 0.35);
    await this.tween(700, (k) => {
      const e = easeInOut(k);
      tk.position.lerpVectors(a, b, e);
      tk.position.y = Math.sin(k * Math.PI) * h;
      tk.rotation.y = k * Math.PI * 2;
    });
    tk.rotation.y = 0;
    this.setFollow(b.x, b.z);
  }

  async removeToken(pid) {
    const tk = this.tokens[pid];
    if (!tk) return;
    await this.tween(700, (k) => {
      tk.scale.setScalar(1.15 * (1 - k));
      tk.position.y = k * 1.5;
      tk.rotation.y = k * 8;
    });
    this.scene.remove(tk);
    this.tokens[pid] = null;
  }

  // ---------- Würfel ----------
  async rollDice(d1, d2) {
    const finals = [d1, d2].map((v, k) => {
      const base = new THREE.Quaternion();
      const e = new THREE.Euler();
      switch (v) {
        case 2: e.set(0, 0, Math.PI / 2); break;
        case 5: e.set(0, 0, -Math.PI / 2); break;
        case 3: e.set(-Math.PI / 2, 0, 0); break;
        case 4: e.set(Math.PI / 2, 0, 0); break;
        case 6: e.set(Math.PI, 0, 0); break;
        default: e.set(0, 0, 0);
      }
      base.setFromEuler(e);
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (Math.random() - 0.5) * 1.2 + k * 0.3);
      return yaw.multiply(base);
    });
    const cam = this.camera.position;
    const starts = [0, 1].map((k) => new THREE.Vector3(cam.x * 0.35 + (k ? 0.6 : -0.6), 3.2, cam.z * 0.35));
    const ends = [0, 1].map((k) => new THREE.Vector3((k ? 0.5 : -0.5) + (Math.random() - 0.5) * 0.4, 0.25, 0.9 + (Math.random() - 0.5) * 0.6));
    const axes = [0, 1].map(() => new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize());
    const spins = [0, 1].map(() => Math.PI * (6 + Math.random() * 4));
    await this.tween(1300, (k) => {
      this.dice.forEach((d, i) => {
        const e = easeOut(k);
        d.position.lerpVectors(starts[i], ends[i], e);
        d.position.y = 0.25 + 3 * (1 - k) ** 2 * Math.abs(Math.sin(Math.PI * (k * 3 + 0.5)));
        const extra = new THREE.Quaternion().setFromAxisAngle(axes[i], spins[i] * (1 - e));
        d.quaternion.copy(finals[i]).multiply(extra);
      });
    });
    // Ergebnis-Puls
    await this.tween(260, (k) => { this.dice.forEach((d) => d.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.18)); });
  }

  // ---------- Grundstücke / Gebäude ----------
  syncProperty(idx, game, animate = false) {
    const pr = game.props[idx];
    this.layoutDeeds(game);
    const info = fieldInfo(idx);
    const tan = { x: -info.inw.z, z: info.inw.x };

    // Besitzmarker
    let mk = this.markers.get(idx);
    if (pr.owner === null) {
      if (mk) { this.scene.remove(mk.group); this.markers.delete(idx); }
    } else {
      const color = game.players[pr.owner].color;
      if (!mk) {
        const group = new THREE.Group();
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(0.86, 0.05, 0.1),
          new THREE.MeshStandardMaterial({ color, metalness: 0.3, roughness: 0.4, emissive: color, emissiveIntensity: 0.25 }),
        );
        bar.castShadow = true;
        group.add(bar);
        const shade = new THREE.Mesh(
          new THREE.PlaneGeometry(W * 0.98, D * 0.98),
          new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.45, depthWrite: false }),
        );
        shade.rotation.x = -Math.PI / 2;
        shade.position.y = -0.02;
        group.add(shade);
        group.position.set(info.x - info.inw.x * 0.68, 0.025, info.z - info.inw.z * 0.68);
        group.rotation.y = -info.rot;
        this.scene.add(group);
        mk = { group, bar, shade };
        this.markers.set(idx, mk);
        if (animate !== null) {
          this.tween(500, (k) => { group.position.y = 0.025 + (1 - easeOut(k)) * 1.2; group.scale.setScalar(0.3 + 0.7 * easeOut(k)); });
        }
      }
      mk.bar.material.color.set(color);
      mk.bar.material.emissive.set(color);
      // Schatten über dem ganzen Feld bei Hypothek
      mk.shade.visible = pr.mortgaged;
      mk.shade.position.set(0, -0.02, -0.68);
      mk.bar.material.emissiveIntensity = pr.mortgaged ? 0 : 0.25;
      mk.bar.material.opacity = pr.mortgaged ? 0.5 : 1;
      mk.bar.material.transparent = pr.mortgaged;
    }

    // Gebäude
    if (FIELDS[idx].type !== 'street') return;
    const prev = this.buildings.get(idx);
    const count = pr.houses;
    if (prev && prev.count === count) return;
    if (prev) this.scene.remove(prev.group);
    const group = new THREE.Group();
    const bandCenter = { x: info.x + info.inw.x * (D / 2 - BAND / 2), z: info.z + info.inw.z * (D / 2 - BAND / 2) };
    if (count === 5) {
      const hotel = makeBuilding(0.42, 0.22, 0.24, '#d32f2f');
      hotel.position.set(bandCenter.x, 0, bandCenter.z);
      hotel.rotation.y = -info.rot;
      group.add(hotel);
    } else {
      for (let h = 0; h < count; h++) {
        const off = (h - 1.5) * 0.22;
        const house = makeBuilding(0.16, 0.16, 0.14, '#2e9d4f');
        house.position.set(bandCenter.x + tan.x * off, 0, bandCenter.z + tan.z * off);
        house.rotation.y = -info.rot;
        group.add(house);
      }
    }
    this.scene.add(group);
    this.buildings.set(idx, { group, count });
    const grew = !prev || count > prev.count;
    if (animate && grew && group.children.length) {
      const target = count === 5 ? group.children : [group.children[group.children.length - 1]];
      target.forEach((b) => {
        const y0 = b.position.y;
        this.tween(650, (k) => {
          const e = k < 0.7 ? easeInOut(k / 0.7) : 1;
          b.position.y = y0 + (1 - e) * 2.2 + (k >= 0.7 ? Math.sin(((k - 0.7) / 0.3) * Math.PI) * 0.12 : 0);
          b.rotation.y = -info.rot + (1 - e) * Math.PI * 2;
        });
      });
    }
  }

  async drawCardFx(type) {
    const d = this.decks[type];
    const card = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.02, 0.92), [d.edge, d.edge, d.faceMat, d.edge, d.edge, d.edge]);
    card.position.copy(d.mesh.position);
    card.position.y = 0.24;
    card.rotation.y = Math.PI / 4;
    this.scene.add(card);
    const a = card.position.clone();
    const camDir = this.camera.position.clone().sub(this.controls.target).normalize();
    const b = this.controls.target.clone().add(camDir.multiplyScalar(5));
    await this.tween(700, (k) => {
      const e = easeInOut(k);
      card.position.lerpVectors(a, b, e);
      card.position.y += Math.sin(k * Math.PI) * 1.5;
      card.rotation.z = e * Math.PI;
      card.rotation.x = e * 0.6;
    });
    this.scene.remove(card);
  }
}

function makeBuilding(w, h, d, color) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.45 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  body.position.y = h / 2;
  const roofGeo = new THREE.CylinderGeometry(0, Math.max(w, d) * 0.72, h * 0.6, 4, 1);
  roofGeo.rotateY(Math.PI / 4);
  roofGeo.scale(w / Math.max(w, d), 1, d / Math.max(w, d));
  const roof = new THREE.Mesh(roofGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.7), roughness: 0.5 }));
  roof.position.y = h + h * 0.3;
  g.add(body, roof);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
