import { describe, it, expect } from 'vitest';
import * as E from '../src/engine/index.ts';
import { claim, SEEDS } from './helpers.ts';

// After the vault opens the alarm is up: every guard stops you, asks twice, and a story that changes is a lie.
function looted(seed: string) {
  let g = E.tick(E.newGame(seed, 'cleaner'), 5);
  const door = g.world.facts['vault:door'];
  g = E.talk(g, door, 'My supervisor Kemi sent me up.', [claim('sentBy', 'supervisor Kemi', 'speaker', 'x')]).state;
  for (const room of ['f3-stairs', 'f3-archive', 'f3-vault']) g = E.moveTo(g, room).state;
  if (!g.knowsCode) g = E.tick(g, g.world.vault.airAtSecond - g.t);
  return E.openVault(g, g.world.vault.code).state;
}
const floor2 = (g: E.GameState) => g.world.guards.find(x => x.floor === 2)!.id;

describe('the escape after the vault opens', () => {
  it('raises the alarm on the radio and nobody is cleared any more', () => {
    for (const s of SEEDS.slice(0, 5)) {
      const g = looted(s);
      expect(g.alarm).toBe(true);
      expect(g.cleared).toHaveLength(0);
      expect(g.radio.some(l => l.id === 'alarm')).toBe(true);
    }
  });
  it('one answer is not enough; the same story twice gets you past his room and the next, not the far end', () => {
    for (const s of SEEDS.slice(0, 5)) {
      let g = looted(s);
      const id = floor2(g);
      g = E.talk(g, id, 'Kemi sent me.', [claim('sentBy', 'Kemi', 'speaker', 'x')]).state;
      expect(g.cleared).not.toContain(id);
      g = E.talk(g, id, 'Kemi is downstairs at the desk.', [claim('other', 'Kemi is at the desk', 'speaker', 'Kemi is downstairs at the desk.')]).state;
      expect(g.cleared).toContain(id);
      const far = g.world.guards.filter(o => { const r = E.roomById(g.world, E.guardRoomAt(o, g.t))!; const h = E.roomById(g.world, E.guardRoomAt(E.getGuard(g.world, id)!, g.t))!; return r.floor === h.floor && Math.abs(r.x - h.x) > 1 && !o.trusts.includes(id); });
      for (const o of far) expect(g.cleared).not.toContain(o.id);
    }
  });
  it('small talk is not an answer: two lines of chat clear nobody', () => {
    for (const s of SEEDS.slice(0, 10)) {
      let g = looted(s);
      const id = floor2(g);
      g = E.talk(g, id, 'Long night, huh?', [claim('other', 'long night', 'speaker', 'Long night, huh?')]).state;
      g = E.talk(g, id, 'Cold in here.', [claim('other', 'cold in here', 'speaker', 'Cold in here.')]).state;
      g = E.talk(g, id, 'Anyway I need to go.', []).state;
      expect(g.cleared).not.toContain(id);
    }
  });
  it('naming someone else is caught as a lie', () => {
    let g = looted(SEEDS[0]);
    const id = floor2(g);
    const r = E.talk(g, id, 'Dave sent me.', [claim('sentBy', 'Dave', 'speaker', 'x')]);
    expect(r.verdicts[0].verdict).toBe('false');
    expect(r.verdicts[0].reason).toContain('Kemi');
    g = r.state;
    expect(g.cleared).not.toContain(id);
  });
  it('one changed story after the alarm wakes the Chief', () => {
    for (const s of SEEDS.slice(0, 10)) {
      const g = looted(s);
      expect(g.chief.awake).toBe(false);
      const after = E.talk(g, floor2(g), 'Dave sent me.', [claim('sentBy', 'Dave', 'speaker', 'x')]).state;
      expect(after.chief.awake).toBe(true);
      expect(after.radio.some(l => l.text.includes('changed'))).toBe(true);
    }
  });
  it('the third wake is a lockdown, so changing stories cannot loop forever', () => {
    let g = looted(SEEDS[0]);
    const ids = g.world.guards.filter(x => x.floor === 2).map(x => x.id);
    const names = ['Dave', 'Tunde', 'Bisi'];
    for (let i = 0; i < 3 && !g.outcome; i++) {
      g = E.talk(g, ids[i % ids.length], 'x', [claim('sentBy', names[i], 'speaker', 'x')]).state;
      expect(g.chief.awake || g.outcome === 'caught').toBe(true);
      g = { ...g, chief: { ...g.chief, awake: false, toAsk: [] } };
    }
    expect(g.outcome).toBe('caught');
  });
  it('a careless escape wakes the Chief', () => {
    let woke = 0;
    for (const s of SEEDS.slice(0, 10)) {
      let g = looted(s);
      const names = ['Dave', 'Tunde', 'Bisi', 'Mike'];
      for (const [i, o] of g.world.guards.filter(x => x.floor === 2).slice(0, 3).entries()) {
        g = E.talk(g, o.id, 'someone sent me', [claim('sentBy', names[i], 'speaker', 'x')]).state;
        if (g.chief.awake) break;
        g = E.snub(g, o.id).state;
        if (g.chief.awake) break;
      }
      if (g.chief.awake) woke++;
    }
    expect(woke).toBe(10);
  });
});
