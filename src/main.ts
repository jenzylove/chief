// Don't Wake the Chief: screens, input and the frame loop. Rules live in the engine, moment to moment play in game/play.ts.
import '@fontsource/anton/400.css';
import '@fontsource/barlow-semi-condensed/400.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/800.css';
import '@fontsource/share-tech-mono/400.css';
import * as E from './engine/index.ts';
import { playerTurn, fakeCall, chiefAsk, chiefAnswer, meter } from './game/session.ts';
import { BASELINE } from './game/cost.ts';
import { GameAudio } from './game/audio.ts';
import { HeistMusic } from './game/music.ts';
import { Play, COVERS, playerLook, guardLook, CHIEF_LOOK } from './game/play.ts';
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
const seed = params.get('seed') || new Date().toISOString().slice(0, 10);

let play: Play | null = null;
let scene: Scene | null = null;
let rafId = 0;
let lastSay: { who: string; text: string; meta: string } | null = null;
let err = '';
let tab: 'radio' | 'map' = 'radio';
let overlay: 'none' | 'keypad' | 'fake' | 'chief' | 'end' = 'none';
let keypad = '';
let chiefText = '', chiefReact = '', chiefBusy = false, chiefDeadline = 0;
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

// ---------- 1. Briefing ----------

function briefing() {
  overlay = 'none';
  const demo = new Play(seed, 'cleaner');
  app.innerHTML = `
  <div class="screen-full">
    <canvas id="scene"></canvas>
    <div class="brief">
      <div class="kicker">3:00 AM · MERIDIAN TOWER · ${esc(seed)}</div>
      <h1>DON'T WAKE<br><span>THE CHIEF</span></h1>
      <div class="job">
        <div class="jobline"><b>The job.</b> The vault on floor 3. Tonight's code is read out on the guards' radio once, at ${mmss(demo.g.world.vault.airAtSecond)}.</div>
        <div class="jobline"><b>The problem.</b> Thirty guards. They stop strangers, and they repeat everything they hear on the radio. Every time a story is repeated, it changes.</div>
        <div class="jobline"><b>The play.</b> Tell one guard a story he cannot check. Let the radio carry it up to the vault door. Catch the code. Open the vault. Walk out.</div>
        <div class="jobline danger"><b>The Chief.</b> He is asleep in his office on floor 3. Make the building suspicious and he wakes up with every lie you told pinned to his board.</div>
      </div>
      <button class="cta" id="next">Choose your cover</button>
      <div class="keys">A D walk · W S stairs · E talk · Tab whole building</div>
    </div>
  </div>`;
  runScene(document.getElementById('scene') as HTMLCanvasElement, () => demo.view(true), dt => { demo.update(dt); });
  document.getElementById('next')!.onclick = () => { sfx.unlock?.(); music.unlock(); music.sting('briefing'); select(); };
}

// ---------- 2. Character select ----------

function select() {
  cancelAnimationFrame(rafId); scene = null;
  const covers: Cover[] = ['cleaner', 'tech', 'newhire'];
  const w = E.makeWorld(seed);
  app.innerHTML = `
  <div class="select">
    <div class="kicker">PICK YOUR COVER</div>
    <h2>Who are you tonight?</h2>
    <div class="cards">${covers.map(c => `
      <button class="cover ${c === chosen ? 'on' : ''}" data-cover="${c}">
        <canvas class="pose" data-look="${c}" width="300" height="300"></canvas>
        <div class="alias">${esc(COVERS[c].alias)}</div>
        <div class="role">${esc(COVERS[c].role)}</div>
        <div class="line">${esc(COVERS[c].line)}</div>
        <div class="knows"><b>What you know, true tonight</b>${E.coverSheet(w, c).map(x => `<div>${esc(x)}</div>`).join('')}</div>
      </button>`).join('')}
    </div>
    <div class="row center"><button class="ghost" id="back">Back</button><button class="cta" id="go">Start the job</button></div>
  </div>`;
  const canv = [...app.querySelectorAll<HTMLCanvasElement>('canvas.pose')];
  let t = 0, last = performance.now();
  const frame = (now: number) => {
    if (!document.querySelector('.select')) return;
    t += (now - last) / 1000; last = now;
    for (const cv of canv) {
      const c = cv.dataset.look as Cover;
      const ctx = cv.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height);
      const glow = ctx.createRadialGradient(150, 230, 10, 150, 200, 170);
      glow.addColorStop(0, c === chosen ? 'rgba(255,179,71,.35)' : 'rgba(120,140,200,.15)'); glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow; ctx.fillRect(0, 0, 300, 300);
      drawCharacter(ctx, 150, 280, 250, playerLook(c), c === chosen ? 'walk' : 'idle', t, 1);
    }
    rafId = requestAnimationFrame(frame);
  };
  rafId = requestAnimationFrame(frame);
  app.querySelectorAll<HTMLButtonElement>('[data-cover]').forEach(b => b.onclick = () => { chosen = b.dataset.cover as Cover; app.querySelectorAll('.cover').forEach(x => x.classList.toggle('on', (x as HTMLElement).dataset.cover === chosen)); sfx.uiTick?.(); });
  document.getElementById('back')!.onclick = briefing;
  document.getElementById('go')!.onclick = () => start(chosen);
}

// ---------- 3. The run ----------

function start(cover: Cover) {
  cancelAnimationFrame(rafId);
  meter.calls.length = 0;
  lastSay = null; err = ''; overlay = 'none'; keypad = ''; chiefText = ''; chiefReact = ''; lastHud = ''; portraitFor = '-';
  play = new Play(seed, cover);
  play.onEvent = (kind) => {
    if (kind === 'stop') { music.sting('stop'); sfx.stinger?.(); renderTalk(); focusSay(); }
    if (kind === 'code') { music.sting('code'); sfx.squelch?.(); }
    if (kind === 'wake') { music.sting('wake'); sfx.alarm?.(); wakeUp(); }
    if (kind === 'blocked') { renderTalk(); focusSay(); }
    if (kind === 'snub') { sfx.squelch?.(); renderTalk(); }
    if (kind === 'climb') sfx.footstep?.();
  };
  app.innerHTML = `
  <div class="game">
    <div class="hud" id="hud"></div>
    <div class="stage">
      <canvas id="scene"></canvas>
      <div class="objectives" id="obj"></div>
      <div class="keys inplay">A D walk · W S stairs · E talk · R fake call · Tab building</div>
    </div>
    <aside class="walkie"><div class="walkie-top"><span class="led"></span>CH 3 · NIGHT SHIFT</div><div class="tabs"><button data-tab="radio">Radio</button><button data-tab="map">Lie map</button></div><div class="wscreen" id="radio"></div><div class="notes" id="notes"></div></aside>
    <div class="dialog" id="dialog">
      <canvas class="portrait" id="portrait" width="120" height="120"></canvas>
      <div class="dbody">
        <div class="who" id="who"></div>
        <div class="say" id="sayline"></div>
        <div class="meta" id="meta"></div>
        <div class="row"><input id="say" autocomplete="off" placeholder=""><button id="go">Say</button><button id="leave" class="ghost">Walk away</button></div>
        <div class="meta" id="notice"></div>
      </div>
    </div>
    <div id="overlay"></div>
  </div>`;
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  runScene(canvas, () => play!.view(overview), dt => frameTick(dt));
  canvas.addEventListener('click', e => {
    if (!play || !scene || overlay !== 'none') return;
    const r = canvas.getBoundingClientRect(); const h = scene.hit(e.clientX - r.left, e.clientY - r.top);
    if (!h) return;
    if (h.kind === 'actor' && h.id !== 'you' && h.id !== 'chief') {
      if (play.near(h.id)) { play.openConvo(h.id, false); renderTalk(); focusSay(); }
      else { const b = play.guards.get(h.id)!; play.walkTowards(b.x, b.floor); }
    } else if (h.kind === 'room') play.walkTowards(h.x, h.floor);
  });
  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(el => el.onclick = () => { tab = el.dataset.tab as typeof tab; renderSide(); });
  const inp = document.getElementById('say') as HTMLInputElement;
  const go = () => { const v = inp.value; if (v.trim() && play?.convo && !play.busy) { inp.value = ''; say(v); } };
  document.getElementById('go')!.onclick = go;
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') go(); if (e.key === 'Escape') leave(); e.stopPropagation(); });
  document.getElementById('leave')!.onclick = leave;
  music.start(); music.setTension(0);
  renderAll();
}

function leave() { if (!play?.convo) return; play.closeConvo(); renderTalk(); (document.activeElement as HTMLElement | null)?.blur(); }
function focusSay() { setTimeout(() => (document.getElementById('say') as HTMLInputElement | null)?.focus(), 0); }

let sideAcc = 0;
function frameTick(dt: number) {
  if (!play) return;
  play.frozen = overlay !== 'none';
  const before = play.g.radio.length, t0 = play.g.t;
  play.update(dt);
  if (play.g.outcome) return end();
  music.setTension(Math.min(1, play.g.sus.building / 70 + (play.g.chief.awake ? 1 : 0)));
  sideAcc += dt;
  if (play.g.radio.length !== before) { sfx.squelch?.(); renderSide(); }
  if (play.g.t !== t0 || sideAcc > 0.5) { sideAcc = 0; renderHud(); renderTalk(); }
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
    const { g: next, r } = await playerTurn(play.g, guardId, text.trim());
    play.g = next;
    const secs = Math.round((Date.now() - t0) / 1000);
    if (secs > 0 && !next.chief.awake) play.advance(secs);
    play.talks++;
    if (play.convo) play.convo.answered = true;
    if (r.tier === 'sharp') play.sharp.add(guardId); else play.sharp.delete(guardId);
    play.say(guardId, r.reply, r.tier === 'sharp' ? 'sharp' : 'reply');
    const verdict = r.verdicts.length ? r.verdicts.map(v => `${v.claim.value}: ${v.verdict === 'true' ? 'checks out' : v.verdict === 'false' ? 'false' : 'cannot be checked'}`).join(' · ') : 'no claims';
    lastSay = { who: E.guardDisplayName(guard), text: r.reply, meta: `${prettyModel(r.model)} · ${(r.ms / 1000).toFixed(1)} s · ${r.tier === 'sharp' ? 'SHARP: ' + r.why.join(', ') : 'easy turn'} · code says: ${verdict}${r.injection ? ' · tried to hack the guard' : ''}` };
    if (play.g.cleared.includes(guardId)) play.notice = `${guard.name} cleared you. You can go.`;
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
  overlay = 'chief'; chiefReact = '';
  renderOverlay();
  await nextQuestion();
}

async function nextQuestion() {
  if (!play) return;
  chiefText = ''; chiefBusy = true; renderOverlay();
  try { chiefText = await chiefAsk(play.g); play.say('chief', chiefText, 'chief'); }
  catch { const q = E.currentQuestion(play.g); chiefText = q ? `Explain this. ${q.contradiction}` : 'Explain yourself.'; }
  chiefBusy = false; chiefDeadline = Date.now() + 30000; renderOverlay();
}

async function answer(text: string) {
  if (!play || chiefBusy) return;
  chiefBusy = true; renderOverlay();
  try {
    const r = await chiefAnswer(play.g, text);
    play.g = r.state;
    chiefReact = `${r.pass ? 'He buys it.' : 'He does not buy it.'} ${r.text}`;
    music.sting(r.pass ? 'code' : 'stop');
  } catch (e) { err = (e as Error).message; }
  chiefBusy = false;
  if (play.g.outcome) return end();
  if (play.g.chief.awake) return nextQuestion();
  play.notice = `The Chief went back to sleep. ${chiefReact}`;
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
    if (r.ok) { music.sting('vault'); overlay = 'none'; renderAll(); return; }
    sfx.alarm?.(); music.sting('stop');
    if (play.g.chief.awake) { overlay = 'none'; wakeUp(); return; }
    renderOverlay();
    const pad = document.querySelector('.keypad'); pad?.classList.add('shake');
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
    <div class="sleep"><div class="sleeplabel">${g.chief.awake ? 'THE CHIEF IS AWAKE' : calm > 0.6 ? 'The Chief is fast asleep' : calm > 0.3 ? 'The Chief is stirring' : 'The Chief is about to wake'}</div><div class="sleepbar"><i style="width:${Math.round(calm * 100)}%"></i></div></div>
    <div class="alert">${c && c.stop && !c.answered ? `<b>${esc(E.getGuard(g.world, c.guard)!.name)} stopped you. Answer in ${Math.max(0, c.until - g.t)} s</b>` : g.knowsCode && !g.looted ? `<b class="code">Vault code ${g.world.vault.code.split('').join(' ')}</b>` : ''}</div>
    <div class="cost" title="Same tokens priced at ${BASELINE.name}">This heist <b>${usd(meter.actual)}</b> on Fireworks<br>${usd(meter.baseline)} on ${BASELINE.name}${meter.calls.length ? ` · ${saved}% less` : ''}</div>`;
  if (html !== lastHud) { document.getElementById('hud')!.innerHTML = html; lastHud = html; }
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
      const mut = l.change ? ` <span class="mut" title="${esc(l.change)}">changed</span>` : '';
      return `<div class="line ${cls}${bad}"><span class="ts">${mmss(l.t)}</span> ${esc(l.text)}${mut}</div>`;
    }).join('') || '<div class="line">Static. Nobody is talking yet.</div>';
  }
  const roots = g.claims.filter(c => c.speaker === 'player' && !c.parentId);
  const chains = roots.map(c => E.lieChain(g.radio, c.id)).filter(ch => ch.length);
  if (!chains.length) return '<div class="line">Nothing you said is on the radio yet. Tell a guard something he cannot check.</div>';
  return chains.map(ch => `<div class="chain"><b>“${esc(ch[0].raw)}”</b>${ch.map(h => `<div class="hop ${g.flagged.includes(h.lineId) ? 'bad' : ''}"><span class="ts">${mmss(h.t)}</span> ${esc(h.unit)}: ${esc(h.text.replace(/^Unit \d+: /, ''))}${h.change ? ` <i>${esc(h.change)}</i>` : ''}</div>`).join('')}</div>`).join('');
}

function renderSide() {
  if (!play) return;
  const g = play.g;
  document.getElementById('radio')!.innerHTML = radioPanel();
  app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(el => el.classList.toggle('on', el.dataset.tab === tab));
  const floor = play.you.floor;
  document.getElementById('notes')!.innerHTML = `<b>${esc(COVERS[play.cover].alias)}</b> <span class="meta">${esc(COVERS[play.cover].role)}</span>${E.coverSheet(g.world, play.cover).map(q => `<div>${esc(q)}</div>`).join('')}<div class="fakes">Spare radio: ${g.fakesLeft[floor]} fake call left on floor ${floor} (R)</div>`;
}

let portraitFor = '-';
function renderTalk() {
  if (!play) return;
  const g = play.g, c = play.convo;
  const dlg = document.getElementById('dialog'); if (!dlg) return;
  dlg.classList.toggle('live', !!c);
  const gu = c ? E.getGuard(g.world, c.guard)! : null;
  const who = document.getElementById('who')!, line = document.getElementById('sayline')!, meta = document.getElementById('meta')!;
  if (gu) {
    who.innerHTML = `${esc(E.guardDisplayName(gu))} <span class="trait">${esc(gu.trait)}</span>${E.heardStory(g, gu.id) ? ' <span class="tag">heard your story</span>' : ''}${g.cleared.includes(gu.id) ? ' <span class="tag ok">cleared you</span>' : ''}`;
    line.innerHTML = play.busy ? '<span class="dots">...</span>' : lastSay && lastSay.who === E.guardDisplayName(gu) ? esc(lastSay.text) : esc(c!.opener || 'He is listening.');
    meta.textContent = !play.busy && lastSay && lastSay.who === E.guardDisplayName(gu) ? lastSay.meta : '';
  } else {
    who.textContent = 'Nobody';
    line.innerHTML = '<span class="meta">Walk up to a guard and press E, or wait for one to stop you.</span>';
    meta.textContent = '';
  }
  const pid = gu ? gu.id : '';
  if (pid !== portraitFor) { portraitFor = pid; drawPortrait(gu ? guardLook(gu) : null); }
  const inp = document.getElementById('say') as HTMLInputElement;
  inp.disabled = !c || play.busy;
  inp.placeholder = c ? (c.stop && !c.answered ? 'He wants an answer. Type it and press Enter' : `Say something to ${gu!.name}`) : '';
  (document.getElementById('go') as HTMLButtonElement).disabled = !c || play.busy;
  (document.getElementById('leave') as HTMLButtonElement).disabled = !c || (c.stop && !c.answered);
  document.getElementById('notice')!.innerHTML = `${play.notice ? esc(play.notice) : ''}${err ? ` <span class="err">${esc(err)}</span>` : ''}`;
}

function drawPortrait(look: Look | null) {
  const cv = document.getElementById('portrait') as HTMLCanvasElement | null; if (!cv) return;
  const ctx = cv.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, 120, 120);
  if (look) drawCharacter(ctx, 52, 330, 300, look, 'idle', 0, 1);
}

function renderOverlay() {
  const ov = document.getElementById('overlay'); if (!ov || !play) return;
  const g = play.g;
  if (overlay === 'keypad') {
    ov.innerHTML = `<div class="overlay"><div class="keypad">
      <div class="kptitle">VAULT · FLOOR 3</div>
      <div class="kpscreen">${(keypad + '____').slice(0, 4).split('').join(' ')}</div>
      <div class="kpgrid">${['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'OK'].map(k => `<button data-k="${k}" class="${k === 'OK' ? 'ok' : k === 'C' ? 'clr' : ''}">${k}</button>`).join('')}</div>
      <div class="meta">${g.knowsCode ? 'You heard the code on the radio.' : 'You have not heard the code yet. A wrong code beeps, and floor 3 hears it.'} Esc to step back.</div>
    </div></div>`;
    ov.querySelectorAll<HTMLButtonElement>('[data-k]').forEach(b => b.onclick = () => pressKey(b.dataset.k!));
  } else if (overlay === 'fake') {
    const floor = play.you.floor;
    const units = g.world.guards.filter(x => x.floor === floor);
    ov.innerHTML = `<div class="overlay"><div class="panel calm">
      <h2>Spare radio</h2>
      <div class="meta">Speak as another guard. One fake call per floor. His whole channel hears it, and the Chief can find it later.</div>
      <div class="row"><select id="fakeas">${units.map(x => `<option value="${x.id}">${esc(E.guardDisplayName(x))}</option>`).join('')}</select></div>
      <div class="row"><input id="faketext" autocomplete="off" placeholder="What you say as him, for example: Dave sent the new cleaner up"><button id="fakego">Send</button><button id="fakeno" class="ghost">Cancel</button></div>
    </div></div>`;
    const ft = document.getElementById('faketext') as HTMLInputElement;
    ft.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') sendFake((document.getElementById('fakeas') as HTMLSelectElement).value, ft.value); if (e.key === 'Escape') { overlay = 'none'; renderAll(); } });
    document.getElementById('fakego')!.onclick = () => sendFake((document.getElementById('fakeas') as HTMLSelectElement).value, ft.value);
    document.getElementById('fakeno')!.onclick = () => { overlay = 'none'; renderAll(); };
    ft.focus();
  } else if (overlay === 'chief') {
    const item = E.currentQuestion(g);
    const cards = g.chief.board.map((b, i) => `<div class="card ${item === b ? 'now' : ''}"><b>${i + 1}</b> ${esc(b.contradiction)}${b.lineIds.map(id => g.radio.find(l => l.id === id)).filter(Boolean).map(l => `<div class="ev">${mmss(l!.t)} ${esc(l!.text)}</div>`).join('')}</div>`).join('');
    ov.innerHTML = `<div class="overlay red"><div class="panel chiefpanel">
      <div class="chiefhead"><canvas id="chiefface" width="110" height="110"></canvas><div><h2>THE CHIEF IS AWAKE</h2><div class="meta">Two wrong answers and the building locks down. Get through his questions and he goes back to sleep.</div></div><div class="misses">${'●'.repeat(g.chief.misses)}${'○'.repeat(E.CHIEF_MISSES_TO_LOCKDOWN - g.chief.misses)}</div></div>
      <div class="board">${cards}</div>
      ${chiefReact ? `<div class="react">${esc(chiefReact)}</div>` : ''}
      <div class="say"><b>Chief:</b> ${chiefBusy ? '<span class="dots">...</span>' : esc(chiefText || item?.contradiction)}</div>
      <div class="row"><input id="ans" autocomplete="off" placeholder="Your answer. Code checks it against the radio log." ${chiefBusy ? 'disabled' : ''}><button id="ansgo" ${chiefBusy ? 'disabled' : ''}>Answer</button><span id="chief-clock" class="clock"></span></div>
    </div></div>`;
    const fc = (document.getElementById('chiefface') as HTMLCanvasElement).getContext('2d')!;
    fc.fillStyle = '#1a0b10'; fc.fillRect(0, 0, 110, 110); drawCharacter(fc, 58, 300, 270, CHIEF_LOOK, 'idle', 0, -1);
    const ans = document.getElementById('ans') as HTMLInputElement;
    ans.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') answer(ans.value); });
    document.getElementById('ansgo')!.onclick = () => answer(ans.value);
    if (!chiefBusy) ans.focus();
  } else if (overlay !== 'end') ov.innerHTML = '';
}

// ---------- Keyboard ----------

const KEYMAP: Record<string, string> = { a: 'left', arrowleft: 'left', d: 'right', arrowright: 'right' };
window.addEventListener('keydown', e => {
  if (!play) return;
  const k = e.key.toLowerCase();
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
  const head = o === 'win' ? 'You walked out with the vault.' : o === 'caught' ? 'Lockdown. The Chief caught you.' : 'Time is up. The day shift is here.';
  const models = Object.entries(meter.byModel()).map(([m, n]) => `${prettyModel(m)}: ${n} calls`).join(' · ');
  const saved = meter.baseline > 0 ? Math.round((1 - meter.actual / meter.baseline) * 100) : 0;
  const longest = Math.max(0, ...g.claims.filter(c => c.speaker === 'player').map(c => E.lieChain(g.radio, c.id).length));
  document.getElementById('overlay')!.innerHTML = `<div class="overlay ${o === 'win' ? '' : 'red'}"><div class="panel endcard ${o === 'win' ? 'calm' : ''}">
    <div class="kicker">${o === 'win' ? 'HEIST COMPLETE' : 'HEIST FAILED'}</div>
    <h1>${head}</h1>
    <div class="stats">
      <div><b>${mmss(g.t)}</b>time</div><div><b>${play.talks}</b>conversations</div><div><b>${longest}</b>longest rumor chain</div><div><b>${g.cleared.length}</b>guards cleared you</div><div><b>${g.chief.board.length}</b>lies on his board</div>
    </div>
    <div class="meta">This heist cost ${usd(meter.actual)} on Fireworks. The same tokens on ${BASELINE.name} would cost ${usd(meter.baseline)}${meter.calls.length ? `, ${saved}% less` : ''}. Median guard reply ${(meter.medianMs / 1000).toFixed(1)} s.</div>
    <div class="meta">${models || 'No model calls.'}</div>
    <div class="row"><button class="cta" id="again">Play again</button></div>
  </div></div>`;
  document.getElementById('again')!.onclick = () => { play = null; briefing(); };
}

briefing();

// Dev only: lets the headless playtest read state. Stripped from production builds.
if (import.meta.env.DEV) (window as any).__chief = { get play() { return play; }, get g() { return play?.g; }, get scene() { return scene; } };
