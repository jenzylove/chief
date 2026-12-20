import { describe, it, expect } from 'vitest';
import { newGame, talk, tick, moveTo, VAULT_ROOM } from '../src/engine/index.ts';
import { claim, SEEDS } from './helpers.ts';

// The judge's softlock: a plain cover story told at the vault door must open it on every night,
// whatever kind of story it is, and a checkable lie must not.
describe('the vault door takes any cover story nobody can check', () => {
  const stories: [string, string, string][] = [
    ['sentBy', 'my supervisor', 'My supervisor sent me up.'],
    ['company', 'Acme Plumbing', "I'm with Acme Plumbing."],
    ['clearedBy', 'Mike from the day shift', 'Mike from the day shift cleared me.'],
  ];
  for (const seed of SEEDS) for (const [type, value, line] of stories) {
    it(`${seed}: "${line}" opens the door`, () => {
      let g = tick(newGame(seed, 'cleaner'), 5);
      const door = g.world.facts['vault:door'];
      expect(moveTo(g, VAULT_ROOM).blocked).toBe(true);
      g = talk(g, door, line, [claim(type as never, value, 'speaker', line)]).state;
      expect(g.cleared).toContain(door);
      expect(moveTo(g, VAULT_ROOM).blocked).toBe(false);
    });
  }
  it('small talk alone does not open it', () => {
    const g = newGame(SEEDS[0], 'cleaner');
    const door = g.world.facts['vault:door'];
    expect(talk(g, door, 'Long night, huh?', []).state.cleared).not.toContain(door);
  });
});
