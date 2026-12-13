// Ashen Banner — an original turn-based tactics game.
// Five banner-companions hold a river ford against the Ashen Host.
// Click a blue unit: blue tiles are where it can move, red tiles are
// where it can strike. Terrain matters — forest and ruins grant cover,
// hills extend a bowman's eye, and the river can only be crossed at
// the bridge and the shallow ford. Defeat every enemy to win; if all
// companions fall, the banner falls with them.
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 800;
const COLS = 12, ROWS = 9, TILE = 62;
const BX = 36, BY = 118; // board origin
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';

// Terrain legend: . plain  F forest  H hill  W river  ~ ford  R ruins  = bridge
const MAP = [
  '..F....W..F.',
  '.F..H..W....',
  '....F..W.HR.',
  '..R....=....',
  '.H...F.W..F.',
  '....H..~....',
  '.F.....W.R..',
  '...F.H.W....',
  '..F....W..H.',
];
const TERRAIN = {
  '.': { name: 'Meadow', def: 0, cost: 1 },
  'F': { name: 'Pinewood', def: 2, cost: 2 },
  'H': { name: 'High Ground', def: 1, cost: 2 },
  'W': { name: 'River', def: 0, cost: 99 },
  '~': { name: 'Shallow Ford', def: -1, cost: 2 },
  'R': { name: 'Old Ruins', def: 3, cost: 2 },
  '=': { name: 'Stone Bridge', def: 0, cost: 1 },
};
const terrainAt = (x, y) => TERRAIN[MAP[y][x]];

let uid = 0;
function unit(side, name, cls, x, y, hp, atk, def, move, rMin, rMax, spd, color, weapon) {
  return { id: ++uid, side, name, cls, x, y, hp, maxHp: hp, atk, def, move, rMin, rMax, spd, color, weapon,
           acted: false, moved: false, alive: true, xp: 0, lvl: 1, flash: 0, bob: Math.random() * 6 };
}
function freshUnits() {
  uid = 0;
  return [
    unit('player', 'Sera', 'Banner Captain', 1, 4, 34, 13, 5, 5, 1, 1, 9, '#3b82c4', 'sword'),
    unit('player', 'Kael', 'Lancer', 2, 6, 30, 12, 4, 6, 1, 1, 11, '#2fa8a0', 'spear'),
    unit('player', 'Lio', 'Longbow', 1, 2, 24, 12, 3, 5, 2, 3, 10, '#57b25e', 'bow'),
    unit('player', 'Nyx', 'Ember Mage', 0, 5, 22, 15, 2, 4, 1, 2, 8, '#9b5de5', 'staff'),
    unit('player', 'Wren', 'Field Cleric', 0, 3, 25, 8, 3, 5, 1, 1, 12, '#e8c547', 'mace'),
    unit('enemy', 'Vhar', 'Ashen Warlord', 10, 4, 42, 15, 6, 5, 1, 1, 7, '#c0392b', 'axe'),
    unit('enemy', 'Rook', 'Ash Raider', 8, 2, 28, 11, 4, 6, 1, 1, 10, '#d35450', 'sword'),
    unit('enemy', 'Mire', 'Ash Raider', 8, 6, 28, 11, 4, 6, 1, 1, 9, '#d35450', 'sword'),
    unit('enemy', 'Sable', 'Hexer', 11, 1, 22, 14, 2, 4, 1, 2, 8, '#7d3c98', 'staff'),
    unit('enemy', 'Ghor', 'Brute', 9, 7, 40, 14, 3, 4, 1, 1, 5, '#a0402e', 'axe'),
    unit('enemy', 'Ilsa', 'Ash Archer', 11, 6, 23, 11, 3, 5, 2, 3, 10, '#b03a5b', 'bow'),
  ];
}

const S = {
  units: [], turn: 1, phase: 'player', // player | enemy | won | lost
  sel: null, hover: null, cursor: { x: 1, y: 4 },
  moveTiles: new Map(), atkTiles: new Set(), log: [],
  banner: '', bannerT: 0, fx: [], shake: 0, seed: 1234567,
  stats: { dealt: 0, taken: 0, kills: 0 }, enemyQueue: [], enemyTimer: 0,
};
function rng() { S.seed = (S.seed * 1103515245 + 12345) & 0x7fffffff; return S.seed / 0x7fffffff; }
const key = (x, y) => x + ',' + y;
const inB = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;
const unitAt = (x, y) => S.units.find(u => u.alive && u.x === x && u.y === y);
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
function log(msg, color) { S.log.unshift({ msg, color: color || '#cdbfa5' }); S.log = S.log.slice(0, 7); }
function say(msg) { statusEl.textContent = msg; }

// Dijkstra over terrain costs; occupied tiles block, allies can be passed.
function reachable(u) {
  const best = new Map([[key(u.x, u.y), 0]]);
  const q = [{ x: u.x, y: u.y, c: 0 }];
  while (q.length) {
    q.sort((a, b) => a.c - b.c);
    const cur = q.shift();
    for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
      const x = cur.x + dx, y = cur.y + dy;
      if (!inB(x, y)) continue;
      const occ = unitAt(x, y);
      if (occ && occ.side !== u.side) continue;
      const c = cur.c + terrainAt(x, y).cost;
      if (c > u.move) continue;
      if (best.has(key(x, y)) && best.get(key(x, y)) <= c) continue;
      best.set(key(x, y), c); q.push({ x, y, c });
    }
  }
  for (const k of [...best.keys()]) {
    const [x, y] = k.split(',').map(Number);
    const occ = unitAt(x, y);
    if (occ && occ !== u) best.delete(k);
  }
  return best;
}
function rangeOf(u, x, y) {
  const bonus = (MAP[y][x] === 'H' && u.rMax > 1) ? 1 : 0;
  return [u.rMin, u.rMax + bonus];
}
function targetsFrom(u, x, y) {
  const [lo, hi] = rangeOf(u, x, y);
  return S.units.filter(v => v.alive && v.side !== u.side &&
    Math.abs(v.x - x) + Math.abs(v.y - y) >= lo && Math.abs(v.x - x) + Math.abs(v.y - y) <= hi);
}
function healTargets(u) {
  if (u.cls !== 'Field Cleric') return [];
  return S.units.filter(v => v.alive && v.side === u.side && v !== u && dist(u, v) === 1 && v.hp < v.maxHp);
}
function forecast(att, def) {
  const cover = terrainAt(def.x, def.y).def;
  const dmg = Math.max(1, att.atk - def.def - cover);
  const hit = Math.max(55, Math.min(100, 92 - cover * 7 - (def.spd - att.spd) * 2));
  const [lo, hi] = rangeOf(def, def.x, def.y);
  const d = dist(att, def);
  const counter = (d >= lo && d <= hi) ? Math.max(1, def.atk - att.def - terrainAt(att.x, att.y).def) : 0;
  return { dmg, hit, counter, cover };
}
function refreshHighlights() {
  S.moveTiles = new Map(); S.atkTiles = new Set();
  const u = S.sel;
  if (!u || S.phase !== 'player' || u.acted) return;
  if (!u.moved) S.moveTiles = reachable(u);
  // Red = every tile this unit could strike this turn (after moving, too).
  const origins = u.moved ? [[u.x, u.y]] : [...S.moveTiles.keys()].map(k => k.split(',').map(Number));
  for (const [ox, oy] of origins) {
    const [lo, hi] = rangeOf(u, ox, oy);
    for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) {
      const d = Math.abs(x - ox) + Math.abs(y - oy);
      if (d >= lo && d <= hi) S.atkTiles.add(key(x, y));
    }
  }
}
function select(u) {
  S.sel = u;
  if (u) { S.cursor = { x: u.x, y: u.y }; say(`${u.name}, ${u.cls}, HP ${u.hp} of ${u.maxHp}`); }
  refreshHighlights();
}
function burst(x, y, color, n) {
  for (let i = 0; i < (n || 14); i++)
    S.fx.push({ x: BX + x * TILE + TILE / 2, y: BY + y * TILE + TILE / 2,
      vx: (rng() - 0.5) * 5, vy: -rng() * 4 - 1, life: 1, color, r: 2 + rng() * 3 });
}
function floater(x, y, text, color) {
  S.fx.push({ x: BX + x * TILE + TILE / 2, y: BY + y * TILE + 8, vx: 0, vy: -0.9, life: 1.4, text, color });
}
function strike(att, def, isCounter) {
  const f = forecast(att, def);
  const roll = Math.floor(rng() * 100);
  def.flash = 1;
  if (roll >= f.hit) {
    floater(def.x, def.y, 'MISS', '#e8e3d5');
    log(`${att.name} swings at ${def.name} — miss!`, '#e8e3d5');
    return;
  }
  def.hp -= f.dmg;
  if (att.side === 'player') S.stats.dealt += f.dmg; else S.stats.taken += f.dmg;
  burst(def.x, def.y, att.side === 'player' ? '#ffd166' : '#ff6b5e');
  floater(def.x, def.y, '-' + f.dmg, att.side === 'player' ? '#ffd166' : '#ff8a7a');
  log(`${att.name} hits ${def.name} for ${f.dmg}${isCounter ? ' (counter)' : ''}.`,
      att.side === 'player' ? '#ffd166' : '#ff8a7a');
  if (def.hp <= 0) {
    def.hp = 0; def.alive = false;
    burst(def.x, def.y, '#ffffff', 26);
    floater(def.x, def.y, 'FALLEN', '#ffffff');
    log(`${def.name} has fallen!`, '#ffffff');
    if (att.side === 'player') { S.stats.kills++; gainXp(att, def.cls.includes('Warlord') ? 60 : 34); }
  } else if (!isCounter && f.counter > 0) {
    strike(def, att, true);
  }
  checkEnd();
}
function gainXp(u, amt) {
  u.xp += amt;
  if (u.xp >= 100) {
    u.xp -= 100; u.lvl++; u.maxHp += 3; u.hp = Math.min(u.maxHp, u.hp + 6); u.atk += 1;
    floater(u.x, u.y, 'LEVEL UP!', '#8be9c9');
    log(`${u.name} reaches level ${u.lvl}! +1 ATK, +3 max HP.`, '#8be9c9');
  }
}
function checkEnd() {
  if (S.phase === 'won' || S.phase === 'lost') return;
  if (!S.units.some(u => u.alive && u.side === 'enemy')) {
    S.phase = 'won'; S.banner = 'VICTORY'; S.bannerT = 999;
    log('The ford is held. The banner still flies.', '#8be9c9'); say('Victory');
  } else if (!S.units.some(u => u.alive && u.side === 'player')) {
    S.phase = 'lost'; S.banner = 'THE BANNER FALLS'; S.bannerT = 999;
    say('Defeat');
  }
}
function finishUnit(u) {
  u.acted = true; u.moved = true;
  if (S.sel === u) select(null);
  if (S.phase === 'player' && S.units.filter(v => v.alive && v.side === 'player').every(v => v.acted))
    endPlayerTurn();
}
function endPlayerTurn() {
  if (S.phase !== 'player') return;
  select(null);
  S.phase = 'enemy'; S.banner = 'ENEMY TURN'; S.bannerT = 1.1;
  S.enemyQueue = S.units.filter(u => u.alive && u.side === 'enemy')
    .sort((a, b) => b.spd - a.spd);
  S.enemyTimer = 0.85;
  log('— The Ashen Host moves —', '#ff8a7a');
}
function enemyAct(u) {
  if (!u.alive || S.phase !== 'enemy') return;
  const reach = reachable(u);
  let best = null;
  for (const k of reach.keys()) {
    const [x, y] = k.split(',').map(Number);
    for (const t of targetsFrom(u, x, y)) {
      const f = forecast({ ...u, x, y }, t);
      let score = f.dmg * (f.hit / 100) + (f.dmg >= t.hp ? 40 : 0) - f.counter * 0.6
        + terrainAt(x, y).def * 1.5 + (t.cls === 'Field Cleric' ? 4 : 0);
      if (!best || score > best.score) best = { x, y, target: t, score };
    }
  }
  if (best) {
    u.x = best.x; u.y = best.y; u.moved = true;
    strike(u, best.target, false);
  } else {
    // No shot: advance toward the nearest companion, preferring cover.
    const foes = S.units.filter(v => v.alive && v.side === 'player');
    let dest = { x: u.x, y: u.y }, bestScore = -1e9;
    for (const k of reach.keys()) {
      const [x, y] = k.split(',').map(Number);
      const nearest = Math.min(...foes.map(f => Math.abs(f.x - x) + Math.abs(f.y - y)));
      const score = -nearest * 3 + terrainAt(x, y).def * 2 - (MAP[y][x] === '~' ? 5 : 0);
      if (score > bestScore) { bestScore = score; dest = { x, y }; }
    }
    u.x = dest.x; u.y = dest.y; u.moved = true;
    log(`${u.name} advances.`, '#c9a89a');
  }
  u.acted = true;
}
function startPlayerTurn() {
  S.turn++; S.phase = 'player'; S.banner = 'TURN ' + S.turn; S.bannerT = 1.1;
  for (const u of S.units) { u.acted = false; u.moved = false; }
  log(`— Turn ${S.turn}: your move —`, '#9fd0ff');
  const first = S.units.find(u => u.alive && u.side === 'player');
  if (first) select(first);
}
function newGame() {
  S.units = freshUnits(); S.turn = 1; S.phase = 'player'; S.log = []; S.fx = [];
  S.stats = { dealt: 0, taken: 0, kills: 0 }; S.seed = 987654;
  S.banner = 'HOLD THE FORD'; S.bannerT = 1.4;
  log('The Ashen Host is crossing the river. Hold the ford!', '#ffd166');
  log('Blue tiles: move. Red tiles: strike range.', '#9fd0ff');
  select(S.units[0]);
}

// ---------- sound (tiny WebAudio blips, no files) ----------
let AC = null;
function beep(freq, dur, type, gain) {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), g = AC.createGain();
    o.type = type || 'triangle'; o.frequency.value = freq;
    g.gain.setValueAtTime(gain || 0.05, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, AC.currentTime + (dur || 0.12));
    o.connect(g).connect(AC.destination); o.start(); o.stop(AC.currentTime + (dur || 0.12));
  } catch (e) { /* silent is fine */ }
}

// ---------- input ----------
function tileFromEvent(e) {
  const r = cv.getBoundingClientRect();
  const mx = (e.clientX - r.left) * W / r.width, my = (e.clientY - r.top) * H / r.height;
  const x = Math.floor((mx - BX) / TILE), y = Math.floor((my - BY) / TILE);
  return { mx, my, x, y, inside: inB(x, y) };
}
// Buttons drawn in the side panel; hit-tested here.
const BTN = {
  wait: { x: 824, y: 556, w: 128, h: 44, label: 'Wait' },
  end: { x: 960, y: 556, w: 142, h: 44, label: 'End Turn (E)' },
  restart: { x: 1110, y: 556, w: 134, h: 44, label: 'Restart (R)' },
};
function clickTile(x, y) {
  if (S.phase !== 'player') return;
  const clicked = unitAt(x, y);
  const sel = S.sel;
  if (sel && !sel.acted) {
    // Attack / heal first.
    if (clicked && clicked.side === 'enemy' && targetsFrom(sel, sel.x, sel.y).includes(clicked)) {
      beep(220, 0.15, 'sawtooth', 0.06); S.shake = 5;
      strike(sel, clicked, false); finishUnit(sel); return;
    }
    if (clicked && healTargets(sel).includes(clicked)) {
      const amt = Math.min(12, clicked.maxHp - clicked.hp);
      clicked.hp += amt; burst(clicked.x, clicked.y, '#8be9c9'); floater(clicked.x, clicked.y, '+' + amt, '#8be9c9');
      log(`Wren mends ${clicked.name} for ${amt} HP.`, '#8be9c9'); beep(660, 0.18, 'sine', 0.06);
      finishUnit(sel); return;
    }
    if (!sel.moved && S.moveTiles.has(key(x, y)) && !(x === sel.x && y === sel.y)) {
      sel.x = x; sel.y = y; sel.moved = true; beep(440, 0.08);
      log(`${sel.name} moves to ${terrainAt(x, y).name}.`);
      refreshHighlights();
      if (!targetsFrom(sel, sel.x, sel.y).length && !healTargets(sel).length) finishUnit(sel);
      return;
    }
  }
  if (clicked && clicked.side === 'player' && !clicked.acted) { select(clicked); beep(520, 0.06); }
  else if (clicked) { select(clicked); }
  else if (sel && sel.moved) { /* keep selection so Wait/attack stays available */ }
  else select(null);
}
cv.addEventListener('pointermove', e => {
  const t = tileFromEvent(e);
  S.hover = t.inside ? { x: t.x, y: t.y } : null;
  if (t.inside) S.cursor = { x: t.x, y: t.y };
});
cv.addEventListener('pointerdown', e => {
  const t = tileFromEvent(e);
  for (const [name, b] of Object.entries(BTN)) {
    if (t.mx >= b.x && t.mx <= b.x + b.w && t.my >= b.y && t.my <= b.y + b.h) {
      if (name === 'wait' && S.sel && S.phase === 'player' && S.sel.side === 'player') finishUnit(S.sel);
      if (name === 'end') endPlayerTurn();
      if (name === 'restart') newGame();
      return;
    }
  }
  if (S.phase === 'won' || S.phase === 'lost') { newGame(); return; }
  if (t.inside) clickTile(t.x, t.y);
});
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === 'r') { newGame(); return; }
  if (S.phase !== 'player') return;
  if (k === 'e') endPlayerTurn();
  else if (k === 'escape') select(null);
  else if (k === ' ' && S.sel && S.sel.side === 'player') { e.preventDefault(); finishUnit(S.sel); }
  else if (k === 'tab') {
    e.preventDefault();
    const ready = S.units.filter(u => u.alive && u.side === 'player' && !u.acted);
    if (ready.length) {
      const i = ready.indexOf(S.sel);
      select(ready[(i + 1) % ready.length]);
    }
  }
  else if (k.startsWith('arrow')) {
    e.preventDefault();
    const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
    S.cursor.x = Math.max(0, Math.min(COLS - 1, S.cursor.x + d[0]));
    S.cursor.y = Math.max(0, Math.min(ROWS - 1, S.cursor.y + d[1]));
    S.hover = { ...S.cursor };
  }
  else if (k === 'enter') clickTile(S.cursor.x, S.cursor.y);
});

// ---------- screenshot presets (real game states, set up deterministically) ----------
function setupShot(n) {
  newGame();
  const by = name => S.units.find(u => u.name === name);
  if (n === '2') {
    // Mid-battle: Lio on the hill lining up a shot on Rook, forecast showing.
    S.turn = 3;
    Object.assign(by('Sera'), { x: 5, y: 3, hp: 27 });
    Object.assign(by('Kael'), { x: 5, y: 5, hp: 22 });
    Object.assign(by('Lio'), { x: 4, y: 1, hp: 24, moved: true });
    Object.assign(by('Nyx'), { x: 3, y: 4, hp: 18 });
    Object.assign(by('Wren'), { x: 3, y: 3, hp: 25 });
    Object.assign(by('Rook'), { x: 8, y: 1, hp: 19 });
    Object.assign(by('Mire'), { x: 7, y: 5, hp: 28 });
    Object.assign(by('Vhar'), { x: 9, y: 4, hp: 42 });
    S.stats = { dealt: 31, taken: 14, kills: 0 };
    S.log = [];
    log('Sera hits Rook for 9.', '#ffd166');
    log('Rook hits Sera for 7 (counter).', '#ff8a7a');
    log('— Turn 3: your move —', '#9fd0ff');
    S.banner = ''; S.bannerT = 0;
    select(by('Lio')); S.hover = { x: 8, y: 1 }; S.cursor = { x: 8, y: 1 };
  } else if (n === '3') {
    // Enemy turn: the host has crossed and is striking.
    S.turn = 4; S.phase = 'enemy';
    Object.assign(by('Sera'), { x: 6, y: 3, hp: 19 });
    Object.assign(by('Kael'), { x: 6, y: 5, hp: 15 });
    Object.assign(by('Lio'), { x: 4, y: 1, hp: 17 });
    Object.assign(by('Nyx'), { x: 4, y: 4, hp: 12 });
    Object.assign(by('Wren'), { x: 5, y: 4, hp: 21 });
    Object.assign(by('Vhar'), { x: 7, y: 3, hp: 33 });
    Object.assign(by('Rook'), { x: 7, y: 2, hp: 10 });
    Object.assign(by('Mire'), { x: 7, y: 6, hp: 21 });
    Object.assign(by('Ghor'), { x: 8, y: 5, hp: 40 });
    S.stats = { dealt: 58, taken: 41, kills: 0 };
    S.log = [];
    log('Vhar hits Sera for 8.', '#ff8a7a');
    log('Sera hits Vhar for 6 (counter).', '#ffd166');
    log('— The Ashen Host moves —', '#ff8a7a');
    S.banner = 'ENEMY TURN'; S.bannerT = 999; S.enemyQueue = []; S.enemyTimer = 999;
    select(by('Vhar'));
  } else if (n === '4') {
    S.turn = 7;
    Object.assign(by('Sera'), { x: 8, y: 4, hp: 16, lvl: 2, xp: 40 });
    Object.assign(by('Kael'), { x: 9, y: 5, hp: 12, lvl: 2, xp: 15 });
    Object.assign(by('Lio'), { x: 7, y: 2, hp: 20, lvl: 2, xp: 55 });
    Object.assign(by('Nyx'), { x: 7, y: 4, hp: 9 });
    Object.assign(by('Wren'), { x: 8, y: 3, hp: 18 });
    for (const e of S.units.filter(u => u.side === 'enemy')) { e.alive = false; e.hp = 0; }
    S.stats = { dealt: 164, taken: 83, kills: 6 };
    S.log = [];
    log('Vhar has fallen!', '#ffffff');
    log('The ford is held. The banner still flies.', '#8be9c9');
    S.phase = 'won'; S.banner = 'VICTORY'; S.bannerT = 999;
    select(by('Sera'));
  } else {
    // Cover: opening position, Sera selected, move + strike ranges lit.
    S.banner = ''; S.bannerT = 0;
    select(by('Sera'));
    S.hover = { x: 6, y: 3 }; S.cursor = { x: 6, y: 3 };
  }
}

// ---------- rendering ----------
function fit() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
}
addEventListener('resize', fit); fit();
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size, color, align, weight, font) {
  ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle';
  ctx.font = `${weight || 600} ${size}px ${font || 'Georgia, "Times New Roman", serif'}`;
  ctx.fillText(str, x, y);
}
// Deterministic per-tile speckle so the meadow is not flat.
function speck(x, y, i) {
  let h = (x * 374761393 + y * 668265263 + i * 974634211) >>> 0;
  h = (h ^ (h >> 13)) * 1274126177 >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
function drawTile(x, y, t) {
  const px = BX + x * TILE, py = BY + y * TILE, ch = MAP[y][x];
  const alt = (x + y) % 2 === 0;
  let base = alt ? '#7fa653' : '#74994a';
  if (ch === 'W' || ch === '~') base = alt ? '#3d7ea6' : '#367393';
  if (ch === 'H') base = alt ? '#a8a06b' : '#9c945f';
  if (ch === 'R') base = alt ? '#8d8577' : '#7f7768';
  if (ch === '=') base = '#9a8b74';
  ctx.fillStyle = base; ctx.fillRect(px, py, TILE, TILE);
  // texture
  for (let i = 0; i < 7; i++) {
    const sx = px + 4 + speck(x, y, i) * (TILE - 8), sy = py + 4 + speck(y, x, i + 9) * (TILE - 8);
    if (ch === 'W' || ch === '~') {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.6;
      ctx.beginPath();
      const wob = Math.sin(t * 1.6 + x + i) * 2;
      ctx.moveTo(sx - 6, sy + wob); ctx.quadraticCurveTo(sx, sy - 3 + wob, sx + 6, sy + wob); ctx.stroke();
    } else if (ch === 'R' || ch === '=') {
      ctx.fillStyle = 'rgba(0,0,0,0.13)'; ctx.fillRect(sx, sy, 5, 3);
    } else {
      ctx.strokeStyle = 'rgba(40,70,25,0.35)'; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - 2, sy - 5); ctx.moveTo(sx + 3, sy); ctx.lineTo(sx + 4, sy - 6); ctx.stroke();
    }
  }
  if (ch === 'F') {
    for (const [ox, oy, s] of [[16, 34, 1], [38, 28, 1.25], [27, 44, 0.85]]) {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath(); ctx.ellipse(px + ox, py + oy + 12 * s, 11 * s, 4 * s, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#5a3d22'; ctx.fillRect(px + ox - 2, py + oy + 4 * s, 4, 9 * s);
      for (let tier = 0; tier < 3; tier++) {
        const wdt = (15 - tier * 3.5) * s, top = py + oy - 22 * s + tier * 9 * s;
        ctx.fillStyle = ['#2e5d33', '#35703c', '#3f8547'][tier];
        ctx.beginPath();
        ctx.moveTo(px + ox - wdt, top + 13 * s); ctx.lineTo(px + ox, top); ctx.lineTo(px + ox + wdt, top + 13 * s);
        ctx.closePath(); ctx.fill();
      }
    }
  }
  if (ch === 'H') {
    ctx.fillStyle = 'rgba(90,75,40,0.55)';
    ctx.beginPath();
    ctx.moveTo(px + 8, py + 46); ctx.lineTo(px + 26, py + 20); ctx.lineTo(px + 38, py + 34);
    ctx.lineTo(px + 46, py + 24); ctx.lineTo(px + 56, py + 46); ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath(); ctx.moveTo(px + 21, py + 27); ctx.lineTo(px + 26, py + 20); ctx.lineTo(px + 31, py + 27); ctx.closePath(); ctx.fill();
  }
  if (ch === 'R') {
    ctx.fillStyle = '#b7ad99';
    ctx.fillRect(px + 10, py + 18, 8, 30); ctx.fillRect(px + 42, py + 12, 8, 36);
    ctx.fillRect(px + 8, py + 13, 12, 6); ctx.fillRect(px + 40, py + 7, 12, 6);
    ctx.fillRect(px + 22, py + 40, 16, 7);
    ctx.strokeStyle = 'rgba(60,52,40,0.6)'; ctx.lineWidth = 1;
    ctx.strokeRect(px + 10, py + 18, 8, 30); ctx.strokeRect(px + 42, py + 12, 8, 36);
  }
  if (ch === '=') {
    ctx.strokeStyle = 'rgba(70,58,40,0.65)'; ctx.lineWidth = 2;
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(px + i * TILE / 4, py + 3); ctx.lineTo(px + i * TILE / 4, py + TILE - 3); ctx.stroke(); }
    ctx.fillStyle = '#7d6c52'; ctx.fillRect(px, py, TILE, 6); ctx.fillRect(px, py + TILE - 6, TILE, 6);
  }
  if (ch === '~') {
    ctx.fillStyle = 'rgba(214,196,150,0.75)';
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.ellipse(px + 8 + speck(x, y, i + 30) * 46, py + 10 + speck(y, x, i + 40) * 42, 6, 3.4, 0, 0, 7); ctx.fill();
    }
  }
  ctx.strokeStyle = 'rgba(30,40,20,0.20)'; ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
}
function drawHighlights(t) {
  const pulse = 0.5 + Math.sin(t * 4) * 0.14;
  for (const k of S.atkTiles) {
    const [x, y] = k.split(',').map(Number);
    if (S.moveTiles.has(k)) continue;
    ctx.fillStyle = `rgba(225,55,45,${0.34 + pulse * 0.14})`;
    ctx.fillRect(BX + x * TILE + 2, BY + y * TILE + 2, TILE - 4, TILE - 4);
  }
  for (const k of S.moveTiles.keys()) {
    const [x, y] = k.split(',').map(Number);
    ctx.fillStyle = `rgba(70,150,255,${0.34 + pulse * 0.16})`;
    ctx.fillRect(BX + x * TILE + 2, BY + y * TILE + 2, TILE - 4, TILE - 4);
    ctx.strokeStyle = 'rgba(180,220,255,0.85)'; ctx.lineWidth = 1.6;
    ctx.strokeRect(BX + x * TILE + 2.5, BY + y * TILE + 2.5, TILE - 5, TILE - 5);
  }
  if (S.sel && S.phase === 'player') {
    for (const e of targetsFrom(S.sel, S.sel.x, S.sel.y)) {
      ctx.strokeStyle = '#ffdf6b'; ctx.lineWidth = 3;
      const px = BX + e.x * TILE, py = BY + e.y * TILE, c = 13;
      for (const [cx, cy, dx, dy] of [[px, py, 1, 1], [px + TILE, py, -1, 1], [px, py + TILE, 1, -1], [px + TILE, py + TILE, -1, -1]]) {
        ctx.beginPath(); ctx.moveTo(cx + dx * 3, cy + dy * c); ctx.lineTo(cx + dx * 3, cy + dy * 3); ctx.lineTo(cx + dx * c, cy + dy * 3); ctx.stroke();
      }
    }
    for (const a of healTargets(S.sel)) {
      ctx.strokeStyle = '#8be9c9'; ctx.lineWidth = 3;
      ctx.strokeRect(BX + a.x * TILE + 3, BY + a.y * TILE + 3, TILE - 6, TILE - 6);
    }
  }
  if (S.hover) {
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 2.4;
    ctx.strokeRect(BX + S.hover.x * TILE + 1.5, BY + S.hover.y * TILE + 1.5, TILE - 3, TILE - 3);
  }
  if (S.sel) {
    const px = BX + S.sel.x * TILE + TILE / 2, py = BY + S.sel.y * TILE + TILE / 2;
    ctx.strokeStyle = '#ffe27a'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(px, py, 26 + Math.sin(t * 5) * 2, 0, 7); ctx.stroke();
  }
}
function drawUnit(u, t) {
  const px = BX + u.x * TILE + TILE / 2;
  const py = BY + u.y * TILE + TILE / 2 + Math.sin(t * 2.2 + u.bob) * 1.6;
  const done = u.side === 'player' && u.acted && S.phase === 'player';
  ctx.save();
  if (done) ctx.globalAlpha = 0.45;
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath(); ctx.ellipse(px, py + 20, 17, 6, 0, 0, 7); ctx.fill();
  // cloak / body
  const grad = ctx.createLinearGradient(px, py - 24, px, py + 20);
  grad.addColorStop(0, u.color); grad.addColorStop(1, '#20242e');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(px - 15, py + 19); ctx.quadraticCurveTo(px - 16, py - 8, px - 8, py - 15);
  ctx.lineTo(px + 8, py - 15); ctx.quadraticCurveTo(px + 16, py - 8, px + 15, py + 19);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = u.side === 'player' ? '#cfe8ff' : '#ffd0c8'; ctx.lineWidth = 1.8; ctx.stroke();
  // sash
  ctx.fillStyle = u.side === 'player' ? '#f2d38a' : '#3a2028';
  ctx.fillRect(px - 10, py + 2, 20, 4);
  // head
  ctx.fillStyle = u.side === 'player' ? '#f0c8a0' : '#c9a189';
  ctx.beginPath(); ctx.arc(px, py - 20, 8.5, 0, 7); ctx.fill();
  // helm / hood
  ctx.fillStyle = u.side === 'player' ? '#d9dee6' : '#4a2c33';
  ctx.beginPath(); ctx.arc(px, py - 22, 9.5, Math.PI, 0); ctx.fill();
  ctx.fillRect(px - 9.5, py - 23, 19, 3.4);
  if (u.cls.includes('Warlord') || u.cls.includes('Captain')) {
    ctx.fillStyle = u.side === 'player' ? '#f2d38a' : '#ff5a47';
    ctx.beginPath(); ctx.moveTo(px, py - 34); ctx.lineTo(px + 13, py - 28); ctx.lineTo(px, py - 24); ctx.closePath(); ctx.fill();
  }
  // eyes
  ctx.fillStyle = '#1c1c22';
  ctx.fillRect(px - 4.4, py - 20, 2.4, 2.4); ctx.fillRect(px + 2, py - 20, 2.4, 2.4);
  // weapon
  ctx.strokeStyle = '#e8ecf2'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
  const wx = px + 15, wy = py - 2;
  if (u.weapon === 'sword') { ctx.beginPath(); ctx.moveTo(wx, wy + 8); ctx.lineTo(wx + 7, wy - 14); ctx.stroke(); }
  if (u.weapon === 'spear') { ctx.strokeStyle = '#8a6a42'; ctx.beginPath(); ctx.moveTo(wx, wy + 14); ctx.lineTo(wx + 4, wy - 20); ctx.stroke();
    ctx.fillStyle = '#e8ecf2'; ctx.beginPath(); ctx.moveTo(wx + 1, wy - 18); ctx.lineTo(wx + 4, wy - 26); ctx.lineTo(wx + 7, wy - 18); ctx.closePath(); ctx.fill(); }
  if (u.weapon === 'axe') { ctx.strokeStyle = '#8a6a42'; ctx.beginPath(); ctx.moveTo(wx, wy + 10); ctx.lineTo(wx + 5, wy - 12); ctx.stroke();
    ctx.fillStyle = '#cfd6df'; ctx.beginPath(); ctx.arc(wx + 8, wy - 12, 8, -1.2, 1.4); ctx.lineTo(wx + 5, wy - 12); ctx.closePath(); ctx.fill(); }
  if (u.weapon === 'bow') { ctx.strokeStyle = '#7a5230'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(wx, wy - 2, 13, -1.25, 1.25); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(wx + 4, wy - 14); ctx.lineTo(wx + 4, wy + 10); ctx.stroke(); }
  if (u.weapon === 'staff') { ctx.strokeStyle = '#6b4a8a'; ctx.beginPath(); ctx.moveTo(wx, wy + 14); ctx.lineTo(wx + 3, wy - 18); ctx.stroke();
    ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(wx + 3, wy - 21, 4.6 + Math.sin(t * 5 + u.bob), 0, 7); ctx.fill(); }
  if (u.weapon === 'mace') { ctx.strokeStyle = '#8a6a42'; ctx.beginPath(); ctx.moveTo(wx, wy + 10); ctx.lineTo(wx + 5, wy - 8); ctx.stroke();
    ctx.fillStyle = '#f2d38a'; ctx.beginPath(); ctx.arc(wx + 6, wy - 11, 5.4, 0, 7); ctx.fill(); }
  // shield for the front line
  if (['Banner Captain', 'Ashen Warlord', 'Brute'].includes(u.cls)) {
    ctx.fillStyle = u.side === 'player' ? '#2c5f8a' : '#6e2430';
    ctx.beginPath();
    ctx.moveTo(px - 19, py - 8); ctx.lineTo(px - 8, py - 8); ctx.lineTo(px - 8, py + 8);
    ctx.quadraticCurveTo(px - 13.5, py + 15, px - 19, py + 8); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#f2d38a'; ctx.lineWidth = 1.4; ctx.stroke();
  }
  if (u.flash > 0) {
    ctx.globalAlpha = u.flash * 0.75; ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(px, py - 4, 22, 0, 7); ctx.fill(); ctx.globalAlpha = done ? 0.45 : 1;
  }
  ctx.restore();
  // name + HP bar
  const bw = 46, bx = px - bw / 2, by = BY + u.y * TILE + TILE - 13;
  ctx.fillStyle = 'rgba(10,10,16,0.78)'; rr(bx - 2, by - 3, bw + 4, 11, 4); ctx.fill();
  const frac = Math.max(0, u.hp / u.maxHp);
  ctx.fillStyle = frac > 0.5 ? '#5fd35f' : frac > 0.25 ? '#f2c14e' : '#ef5350';
  if (frac > 0) { rr(bx, by, bw * frac, 5, 2.5); ctx.fill(); }
  ctx.fillStyle = 'rgba(10,10,16,0.72)'; rr(px - 27, by - 19, 54, 15, 5); ctx.fill();
  text(`${u.name} ${u.hp}`, px, by - 11, 11.5, '#ffffff', 'center', 700, 'Verdana, sans-serif');
}
function panel(x, y, w, h, title) {
  ctx.fillStyle = 'rgba(24,20,32,0.92)'; rr(x, y, w, h, 12); ctx.fill();
  ctx.strokeStyle = 'rgba(242,211,138,0.55)'; ctx.lineWidth = 1.6; rr(x, y, w, h, 12); ctx.stroke();
  if (title) text(title, x + 16, y + 19, 13, '#f2d38a', 'left', 700, 'Verdana, sans-serif');
}
function drawSide(t) {
  const X = 812, Wd = 432;
  // turn order strip
  panel(X, 118, Wd, 86, 'TURN ORDER  ·  fastest first');
  const order = S.units.filter(u => u.alive).sort((a, b) => b.spd - a.spd);
  order.forEach((u, i) => {
    const cx = X + 30 + i * 38, cy = 168;
    ctx.fillStyle = u.color; ctx.beginPath(); ctx.arc(cx, cy, 15, 0, 7); ctx.fill();
    ctx.strokeStyle = S.sel === u ? '#ffe27a' : (u.side === 'player' ? '#cfe8ff' : '#ffb3a7');
    ctx.lineWidth = S.sel === u ? 3.4 : 1.8; ctx.stroke();
    if (u.acted && S.phase === 'player' && u.side === 'player') {
      ctx.fillStyle = 'rgba(10,10,16,0.62)'; ctx.beginPath(); ctx.arc(cx, cy, 15, 0, 7); ctx.fill();
    }
    text(u.name[0], cx, cy + 1, 14, '#ffffff', 'center', 800, 'Verdana, sans-serif');
    text(String(u.spd), cx, cy + 24, 10.5, '#cdbfa5', 'center', 700, 'Verdana, sans-serif');
  });
  // selected / hovered unit card
  const focus = (S.hover && unitAt(S.hover.x, S.hover.y)) || S.sel;
  panel(X, 216, Wd, 150, focus ? `${focus.name.toUpperCase()} — ${focus.cls}` : 'SELECT A COMPANION');
  if (focus) {
    const terr = terrainAt(focus.x, focus.y);
    ctx.fillStyle = focus.color; ctx.beginPath(); ctx.arc(X + 44, 282, 25, 0, 7); ctx.fill();
    ctx.strokeStyle = '#f2d38a'; ctx.lineWidth = 2.2; ctx.stroke();
    text(focus.name[0], X + 44, 283, 24, '#ffffff', 'center', 800, 'Verdana, sans-serif');
    text(`Lv ${focus.lvl} · XP ${focus.xp}`, X + 44, 324, 11, '#cdbfa5', 'center', 700, 'Verdana, sans-serif');
    // hp bar
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; rr(X + 86, 246, 220, 15, 6); ctx.fill();
    const frac = Math.max(0, focus.hp / focus.maxHp);
    ctx.fillStyle = frac > 0.5 ? '#5fd35f' : frac > 0.25 ? '#f2c14e' : '#ef5350';
    if (frac > 0) { rr(X + 86, 246, 220 * frac, 15, 6); ctx.fill(); }
    text(`HP ${focus.hp} / ${focus.maxHp}`, X + 196, 254, 13, '#ffffff', 'center', 800, 'Verdana, sans-serif');
    const stats = [
      ['ATK', focus.atk], ['DEF', focus.def + terr.def], ['MOVE', focus.move],
      ['RANGE', focus.rMin === focus.rMax ? focus.rMax : focus.rMin + '–' + focus.rMax],
      ['SPD', focus.spd], ['COVER', '+' + terr.def],
    ];
    stats.forEach(([k2, v], i) => {
      const sx = X + 92 + (i % 3) * 108, sy = 282 + Math.floor(i / 3) * 36;
      text(k2, sx, sy, 11, '#9b8f78', 'left', 700, 'Verdana, sans-serif');
      text(String(v), sx + 52, sy, 17, '#ffffff', 'left', 800, 'Verdana, sans-serif');
    });
    text(`Standing on ${terr.name}${terr.def ? ` (cover +${terr.def})` : ''}` +
      (focus.side === 'player' ? (focus.acted ? ' · has acted' : focus.moved ? ' · moved — strike or Wait' : ' · ready') : ''),
      X + 86, 352, 12.5, '#cdbfa5', 'left', 600, 'Verdana, sans-serif');
  } else {
    text('Click a blue companion. Blue tiles = move,', X + 20, 262, 14, '#e8e3d5', 'left', 600, 'Verdana, sans-serif');
    text('red tiles = strike range. Tab cycles units.', X + 20, 286, 14, '#e8e3d5', 'left', 600, 'Verdana, sans-serif');
  }
  // forecast / objective
  const hoverUnit = S.hover && unitAt(S.hover.x, S.hover.y);
  const canHit = S.sel && hoverUnit && hoverUnit.side === 'enemy' &&
    targetsFrom(S.sel, S.sel.x, S.sel.y).includes(hoverUnit);
  panel(X, 378, Wd, 100, canHit ? '⚔  ATTACK FORECAST' : 'OBJECTIVE');
  if (canHit) {
    const f = forecast(S.sel, hoverUnit);
    text(`${S.sel.name} → ${hoverUnit.name}`, X + 20, 420, 17, '#ffffff', 'left', 800, 'Verdana, sans-serif');
    text(`Damage ${f.dmg}   Hit ${f.hit}%`, X + 20, 446, 15, '#ffd166', 'left', 700, 'Verdana, sans-serif');
    text(f.counter ? `Counter ${f.counter} if ${hoverUnit.name} survives` : 'No counterattack',
      X + 232, 446, 13.5, '#ff8a7a', 'left', 700, 'Verdana, sans-serif');
    if (f.dmg >= hoverUnit.hp) text('LETHAL!', X + 340, 420, 16, '#8be9c9', 'left', 800, 'Verdana, sans-serif');
  } else {
    const foes = S.units.filter(u => u.alive && u.side === 'enemy').length;
    const pals = S.units.filter(u => u.alive && u.side === 'player').length;
    text(`Defeat the Ashen Host — ${foes} enemies remain.`, X + 20, 418, 14.5, '#e8e3d5', 'left', 600, 'Verdana, sans-serif');
    text(`Companions standing: ${pals} / 5 · Kills: ${S.stats.kills}`, X + 20, 442, 14.5, '#e8e3d5', 'left', 600, 'Verdana, sans-serif');
    text('Forest +2 cover · Ruins +3 · Hills +1 bow range', X + 20, 464, 12.5, '#9b8f78', 'left', 600, 'Verdana, sans-serif');
  }
  // battle log
  panel(X, 490, Wd, 58, null);
  S.log.slice(0, 3).forEach((l, i) =>
    text(l.msg, X + 16, 506 + i * 17, 12.5, l.color, 'left', 600, 'Verdana, sans-serif'));
  // buttons
  for (const [name, b] of Object.entries(BTN)) {
    const active = name === 'restart' || (S.phase === 'player' && (name === 'end' || (S.sel && S.sel.side === 'player' && !S.sel.acted)));
    ctx.fillStyle = name === 'end' && active ? '#8a5a1e' : active ? '#2c3e57' : 'rgba(60,58,70,0.55)';
    rr(b.x, b.y, b.w, b.h, 10); ctx.fill();
    ctx.strokeStyle = active ? '#f2d38a' : 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1.6;
    rr(b.x, b.y, b.w, b.h, 10); ctx.stroke();
    text(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1, 15, active ? '#ffffff' : '#8b8b96', 'center', 800, 'Verdana, sans-serif');
  }
  text('Click / arrows + Enter · Tab next unit · Space wait · Esc deselect', X + 12, 624, 12, '#9b8f78', 'left', 600, 'Verdana, sans-serif');
  // roster mini-bars
  panel(X, 642, Wd, 126, 'THE COMPANIES');
  S.units.forEach((u, i) => {
    const col = u.side === 'player' ? 0 : 1;
    const row = S.units.filter(v => v.side === u.side).indexOf(u);
    const rx = X + 18 + col * 216, ry = 684 + row * 14.5;
    text(u.alive ? u.name : u.name + ' ✝', rx, ry, 12, u.alive ? '#e8e3d5' : '#6e6e78', 'left', 700, 'Verdana, sans-serif');
    ctx.fillStyle = 'rgba(255,255,255,0.13)'; rr(rx + 62, ry - 5, 92, 9, 4); ctx.fill();
    const fr = Math.max(0, u.hp / u.maxHp);
    ctx.fillStyle = u.side === 'player' ? '#5aa7e8' : '#e86a5a';
    if (fr > 0) { rr(rx + 62, ry - 5, 92 * fr, 9, 4); ctx.fill(); }
    text(`${u.hp}`, rx + 162, ry, 11.5, '#cdbfa5', 'left', 700, 'Verdana, sans-serif');
  });
}
function draw(t) {
  const scale = Math.min(cv.width / W, cv.height / H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#171019'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(scale, 0, 0, scale, (cv.width - W * scale) / 2, (cv.height - H * scale) / 2);
  if (S.shake > 0) ctx.translate((rng() - 0.5) * S.shake, (rng() - 0.5) * S.shake);
  // backdrop
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#2b1d33'); bg.addColorStop(0.55, '#241a2e'); bg.addColorStop(1, '#171019');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = `rgba(255,240,200,${0.12 + speck(i, 3, 1) * 0.3})`;
    ctx.fillRect(speck(i, 1, 2) * W, speck(i, 2, 3) * 110, 2, 2);
  }
  // header
  text('ASHEN BANNER', 38, 44, 40, '#f2d38a', 'left', 800);
  text('Hold the ford against the Ashen Host', 40, 78, 16, '#cdbfa5', 'left', 600, 'Verdana, sans-serif');
  const phaseLabel = S.phase === 'player' ? 'YOUR TURN' : S.phase === 'enemy' ? 'ENEMY TURN'
    : S.phase === 'won' ? 'VICTORY' : 'DEFEAT';
  panel(812, 22, 432, 76, null);
  text(`TURN ${S.turn}`, 836, 60, 30, '#ffffff', 'left', 800, 'Verdana, sans-serif');
  text(phaseLabel, 990, 48, 19, S.phase === 'player' ? '#8be9c9' : '#ff8a7a', 'left', 800, 'Verdana, sans-serif');
  const ready = S.units.filter(u => u.alive && u.side === 'player' && !u.acted).length;
  text(S.phase === 'player' ? `${ready} companions ready` : `Damage dealt ${S.stats.dealt} · taken ${S.stats.taken}`,
    990, 76, 13, '#cdbfa5', 'left', 600, 'Verdana, sans-serif');
  // board frame
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  rr(BX - 10, BY - 10, COLS * TILE + 20, ROWS * TILE + 20, 14); ctx.fill();
  ctx.strokeStyle = 'rgba(242,211,138,0.6)'; ctx.lineWidth = 2;
  rr(BX - 10, BY - 10, COLS * TILE + 20, ROWS * TILE + 20, 14); ctx.stroke();
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) drawTile(x, y, t);
  drawHighlights(t);
  const sorted = S.units.filter(u => u.alive).sort((a, b) => a.y - b.y);
  for (const u of sorted) drawUnit(u, t);
  // fx
  for (const p of S.fx) {
    if (p.text) text(p.text, p.x, p.y, 17, p.color, 'center', 800, 'Verdana, sans-serif');
    else { ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
  }
  drawSide(t);
  // footer legend
  text('■ move   ■ strike range   ◆ forest/ruins = cover   ▲ hill = +1 bow range   ≈ river — cross at bridge or ford',
    38, 700, 13.5, '#cdbfa5', 'left', 600, 'Verdana, sans-serif');
  text('Wren heals an adjacent ally by clicking them. Surviving enemies counterattack — check the forecast!',
    38, 726, 13.5, '#9b8f78', 'left', 600, 'Verdana, sans-serif');
  // banner / end overlay
  if (S.bannerT > 0 && S.banner) {
    const a = S.bannerT > 900 ? 1 : Math.min(1, S.bannerT / 0.35);
    if (S.phase === 'won' || S.phase === 'lost') {
      ctx.fillStyle = 'rgba(12,8,18,0.62)'; ctx.fillRect(0, 0, W, H);
      panel(340, 262, 600, 252, null);
      text(S.phase === 'won' ? '★ VICTORY ★' : 'THE BANNER FALLS', W / 2, 330, 46,
        S.phase === 'won' ? '#8be9c9' : '#ff8a7a', 'center', 800);
      text(S.phase === 'won' ? 'The ford is held and the river runs clear again.'
                             : 'The Ashen Host crosses. The ford is lost… this time.',
        W / 2, 374, 16, '#e8e3d5', 'center', 600, 'Verdana, sans-serif');
      text(`Turns ${S.turn}   ·   Kills ${S.stats.kills}   ·   Damage dealt ${S.stats.dealt}   ·   Damage taken ${S.stats.taken}`,
        W / 2, 412, 16, '#ffd166', 'center', 700, 'Verdana, sans-serif');
      const alive = S.units.filter(u => u.alive && u.side === 'player');
      text(alive.length ? 'Standing: ' + alive.map(u => `${u.name} Lv${u.lvl} ${u.hp}HP`).join(' · ') : 'No companion survived.',
        W / 2, 442, 13.5, '#cdbfa5', 'center', 600, 'Verdana, sans-serif');
      text('Click anywhere or press R to play again', W / 2, 480, 15, '#ffffff', 'center', 800, 'Verdana, sans-serif');
    } else {
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(12,8,18,0.55)'; ctx.fillRect(0, 330, W, 92);
      text(S.banner, W / 2, 376, 44, S.phase === 'enemy' ? '#ff8a7a' : '#f2d38a', 'center', 800);
      ctx.globalAlpha = 1;
    }
  }
}
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (S.bannerT > 0 && S.bannerT < 900) S.bannerT -= dt;
  if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 14);
  for (const u of S.units) if (u.flash > 0) u.flash = Math.max(0, u.flash - dt * 3);
  S.fx = S.fx.filter(p => (p.life -= dt) > 0);
  for (const p of S.fx) { p.x += p.vx; p.y += p.vy; if (!p.text) p.vy += 0.16; }
  if (S.phase === 'enemy' && !SHOT) {
    S.enemyTimer -= dt;
    if (S.enemyTimer <= 0) {
      const next = S.enemyQueue.shift();
      if (next) { enemyAct(next); S.enemyTimer = 0.72; }
      else if (S.phase === 'enemy') startPlayerTurn();
    }
  }
  draw(now / 1000);
  requestAnimationFrame(frame);
}
if (SHOT) setupShot(SHOT); else newGame();
requestAnimationFrame(frame);
