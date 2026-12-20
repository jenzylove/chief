import { describe, it, expect } from 'vitest';
import { Play } from '../src/game/play.ts';
import * as E from '../src/engine/index.ts';

const SEED = '2026-12-20';
const run = (p: Play, seconds: number, step = 1 / 30) => { for (let t = 0; t < seconds; t += step) p.update(step); };

describe('the controller', () => {
  it('walking right moves the player through rooms and tells the engine', () => {
    const p = new Play(SEED, 'cleaner');
    p.checked = new Set(p.g.world.guards.map(g => g.id)); // nobody stops us in this test
    p.keys.add('right');
    run(p, 1.5);
    expect(p.you.x).toBeGreaterThan(1);
    expect(p.g.playerRoom).toBe(p.roomAt(p.you.x, 1).id);
  });

  it('the game clock runs one second per second and pauses while frozen', () => {
    const p = new Play(SEED, 'tech');
    run(p, 3.05);
    expect(p.g.t).toBe(3);
    p.frozen = true;
    run(p, 2);
    expect(p.g.t).toBe(3);
  });

  it('you can only change floors at the stairs column', () => {
    const p = new Play(SEED, 'newhire');
    p.tryClimb(1);
    expect(p.you.floor).toBe(1);
    p.you.x = 4.6;
    p.g = E.moveTo(p.g, 'f1-elevator').state;
    p.tryClimb(1);
    expect(p.you.floor).toBe(2);
    expect(p.g.playerRoom).toBe('f2-supply');
  });

  it('a guard who meets you stops you, and ignoring him costs suspicion and a radio report', () => {
    const p = new Play(SEED, 'cleaner');
    run(p, 11);
    // put a guard next to the player
    const id = p.g.world.guards[0].id;
    const b = p.guards.get(id)!;
    b.x = p.you.x + 0.1; b.floor = p.you.floor; b.route = []; b.idleUntil = 1e9;
    run(p, 0.2);
    expect(p.convo?.stop).toBe(true);
    const guard = p.convo!.guard;
    const before = p.g.sus.perGuard[guard];
    // you cannot walk away from a stop without answering
    p.keys.add('right'); const x = p.you.x; run(p, 0.5); p.keys.clear();
    expect(p.you.x).toBe(x);
    run(p, 13);
    expect(p.convo).toBe(null);
    expect(p.g.sus.perGuard[guard]).toBeGreaterThan(before);
    expect(p.g.radio.some(l => l.id.startsWith('snub-'))).toBe(true);
  });

  it('E at the vault opens the keypad only inside the vault room', () => {
    const p = new Play(SEED, 'cleaner');
    expect(p.atVaultKeypad()).toBe(false);
    p.g = { ...p.g, playerRoom: E.VAULT_ROOM }; p.you.floor = 3; p.you.x = 2.5;
    expect(p.tryInteract()).toBe('keypad');
  });

  it('objectives start with talking and end with walking out', () => {
    const p = new Play(SEED, 'cleaner');
    const o = p.objectives();
    expect(o).toHaveLength(6);
    expect(o.every(x => !x.done)).toBe(true);
    expect(p.markerTarget()).not.toBe(null);
  });

  it('the view has 30 guards, the player and the Chief', () => {
    const v = new Play(SEED, 'cleaner').view();
    expect(v.actors.filter(a => a.look.kind === 'guard')).toHaveLength(30);
    expect(v.actors.find(a => a.id === 'you')).toBeTruthy();
    expect(v.actors.find(a => a.id === 'chief')?.pose).toBe('sleep');
  });

  it('the objective arrow stays on one guard while others walk past, and hides in a conversation', () => {
    const p = new Play(SEED, 'newhire');
    p.checked = new Set(p.g.world.guards.map(g => g.id));
    const first = p.markerTarget()!;
    expect(first.kind).toBe('person');
    const id = first.id!;
    const pickedFloor = p.guards.get(id)!.floor;
    // another guard on the same floor walks right up to the player: the arrow does not jump to him
    const [oid, ob] = [...p.guards.entries()].find(([gid, b]) => gid !== id && b.floor === p.you.floor && !b.climbing)!;
    ob.x = p.you.x + 0.05; ob.route = [];
    expect(p.markerTarget()!.id).toBe(id);
    for (let i = 0; i < 90; i++) {
      p.update(1 / 30);
      const m = p.markerTarget()!;
      const b = p.guards.get(id)!;
      if (m.id !== id) { expect(b.floor !== pickedFloor || p.roomAt(b.x, b.floor).restricted).toBe(true); break; }
    }
    p.openConvo(oid, false);
    expect(p.marker()).toBe(null);
    expect(p.view().marker).toBe(null);
  });

  it('place goals point at the stairs, then the keypad, never at people', () => {
    const p = new Play(SEED, 'cleaner');
    const door = p.doorGuard();
    p.g = { ...p.g, heldUp: 1, cleared: [door], knowsCode: true, radio: p.g.radio };
    p.storyOnAir = () => true;
    const m = p.markerTarget()!;
    expect(m.kind).toBe('place');
    expect(m.x).toBeCloseTo(4.6);
    expect(p.objectives()[4].text).toBe('Go to the vault on the third floor. The stairs are on the right.');
    p.you.floor = 3; p.you.x = 0.5;
    expect(p.markerTarget()!.kind).toBe('keypad');
  });

  it('in the vault room a guard who talked stays quiet 30 s, and nobody new stops you for 8 s', () => {
    const p = new Play(SEED, 'cleaner');
    p.now = 20; p.graceUntil = 0;
    p.g = { ...p.g, playerRoom: E.VAULT_ROOM }; p.you.floor = 3; p.you.x = 2.5;
    const door = p.doorGuard();
    const [a, b] = p.g.world.guards.map(g => g.id).filter(id => id !== door).slice(0, 2);
    p.checked = new Set(p.g.world.guards.map(g => g.id).filter(id => id !== a && id !== b && id !== door));
    for (const id of [a, b]) Object.assign(p.guards.get(id)!, { floor: 3, x: 2.45, climbing: 0, route: [] });
    // the door guard has cleared you: he never stops you, even standing right there
    p.g = { ...p.g, cleared: [door] };
    Object.assign(p.guards.get(door)!, { floor: 3, x: 2.4, climbing: 0, route: [] });
    p.openConvo(a, true, 'Hold it.');
    p.convo!.answered = true;
    p.closeConvo();
    expect(p.convo).toBe(null);
    expect(p.hint()?.text).toBe('E  Use the keypad');
    p.checked.delete(a);
    p.graceUntil = 0; p.now += 1;
    p.checkStops();
    expect(p.convo).toBe(null);           // within 8 s of the last talk, in the vault
    expect(p.tryInteract()).toBe('keypad');
    p.now += 8;
    p.checkStops();
    expect(p.convo?.guard).toBe(b);        // after 8 s a new guard may stop you, but not the one who already talked
    p.convo!.answered = true; p.closeConvo();
    p.checked.delete(a); p.checked.delete(b);
    p.graceUntil = 0; p.now += 9;
    p.checkStops();
    expect(p.convo).toBe(null);            // both talked within the last 30 s
    p.now += 25; p.graceUntil = 0;
    p.checkStops();
    expect(p.convo).not.toBe(null);
    expect(p.convo!.guard).not.toBe(door);
  });

  it('walking into the vault room fires vault-enter once, and the step says to wait for the code', () => {
    const p = new Play(SEED, 'cleaner');
    const ids = p.g.world.guards.map(g => g.id);
    p.checked = new Set(ids);
    const events: string[] = [];
    p.onEvent = k => { events.push(k); };
    p.you.floor = 3; p.you.x = 1.95;
    p.g = { ...p.g, playerRoom: p.roomAt(1.95, 3).id, cleared: ids };
    p.keys.add('right'); run(p, 0.3);
    expect(p.g.playerRoom).toBe(E.VAULT_ROOM);
    expect(p.objectives()[2].text).toMatch(/^Wait here for the vault code on the radio\. Around \d+:\d\d left\.$/);
    p.keys.clear(); p.keys.add('left'); run(p, 0.4);
    p.keys.clear(); p.keys.add('right'); run(p, 0.4);
    expect(events.filter(e => e === 'vault-enter')).toHaveLength(1);
  });

  it('once the run ends the view has no marker, hint or bubbles', () => {
    const p = new Play(SEED, 'cleaner');
    p.say('you', 'hello', 'talk');
    p.g = { ...p.g, outcome: 'caught' };
    const v = p.view();
    expect(v.ended).toBe(true);
    expect(v.marker).toBe(null);
    expect(v.hint).toBe(null);
    expect(v.bubbles).toHaveLength(0);
  });
});
