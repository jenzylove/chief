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
    expect(p.marker()).not.toBe(null);
  });

  it('the view has 30 guards, the player and the Chief', () => {
    const v = new Play(SEED, 'cleaner').view();
    expect(v.actors.filter(a => a.look.kind === 'guard')).toHaveLength(30);
    expect(v.actors.find(a => a.id === 'you')).toBeTruthy();
    expect(v.actors.find(a => a.id === 'chief')?.pose).toBe('sleep');
  });
});
