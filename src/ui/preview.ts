// Standalone art preview: http://localhost:5191/preview.html
// Switches: ?overview=1 ?alarm=1 ?awake=1 ?select=1 ?poses=1 ?open=1 ?floor=2 ?t=12 (freeze time)
import '@fontsource/anton/400.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import '@fontsource/share-tech-mono/400.css';
import * as E from '../engine/index.ts';
import { Scene } from './scene.ts';
import { drawCharacter, guardLook, playerLook, chiefLook } from './characters.ts';
import type { ActorView, BubbleView, TrailView, ViewState, Pose, Look, Floor } from './view.ts';

const q = new URLSearchParams(location.search);
const flag = (k: string) => q.get(k) === '1';
const frozen = q.has('t') ? Number(q.get('t')) : null;

let g = E.newGame('2026-12-20', 'cleaner');
for (let i = 0; i < 30; i++) g = E.tick(g, 1);

// guards spread across their rooms
const byRoom = new Map<string, E.Guard[]>();
for (const gu of g.world.guards) { let r = E.guardRoomAt(gu, g.t); if (r === 'f3-chief') r = 'f3-hall'; const a = byRoom.get(r) ?? []; a.push(gu); byRoom.set(r, a); }
const actors: ActorView[] = [];
const poses: Pose[] = ['idle', 'idle', 'talk', 'idle', 'walk'];
for (const [roomId, list] of byRoom) {
  const room = E.roomById(g.world, roomId)!;
  list.forEach((gu, i) => {
    const x = room.x + (i + 1) / (list.length + 1) * 0.9 + 0.05;
    const sus = (gu.unit * 37) % 100;
    actors.push({
      id: gu.id, x, floor: room.floor as Floor, facing: i % 2 ? -1 : 1, pose: poses[(gu.unit + i) % poses.length],
      look: guardLook(gu), label: String(gu.unit), name: E.guardLabel(gu), sus: sus < 40 ? sus : sus > 80 ? 72 : sus - 30,
      cleared: gu.unit % 7 === 0, heardStory: gu.unit % 4 === 0, sharp: gu.unit % 11 === 0, selected: false, torch: room.restricted || sus >= 25,
    });
  });
}
const focusFloor = Number(q.get('floor') ?? 1) as Floor;
const youX = focusFloor === 1 ? 3.3 : focusFloor === 2 ? 2.6 : 2.25;
const you: ActorView = {
  id: 'you', x: youX, floor: focusFloor, facing: -1, pose: 'walk', look: playerLook((q.get('cover') as any) ?? 'cleaner'),
  label: 'YOU', name: 'You, the night cleaner', sus: 0, cleared: false, heardStory: false, sharp: false, selected: false, torch: false,
  bag: flag('bag'),
};
actors.push(you);
const awake = flag('awake') || flag('alarm');
actors.push({
  id: 'chief', x: 1.42, floor: 3, facing: 1, pose: awake ? 'alarm' : 'sleep', look: chiefLook(), label: 'CHIEF', name: 'The Chief',
  sus: 0, cleared: false, heardStory: false, sharp: false, selected: false, torch: false,
});
// the guard you are talking to: nearest guard on your floor
const near = actors.filter(a => a.floor === focusFloor && a.look.kind === 'guard').sort((a, b) => Math.abs(a.x - youX) - Math.abs(b.x - youX))[0];
if (near && !flag('nosel')) {
  near.selected = true; near.pose = 'talk';
  you.x = near.x + (near.x > 3.5 ? -0.3 : 0.3);
  near.facing = near.x < you.x ? 1 : -1; you.facing = near.x < you.x ? -1 : 1; you.pose = 'talk';
  for (const a of actors) if (a !== near && a !== you && a.floor === you.floor && Math.abs(a.x - you.x) < 0.2) a.x += a.x < you.x ? -0.15 : 0.15;
}
const guardsOn = (f: number) => actors.filter(a => a.floor === f && a.look.kind === 'guard');
const relayA = guardsOn(2)[1], relayB = guardsOn(2)[5] ?? guardsOn(3)[0];
const stopper = guardsOn(focusFloor === 1 ? 2 : 1)[3];
if (stopper) stopper.pose = 'stop';
const coder = guardsOn(3)[2];
const chatterer = guardsOn(1)[0];
const sharpG = guardsOn(3)[4];
if (sharpG) sharpG.sharp = true;

function bubbles(t: number): BubbleView[] {
  const loop = (off: number, life: number) => ((t + off) % (life + 2));
  const out: BubbleView[] = [];
  const add = (who: string | undefined, text: string, kind: BubbleView['kind'], off: number, life = 6) => { if (who) out.push({ who, text, kind, age: loop(off, life), life }); };
  add('you', 'Evening. BrightClean, I am covering for Agnes tonight. Mail room first, then up.', 'talk', 3);
  add(near?.id, 'Agnes? She never said. Fine, but keep that cart out of the lobby.', 'reply', 2.4);
  add(relayA?.id, 'Unit 12: cleaner on 1 says Agnes sent her. Sounds right.', 'relay', 1.5);
  add(chatterer?.id, 'Somebody ate my sandwich. I am not joking.', 'chatter', 4);
  add(coder?.id, '6307', 'code', 2, 7);
  add(stopper?.id, 'Hold it right there.', 'stop', 3.5);
  add(sharpG?.id, 'Funny. The agency rota says Thursday.', 'sharp', 0.8);
  if (awake) add('chief', 'WHO IS ON MY FLOOR?', 'chief', 2.5);
  return out;
}
function trails(t: number): TrailView[] {
  const out: TrailView[] = [];
  if (relayA && relayB) out.push({ from: relayA.id, to: relayB.id, age: (t * 1) % 3.2, bad: false });
  if (near && chatterer) out.push({ from: near.id, to: guardsOn(3)[1]?.id ?? chatterer.id, age: (t + 1.2) % 3.2, bad: true });
  return out;
}

if (flag('lineup')) {
  // guards side by side at game size (or ?small=1 for overview size), a talk pair and a stop
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = innerWidth, H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const c = canvas.getContext('2d')!;
  const hz = flag('small') ? 80 : 150, big = flag('small') ? 150 : 260;
  const gs = g.world.guards;
  const women = gs.filter(x => x.woman), men = gs.filter(x => !x.woman && !x.deep), deep = gs.filter(x => x.deep);
  const row1 = [men[0], women[0], men[1], deep[0], men[2], women[1], men[3], men[4], women[2] ?? men[5], men[6], deep[1], men[7]].filter(Boolean);
  const row2 = [women[0], men[1], women[1], deep[0], men[3]].filter(Boolean);
  const loop = (ms: number) => {
    const t = frozen ?? ms / 1000;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#1b2233'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#121722'; c.fillRect(0, H * 0.36, W, 4); c.fillRect(0, H * 0.92, W, 4);
    const y1 = H * 0.36, gap = (W - 60) / row1.length;
    row1.forEach((gu, i) => drawCharacter(c, 30 + gap * (i + 0.5), y1, hz, guardLook(gu), 'idle', t + i * 0.37, i % 3 === 2 ? -1 : 1));
    // close row: two women, a supervisor, a guard talking to the player, a guard stopping someone
    const y2 = H * 0.92, gap2 = (W - 60) / (row2.length + 2.4);
    row2.forEach((gu, i) => drawCharacter(c, 30 + gap2 * (i + 0.5), y2, big, guardLook(gu), i === 2 ? 'stop' : 'idle', t + i * 0.5, 1));
    const px = 30 + gap2 * (row2.length + 0.4);
    // the conversation gap the game uses: 0.3 room = 90 world units, characters are 158 tall
    const cg = big * 90 / 158;
    drawCharacter(c, px, y2, big, guardLook(men[5] ?? men[0]), 'talk', t, 1);
    drawCharacter(c, px + cg, y2, big, playerLook((q.get('cover') as any) ?? 'newhire', '#8a5434', '#1b1512'), 'talk', t + 0.9, -1, { bag: flag('bag') });
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
} else if (flag('select') || flag('poses')) {
  const wrap = document.getElementById('select')!;
  (document.getElementById('scene') as HTMLCanvasElement).style.display = 'none';
  wrap.style.display = 'flex';
  const deepGuards = g.world.guards.filter(x => x.deep);
  const items: [string, Look, Pose][] = flag('poses')
    ? (['idle', 'walk', 'talk', 'stop', 'alarm', 'climb', 'sleep'] as Pose[]).map(p => [p.toUpperCase(), guardLook(deepGuards[2]), p] as [string, Look, Pose])
    : [
        ['CLEANER', playerLook('cleaner'), 'idle'],
        ['ELEVATOR TECH', playerLook('tech', '#e0ac85', '#2e211a'), 'idle'],
        ['NEW HIRE', playerLook('newhire', '#8a5434', '#1b1512'), 'idle'],
        ['UNIT ' + g.world.guards[3].unit, guardLook(g.world.guards[3]), 'idle'],
        ['DEEP, ' + (deepGuards[0].item ?? ''), guardLook(deepGuards[0]), 'talk'],
        ['DEEP, ' + (deepGuards[2].item ?? ''), guardLook(deepGuards[2]), 'stop'],
        ["THE CHIEF", chiefLook(), "alarm"],
        ['CLEANER TALK', playerLook('cleaner'), 'talk'],
        ['NEW HIRE WALK', playerLook('newhire', '#8a5434', '#1b1512'), 'walk'],
        ['FLEECE', guardLook(g.world.guards.find(x => !x.deep && guardLook(x).outfit === 'fleece') ?? g.world.guards[0]), 'idle'],
        ['WOMAN STOP', guardLook(g.world.guards.find(x => x.woman) ?? g.world.guards[0]), 'stop'],
        ['BLAZER STOP', guardLook(g.world.guards.find(x => !x.woman && !x.deep && guardLook(x).outfit === 'blazer') ?? g.world.guards[0]), 'stop'],
      ];
  const cans: [HTMLCanvasElement, Look, Pose][] = [];
  for (const [name, look, pose] of items) {
    const card = document.createElement('div'); card.className = 'card';
    const cv = document.createElement('canvas'); const W = 190, H = 320, dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    card.appendChild(cv); const lab = document.createElement('div'); lab.textContent = name.length > 28 ? name.slice(0, 28) : name; card.appendChild(lab);
    wrap.appendChild(card); cans.push([cv, look, pose]);
  }
  const loop = (ms: number) => {
    const t = frozen ?? ms / 1000;
    for (const [cv, look, pose] of cans) {
      const c = cv.getContext('2d')!; const dpr = cv.width / 190;
      c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, 190, 320);
      const cart = look.cover === 'cleaner';
      drawCharacter(c, cart ? (pose === 'talk' ? 125 : 52) : 95, 300, 260, look, pose, t, 1, { bag: flag('bag') });
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
} else {
  const canvas = document.getElementById('scene') as HTMLCanvasElement;
  const scene = new Scene(canvas);
  let last = performance.now();
  let frames = 0;
  (window as any).__fps = () => frames;
  const loop = (ms: number) => {
    const dt = Math.min(0.05, (ms - last) / 1000); last = ms; frames++;
    const t = frozen ?? ms / 1000;
    const v: ViewState = {
      g, actors, bubbles: bubbles(t), trails: trails(t),
      marker: { x: 2.47, floor: 3, label: 'The vault' },
      hint: near && !flag('nohint') ? { x: you.x, floor: you.floor, text: 'E  Talk to ' + near.name.split(', ').pop() } : null,
      focus: 'you', overview: flag('overview'), chiefCalm: awake ? 0 : Number(q.get('calm') ?? 0.7), chiefAwake: awake,
      vaultOpen: flag('open'), alarm: flag('alarm'), t, torches: !flag('notorch'),
      span: q.has('span') ? Number(q.get('span')) : undefined,
    };
    scene.render(v, dt);
    (window as any).__v = v;
    requestAnimationFrame(loop);
  };
  (window as any).__bench = (mode: string, n = 20) => {
    const v0 = (window as any).__v as ViewState;
    const v = mode === 'noactors' ? { ...v0, actors: [], bubbles: [], trails: [] } : mode === 'nobubbles' ? { ...v0, bubbles: [], trails: [] } : v0;
    const c = canvas.getContext('2d')!;
    c.getImageData(0, 0, 1, 1);
    const t0 = performance.now();
    for (let i = 0; i < n; i++) { scene.render({ ...v, t: v.t + i * 0.016 }, 0.016); c.getImageData(0, 0, 1, 1); }
    return (performance.now() - t0) / n;
  };
  requestAnimationFrame(loop);
  canvas.addEventListener('click', e => { const r = canvas.getBoundingClientRect(); console.log('hit', JSON.stringify(scene.hit(e.clientX - r.left, e.clientY - r.top))); });
}
