// Greybox: the whole loop in plain boxes, to test the feel before any art.
import * as E from './engine/index.ts';
import { playerTurn, fakeCall, chiefAsk, chiefAnswer, meter } from './game/session.ts';
import { BASELINE } from './game/cost.ts';
import { GameAudio } from './game/audio.ts';
import { Scene } from './ui/scene.ts';

const app = document.getElementById('app')!;
const audio = new GameAudio();
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const prettyModel = (m: string) => m.replace(/^accounts\/fireworks\/(routers|models)\//, '').replace(/-/g, ' ');
const usd = (n: number) => n < 0.01 ? `$${n.toFixed(5)}` : `$${n.toFixed(3)}`;

const params = new URLSearchParams(location.search);
const today = new Date().toISOString().slice(0, 10);
const seed = params.get('seed') || today;

let g: E.GameState;
let timer = 0;
let busy = false;
let target: string | null = null;           // guard the player is talking to
let lastSay: { who: string; text: string; meta: string } | null = null;
let notice = '';
let err = '';
let tab: 'radio' | 'map' = 'radio';
let sharpGuards = new Set<string>();
let seenLines = 0;
let heardFlash = new Set<string>();
let chiefText = '';
let chiefReact = '';
let chiefDeadline = 0;
let chiefBusy = false;
let fakeOpen = false;
let talks = 0;
let challenge: { guard: string; until: number } | null = null;
let seenInRoom = new Set<string>();
const CHALLENGE_SECONDS = 12;

// ---------- Title ----------

let demoTimer = 0;
function title() {
  clearInterval(timer); clearInterval(demoTimer);
  app.innerHTML = `
  <div class="titlescreen">
    <canvas id="scene"></canvas>
    <div class="titletext">
      <div class="kicker">3:00 AM · HALVERSON TOWER · ${esc(seed)}</div>
      <h1>Don't Wake<br><span>the Chief</span></h1>
      <p>Thirty guards share one radio. Tell one of them a story and he repeats it. It changes every time it travels.</p>
      <p>Get the vault code off the radio, open the vault on floor 3, walk out the lobby. Make the building too suspicious and the Chief wakes up with every lie pinned to his board.</p>
      <div class="pick">Pick your cover</div>
      <div class="covers">
        <button data-cover="cleaner"><b>The cleaner</b><br>Knows the cleaning agency and the badge rules.</button>
        <button data-cover="tech"><b>The elevator tech</b><br>Knows the service company and tonight's schedule.</button>
        <button data-cover="newhire"><b>The new hire</b><br>Knows the staff list and who is on leave.</button>
      </div>
    </div>
  </div>`;
  // The real building, alive behind the title.
  g = E.newGame(seed, 'cleaner');
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  scene = new Scene(canvas);
  scene.showPlayer = false;
  scene.sync(g);
  const mine = scene;
  let last = performance.now();
  const raf = (t: number) => { if (scene !== mine) return; mine.frame(Math.min(0.05, (t - last) / 1000)); last = t; requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
  demoTimer = window.setInterval(() => { if (scene !== mine) return; g = E.tick(g, 1); if (g.t > 200) g = E.newGame(seed, 'cleaner'); mine.sync(g); }, 1000);
  app.querySelectorAll<HTMLButtonElement>('[data-cover]').forEach(b => b.onclick = () => { clearInterval(demoTimer); start(b.dataset.cover as E.GameState['cover']); });
}

function start(cover: E.GameState['cover']) {
  audio.unlock?.();
  g = E.newGame(seed, cover);
  meter.calls.length = 0;
  target = null; lastSay = null; notice = ''; err = ''; sharpGuards = new Set(); seenLines = 0; talks = 0; challenge = null; seenInRoom = new Set();
  chiefText = ''; chiefReact = ''; fakeOpen = false; overlayKey = '';
  scene = null; shell();
  render();
  clearInterval(timer);
  timer = window.setInterval(loop, 1000);
}

function loop() {
  if (busy || g.outcome || g.chief.awake) return;
  const wasAwake = g.chief.awake;
  g = E.tick(g, 1);
  challenges();
  afterState(wasAwake);
}

// A guard who has not cleared you walks into your room and asks who you are.
// Nothing hostile happens before your first line.
function challenges() {
  const here = E.guardsInRoom(g, g.playerRoom).filter(x => !g.cleared.includes(x.id));
  if (challenge && g.t >= challenge.until) {
    const id = challenge.guard;
    challenge = null;
    if (E.guardsInRoom(g, g.playerRoom).some(x => x.id === id)) {
      g = { ...g, sus: E.applyEvent(E.applyEvent(g.sus, { kind: 'claim', guard: id, verdict: 'unknown' }, g.world), { kind: 'claim', guard: id, verdict: 'unknown' }, g.world) };
      const floor = E.getGuard(g.world, id)!.floor;
      g = { ...g, radio: [...g.radio, { id: `snub-${g.t}-${id}`, t: g.t, from: id, text: `${E.unitLabel(id)}: New face on ${floor} won't answer me. Eyes open.`, kind: 'chatter', claimIds: [], version: 0, heardBy: E.directListeners(g.world, id) }] };
      g = E.checkChief(g);
      notice = `${E.guardDisplayName(E.getGuard(g.world, id)!)} got no answer from you. He told the radio.`;
    }
  }
  if (talks === 0) { here.forEach(x => seenInRoom.add(x.id)); return; }
  const arrival = here.find(x => !seenInRoom.has(x.id));
  here.forEach(x => seenInRoom.add(x.id));
  if (arrival && !challenge) {
    challenge = { guard: arrival.id, until: g.t + CHALLENGE_SECONDS };
    target = arrival.id;
    lastSay = { who: E.guardDisplayName(arrival), text: 'Hey. You. Who are you and what are you doing here?', meta: `Answer within ${CHALLENGE_SECONDS} seconds or he reports you.` };
    audio.stinger?.();
    scene?.say(arrival.id, 'Hey. You. Who are you?', 'challenge');
  }
}

function afterState(wasAwake: boolean) {
  if (g.radio.length > seenLines) {
    const fresh = g.radio.slice(seenLines);
    seenLines = g.radio.length;
    heardFlash = new Set(fresh.flatMap(l => l.heardBy));
    if (fresh.some(l => l.kind !== 'chatter')) audio.squelch?.();
  }
  if (!wasAwake && g.chief.awake) wakeUp();
  if (g.outcome) end();
  else render();
}

// ---------- Moves ----------

function canWalk(from: E.Room, to: E.Room) {
  if (from.id === to.id) return false;
  if (from.floor === to.floor) return Math.abs(from.x - to.x) === 1;
  return from.x === 4 && to.x === 4 && Math.abs(from.floor - to.floor) === 1;
}

// Click anywhere: you walk there room by room. Each step is a real move the guards can notice.
let walkQueue: string[] = [];
let walkTimer = 0;
let walkFor: string | null = null;   // a guard you clicked: talk to him when you reach him

function pathTo(fromId: string, toId: string): string[] {
  const prev: Record<string, string | null> = { [fromId]: null };
  const q = [fromId];
  while (q.length) {
    const c = q.shift()!;
    if (c === toId) break;
    const cr = E.roomById(g.world, c)!;
    for (const n of g.world.rooms) if (canWalk(cr, n) && !(n.id in prev)) { prev[n.id] = c; q.push(n.id); }
  }
  const out: string[] = [];
  for (let c: string | null = toId; c && c !== fromId; c = prev[c] ?? null) out.unshift(c);
  return out;
}

function walk(roomId: string, forGuard: string | null = null) {
  if (busy || g.outcome || g.chief.awake) return;
  walkFor = forGuard;
  walkQueue = pathTo(g.playerRoom, roomId);
  if (!walkQueue.length) { if (forGuard) pickGuard(forGuard); return; }
  clearInterval(walkTimer);
  stepWalk();
  walkTimer = window.setInterval(stepWalk, 650);
}

function stepWalk() {
  const next = walkQueue.shift();
  if (!next || busy || g.outcome || g.chief.awake) { clearInterval(walkTimer); walkQueue = []; return; }
  const from = g.playerRoom;
  const was = g.chief.awake;
  const r = E.moveTo(g, next);
  g = r.state;
  audio.footstep?.();
  if (r.state.playerRoom !== from) { seenInRoom = new Set(E.guardsInRoom(g, g.playerRoom).map(x => x.id)); if (challenge) challenge = null; }
  notice = r.reason;
  if (r.blocked) { walkQueue = []; clearInterval(walkTimer); }
  if (target && !E.guardsInRoom(g, g.playerRoom).some(x => x.id === target)) target = null;
  if (walkFor && E.guardsInRoom(g, g.playerRoom).some(x => x.id === walkFor)) { walkQueue = []; clearInterval(walkTimer); target = walkFor; walkFor = null; setTimeout(() => (document.getElementById('say') as HTMLInputElement | null)?.focus(), 0); }
  if (!walkQueue.length) clearInterval(walkTimer);
  afterState(was);
}

function pickGuard(id: string) {
  if (!E.guardsInRoom(g, g.playerRoom).some(x => x.id === id)) {
    notice = 'Walk into their room first.';
    render(); return;
  }
  target = id;
  render();
  (document.getElementById('say') as HTMLInputElement | null)?.focus();
}

async function say(text: string) {
  if (!target || busy || !text.trim() || g.outcome) return;
  busy = true; err = ''; render();
  const was = g.chief.awake;
  try {
    const guard = E.getGuard(g.world, target)!;
    scene?.say('you', text.trim());
    const t0 = Date.now();
    const { g: next, r } = await playerTurn(g, target, text.trim());
    scene?.say(guard.id, r.reply, r.tier === 'sharp' ? 'sharpreply' : 'reply');
    g = spend(next, t0);
    talks++;
    if (challenge?.guard === guard.id) challenge = null;
    if (r.tier === 'sharp') sharpGuards.add(target); else sharpGuards.delete(target);
    const verdictLine = r.verdicts.length ? r.verdicts.map(v => `${v.claim.value}: ${v.verdict === 'true' ? 'checks out' : v.verdict === 'false' ? 'false' : 'cannot be checked'}`).join(' · ') : 'no claims';
    lastSay = {
      who: E.guardDisplayName(guard),
      text: r.reply,
      meta: `${prettyModel(r.model)} · ${(r.ms / 1000).toFixed(1)} s · ${r.tier === 'sharp' ? 'SHARP: ' + r.why.join(', ') : 'easy turn'} · code says: ${verdictLine}${r.injection ? ' · tried to hack the guard' : ''}`,
    };
  } catch (e) {
    err = (e as Error).message;
  }
  busy = false;
  afterState(was);
}

async function sendFakeCall(asUnit: string, text: string) {
  if (busy || !text.trim()) return;
  busy = true; err = ''; render();
  const was = g.chief.awake;
  try {
    const t0 = Date.now();
    const r = await fakeCall(g, asUnit, text.trim());
    g = spend(r.state, t0);
    notice = r.reason;
  } catch (e) { err = (e as Error).message; }
  busy = false; fakeOpen = false;
  afterState(was);
}

// Talking costs the real seconds the radio took: model speed is game time.
function spend(next: E.GameState, t0: number): E.GameState {
  const secs = Math.round((Date.now() - t0) / 1000);
  return secs > 0 && !next.chief.awake ? E.tick(next, secs) : next;
}

// ---------- Chief ----------

async function wakeUp() {
  audio.alarm?.();
  chiefReact = '';
  await nextQuestion();
}

async function nextQuestion() {
  chiefText = ''; chiefBusy = true; render();
  try { chiefText = await chiefAsk(g); scene?.say('chief', chiefText, 'chief'); } catch (e) { chiefText = E.currentQuestion(g)?.contradiction ? `Explain this: ${E.currentQuestion(g)!.contradiction}` : 'Explain yourself.'; }
  chiefBusy = false;
  chiefDeadline = Date.now() + 30000;
  render();
}

async function answer(text: string) {
  if (chiefBusy) return;
  chiefBusy = true; render();
  try {
    const r = await chiefAnswer(g, text);
    g = r.state;
    chiefReact = `${r.pass ? 'PASS' : 'MISS'} · ${r.text}`;
  } catch (e) {
    err = (e as Error).message;
  }
  chiefBusy = false;
  if (g.outcome) return end();
  if (g.chief.awake) return nextQuestion();
  notice = `The Chief went back to sleep. ${chiefReact}`;
  render();
}

setInterval(() => {
  if (g?.chief.awake && !chiefBusy && chiefDeadline && Date.now() > chiefDeadline) { chiefDeadline = 0; answer(''); }
  else if (g?.chief.awake) {
    const el = document.getElementById('chief-clock');
    if (el) el.textContent = `${Math.max(0, Math.ceil((chiefDeadline - Date.now()) / 1000))} s`;
  }
}, 250);

// ---------- Render ----------
// The shell is built once per run; each part updates on its own so typing is never wiped.

let scene: Scene | null = null;
let overlayKey = '';

function shell() {
  app.innerHTML = `
  <div class="game">
    <div class="hud" id="hud"></div>
    <canvas id="scene"></canvas>
    <aside class="walkie"><div class="walkie-top"><span class="led"></span>CH 3 · NIGHT</div><div class="tabs"><button data-tab="radio">Radio</button><button data-tab="map">Lie map</button></div><div class="screen" id="radio"></div><div class="notes" id="notes"></div></aside>
    <div class="dialog">
      <div class="portrait" id="portrait"></div>
      <div class="dbody">
        <div class="who" id="who"></div>
        <div class="say" id="sayline"></div>
        <div class="meta" id="meta"></div>
        <div class="row"><input id="say" autocomplete="off" placeholder="Click a guard in your room to talk"><button id="go">Say</button><button id="fake">Fake call</button></div>
        <div class="meta" id="notice"></div>
      </div>
    </div>
    <div id="overlay"></div>
  </div>`;
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  scene = new Scene(canvas);
  canvas.addEventListener('mousemove', e => { const r = canvas.getBoundingClientRect(); if (scene) { scene.hover = scene.hit(e.clientX - r.left, e.clientY - r.top); canvas.style.cursor = scene.hover ? 'pointer' : 'default'; } });
  canvas.addEventListener('click', e => {
    const r = canvas.getBoundingClientRect(); const h = scene?.hit(e.clientX - r.left, e.clientY - r.top);
    if (!h) return;
    if (h.kind === 'guard') { if (E.guardsInRoom(g, g.playerRoom).some(x => x.id === h.id)) pickGuard(h.id); else walk(E.guardRoomAt(E.getGuard(g.world, h.id)!, g.t), h.id); }
    else walk(h.id);
  });
  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(el => el.onclick = () => { tab = el.dataset.tab as typeof tab; render(); });
  const inp = document.getElementById('say') as HTMLInputElement;
  const go = () => { const v = inp.value; if (target && v.trim() && !busy) { inp.value = ''; say(v); } };
  document.getElementById('go')!.onclick = go;
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  document.getElementById('fake')!.onclick = () => { fakeOpen = true; render(); };
  let last = performance.now();
  const mine = scene;
  const raf = (t: number) => { if (scene !== mine) return; mine.frame(Math.min(0.05, (t - last) / 1000)); last = t; requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
}

function goal(): string {
  if (g.looted) return 'You have it. Get back to the Lobby on floor 1.';
  if (g.knowsCode) return 'The code is on air. Get into the Vault on floor 3. The door guard must clear you first.';
  if (talks === 0 && !target) return 'Click a guard to walk over. Click them again to talk.';
  if (talks === 0) return 'Say who you are. Your cover notes are true. Anything else is a gamble.';
  return 'Your story is travelling on the radio. Get it to the vault door. The code airs at ' + mmss(g.world.vault.airAtSecond) + '.';
}

function radioPanel() {
  if (tab === 'radio') {
    return g.radio.slice(-60).reverse().map(l => {
      const cls = l.kind === 'fake' ? 'fake' : l.kind === 'chief' ? 'chief' : l.kind === 'code' ? 'code' : l.kind === 'relay' ? 'relay' : '';
      const bad = g.flagged.includes(l.id) ? ' bad' : '';
      const mut = l.change ? ` <span class="mut" title="${esc(l.change)}">changed</span>` : '';
      return `<div class="line ${cls}${bad}"><span class="ts">${mmss(l.t)}</span> ${esc(l.text)}${mut}</div>`;
    }).join('') || '<div class="line">Static. Nobody is talking yet.</div>';
  }
  const roots = g.claims.filter(c => c.speaker === 'player' && !c.parentId);
  const chains = roots.map(c => E.lieChain(g.radio, c.id)).filter(ch => ch.length);
  if (!chains.length) return '<div class="line">Nothing you said has gone on air yet. Tell a guard something he cannot check.</div>';
  return chains.map(ch => `<div class="chain"><b>“${esc(ch[0].raw)}”</b>${ch.map(h => `<div class="hop ${g.flagged.includes(h.lineId) ? 'bad' : ''}"><span class="ts">${mmss(h.t)}</span> ${esc(h.unit)}: ${esc(h.text.replace(/^Unit \d+: /, ''))}${h.change ? ` <i>${esc(h.change)}</i>` : ''}</div>`).join('')}</div>`).join('');
}

function chiefOverlay() {
  const item = E.currentQuestion(g);
  const cards = g.chief.board.map((b, i) => `<div class="card ${item === b ? 'now' : ''}"><b>${i + 1}</b> ${esc(b.contradiction)}${b.lineIds.map(id => g.radio.find(l => l.id === id)).filter(Boolean).map(l => `<div class="ev">${mmss(l!.t)} ${esc(l!.text)}</div>`).join('')}</div>`).join('');
  return `<div class="overlay"><div class="panel chiefpanel">
    <div class="chiefhead"><span class="bigz">!</span><div><h2>The Chief is awake.</h2><div class="meta">Two wrong answers and the building locks down. Get through his questions and he goes back to sleep.</div></div><div class="misses">${'●'.repeat(g.chief.misses)}${'○'.repeat(E.CHIEF_MISSES_TO_LOCKDOWN - g.chief.misses)}</div></div>
    <div class="board">${cards}</div>
    ${chiefReact ? `<div class="react">${esc(chiefReact)}</div>` : ''}
    <div class="say"><b>Chief:</b> ${chiefBusy ? '<span class="dots">...</span>' : esc(chiefText || item?.contradiction)}</div>
    <div class="row"><input id="ans" autocomplete="off" placeholder="Your answer. Code checks it against the radio log." ${chiefBusy ? 'disabled' : ''}><button id="ansgo" ${chiefBusy ? 'disabled' : ''}>Answer</button><span id="chief-clock" class="clock"></span></div>
  </div></div>`;
}

function fakePanel() {
  const floor = E.roomById(g.world, g.playerRoom)!.floor;
  const units = g.world.guards.filter(x => x.floor === floor);
  return `<div class="overlay"><div class="panel calm">
    <h2>Fake radio call</h2>
    <div class="meta">Grab a spare radio and speak as another guard. One per floor. His whole channel hears it, and the Chief can find it later.</div>
    <div class="row"><select id="fakeas">${units.map(x => `<option value="${x.id}">${esc(E.guardDisplayName(x))}</option>`).join('')}</select></div>
    <div class="row"><input id="faketext" autocomplete="off" placeholder="What you say as them, for example: Dave sent the new cleaner up"><button id="fakego">Send</button><button id="fakeno">Cancel</button></div>
  </div></div>`;
}

function portrait(gu: E.Guard | null) {
  if (!gu) return '';
  const tone = ['#e8b48a', '#c68642', '#8d5524', '#f1c27d', '#a0663c'][gu.unit % 5];
  return `<svg viewBox="0 0 64 64"><rect width="64" height="64" fill="#0b1020"/><rect x="14" y="40" width="36" height="30" rx="8" fill="${gu.deep ? '#3b4a7a' : '#2e3a5c'}"/><circle cx="32" cy="28" r="14" fill="${tone}"/><rect x="16" y="12" width="32" height="8" fill="${gu.deep ? '#c9a227' : '#1c243a'}"/><rect x="34" y="18" width="16" height="4" fill="${gu.deep ? '#c9a227' : '#1c243a'}"/><rect x="36" y="27" width="3" height="3" fill="#000"/></svg>`;
}

function render() {
  if (!g || !scene) return;
  scene.target = target; scene.sharp = sharpGuards; scene.sync(g);
  const left = E.RUN_SECONDS - g.t;
  const b = g.sus.building;
  const floor = E.roomById(g.world, g.playerRoom)!.floor;
  const tgt = target ? E.getGuard(g.world, target)! : null;
  const saved = meter.baseline > 0 ? Math.round((1 - meter.actual / meter.baseline) * 100) : 0;
  const z = Math.max(0, 1 - b / 70);
  document.getElementById('hud')!.innerHTML = `
    <span class="timer ${left <= 30 ? 'low' : ''}">${mmss(left)}</span>
    <div class="sleep"><div class="sleeplabel">${g.chief.awake ? 'CHIEF AWAKE' : z > 0.6 ? 'The Chief is fast asleep' : z > 0.3 ? 'The Chief is stirring' : 'The Chief is about to wake'}</div><div class="sleepbar"><i style="width:${Math.round(z * 100)}%"></i></div></div>
    <div class="goal">${challenge ? `<b class="warn">${esc(E.unitLabel(challenge.guard))} wants an answer: ${Math.max(0, challenge.until - g.t)} s</b>` : esc(goal())}</div>
    <div class="cost" title="Same tokens priced at ${BASELINE.name}">This heist <b>${usd(meter.actual)}</b> on Fireworks<br>${usd(meter.baseline)} on ${BASELINE.name}${meter.calls.length ? ` · ${saved}% less` : ''}</div>`;
  document.getElementById('radio')!.innerHTML = radioPanel();
  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(el => el.classList.toggle('on', el.dataset.tab === tab));
  document.getElementById('notes')!.innerHTML = `<b>Your cover notes</b> <span class="meta">true tonight</span>${E.coverSheet(g.world, g.cover).map(q => `<div>${esc(q)}</div>`).join('')}<div class="fakes">Fake calls left on floor ${floor}: ${g.fakesLeft[floor]}</div>`;
  document.getElementById('portrait')!.innerHTML = portrait(tgt);
  document.getElementById('who')!.innerHTML = tgt ? `${esc(E.guardDisplayName(tgt))} <span class="trait">${esc(tgt.trait)}</span>` : 'Nobody';
  document.getElementById('sayline')!.innerHTML = busy ? '<span class="dots">on the radio...</span>' : lastSay ? esc(lastSay.text) : (tgt ? '' : 'Click a guard to walk over, click again to talk.');
  document.getElementById('meta')!.textContent = lastSay && !busy ? lastSay.meta : '';
  document.getElementById('notice')!.innerHTML = `${notice ? esc(notice) : ''}${err ? `<span class="err">${esc(err)}</span>` : ''}`;
  const inp = document.getElementById('say') as HTMLInputElement;
  inp.disabled = !tgt || busy; inp.placeholder = tgt ? `Say something to ${tgt.name}` : 'Click a guard in your room to talk';
  (document.getElementById('go') as HTMLButtonElement).disabled = !tgt || busy;
  (document.getElementById('fake') as HTMLButtonElement).disabled = g.fakesLeft[floor] <= 0 || busy;

  const key = g.chief.awake ? `chief:${g.chief.toAsk.join()}:${chiefBusy}:${chiefText}:${chiefReact}` : fakeOpen ? 'fake' : '';
  if (key !== overlayKey) {
    overlayKey = key;
    const ov = document.getElementById('overlay')!;
    ov.innerHTML = g.chief.awake ? chiefOverlay() : fakeOpen ? fakePanel() : '';
    const ans = document.getElementById('ans') as HTMLInputElement | null;
    const doAns = () => { if (ans) answer(ans.value); };
    document.getElementById('ansgo')?.addEventListener('click', doAns);
    ans?.addEventListener('keydown', e => { if (e.key === 'Enter') doAns(); });
    ans?.focus();
    document.getElementById('fakeno')?.addEventListener('click', () => { fakeOpen = false; render(); });
    document.getElementById('fakego')?.addEventListener('click', () => sendFakeCall((document.getElementById('fakeas') as HTMLSelectElement).value, (document.getElementById('faketext') as HTMLInputElement).value));
    (document.getElementById('faketext') as HTMLInputElement | null)?.focus();
  }
}

function end() {
  clearInterval(timer);
  if (scene) { scene.sync(g); scene.frame(0); }
  const o = g.outcome;
  const head = o === 'win' ? 'You walked out with the vault.' : o === 'caught' ? 'Lockdown. The Chief caught you.' : 'Time is up. The day shift is arriving.';
  const models = Object.entries(meter.byModel()).map(([m, n]) => `${prettyModel(m)}: ${n} calls`).join('<br>');
  const saved = meter.baseline > 0 ? Math.round((1 - meter.actual / meter.baseline) * 100) : 0;
  const host = document.getElementById('overlay') ?? app;
  overlayKey = 'end';
  host.innerHTML = `<div class="overlay"><div class="panel endcard ${o === 'win' ? 'calm' : ''}">
    <h1>${head}</h1>
    <div>Time ${mmss(g.t)} · you talked ${talks} times · lies on the board ${g.chief.board.length} · guards who cleared you ${g.cleared.length}</div>
    <div class="meta">This heist cost ${usd(meter.actual)} on Fireworks. The same tokens on ${BASELINE.name} would cost ${usd(meter.baseline)}${meter.calls.length ? ` (${saved}% less)` : ''}. Median guard reply ${(meter.medianMs / 1000).toFixed(1)} s.</div>
    <div class="meta">${models || 'No model calls.'}</div>
    <div class="row"><button id="again">Play again</button></div>
  </div></div>`;
  document.getElementById('again')!.onclick = title;
}

title();

// Dev only: lets the headless playtest read state. Stripped from production builds.
if (import.meta.env.DEV) (window as any).__chief = { get g() { return g; }, get scene() { return scene; } };
