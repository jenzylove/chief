// Don't Wake the Chief: screens, input and the frame loop. Rules live in the engine, moment to moment play in game/play.ts.
import '@fontsource/anton/400.css';
import '@fontsource/barlow-semi-condensed/400.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/800.css';
import '@fontsource/share-tech-mono/400.css';
import * as E from './engine/index.ts';
import { playerTurn, fakeCall, chiefAsk, chiefAnswer, meter, claimTags, nightLog, resetNight, session, type Tag } from './game/session.ts';
import { BASELINE } from './game/cost.ts';
import { GameAudio } from './game/audio.ts';
import { HeistMusic } from './game/music.ts';
import { Play, COVERS, coverLook, playerLook, guardLook, CHIEF_LOOK } from './game/play.ts';
import { Scene } from './ui/scene.ts';
import { drawCharacter } from './ui/characters.ts';
import type { Cover, Look } from './ui/view.ts';

const app = document.getElementById('app')!;
const sfx = new GameAudio();
const music = new HeistMusic();
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const prettyModel = (m: string) => m.replace(/^accounts\/fireworks\/(routers|models)\//, '').replace(/-/g, ' ');
const usd = (n: number) => n < 0.01 ? `$${n.toFixed(5)}` : `$${n.toFixed(3)}`;

const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');
// Phones and tablets: on screen buttons instead of keys. ?touch=1 forces it for testing.
const TOUCH = params.has('touch') || matchMedia('(pointer: coarse)').matches;
if (TOUCH) document.documentElement.classList.add('touch');
const seed = params.get('seed') || new Date().toISOString().slice(0, 10);

let play: Play | null = null;
let scene: Scene | null = null;
let rafId = 0;
let lastMs = 0;
let lastSay: { who: string; text: string; meta: string; tag?: Tag } | null = null;
let err = '';
let tab: 'radio' | 'map' = 'radio';
let overlay: 'none' | 'keypad' | 'fake' | 'chief' | 'end' = 'none';
let keypad = '';
let chiefText = '', chiefReact = '', chiefBusy = false, chiefDeadline = 0;
let chiefTag: Tag | null = null, chiefReactTag: Tag | null = null;

/** A faint note under a line: the model that wrote it (or read your words) and how long it took. */
function tagHtml(t: Tag | null | undefined, prefix = '') {
  // A line the model broke twice is replaced by one the game wrote: say so, never a model tag.
  if (t?.model === 'written') return '<span class="tag" title="The model reply broke character twice, so the game used a line it wrote.">code</span>';
  return t ? `<span class="tag">${prefix}${esc(t.model)} · ${(t.ms / 1000).toFixed(1)} s${t.total ? ` reply, ${(t.total / 1000).toFixed(1)} s with reading your words` : ''}</span>` : '';
}
const CODE_TAG = '<span class="tag" title="Written by the game\'s code. No model.">code</span>';
function lastChiefCall(): Tag | null { const c = meter.calls[meter.calls.length - 1]; return c && c.kind === 'chief' ? { model: c.model, ms: c.ms } : null; }
let overview = false;
let chosen: Cover = 'cleaner';
let lastHud = '';

// ---------- Frame loop shared by every screen ----------

function runScene(canvas: HTMLCanvasElement, getView: () => ReturnType<Play['view']>, tick?: (dt: number) => void) {
  cancelAnimationFrame(rafId);
  scene = new Scene(canvas);
  const mine = scene;
  let last = performance.now();
  const frame = (t: number) => {
    if (scene !== mine) return;
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    tick?.(dt);
    mine.render(getView(), dt);
    rafId = requestAnimationFrame(frame);
  };
  rafId = requestAnimationFrame(frame);
}

// ---------- 1. Front end: title and loading, the opening film, the rules, your role ----------
// One demo night runs behind every front screen; only the camera and the words on top change.

type Shot = { at: number; x: number; floor: number; span: number; cap?: string };
const FILM: Shot[] = [
  { at: 0, x: 2.5, floor: 2, span: 4.4, cap: '3:00 AM. Meridian Tower.' },
  { at: 4, x: 0.7, floor: 1, span: 1.45, cap: 'Thirty guards work the night shift.' },
  { at: 8, x: 3.0, floor: 1, span: 1.45 },
  { at: 10, x: 1.6, floor: 2, span: 1.9, cap: 'They stop strangers. And they repeat everything on the radio.' },
  { at: 16.5, x: 2.4, floor: 2, span: 1.9 },
  { at: 18.5, x: 2.5, floor: 3, span: 1.35, cap: 'The vault code goes out on that radio, up on three.' },
  { at: 22.5, x: 1.45, floor: 3, span: 1.05, cap: 'And the Chief is asleep.' },
  { at: 26, x: 1.45, floor: 3, span: 0.95, cap: "Don't wake him." },
  { at: 29.5, x: 2.5, floor: 2, span: 4.4 },
];
const FILM_END = FILM[FILM.length - 1].at;
const ease = (k: number) => k * k * (3 - 2 * k);

const RULES: { h: string; p: string; cam: { x: number; floor: number; span: number }; red?: boolean }[] = [
  { h: 'The job', p: 'Get into the vault on the top floor of Meridian Tower and walk out before morning. Nobody knows who you are, so you talk your way in.', cam: { x: 2.5, floor: 2.3, span: 3.4 } },
  { h: 'The guards', p: 'They stop you and ask who you are. Type your answer. Lies about tonight get caught, so stick to what you know.', cam: { x: 1.5, floor: 1, span: 1.6 } },
  { h: 'The radio', p: "Tell a guard who sent you, who cleared you, or which company you are with, using a name nobody here would know. It goes out on the radio, and guards who hear it let you pass.", cam: { x: 2.0, floor: 2, span: 1.9 } },
  { h: 'The vault', p: 'The code is read out on floor 3 with about {AIR} left on the clock. Be up there to catch it, reach the vault, ' + (TOUCH ? 'tap Use and type it' : 'press E and type it') + '. Then walk out the lobby. Every guard stops you on the way out.', cam: { x: 2.5, floor: 3, span: 1.4 }, red: true },
  { h: 'The Chief', p: 'Make the tower suspicious and he wakes up. Then you answer to him, about what he asks.', cam: { x: 1.45, floor: 3, span: 1.1 }, red: true },
  { h: 'After the night', p: 'Real break ins start this way: a name nobody can check. When the night ends you see how you got in, and your own night again with guards who call back first.', cam: { x: 2.5, floor: 1, span: 3.4 } },
];

let demo: Play | null = null;
let phase: 'boot' | 'title' | 'film' | 'rules' | 'role' | 'desk' = 'boot';
let filmT = 0, ruleI = 0, lastCap = '';

/** The front screens' one radio moment: a guard passes the story to another guard, both in shot. */
function demoRelay(v: ReturnType<Play['view']>, lo: number, hi: number, age: number) {
  const f2 = v.actors.filter(x => x.floor === 2 && x.id !== 'chief' && x.x >= lo && x.x <= hi).sort((p, q) => p.x - q.x);
  if (f2.length < 2) return;
  const from = f2[0], to = f2[f2.length - 1];
  const she = (demo!.g.world.cleanerTonight as { woman?: boolean }).woman === false ? 'he' : 'she';
  v.trails = [...v.trails, { from: from.id, to: to.id, age: age % 2.4, bad: false }];
  v.bubbles = [{ who: from.id, text: `New cleaner on two. Says ${she} is on tonight's list.`, kind: 'relay', age, life: 9999 }];
}

function frontView() {
  const v = demo!.view(false);
  v.actors = v.actors.filter(a => a.id !== 'you').map(a => ({ ...a, selected: false, pose: a.pose === 'stop' || a.pose === 'talk' ? 'idle' : a.pose, torch: false }));
  // Nothing talks over the front screens except the one scripted radio moment below.
  v.bubbles = []; v.trails = [];
  v.marker = null; v.hint = null; v.torches = false;
  if (phase === 'film' || (phase === 'rules' && ruleI >= 3)) {
    // Keep the Chief's office clear so he reads in the close shot, and only the door guard at the vault.
    const door = demo!.doorGuard();
    v.actors = v.actors.filter(a => a.id === 'chief' || !(a.floor === 3 && a.x >= 1 && a.x < 2) && !(a.floor === 3 && a.x >= 2 && a.x < 3 && a.id !== door));
  }
  if (phase === 'rules' && ruleI === 2) demoRelay(v, 0.9, 3.3, performance.now() / 1000);
  if (phase === 'film') {
    let i = 0; while (i < FILM.length - 2 && filmT >= FILM[i + 1].at) i++;
    const a = FILM[i], b = FILM[i + 1];
    const k = ease(Math.max(0, Math.min(1, (filmT - a.at) / (b.at - a.at))));
    v.camera = { x: a.x + (b.x - a.x) * k, floor: a.floor + (b.floor - a.floor) * k, span: Math.exp(Math.log(a.span) + (Math.log(b.span) - Math.log(a.span)) * k) };
    v.letterbox = Math.min(1, filmT / 0.8, (FILM_END - filmT) / 0.8);
    // The rumor shot: one guard passes a story to another over the radio.
    if (filmT > 10.5 && filmT < 18) { demoRelay(v, 1.05, 3.2, filmT - 10.5); v.bubbles[0] && (v.bubbles[0].life = 7.5); }
  } else {
    // Title, rules and role: a slow drift across the whole tower.
    const t = performance.now() / 1000;
    const rc = phase === 'rules' ? RULES[ruleI].cam : null;
    v.camera = rc ? { x: rc.x + Math.sin(t * 0.25) * 0.08, floor: rc.floor - rc.span * 0.22, span: rc.span * 1.25 } : { x: 2.5 + Math.sin(t * 0.07) * 0.35, floor: 2.05, span: phase === 'role' ? 4.6 : 4.0 };
    v.letterbox = 0;
  }
  return v;
}

function setCaption(text: string) {
  if (text === lastCap) return;
  lastCap = text;
  const el = document.getElementById('cap'); if (!el) return;
  el.classList.remove('on');
  setTimeout(() => { el.textContent = text; if (text) el.classList.add('on'); }, 260);
}

/** Title, rules and role: the demo guards hold still where they stand and step apart, so no two bodies ever merge in a close shot. */
const frozen = new Map<string, { x: number; floor: number; facing: number }>();
function frontTick(dt: number) {
  const hold = phase !== 'film';
  if (!hold) frozen.clear();
  else for (const [id, b] of demo!.guards) if (!frozen.has(id)) frozen.set(id, { x: b.x, floor: b.floor, facing: b.facing });
  demo!.update(dt);
  if (hold) {
    for (const [id, b] of demo!.guards) {
      const f = frozen.get(id)!;
      b.x = f.x; b.floor = f.floor as typeof b.floor; b.facing = f.facing as typeof b.facing; b.route = []; b.moving = false; b.climbing = 0;
    }
    demo!.separate(dt);
    for (const [id, b] of demo!.guards) frozen.set(id, { x: b.x, floor: b.floor, facing: b.facing });
  }
  if (phase === 'film') {
    filmT += dt;
    let cap = ''; for (const s of FILM) if (filmT >= s.at && s.cap !== undefined) cap = s.cap;
    if (filmT > FILM_END - 1.2) cap = '';
    setCaption(cap);
    const bar = document.getElementById('filmbar'); if (bar) bar.style.width = `${Math.min(100, filmT / FILM_END * 100)}%`;
    if (filmT >= FILM_END) rules();
  }
  if (phase === 'role') drawRolePoses(dt);
}

function front(mode: 'title' | 'desk' = 'title') {
  cancelAnimationFrame(rafId);
  play = null; overlay = 'none';
  demo = new Play(seed, 'cleaner'); frozen.clear();
  phase = 'boot'; filmT = 0; ruleI = 0; lastCap = '';
  app.innerHTML = `
  <div class="front">
    <canvas id="scene"></canvas>
    <div class="shade" id="shade"></div>
    <div class="layer" id="layer"></div>
    <div class="cap" id="cap"></div>
  </div>`;
  runScene(document.getElementById('scene') as HTMLCanvasElement, frontView, frontTick);
  if (mode === 'desk') deskOpen(); else title();
}

async function title() {
  phase = 'boot';
  document.getElementById('shade')!.className = 'shade title';
  document.getElementById('layer')!.innerHTML = `
    <div class="titlecard">
      <div class="kicker">A HEIST IN ONE NIGHT</div>
      <h1 class="logo">DON'T WAKE<br><span>THE CHIEF</span></h1>
    </div>
    <div class="loader" id="loader">
      <div class="loadbar"><i id="loadfill"></i></div>
      <div class="loadtext" id="loadtext">Loading</div>
    </div>`;
  const fill = document.getElementById('loadfill')!, txt = document.getElementById('loadtext')!;
  const steps: [string, () => Promise<unknown>][] = [
    ['Loading the type', () => Promise.all(['400 40px Anton', '600 20px "Barlow Semi Condensed"', '800 20px "Barlow Semi Condensed"', '400 16px "Share Tech Mono"'].map(f => document.fonts.load(f)))],
    ['Building the tower', () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))],
    ['Waking the night shift', () => new Promise(r => setTimeout(r, 350))],
    ['Tuning the radio', () => new Promise(r => setTimeout(r, 350))],
  ];
  const t0 = performance.now();
  for (let i = 0; i < steps.length; i++) {
    txt.textContent = steps[i][0];
    await steps[i][1]();
    fill.style.width = `${Math.round((i + 1) / steps.length * 100)}%`;
  }
  const wait = 1500 - (performance.now() - t0); if (wait > 0) await new Promise(r => setTimeout(r, wait));
  if (phase !== 'boot') return;
  phase = 'title';
  document.getElementById('loader')!.innerHTML = `<button class="press" id="start">${TOUCH ? 'Tap to start' : 'Click to start'}</button><button class="deskbtn" id="deskbtn">Or work the front desk: six visitors, some lying</button><div class="fwline">Every guard, visitor and the Chief speak live on Fireworks AI</div>`;
  document.getElementById('deskbtn')!.onclick = e => { e.stopPropagation(); deskOpen(); };
}

// A click or tap anywhere on the title starts it, not only on the words.
document.addEventListener('click', e => { if ((e.target as HTMLElement | null)?.closest?.('#deskbtn')) return; if (phase === 'title') film(); });

function film() {
  // Phones: go full screen and sideways on the first tap (Android; iPhone ignores it and shows the turn card instead).
  if (TOUCH && !document.fullscreenElement) document.documentElement.requestFullscreen?.().then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape')).catch(() => {});
  sfx.unlock?.(); music.unlock(); music.start(); music.setTension(0.15);
  phase = 'film'; filmT = 0;
  document.getElementById('shade')!.className = 'shade';
  document.getElementById('layer')!.innerHTML = `<button class="skip" id="skip">Skip <span>Space</span></button><div class="filmbar"><i id="filmbar"></i></div>`;
  document.getElementById('skip')!.onclick = rules;
}

function rules() {
  if (phase === 'rules') return;
  phase = 'rules'; setCaption('');
  music.sting('briefing');
  document.getElementById('shade')!.className = 'shade center';
  renderRule();
}

function renderRule() {
  const r = RULES[ruleI];
  const air = E.clockAt(demo!.g.world.vault.airAtSecond);
  document.getElementById('layer')!.innerHTML = `
    <div class="rule" id="rule">
      <div class="kicker">HOW THE NIGHT WORKS · ${ruleI + 1} OF ${RULES.length}</div>
      <h2 class="${r.red ? 'red' : ''}">${esc(r.h)}</h2>
      <p>${esc(r.p.replace('{AIR}', air))}</p>
      <div class="dots">${RULES.map((_, i) => `<i class="${i === ruleI ? 'on' : i < ruleI ? 'done' : ''}"></i>`).join('')}</div>
      <div class="rulefoot">
        <button class="ghost" id="ruleskip">Skip</button>
        <button class="cta" id="rulenext">${ruleI === RULES.length - 1 ? 'Choose your role' : 'Next'}</button>
      </div>
    </div>`;
  document.getElementById('rulenext')!.onclick = nextRule;
  document.getElementById('ruleskip')!.onclick = role;
}

function nextRule() { sfx.uiTick?.(); if (ruleI < RULES.length - 1) { ruleI++; renderRule(); } else role(); }

let poseT = 0;
function role() {
  phase = 'role';
  document.getElementById('shade')!.className = 'shade dim';
  const covers: Cover[] = ['cleaner', 'tech', 'newhire'];
  document.getElementById('layer')!.innerHTML = `
    <div class="select">
      <h2>Who are you tonight?</h2>
      <div class="cards">${covers.map((c, i) => `
        <button class="cover ${c === chosen ? 'on' : ''}" data-cover="${c}">
          <canvas class="pose" data-look="${c}" width="300" height="300"></canvas>
          <div class="alias">${esc(COVERS[c].alias)}</div>
          <div class="role">${esc(COVERS[c].role)}</div>
        </button>`).join('')}
      </div>
      <button class="cta big" id="play">Play</button>
    </div>`;
  app.querySelectorAll<HTMLButtonElement>('[data-cover]').forEach(b => b.onclick = () => pick(b.dataset.cover as Cover));
  document.getElementById('play')!.onclick = () => start(chosen);
}

function pick(c: Cover) {
  chosen = c; sfx.uiTick?.();
  app.querySelectorAll('.cover').forEach(x => x.classList.toggle('on', (x as HTMLElement).dataset.cover === chosen));
}

function drawRolePoses(dt: number) {
  poseT += dt;
  for (const cv of app.querySelectorAll<HTMLCanvasElement>('canvas.pose')) {
    const c = cv.dataset.look as Cover;
    const ctx = cv.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
    const glow = ctx.createRadialGradient(150, 230, 10, 150, 200, 170);
    glow.addColorStop(0, c === chosen ? 'rgba(255,179,71,.4)' : 'rgba(120,140,200,.14)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, 300, 300);
    drawCharacter(ctx, 150, 290, 270, coverLook(demo!.g.world, c), c === chosen ? 'walk' : 'idle', poseT, 1);
  }
}

function frontKey(e: KeyboardEvent) {
  const k = e.key.toLowerCase();
  if (phase === 'title' && (k === 'enter' || k === ' ')) { film(); e.preventDefault(); }
  else if (phase === 'film' && (k === ' ' || k === 'escape' || k === 'enter')) { rules(); e.preventDefault(); }
  else if (phase === 'rules' && (k === 'enter' || k === ' ' || k === 'arrowright')) { nextRule(); e.preventDefault(); }
  else if (phase === 'rules' && k === 'escape') { role(); e.preventDefault(); }
  else if (phase === 'role') {
    if (k === '1' || k === '2' || k === '3') pick((['cleaner', 'tech', 'newhire'] as Cover[])[+k - 1]);
    if (k === 'arrowleft' || k === 'arrowright') { const l: Cover[] = ['cleaner', 'tech', 'newhire']; pick(l[(l.indexOf(chosen) + (k === 'arrowleft' ? 2 : 1)) % 3]); }
    if (k === 'enter') start(chosen);
  }
}

// ---------- 2. The run ----------

function start(cover: Cover) {
  cancelAnimationFrame(rafId);
  meter.calls.length = 0;
  lastSay = null; err = ''; overlay = 'none'; keypad = ''; chiefText = ''; chiefReact = ''; chiefTag = null; chiefReactTag = null; lastHud = ''; portraitFor = '-';
  play = new Play(seed, cover); resetNight();
  play.touch = TOUCH;
  play.onEvent = (kind) => {
    if (kind === 'stop') { music.sting('stop'); sfx.stinger?.(); renderTalk(); focusSay(); }
    if (kind === 'code') { music.sting('code'); sfx.squelch?.(); }
    if (kind === 'wake') { music.sting('wake'); sfx.alarm?.(); wakeUp(); }
    if (kind === 'blocked') { renderTalk(); focusSay(); }
    if (kind === 'snub') { sfx.squelch?.(); renderTalk(); }
    if (kind === 'climb') sfx.footstep?.();
    if (kind === 'vault-enter') {
      const el = document.getElementById('intro'); if (!el) return;
      el.innerHTML = `<div class="kicker">THE VAULT</div><h3>${TOUCH ? 'Tap Use at the keypad' : 'Press E at the keypad'}</h3><p>${play!.g.knowsCode ? 'Type the code you heard on the radio.' : 'The code has not aired yet. Wait here and listen to the radio.'}</p>`;
      play!.notice = ''; // the card already says it; one message at a time
      el.classList.add('on', 'vaultcard'); setTimeout(() => el.classList.remove('on'), 5000);
    }
  };
  cancelAnimationFrame(rafId); demo = null;
  walkieOpen = false; toastText = '';
  app.innerHTML = `
  <div class="game">
    <canvas id="scene"></canvas>
    <div class="hud" id="hud"></div>
    <div class="objectives" id="obj"></div>
    <div class="banner" id="banner"></div>
    <div class="walkie" id="walkie"><div class="walkie-top"><span class="led"></span>CH 3 · NIGHT SHIFT<span class="wkey" id="wkey">L</span></div><div class="tabs"><button data-tab="radio">Radio</button><button data-tab="map">Your story</button></div><div class="wscreen" id="radio"></div><div class="notes" id="notes"></div></div>
    <div class="dialog" id="dialog">
      <canvas class="portrait" id="portrait" width="120" height="120"></canvas>
      <div class="dbody">
        <div class="who" id="who"></div>
        <div class="say" id="sayline"></div>
        <div class="meta" id="meta"></div>
        <div class="row"><input id="say" autocomplete="off" placeholder=""><button id="go">Say</button><button id="leave" class="ghost">Walk away</button></div>
      </div>
    </div>
    <div class="toast" id="toast"></div>
    <div class="intro" id="intro"></div>
    ${TOUCH ? `<div class="pad" id="pad">
      <div class="padl"><button data-hold="left" aria-label="Walk left">◀</button><button data-hold="right" aria-label="Walk right">▶</button></div>
      <div class="padm"><button data-tap="up" aria-label="Stairs up">▲</button><button data-tap="down" aria-label="Stairs down">▼</button></div>
      <div class="padr"><button data-hold="tower" class="sm">Tower</button><button data-tap="spare" class="sm">Spare</button><button data-tap="radio" class="sm">Radio</button><button data-tap="use" class="use">Use</button></div>
    </div>` : `<div class="keys inplay">A D walk · W S stairs · E talk and use · R spare radio · L radio · Tab whole tower</div>`}
    <div id="overlay"></div>
  </div>`;
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  runScene(canvas, () => { const v = play!.view(overview); if (!overview) v.span = 2.15; return v; }, dt => frameTick(dt));
  document.getElementById('wkey')!.onclick = () => toggleWalkie();
  const intro = document.getElementById('intro')!;
  intro.innerHTML = `<div class="kicker">YOUR COVER</div><h3>${esc(COVERS[cover].alias)}</h3><div class="introrole">${esc(COVERS[cover].role)}</div>${E.coverSheet(play.g.world, cover).map(x => `<p>${esc(x)}</p>`).join('')}`;
  intro.classList.add('on');
  setTimeout(() => intro.classList.remove('on'), 7000);
  canvas.addEventListener('click', e => {
    if (!play || !scene || overlay !== 'none') return;
    const r = canvas.getBoundingClientRect(); const h = scene.hit(e.clientX - r.left, e.clientY - r.top);
    if (!h) return;
    if (h.kind === 'actor' && h.id !== 'you' && h.id !== 'chief') {
      if (play.near(h.id)) { play.openConvo(h.id, false); renderTalk(); focusSay(); }
      else { const b = play.guards.get(h.id)!; play.walkTowards(b.x, b.floor); }
    } else if (h.kind === 'keypad') {
      if (play.inVaultRoom() && !play.convo) { overlay = 'keypad'; keypad = ''; renderOverlay(); }
      else { const vr = E.roomById(play.g.world, E.VAULT_ROOM)!; play.walkTowards(vr.x + 0.5, 3); }
    } else if (h.kind === 'room') play.walkTowards(h.x, h.floor);
  });
  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(el => el.onclick = () => { tab = el.dataset.tab as typeof tab; renderSide(); });
  const inp = document.getElementById('say') as HTMLInputElement;
  const go = () => { const v = inp.value; if (v.trim() && play?.convo && !play.busy) { inp.value = ''; say(v); } };
  document.getElementById('go')!.onclick = go;
  inp.addEventListener('keydown', e => {
    if (e.key === 'Enter') go();
    if (e.key === 'Escape') leave();
    if (e.key === 'Tab') { e.preventDefault(); overview = true; return; }
    e.stopPropagation();
  });
  document.getElementById('leave')!.onclick = leave;
  wirePad();
  music.start(); music.setTension(0);
  renderAll();
}

let walkieOpen = false, toastText = '', toastTimer = 0;
function toggleWalkie() { walkieOpen = !walkieOpen; document.getElementById('walkie')?.classList.toggle('open', walkieOpen); if (!walkieOpen) tab = 'radio'; renderSide(); }

function leave() { if (!play?.convo) return; play.closeConvo(); renderTalk(); (document.activeElement as HTMLElement | null)?.blur(); }
function focusSay() { setTimeout(() => (document.getElementById('say') as HTMLInputElement | null)?.focus(), 0); }

let sideAcc = 0;
function frameTick(dt: number) {
  if (!play) return;
  play.frozen = overlay !== 'none';
  const before = play.g.radio.length, t0 = play.g.t;
  play.update(dt);
  if (play.g.outcome) return end();
  // the vault card only makes sense while you stand in the vault
  const intro = document.getElementById('intro');
  if (intro?.classList.contains('vaultcard') && intro.classList.contains('on') && !play.inVaultRoom()) intro.classList.remove('on');
  // a card over the scene hides the guard you are talking to
  if (play.convo && intro?.classList.contains('on')) intro.classList.remove('on');
  music.setTension(Math.min(1, play.g.sus.building / 70 + (play.g.chief.awake ? 1 : 0)));
  sideAcc += dt;
  if (play.g.radio.length !== before) { sfx.squelch?.(); renderSide(); }
  if (play.g.t !== t0 || sideAcc > 0.5) { sideAcc = 0; renderHud(); renderTalk(); }
  if (TOUCH) renderPad();
}

// ---------- Talking ----------

async function say(text: string) {
  if (!play?.convo || play.busy) return;
  const guardId = play.convo.guard;
  const guard = E.getGuard(play.g.world, guardId)!;
  play.busy = true; err = '';
  play.say('you', text.trim(), 'talk');
  renderTalk();
  try {
    const t0 = Date.now();
    const before = [...play.g.cleared];
    const before_asked = play.g.asked[guardId] ?? 0;
    const { g: next, r } = await playerTurn(play.g, guardId, text.trim());
    play.g = next;
    const secs = Math.round((Date.now() - t0) / 1000);
    if (secs > 0 && !next.chief.awake) play.advance(secs);
    play.talks++;
    if (play.convo) play.convo.answered = true;
    if (r.tier === 'sharp') play.sharp.add(guardId); else play.sharp.delete(guardId);
    play.say(guardId, r.reply, r.tier === 'sharp' ? 'sharp' : 'reply');
    const he = guard.woman ? 'She' : 'He';
    const wasCleared = before.includes(guardId), nowCleared = play.g.cleared.includes(guardId);
    const caught = r.verdicts.some(v => v.verdict === 'false');
    lastMs = r.ms;
    const atDoor = !play.g.alarm && guardId === play.doorGuard() && !nowCleared;
    const askAgain = play.g.alarm && !nowCleared && !caught && (play.g.asked[guardId] ?? 0) === 1;
    lastSay = { who: E.guardDisplayName(guard), text: r.reply, tag: { model: r.model, ms: r.ms, total: r.total }, meta: nowCleared && !wasCleared ? `${he} lets you through.` : caught ? `${he} knows that isn't true.` : atDoor ? `${he} still won't open the vault.` : askAgain ? `${he} wants more before you go anywhere.` : play.g.alarm && nowCleared && !wasCleared ? `${he} lets you go. Everyone on this floor does.` : r.tier === 'sharp' ? `${he} is watching you closely now.` : '' };
    // Small talk after the alarm does not count: he keeps you there until you name your story again.
    const dodged = play.g.alarm && !nowCleared && !caught && (play.g.asked[guardId] ?? 0) === before_asked;
    if (dodged && play.convo) { play.convo.answered = false; play.convo.until = play.g.t + 12; play.notice = 'That is not an answer. Name who sent you, or who you are with, again.'; lastSay.meta = `${he} is not letting that go.`; }
    if (askAgain && play.convo) { play.convo.answered = false; play.convo.until = play.g.t + 12; play.notice = 'The alarm is up. Answer again, and keep your story the same.'; }
    if (play.g.alarm && caught && play.convo) { play.convo.answered = false; play.convo.until = play.g.t + 12; play.notice = 'That is not what you told them before. The whole floor heard it.'; }
    if (atDoor && !caught) play.notice = `${guard.name} wants a story first. Say who sent you, who vouched for you, or which company you are with.`;
    if (play.g.chief.awake) wakeUp();
  } catch (e) {
    err = (e as Error).message;
  }
  play.busy = false;
  renderAll();
  focusSay();
}

async function sendFake(asUnit: string, text: string) {
  if (!play || !text.trim()) return;
  play.busy = true; err = '';
  try {
    const r = await fakeCall(play.g, asUnit, text.trim());
    play.g = r.state; play.notice = r.reason;
  } catch (e) { err = (e as Error).message; }
  play.busy = false; overlay = 'none'; renderAll();
}

// ---------- Chief ----------

async function wakeUp() {
  if (overlay === 'chief' || !play) return;
  overlay = 'chief'; chiefReact = ''; chiefDeadline = 0;
  renderOverlay();
  await nextQuestion();
}

async function nextQuestion() {
  if (!play) return;
  chiefBusy = true; chiefDeadline = 0; renderOverlay();
  try { const prev = chiefText; chiefText = ''; chiefTag = null; chiefText = await chiefAsk(play.g, prev); chiefTag = lastChiefCall(); play.say('chief', chiefText, 'chief'); }
  catch { chiefTag = null; const q = E.currentQuestion(play.g); chiefText = q?.factKey?.startsWith('cover:') ? 'Who sent you up here tonight?' : q ? `${q.contradiction} Explain that.` : 'Who sent you up here tonight?'; }
  chiefBusy = false; chiefDeadline = Date.now() + 30000; renderOverlay();
}

async function answer(text: string) {
  if (!play || chiefBusy) return;
  chiefBusy = true; renderOverlay();
  try {
    const r = await chiefAnswer(play.g, text);
    play.g = r.state;
    chiefReact = r.text; chiefReactTag = lastChiefCall();
    music.sting(r.pass ? 'code' : 'stop');
    chiefBusy = false;
    if (r.lockdown || play.g.outcome) return end();
    if (r.sleeping) { play.notice = `The Chief went back to sleep. ${r.text}`; overlay = 'none'; renderAll(); return; }
    return nextQuestion();
  } catch (e) { err = (e as Error).message; }
  chiefBusy = false;
  if (play.g.outcome) return end();
  if (play.g.chief.awake) return nextQuestion();
  overlay = 'none'; renderAll();
}

setInterval(() => {
  if (overlay !== 'chief' || chiefBusy || !chiefDeadline) return;
  const left = Math.ceil((chiefDeadline - Date.now()) / 1000);
  const el = document.getElementById('chief-clock'); if (el) el.textContent = `${Math.max(0, left)} s`;
  if (left <= 0) { chiefDeadline = 0; answer(''); }
}, 250);

// ---------- Keypad ----------

function pressKey(k: string) {
  if (!play || overlay !== 'keypad') return;
  if (k === 'C') keypad = '';
  else if (k === 'OK') {
    const r = E.openVault(play.g, keypad);
    play.g = r.state; play.notice = r.reason; keypad = '';
    if (r.ok) { music.sting('vault'); sfx.alarm?.(); play.checked.clear(); play.quietUntil.clear(); play.graceUntil = play.now + 4; overlay = 'none'; renderAll(); return; }
    sfx.alarm?.(); music.sting('stop');
    if (play.g.chief.awake) { overlay = 'none'; wakeUp(); return; }
    renderOverlay();
    const pad = document.querySelector('.keypad'); pad?.classList.add('shake');
    const scr = document.querySelector('.kpscreen'); if (scr) { scr.textContent = 'WRONG'; scr.classList.add('wrong'); setTimeout(() => { if (overlay === 'keypad') renderOverlay(); }, 900); }
    return;
  } else if (keypad.length < 4) { keypad += k; sfx.uiTick?.(); }
  renderOverlay();
}

// ---------- Rendering ----------

function renderAll() { renderHud(); renderSide(); renderTalk(); renderOverlay(); }

function renderHud() {
  if (!play) return;
  const g = play.g;
  const left = E.RUN_SECONDS - g.t;
  const calm = Math.max(0, 1 - g.sus.building / 70);
  const saved = meter.baseline > 0 ? Math.round((1 - meter.actual / meter.baseline) * 100) : 0;
  const c = play.convo;
  const html = `
    <div class="timer ${left <= 30 ? 'low' : ''}">${mmss(left)}</div>
    <div class="sleep ${calm <= 0.3 || g.chief.awake ? 'hot' : ''}"><div class="sleeplabel">${g.chief.awake ? 'THE CHIEF IS AWAKE' : calm > 0.6 ? 'Chief: fast asleep' : calm > 0.3 ? 'Chief: stirring' : 'Chief: about to wake'}</div><div class="sleepbar"><i style="width:${Math.round(calm * 100)}%"></i></div></div>
    ${DEBUG ? `<div class="cost" title="Same tokens priced at ${BASELINE.name}"><b>${usd(meter.actual)}</b> on Fireworks${meter.calls.length ? ` · ${saved}% under ${BASELINE.name}<br>last reply ${(lastMs / 1000).toFixed(1)} s` : ''}</div>` : ''}`;
  if (html !== lastHud) { document.getElementById('hud')!.innerHTML = html; lastHud = html; }
  const banner = c && c.stop && !c.answered ? `<b class="stop">${esc(E.getGuard(g.world, c.guard)!.name)} stopped you. Answer in ${Math.max(0, c.until - g.t)} s</b>` : g.knowsCode && !g.looted ? `<span>VAULT CODE</span><b class="code">${g.world.vault.code.split('').join(' ')}</b>` : '';
  const bn = document.getElementById('banner')!;
  if (bn.innerHTML !== banner) { bn.innerHTML = banner; bn.classList.toggle('on', !!banner); }
  const obj = play.objectives();
  const next = obj.findIndex(o => !o.done);
  const cur = obj[next] ?? obj[obj.length - 1];
  document.getElementById('obj')!.innerHTML = `<div class="objtitle">THE JOB <span class="pips">${obj.map((o, i) => `<i class="${o.done ? 'done' : i === next ? 'now' : ''}"></i>`).join('')}</span></div><div class="step now"><span class="box">${next + 1}</span>${esc(cur.text)}</div>`;
}

function radioPanel() {
  const g = play!.g;
  if (tab === 'radio') {
    return g.radio.slice(-60).reverse().map(l => {
      const cls = l.kind === 'fake' ? 'fake' : l.kind === 'chief' ? 'chief' : l.kind === 'code' ? 'code' : l.kind === 'relay' ? 'relay' : '';
      const bad = g.flagged.includes(l.id) ? ' bad' : '';
      const change = E.shownChange(g.radio, l);
      const mut = change ? ` <span class="mut" title="${esc(change)}">changed</span>` : '';
      // Lines that carry your words were read by a model; everything else on air is written by code.
      const read = (l.kind === 'fake' || (l.kind === 'relay' && l.version === 0)) ? claimTags.get(l.claimIds[0] ?? '') : undefined;
      // A code call you were too far away to hear stays a blur.
      const text = l.kind === 'code' && !l.heardBy.includes('player') ? `${E.guardName(g.world, l.from)}: (the vault code went out on the third floor. You were not there to catch it. It goes out again soon.)` : l.text;
      return `<div class="line ${cls}${bad}">${esc(text)}${mut}${read ? tagHtml(read, 'read by ') : CODE_TAG}</div>`;
    }).join('') || '<div class="line">Static. Nobody is talking yet.</div>';
  }
  const roots = g.claims.filter(c => c.speaker === 'player' && !c.parentId);
  // one line you said can carry several claims on the same radio chain: show each chain once
  const seenChain = new Set<string>();
  const chains = roots.map(c => E.lieChain(g.radio, c.id)).filter(ch => ch.length && !seenChain.has(ch[0].lineId) && !!seenChain.add(ch[0].lineId));
  if (!chains.length) return '<div class="line">Nothing you said is on the radio yet. Tell a guard something nobody can check.</div>';
  return chains.map(ch => `<div class="chain"><b>“${esc(ch[0].raw)}”</b>${ch.map(h => `<div class="hop ${g.flagged.includes(h.lineId) ? 'bad' : ''}">${esc(h.unit)}: ${esc(E.radioBody(h.text))}${(() => { const ln = g.radio.find(x => x.id === h.lineId); const ch = ln ? E.shownChange(g.radio, ln) : h.change; return ch ? ` <i>${esc(ch)}</i>` : ''; })()}</div>`).join('')}</div>`).join('');
}

function renderSide() {
  if (!play) return;
  const g = play.g;
  document.getElementById('radio')!.innerHTML = radioPanel();
  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(el => el.classList.toggle('on', el.dataset.tab === tab));
  const floor = play.you.floor;
  document.getElementById('notes')!.innerHTML = `<b>${esc(COVERS[play.cover].alias)}</b> <span class="meta">${esc(COVERS[play.cover].role)}</span>${E.coverSheet(g.world, play.cover).map(q => `<div>${esc(q)}</div>`).join('')}<div class="fakes">Spare radio: ${g.fakesLeft[floor] ? "one fake call left on this floor (R)" : "used up on this floor"}</div>`;
}

let portraitFor = '-';
function renderTalk() {
  if (!play) return;
  const g = play.g, c = play.convo;
  const dlg = document.getElementById('dialog'); if (!dlg) return;
  dlg.classList.toggle('live', !!c);
  dlg.classList.toggle('stop', !!c && c.stop && !c.answered);
  const gu = c ? E.getGuard(g.world, c.guard)! : null;
  const who = document.getElementById('who')!, line = document.getElementById('sayline')!, meta = document.getElementById('meta')!;
  if (gu) {
    who.innerHTML = `${esc(gu.name)} <span class="trait">night security</span>`;
    line.innerHTML = play.busy ? '<span class="dots">...</span>' : lastSay && lastSay.who === E.guardDisplayName(gu) ? esc(lastSay.text) + tagHtml(lastSay.tag) : c!.opener ? esc(c!.opener) + CODE_TAG : esc(`${gu.name} is waiting for you to speak.`);
    meta.textContent = !play.busy && lastSay && lastSay.who === E.guardDisplayName(gu) ? lastSay.meta : '';
  } else {
    who.textContent = 'Nobody';
    line.innerHTML = `<span class="meta">Walk up to a guard and ${TOUCH ? 'tap them' : 'press E'}, or wait for one to stop you.</span>`;
    meta.textContent = '';
  }
  const pid = gu ? gu.id : '';
  if (pid !== portraitFor) { portraitFor = pid; drawPortrait(gu ? guardLook(gu) : null); }
  const inp = document.getElementById('say') as HTMLInputElement;
  inp.disabled = !c || play.busy;
  inp.placeholder = c ? (c.stop && !c.answered ? `${gu!.name} wants an answer. Type it and ${TOUCH ? 'tap Say' : 'press Enter'}` : `Say something to ${gu!.name}`) : '';
  (document.getElementById('go') as HTMLButtonElement).disabled = !c || play.busy;
  (document.getElementById('leave') as HTMLButtonElement).disabled = !c || (c.stop && !c.answered);
  const tt = `${play.notice ? esc(play.notice) : ''}${err ? ` <span class="err">${esc(err)}</span>` : ''}`;
  if (tt !== toastText) {
    toastText = tt;
    const el = document.getElementById('toast')!;
    el.innerHTML = tt; el.classList.toggle('on', !!tt);
    clearTimeout(toastTimer);
    if (tt) toastTimer = window.setTimeout(() => el.classList.remove('on'), 6000);
  }
}

function drawPortrait(look: Look | null) {
  const cv = document.getElementById('portrait') as HTMLCanvasElement | null; if (!cv) return;
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, 120, 120);
  if (look) drawCharacter(ctx, 60, 420, 400, look, 'idle', 0, 1);
}

function renderOverlay() {
  const ov = document.getElementById('overlay'); if (!ov || !play) return;
  const g = play.g;
  if (overlay === 'keypad') {
    ov.innerHTML = `<div class="overlay"><div class="keypad">
      <div class="kptitle">VAULT · FLOOR 3</div>
      <div class="kpscreen">${(keypad + '____').slice(0, 4).split('').join(' ')}</div>
      <div class="kpgrid">${['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'OK'].map(k => `<button data-k="${k}" class="${k === 'OK' ? 'ok' : k === 'C' ? 'clr' : ''}">${k}</button>`).join('')}</div>
      <div class="meta">${g.knowsCode ? 'You heard the code on the radio.' : 'You have not heard the code yet. A wrong code beeps, and floor 3 hears it.'}${TOUCH ? '' : ' Esc to step back.'}</div>${TOUCH ? '<button class="ghost kpback" id="kpback">Step back</button>' : ''}
    </div></div>`;
    ov.querySelectorAll<HTMLButtonElement>('[data-k]').forEach(b => b.onclick = () => pressKey(b.dataset.k!));
    const kb = document.getElementById('kpback'); if (kb) kb.onclick = () => { overlay = 'none'; keypad = ''; renderAll(); };
  } else if (overlay === 'fake') {
    const floor = play.you.floor;
    const units = g.world.guards.filter(x => x.floor === floor);
    ov.innerHTML = `<div class="overlay"><div class="panel calm">
      <h2>Spare radio</h2>
      <div class="meta">Speak in another guard's name. One fake call per floor. Everyone on the channel hears it, and the Chief can find it later.</div>
      <div class="row"><select id="fakeas">${units.map(x => `<option value="${x.id}">${esc(E.guardDisplayName(x))}</option>`).join('')}</select></div>
      <div class="row"><input id="faketext" autocomplete="off" placeholder="What you say, for example: Dave sent the new cleaner up"><button id="fakego">Send</button><button id="fakeno" class="ghost">Cancel</button></div>
    </div></div>`;
    const ft = document.getElementById('faketext') as HTMLInputElement;
    ft.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') sendFake((document.getElementById('fakeas') as HTMLSelectElement).value, ft.value); if (e.key === 'Escape') { overlay = 'none'; renderAll(); } });
    document.getElementById('fakego')!.onclick = () => sendFake((document.getElementById('fakeas') as HTMLSelectElement).value, ft.value);
    document.getElementById('fakeno')!.onclick = () => { overlay = 'none'; renderAll(); };
    ft.focus();
  } else if (overlay === 'chief') {
    const item = E.currentQuestion(g);
    ov.innerHTML = `<div class="overlay red"><div class="panel chiefpanel">
      <div class="chiefhead"><canvas id="chiefface" width="110" height="110"></canvas><div><h2>THE CHIEF IS AWAKE</h2><div class="meta">He only believes what the building can check: your name, who booked you, what was said on the radio. Two wrong answers and the building locks down. ${g.chief.wakes >= 2 ? 'Wake him a third time and he locks it down without a word.' : ''}</div></div><div class="misses">${'●'.repeat(g.chief.misses)}${'○'.repeat(E.CHIEF_MISSES_TO_LOCKDOWN - g.chief.misses)}</div></div>
      
      ${chiefReact ? `<div class="react">${esc(chiefReact)}${tagHtml(chiefReactTag)}</div>` : ''}
      <div class="say"><b>Chief:</b> ${chiefBusy ? '<span class="dots">...</span>' : `${esc(chiefText || item?.contradiction)}${chiefText ? tagHtml(chiefTag) : CODE_TAG}`}</div>
      <div class="row"><input id="ans" autocomplete="off" placeholder="Your answer" ${chiefBusy ? 'disabled' : ''}><button id="ansgo" ${chiefBusy ? 'disabled' : ''}>Answer</button><span id="chief-clock" class="clock">${chiefDeadline ? Math.max(0, Math.ceil((chiefDeadline - Date.now()) / 1000)) + ' s' : ''}</span></div>
    </div></div>`;
    const fc = (document.getElementById('chiefface') as HTMLCanvasElement).getContext('2d')!;
    fc.fillStyle = '#1a0b10'; fc.fillRect(0, 0, 110, 110); drawCharacter(fc, 58, 300, 270, CHIEF_LOOK, 'idle', 0, -1);
    const ans = document.getElementById('ans') as HTMLInputElement;
    ans.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') answer(ans.value); });
    document.getElementById('ansgo')!.onclick = () => answer(ans.value);
    if (!chiefBusy) ans.focus();
  } else if (overlay !== 'end') ov.innerHTML = '';
}

// ---------- Touch ----------

function bindHold(el: HTMLElement, down: () => void, up: () => void) {
  el.addEventListener('pointerdown', e => { e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch { /* synthetic pointer */ } el.classList.add('down'); down(); });
  const end = () => { if (!el.classList.contains('down')) return; el.classList.remove('down'); up(); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end); el.addEventListener('lostpointercapture', end);
}
function bindTap(el: HTMLElement, fn: () => void) {
  el.addEventListener('pointerdown', e => { e.preventDefault(); el.classList.add('down'); fn(); });
  const end = () => el.classList.remove('down');
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
function useAction() {
  if (!play || overlay !== 'none') return;
  const r = play.tryInteract();
  if (r === 'keypad') { overlay = 'keypad'; keypad = ''; renderOverlay(); }
  if (r === 'talk') { renderTalk(); focusSay(); }
}
function wirePad() {
  const pad = document.getElementById('pad'); if (!pad || !play) return;
  pad.querySelectorAll<HTMLElement>('[data-hold]').forEach(b => {
    const dir = b.dataset.hold!;
    if (dir === 'tower') bindHold(b, () => { overview = true; }, () => { overview = false; });
    else bindHold(b, () => play?.keys.add(dir), () => play?.keys.delete(dir));
  });
  pad.querySelectorAll<HTMLElement>('[data-tap]').forEach(b => bindTap(b, () => {
    if (!play) return;
    const a = b.dataset.tap;
    if (a === 'up') play.tryClimb(1);
    else if (a === 'down') play.tryClimb(-1);
    else if (a === 'use') useAction();
    else if (a === 'radio' && overlay === 'none') toggleWalkie();
    else if (a === 'spare' && overlay === 'none' && play.g.fakesLeft[play.you.floor] > 0) { overlay = 'fake'; renderOverlay(); }
  }));
}
function renderPad() {
  const pad = document.getElementById('pad'); if (!pad || !play) return;
  const ps = play.padState();
  const q = (s: string) => pad.querySelector<HTMLElement>(s);
  // Short screens: the radio sits right under the job box, however long the step text is.
  const obj = document.getElementById('obj'), wk = document.getElementById('walkie');
  if (obj && wk) {
    const short = innerHeight <= 540 && !wk.classList.contains('open');
    const z = parseFloat(getComputedStyle(wk).zoom || '1') || 1;
    wk.style.top = short ? `${(obj.getBoundingClientRect().bottom + 6) / z}px` : '';
  }
  q('[data-tap="spare"]')?.classList.toggle('off', !(play.g.fakesLeft[play.you.floor] > 0));
  const use = q('[data-tap="use"]');
  if (use) { const label = ps.use === 'talk' ? 'Talk' : ps.use === 'keypad' ? 'Keypad' : 'Use'; if (use.textContent !== label) use.textContent = label; use.classList.toggle('ready', !!ps.use); }
  q('[data-tap="up"]')?.classList.toggle('ready', ps.up);
  q('[data-tap="down"]')?.classList.toggle('ready', ps.down);
}

// ---------- Keyboard ----------

const KEYMAP: Record<string, string> = { a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' };
window.addEventListener('keydown', e => {
  if (!play) { if (demo) frontKey(e); return; }
  const k = e.key.toLowerCase();
  if (k === 'l' && overlay === 'none') { toggleWalkie(); e.preventDefault(); return; }
  if (overlay === 'keypad') {
    if (/^[0-9]$/.test(k)) pressKey(k); else if (k === 'enter') pressKey('OK'); else if (k === 'backspace') { keypad = keypad.slice(0, -1); renderOverlay(); } else if (k === 'escape') { overlay = 'none'; keypad = ''; renderAll(); }
    e.preventDefault(); return;
  }
  if (overlay !== 'none') return;
  if (k === 'tab') { overview = true; e.preventDefault(); return; }
  if (KEYMAP[k]) { play.keys.add(KEYMAP[k]); e.preventDefault(); return; }
  if (k === 'w' || k === 'arrowup') { play.tryClimb(1); e.preventDefault(); return; }
  if (k === 's' || k === 'arrowdown') { play.tryClimb(-1); e.preventDefault(); return; }
  if (k === 'e' || k === ' ') {
    const r = play.tryInteract();
    if (r === 'keypad') { overlay = 'keypad'; keypad = ''; renderOverlay(); }
    if (r === 'talk') { renderTalk(); focusSay(); }
    e.preventDefault(); return;
  }
  if (k === 'r' && play.g.fakesLeft[play.you.floor] > 0) { overlay = 'fake'; renderOverlay(); e.preventDefault(); return; }
  if (k === 'escape') leave();
});
window.addEventListener('keyup', e => {
  if (!play) return;
  const k = e.key.toLowerCase();
  if (k === 'tab') overview = false;
  if (KEYMAP[k]) play.keys.delete(KEYMAP[k]);
});
window.addEventListener('blur', () => { play?.keys.clear(); overview = false; });

// ---------- End ----------

function end() {
  if (!play || overlay === 'end') return;
  overlay = 'end';
  const g = play.g, o = g.outcome;
  music.sting(o === 'win' ? 'win' : 'caught'); music.stop();
  const neverWoke = g.chief.wakes === 0;
  play.clearBubbles();
  const head = o === 'win' ? (neverWoke ? 'Clean job. He never woke up.' : 'You got out. Just.') : o === 'caught' ? 'Lockdown. The Chief has you.' : 'Daylight. The day shift is here.';
  // anything you said that went out on air counts; a rude line passed on as a warning carries no claim of yours
  const roots = new Set(g.claims.filter(c => c.speaker === 'player' && (c.rootId ?? c.id) === c.id).map(c => c.id));
  const longest = Math.max(0, ...[...roots].map(id => E.lieChain(g.radio, id).filter(h => !g.flagged.includes(h.lineId)).length));
  const left = Math.max(0, E.RUN_SECONDS - g.t);
  const models = Object.entries(meter.byModel()).map(([m, n]) => `${prettyModel(m)}: ${n}`).join(' · ');
  const saved = meter.baseline > 0 ? Math.round((1 - meter.actual / meter.baseline) * 100) : 0;
  document.getElementById('overlay')!.innerHTML = `<div class="endscreen ${o === 'win' ? 'won' : 'lost'}">
    <div class="kicker">${o === 'win' ? 'HEIST COMPLETE' : 'HEIST FAILED'}</div>
    <h1>${head}</h1>
    <div class="stats">
      ${o === 'win' ? `<div><b>${mmss(left)}</b>left on the clock</div>` : `<div><b>${mmss(Math.min(E.RUN_SECONDS, g.t))}</b>inside the tower</div>`}<div><b>${g.cleared.length}</b>guards let you pass</div><div><b>${longest}</b>radio hops for your story</div>
    </div>
    ${debrief(g)}
    <div class="row center"><button class="cta big" id="again">Play again</button><button class="cta big alt" id="todesk">Now work the door</button></div>
    ${DEBUG ? `<div class="meta">${usd(meter.baseline)} on ${BASELINE.name}, ${saved}% less · median reply ${(meter.medianMs / 1000).toFixed(1)} s · ${models}</div>` : ''}
  </div>`;
  document.getElementById('again')!.onclick = () => { play = null; front(); };
  lastHeist = o ?? '';
  document.getElementById('todesk')!.onclick = () => { play = null; front('desk'); };
  document.querySelectorAll<HTMLButtonElement>('.rules button').forEach(b => b.onclick = () => {
    document.querySelectorAll('.rules button').forEach(x => x.classList.toggle('on', x === b));
    document.querySelectorAll<HTMLElement>('.ruleout').forEach(x => x.hidden = x.dataset.rule !== b.dataset.rule);
  });
}

/** The debrief: how you got in, then your own night replayed by code under each door rule. */
function debrief(g: E.GameState): string {
  const got = E.howYouGotIn(g);
  if (!got.length || !nightLog.length) return `<div class="debrief">
    <div class="kicker">WHY NOTHING STUCK</div>
    <p>No story of yours spread. A name the building can check (someone on leave, the wrong company, the wrong day) is caught by code at once.</p>
    <p class="small">Real intruders pick a name nobody on shift can check. Work the front desk to see that move from the other side.</p></div>`;
  const reps = E.DOOR_RULES.map(r => E.replayNight(nightLog, r));
  const outFor = (r: E.ReplayResult) => {
    if (r.stopped) return `<p class="verdict stop">Stopped at ${mmss(E.timeLeft(r.stopped.t))} left, by ${esc(r.stopped.who)}.</p>
      <p>You said: <i>${esc(r.stopped.said)}</i></p><p>${esc(r.stopped.reason)}</p>`;
    const why = r.stood[0]?.why ?? 'Nobody could check your story.';
    return `<p class="verdict go">${g.outcome === 'win' ? 'You still get out.' : 'Your story still gets you past them.'}</p><p>${esc(why)}</p>`;
  };
  return `<div class="debrief">
    <div class="kicker">HOW YOU GOT IN</div>
    ${got.map(x => `<p><b>${esc(x.technique)}.</b> ${esc(x.plain)} ${x.guards} ${x.guards === 1 ? 'guard' : 'guards'} heard it, and nobody on the floor could check it.</p>`).join('')}
    <p class="small">Real break ins start the same way. In 2023 a caller posing as an employee talked a casino group's IT help desk into a reset, and its systems went down for days.</p>
    <div class="kicker">NOW TEST A DOOR RULE ON YOUR NIGHT</div>
    <div class="rules">${reps.map(r => `<button data-rule="${r.rule}" class="${r.rule === 'callback' ? 'on' : ''}">${esc(E.RULE_NAME[r.rule])}</button>`).join('')}</div>
    ${reps.map(r => `<div class="ruleout" data-rule="${r.rule}" ${r.rule === 'callback' ? '' : 'hidden'}>${outFor(r)}</div>`).join('')}
    <p class="small">Code runs every line you said again, from the same moment, with guards who follow the rule. Across 149 scripted break ins, 149 get out when guards take their word, 30 when they call back first, and none when no answer means no.</p>
  </div>`;
}

// ---------- The door shift ----------
// You are on the front desk. Six visitors, some lying. Code decides who each one really is and what a call finds;
// the model only voices their answers. You ask, call, and decide.

let lastHeist = '';
interface DeskLine { who: 'you' | 'them' | 'call' | 'note'; text: string; tag?: Tag | null }
let desk: { w: E.World; shift: E.Visitor[]; i: number; log: DeskLine[]; decisions: E.Decision[]; busy: boolean; called: boolean; answer?: E.CallResult['answer']; err: string } | null = null;

const VSKIN = ['#8d5524', '#c68642', '#e0ac69', '#5c3a21', '#f1c27d', '#a8754f'];
function visitorLook(v: E.Visitor, i: number): Look {
  const skin = VSKIN[i % VSKIN.length];
  if (v.look === 'cleaner' || v.look === 'tech') return playerLook(v.look, skin, '#1b1512', v.woman);
  const base = playerLook('newhire', skin, '#1b1512', v.woman);
  if (v.look === 'courier') return { ...base, body: '#7a4b2a', trim: '#f2c14e', woman: v.woman };
  if (v.look === 'suit') return { ...base, body: '#2c3444', trim: '#c9ced6', woman: v.woman };
  return { ...base, woman: v.woman };
}

function deskOpen() {
  phase = 'desk';
  const w = E.makeWorld(seed);
  desk = { w, shift: E.makeShift(w), i: 0, log: [], decisions: [], busy: false, called: false, err: '' };
  deskVisitor();
}

function deskVisitor() {
  if (!desk) return;
  const v = desk.shift[desk.i];
  desk.log = [{ who: 'them', text: v.opener, tag: null }];
  desk.called = false; desk.answer = undefined; desk.err = '';
  renderDesk();
  sfx.uiTick?.();
}

function renderDesk() {
  if (!desk) return;
  document.getElementById('shade')!.className = 'shade dim';
  const v = desk.shift[desk.i];
  const sh = E.deskSheet(desk.w);
  const line = (l: DeskLine) => l.who === 'you' ? `<div class="dl you"><b>You:</b> ${esc(l.text)}</div>`
    : l.who === 'call' ? `<div class="dl call"><b>Phone:</b> ${esc(l.text)}${CODE_TAG}</div>`
    : l.who === 'note' ? `<div class="dl note">${esc(l.text)}</div>`
    : `<div class="dl them"><b>${esc(v.name.split(' ')[0])}:</b> ${esc(l.text)}${l.tag ? tagHtml(l.tag) : CODE_TAG}</div>`;
  document.getElementById('layer')!.innerHTML = `<div class="deskwrap">
    <div class="deskhead"><div class="kicker">THE FRONT DESK · 3:00 AM · VISITOR ${desk.i + 1} OF ${desk.shift.length}</div>
      <p>Six people want to go up tonight. Some are real, some are lying. Ask them anything, check the sheet, make a call, then decide.</p></div>
    <div class="deskgrid">
      <div class="vis"><canvas id="vface" width="120" height="120"></canvas><b>${esc(v.name)}</b></div>
      <div class="talkcol">
        <div class="dlog" id="dlog">${desk.log.map(line).join('')}${desk.busy ? '<div class="dl them"><span class="dots">...</span></div>' : ''}${desk.err ? `<div class="dl note">${esc(desk.err)}</div>` : ''}</div>
        <input id="dask" placeholder="Ask them something, then press Enter" maxlength="200" autocomplete="off" ${desk.busy ? 'disabled' : ''}>
        <div class="drow">
          <button id="dcall" ${desk.called || desk.busy ? 'disabled' : ''}>${esc(v.call.label)}</button>
          <button id="din" class="go" ${desk.busy ? 'disabled' : ''}>Let them in</button>
          <button id="dout" class="no" ${desk.busy ? 'disabled' : ''}>Turn them away</button>
        </div>
      </div>
      <div class="sheet"><div class="kicker">TONIGHT'S SHEET</div>
        <p><b>On nights</b><br>${sh.nights.map(esc).join('<br>') || 'Nobody'}</p>
        <p><b>Days, home now</b><br>${sh.days.map(esc).join('<br>')}</p>
        <p><b>On leave</b><br>${sh.away.map(esc).join('<br>') || 'Nobody'}</p>
        <p><b>Bookings</b><br>${sh.bookings.map(esc).join('<br>')}</p>
      </div>
    </div></div>`;
  const cv = document.getElementById('vface') as HTMLCanvasElement;
  const ctx = cv.getContext('2d')!; ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, 120, 120);
  drawCharacter(ctx, 60, 420, 400, visitorLook(v, desk.i), 'idle', 0, 1);
  const log = document.getElementById('dlog')!; log.scrollTop = log.scrollHeight;
  const ask = document.getElementById('dask') as HTMLInputElement;
  ask.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && ask.value.trim()) deskAsk(ask.value.trim()); };
  if (!desk.busy) setTimeout(() => ask.focus(), 0);
  document.getElementById('dcall')!.onclick = deskCallNow;
  document.getElementById('din')!.onclick = () => deskDecide(true);
  document.getElementById('dout')!.onclick = () => deskDecide(false);
}

async function deskAsk(q: string) {
  if (!desk || desk.busy) return;
  const v = desk.shift[desk.i];
  const history = [];
  for (let k = 0; k < desk.log.length - 1; k++) if (desk.log[k].who === 'you' && desk.log[k + 1].who === 'them') history.push({ q: desk.log[k].text, a: desk.log[k + 1].text });
  desk.log.push({ who: 'you', text: q }); desk.busy = true; desk.err = ''; renderDesk();
  try {
    const r = await fetch('/api/visitor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session, mode: 'ask', visitor: { name: v.name, legit: v.legit, brief: v.brief, opener: v.opener }, question: q, history }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'They did not hear you. Try again.');
    if (j.t) meter.add({ kind: 'guard', ...j.t, ...(j.written ? { model: 'written' } : {}) });
    desk.log.push({ who: 'them', text: j.text, tag: j.t ? { model: j.written ? 'written' : j.t.model, ms: j.t.ms } : null });
  } catch (e) { desk.err = (e as Error).message; }
  desk.busy = false; renderDesk();
}

function deskCallNow() {
  if (!desk || desk.called) return;
  const v = desk.shift[desk.i];
  const r = E.deskCall(desk.w, v);
  desk.called = true; desk.answer = r.answer;
  desk.log.push({ who: 'call', text: r.line });
  sfx.squelch?.(); renderDesk();
}

function deskDecide(letIn: boolean) {
  if (!desk || desk.busy) return;
  const v = desk.shift[desk.i];
  desk.decisions.push({ id: v.id, letIn, called: desk.called, answer: desk.answer });
  sfx.uiTick?.();
  if (desk.i + 1 < desk.shift.length) { desk.i++; deskVisitor(); } else deskDone();
}

function deskDone() {
  if (!desk) return;
  const sc = E.scoreShift(desk.shift, desk.decisions);
  fetch('/api/visitor', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session, mode: 'result', seed, heist: lastHeist, result: sc }) }).catch(() => {});
  const rows = desk.shift.map(v => {
    const d = desk!.decisions.find(x => x.id === v.id)!;
    const right = v.legit === d.letIn;
    const what = d.letIn ? 'You let them in' : 'You turned them away';
    return `<div class="rv ${right ? 'ok' : 'bad'}"><b>${esc(v.name)}</b> <span class="badge ${v.legit ? 'real' : 'fake'}">${v.legit ? 'REAL' : 'LYING'}</span> ${what}${d.called ? ', after a call' : ', without a call'}.<br>${esc(v.reveal)}</div>`;
  }).join('');
  const head = sc.breaches.length === 0 && sc.turnedAway.length === 0 ? 'A perfect shift.' : sc.breaches.length === 0 ? 'Nobody got past you.' : sc.breaches.length === 1 ? 'One got past you.' : `${sc.breaches.length} got past you.`;
  document.getElementById('layer')!.innerHTML = `<div class="deskwrap done">
    <div class="kicker">END OF SHIFT</div><h1>${head}</h1>
    <div class="stats"><div><b>${sc.stopped} of ${sc.intruders}</b>liars stopped</div><div><b>${sc.welcomed} of ${sc.real}</b>real visitors let in</div><div><b>${sc.calls}</b>calls made</div></div>
    <div class="reveals">${rows}</div>
    <p class="small">The hard pair: one real visitor and one liar both name a manager who works days, and both calls ring out. Letting both in lets a liar up. Turning both away turns away a real job. That is the trade every front desk makes, and why "no answer means no" is a rule, not a hunch.</p>
    <div class="row center"><button class="cta" id="dheist">Play the heist</button><button class="cta alt" id="dagain">Work the door again</button></div>
  </div>`;
  document.getElementById('dheist')!.onclick = () => { desk = null; front(); };
  document.getElementById('dagain')!.onclick = () => deskOpen();
}

front();

// Dev only: lets the headless playtest read state. Stripped from production builds.
if (import.meta.env.DEV) (window as any).__chief = { get desk() { return desk; }, get play() { return play; }, get g() { return play?.g; }, get scene() { return scene; }, get demo() { return demo; } };
