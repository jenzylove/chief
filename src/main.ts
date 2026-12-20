// Greybox: the whole loop in plain boxes, to test the feel before any art.
import * as E from './engine/index.ts';
import { playerTurn, fakeCall, chiefAsk, chiefAnswer, meter } from './game/session.ts';
import { BASELINE } from './game/cost.ts';
import { GameAudio } from './game/audio.ts';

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

function title() {
  clearInterval(timer);
  app.innerHTML = `
  <div class="overlay"><div class="panel calm title">
    <h1>Don't Wake the Chief</h1>
    <div>You are inside an office tower at 3 am. Thirty guards share one radio. Everything you tell one guard, they repeat, and it changes as it travels.</div>
    <div>Get the vault code off the radio, open the vault on floor 3, and walk out the lobby. If the building gets too suspicious, the Chief wakes up and checks every story against the radio log.</div>
    <div class="meta">Tonight's building: ${esc(seed)}</div>
    <div class="covers">
      <button data-cover="cleaner"><b>The cleaner</b><br>Knows the cleaning agency and the badge rules.</button>
      <button data-cover="tech"><b>The elevator tech</b><br>Knows the service company and tonight's schedule.</button>
      <button data-cover="newhire"><b>The new hire</b><br>Knows the staff list and who is on leave.</button>
    </div>
  </div></div>`;
  app.querySelectorAll<HTMLButtonElement>('[data-cover]').forEach(b => b.onclick = () => start(b.dataset.cover as E.GameState['cover']));
}

function start(cover: E.GameState['cover']) {
  audio.unlock?.();
  g = E.newGame(seed, cover);
  meter.calls.length = 0;
  target = null; lastSay = null; notice = ''; err = ''; sharpGuards = new Set(); seenLines = 0; talks = 0; challenge = null; seenInRoom = new Set();
  chiefText = ''; chiefReact = ''; fakeOpen = false;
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

function walk(roomId: string) {
  if (busy || g.outcome || g.chief.awake) return;
  const from = E.roomById(g.world, g.playerRoom)!;
  const to = E.roomById(g.world, roomId)!;
  if (!canWalk(from, to)) { notice = 'Too far. Walk one room at a time. The elevator and stairs are on the right.'; render(); return; }
  const was = g.chief.awake;
  const r = E.moveTo(g, roomId);
  g = r.state;
  audio.footstep?.();
  if (r.state.playerRoom !== from.id) { seenInRoom = new Set(E.guardsInRoom(g, g.playerRoom).map(x => x.id)); if (challenge) challenge = null; }
  notice = r.reason;
  if (target && !E.guardsInRoom(g, g.playerRoom).some(x => x.id === target)) target = null;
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
    const t0 = Date.now();
    const { g: next, r } = await playerTurn(g, target, text.trim());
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
  try { chiefText = await chiefAsk(g); } catch (e) { chiefText = E.currentQuestion(g)?.contradiction ? `Explain this: ${E.currentQuestion(g)!.contradiction}` : 'Explain yourself.'; }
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

function goal(): string {
  if (g.looted) return 'You have it. Get back to the Lobby on floor 1.';
  if (g.knowsCode) return 'The code is on air. Get into the Vault on floor 3. The door guard must clear you first.';
  if (talks === 0 && !target) return 'Click a guard in your room, or walk to one. Tell them who you are.';
  if (talks === 0) return 'Say something. Your cover notes are true. Anything else is a gamble.';
  return 'Your words are travelling on the radio. Plant a story that reaches the vault door. The code airs at ' + mmss(g.world.vault.airAtSecond) + '.';
}

function guardChip(x: E.Guard) {
  const s = Math.round(g.sus.perGuard[x.id] ?? 0);
  const cls = ['g', x.deep ? 'deep' : '', g.cleared.includes(x.id) ? 'cleared' : '', s >= 60 ? 'hot' : '', sharpGuards.has(x.id) ? 'sharp' : '', heardFlash.has(x.id) ? 'heard' : '', target === x.id ? 'sel' : ''].join(' ');
  return `<span class="${cls}" data-guard="${x.id}" title="${esc(E.guardDisplayName(x))}: ${esc(x.trait)}${x.item ? '. Carries ' + esc(x.item) : ''}. Suspicion ${s}">${x.unit} ${esc(x.name.split(' ')[0])}<i class="s" style="width:${Math.min(100, s)}%"></i></span>`;
}

function room(r: E.Room) {
  const here = E.guardsInRoom(g, r.id);
  const from = E.roomById(g.world, g.playerRoom)!;
  const near = canWalk(from, r);
  return `<div class="room ${r.restricted ? 'restricted' : ''} ${r.id === g.playerRoom ? 'here' : ''} ${near ? 'near' : ''}" data-room="${r.id}">
    <div class="name">${esc(r.name)}${r.restricted ? ' · staff only' : ''}${r.id === E.VAULT_ROOM ? ' · VAULT' : ''}</div>
    <div class="guards">${r.id === g.playerRoom ? '<span class="you">YOU</span>' : ''}${here.map(guardChip).join('')}</div>
  </div>`;
}

function radioPanel() {
  if (tab === 'radio') {
    return g.radio.slice(-60).reverse().map(l => {
      const cls = l.kind === 'fake' ? 'fake' : l.kind === 'chief' ? 'chief' : l.kind === 'code' ? 'code' : '';
      const bad = g.flagged.includes(l.id) ? ' bad' : '';
      const mut = l.change ? ` <span class="mut" title="${esc(l.change)}">changed</span>` : '';
      return `<div class="line ${cls}${bad}">[${mmss(l.t)}] ${esc(l.text)}${mut}</div>`;
    }).join('') || '<div class="line">Static. Nobody is talking yet.</div>';
  }
  const roots = g.claims.filter(c => c.speaker === 'player' && !c.parentId);
  const chains = roots.map(c => E.lieChain(g.radio, c.id)).filter(ch => ch.length);
  if (!chains.length) return '<div>Nothing you said has gone on air yet. Say something a guard cannot check.</div>';
  return chains.map(ch => `<div><b>${esc(ch[0].raw)}</b>${ch.map(h => `<div class="hop ${g.flagged.includes(h.lineId) ? 'bad' : ''}">${mmss(h.t)} ${esc(h.unit)}: ${esc(h.text.replace(/^Unit \d+: /, ''))}${h.change ? ` <i>(${esc(h.change)})</i>` : ''}</div>`).join('')}</div>`).join('<hr>');
}

function chiefOverlay() {
  if (!g.chief.awake) return '';
  const item = E.currentQuestion(g);
  const cards = g.chief.board.map((b, i) => `<div class="card" style="${E.currentQuestion(g) === b ? 'border-left-color:#fff' : ''}">${i + 1}. ${esc(b.contradiction)}${b.lineIds.map(id => g.radio.find(l => l.id === id)).filter(Boolean).map(l => `<div class="meta">${mmss(l!.t)} ${esc(l!.text)}</div>`).join('')}</div>`).join('');
  return `<div class="overlay"><div class="panel">
    <h2 style="margin:0">The Chief is awake.</h2>
    <div class="meta">Misses: ${g.chief.misses} of ${E.CHIEF_MISSES_TO_LOCKDOWN}. Two misses and the building locks down. Survive his questions and he goes back to sleep.</div>
    <div class="board">${cards}</div>
    ${chiefReact ? `<div class="meta">${esc(chiefReact)}</div>` : ''}
    <div class="say"><b>Chief:</b> ${chiefBusy ? '...' : esc(chiefText || item?.contradiction)}</div>
    <div class="row"><input id="ans" placeholder="Your answer. Code checks it against the radio log." ${chiefBusy ? 'disabled' : ''}><button id="ansgo" ${chiefBusy ? 'disabled' : ''}>Answer</button><span id="chief-clock" class="meta"></span></div>
  </div></div>`;
}

function fakePanel() {
  if (!fakeOpen) return '';
  const floor = E.roomById(g.world, g.playerRoom)!.floor;
  const units = g.world.guards.filter(x => x.floor === floor);
  return `<div class="overlay"><div class="panel calm">
    <h2 style="margin:0">Fake radio call</h2>
    <div class="meta">You grab a spare radio and speak as another guard. One per floor. Everyone on that guard's channel hears it, and the Chief can find it later.</div>
    <div class="row"><select id="fakeas">${units.map(x => `<option value="${x.id}">${esc(E.guardDisplayName(x))}</option>`).join('')}</select></div>
    <div class="row"><input id="faketext" placeholder="What you say as them, for example: Dave sent the new cleaner up"><button id="fakego">Send</button><button id="fakeno">Cancel</button></div>
  </div></div>`;
}

function render() {
  if (!g) return;
  const left = E.RUN_SECONDS - g.t;
  const b = g.sus.building;
  const z = b >= 55 ? 'awake' : b >= 35 ? 'fast' : '';
  const floor = E.roomById(g.world, g.playerRoom)!.floor;
  const tgt = target ? E.getGuard(g.world, target)! : null;
  const saved = meter.baseline > 0 ? Math.round((1 - meter.actual / meter.baseline) * 100) : 0;
  const quick = E.coverSheet(g.world, g.cover);
  app.innerHTML = `
  <div class="hud">
    <span class="timer">${mmss(left)}</span>
    <span>Building <span class="bar"><i style="width:${Math.min(100, b / 70 * 100)}%"></i></span></span>
    <span class="zzz ${z}">${g.chief.awake ? 'CHIEF AWAKE' : 'Z'.repeat(Math.max(1, 5 - Math.floor(b / 15)))}</span>
    <span class="meta">${challenge ? `<b style="color:#ffb347">${esc(E.unitLabel(challenge.guard))} wants an answer: ${challenge.until - g.t} s</b>` : esc(goal())}</span>
    <span class="meta" style="margin-left:auto" title="Same tokens priced at ${BASELINE.name}">This heist: ${usd(meter.actual)} on Fireworks vs ${usd(meter.baseline)} on ${BASELINE.name}${meter.calls.length ? ` · ${saved}% less · median reply ${(meter.medianMs / 1000).toFixed(1)} s` : ''}</span>
  </div>
  <div class="building">${[3, 2, 1].map(f => `<div class="floor"><div class="label">${f}</div>${g.world.rooms.filter(r => r.floor === f).map(room).join('')}</div>`).join('')}</div>
  <div class="side">
    <div class="radio" id="radio"><div class="row" style="margin-bottom:6px"><button data-tab="radio" ${tab === 'radio' ? 'disabled' : ''}>Radio</button><button data-tab="map" ${tab === 'map' ? 'disabled' : ''}>Lie map</button></div>${radioPanel()}</div>
    <div class="liemap"><b>Your cover notes (true tonight)</b>${quick.map(q => `<div>${esc(q)}</div>`).join('')}<div style="margin-top:6px"><b>Fake calls left on floor ${floor}:</b> ${g.fakesLeft[floor]}</div></div>
  </div>
  <div class="talk">
    <div class="who">${tgt ? `Talking to ${esc(E.guardDisplayName(tgt))}` : 'Nobody selected'}${tgt ? ` <span class="meta">${esc(tgt.trait)}</span>` : ''}</div>
    <div class="say">${busy ? '<span class="meta">on the radio...</span>' : lastSay ? `<b>${esc(lastSay.who)}:</b> ${esc(lastSay.text)}` : ''}</div>
    ${lastSay && !busy ? `<div class="meta">${esc(lastSay.meta)}</div>` : ''}
    <div class="row"><input id="say" placeholder="${tgt ? 'Say something to them' : 'Pick a guard in your room first'}" ${tgt && !busy ? '' : 'disabled'}><button id="go" ${tgt && !busy ? '' : 'disabled'}>Say</button><button id="fake" ${g.fakesLeft[floor] > 0 && !busy ? '' : 'disabled'}>Fake call</button></div>
    ${notice ? `<div class="meta">${esc(notice)}</div>` : ''}${err ? `<div class="err">${esc(err)}</div>` : ''}
  </div>
  ${chiefOverlay()}${fakePanel()}`;
  wire();
}

function wire() {
  app.querySelectorAll<HTMLElement>('[data-room]').forEach(el => el.onclick = e => { if (!(e.target as HTMLElement).closest('[data-guard]')) walk(el.dataset.room!); });
  app.querySelectorAll<HTMLElement>('[data-guard]').forEach(el => el.onclick = () => pickGuard(el.dataset.guard!));
  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(el => el.onclick = () => { tab = el.dataset.tab as typeof tab; render(); });
  const inp = document.getElementById('say') as HTMLInputElement | null;
  const go = () => { if (inp) say(inp.value); };
  document.getElementById('go')?.addEventListener('click', go);
  inp?.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  document.getElementById('fake')?.addEventListener('click', () => { fakeOpen = true; render(); });
  document.getElementById('fakeno')?.addEventListener('click', () => { fakeOpen = false; render(); });
  document.getElementById('fakego')?.addEventListener('click', () => sendFakeCall((document.getElementById('fakeas') as HTMLSelectElement).value, (document.getElementById('faketext') as HTMLInputElement).value));
  const ans = document.getElementById('ans') as HTMLInputElement | null;
  const doAns = () => { if (ans) answer(ans.value); };
  document.getElementById('ansgo')?.addEventListener('click', doAns);
  ans?.addEventListener('keydown', e => { if (e.key === 'Enter') doAns(); });
  if (fakeOpen) (document.getElementById('faketext') as HTMLInputElement | null)?.focus();
  else if (g.chief.awake && !chiefBusy) ans?.focus();
}

function end() {
  clearInterval(timer);
  const o = g.outcome;
  const head = o === 'win' ? 'You walked out with the vault.' : o === 'caught' ? 'Lockdown. The Chief caught you.' : 'Time is up. The day shift is arriving.';
  const models = Object.entries(meter.byModel()).map(([m, n]) => `${prettyModel(m)}: ${n} calls`).join('<br>');
  const saved = meter.baseline > 0 ? Math.round((1 - meter.actual / meter.baseline) * 100) : 0;
  app.innerHTML = `<div class="overlay"><div class="panel ${o === 'win' ? 'calm' : ''}">
    <h1 style="margin:0">${head}</h1>
    <div>Time ${mmss(g.t)} · you talked ${talks} times · lies on the board ${g.chief.board.length} · guards who cleared you ${g.cleared.length}</div>
    <div class="meta">This heist cost ${usd(meter.actual)} on Fireworks. The same tokens on ${BASELINE.name} would cost ${usd(meter.baseline)}${meter.calls.length ? ` (${saved}% less)` : ''}. Median guard reply ${(meter.medianMs / 1000).toFixed(1)} s.</div>
    <div class="meta">${models || 'No model calls.'}</div>
    <div class="row"><button id="again">Play again</button></div>
  </div></div>`;
  document.getElementById('again')!.onclick = title;
}

title();

// Dev only: lets the headless playtest read state. Stripped from production builds.
if (import.meta.env.DEV) (window as any).__chief = { get g() { return g; } };
