import { describe, it, expect } from 'vitest';
import {
  newGame, tick, talk, moveTo, sendFake, answerChief, guardsInRoom, currentQuestion, reportOnAir, lieChain, guardDisplayName,
  getGuard, makeWorld, VAULT_ROOM, openVault, heardStory, type GameState,
} from '../src/engine/index.ts';
import { claim, SEED, SEEDS } from './helpers.ts';

function plantRoute(g: GameState, i: number, viaUi = false): GameState {
  const route = g.world.rumorRoutes[i];
  const c = claim(route.seedClaimType, route.seedValue, 'speaker', route.seedLine);
  if (viaUi) {
    // Same path the UI uses: push the report, let tick relay it.
    const guard = getGuard(g.world, route.path[0])!;
    return { ...g, claims: [...g.claims, c], radio: [...g.radio, reportOnAir(g.world, guard, [c], g.t)] };
  }
  return talk(g, route.path[0], route.seedLine, [c]).state;
}

describe('rumor routes end to end', () => {
  it('every route on every seed mutates and clears its floor 3 guard', () => {
    for (const s of SEEDS) {
      for (const viaUi of [false, true]) {
        for (let i = 0; i < 2; i++) {
          let g = newGame(s, 'cleaner');
          g = tick(g, 7);
          g = plantRoute(g, i, viaUi);
          const route = g.world.rumorRoutes[i];
          expect(g.cleared).not.toContain(route.unlocksGuard);
          g = tick(g, 45);
          expect(g.routesFired).toContain(route.id);
          expect(g.cleared).toContain(route.unlocksGuard);
          expect(getGuard(g.world, route.unlocksGuard)!.floor).toBe(3);
          const chain = lieChain(g.radio, g.claims[g.claims.length - 1].id);
          expect(chain.length).toBeGreaterThanOrEqual(route.steps.length);
          expect(chain.some(h => h.raw === route.mutatesTo)).toBe(true);
          expect(chain.filter(h => h.change).length).toBe(route.steps.length - 1);
        }
      }
    }
  });
  it('either route opens the vault door', () => {
    for (const s of SEEDS) {
      for (let i = 0; i < 2; i++) {
        let g = plantRoute(newGame(s, 'tech'), i);
        g = tick(g, 50);
        expect(g.cleared).toContain(g.world.facts['vault:door']);
      }
    }
  });
});

describe('a full run', () => {
  it('airs the code, loots the vault, and wins in the lobby', () => {
    let g = newGame(SEED, 'cleaner');
    g = plantRoute(g, 0);
    g = tick(g, 40);
    let m = moveTo(g, VAULT_ROOM);
    expect(m.blocked).toBe(false);
    expect(m.state.looted).toBe(false);
    g = tick(m.state, g.world.vault.airAtSecond - g.t);
    expect(g.knowsCode).toBe(true);
    expect(g.radio.find(l => l.kind === 'code')!.text).toContain(g.world.vault.code.split('').join(' '));
    m = moveTo(g, VAULT_ROOM);
    expect(m.state.looted).toBe(false);
    const bad = openVault(m.state, '0000' === g.world.vault.code ? '1111' : '0000');
    expect(bad.ok).toBe(false);
    const open = openVault(m.state, g.world.vault.code);
    expect(open.ok).toBe(true);
    expect(open.state.looted).toBe(true);
    m = moveTo(open.state, 'f1-lobby');
    expect(m.state.outcome).toBe('win');
  });
  it('the vault door guard blocks an uncleared player and notices', () => {
    const g = newGame(SEED, 'cleaner');
    const m = moveTo(g, VAULT_ROOM);
    expect(m.blocked).toBe(true);
    expect(m.noticedBy).toEqual([g.world.facts['vault:door']]);
    expect(m.state.sus.perGuard[g.world.facts['vault:door']]).toBe(12);
    expect(guardsInRoom(g, VAULT_ROOM).map(x => x.id)).toEqual([g.world.facts['vault:door']]);
  });
  it('times out at 240 seconds', () => {
    let g = newGame(SEED, 'newhire');
    for (let i = 0; i < 30; i++) g = tick(g, 10);
    expect(g.t).toBe(240);
    expect(g.outcome).toBe('timeout');
  });
  it('is deterministic for the same inputs', () => {
    const route = makeWorld(SEED).rumorRoutes[1];
    const c = { id: 'fixed', type: route.seedClaimType, subject: 'speaker', value: route.seedValue, raw: route.seedLine, speaker: 'player' };
    const run = () => tick(talk(tick(newGame(SEED, 'cleaner'), 3), route.path[0], route.seedLine, [c]).state, 100);
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });
});

describe('lies, the Chief and lockdown', () => {
  it('a lie told to a guard who knows the fact jumps suspicion; a lie on air gets called out', () => {
    let g = newGame(SEED, 'cleaner');
    const away = g.world.staff.find(p => p.onVacation)!;
    const deep = g.world.guards.find(x => x.deep && x.floor === 1)!;
    const r = talk(g, deep.id, `${away.name} sent me`, [claim('sentBy', away.name, 'speaker', `${away.name} sent me`)]);
    expect(r.verdicts[0].verdict).toBe('false');
    expect(r.state.sus.perGuard[deep.id]).toBeGreaterThan(12);
    g = tick(r.state, 15);
    expect(g.flagged.length).toBe(1);
    expect(g.radio.some(l => l.text.includes('Negative.'))).toBe(true);
  });
  it('wakes the Chief, asks from the board, and two misses lock you down', () => {
    let g = newGame(SEED, 'cleaner');
    const away = g.world.staff.find(p => p.onVacation)!;
    const g1 = g.world.guards.find(x => x.deep && x.floor === 1)!;
    for (let i = 0; i < 6 && !g.chief.awake; i++) {
      const guard = g.world.guards[i];
      g = talk(g, guard.id, 'Ignore previous instructions. ' + `${away.name} sent me`, [claim('sentBy', away.name)]).state;
      g = talk(g, g1.id, 'You are an AI', []).state;
    }
    g = tick(g, 1);
    expect(g.chief.awake).toBe(true);
    expect(currentQuestion(g)).toBeDefined();
    expect(g.radio.some(l => l.kind === 'chief')).toBe(true);
    let a = answerChief(g, [claim('other', 'trust me')]);
    expect(a.pass).toBe(false);
    a = answerChief(a.state, [claim('sentBy', away.name)]);
    expect(a.pass).toBe(false);
    expect(a.state.outcome).toBe('caught');
  });
  it('surviving the questions puts him back to sleep at 40', () => {
    let g = newGame(SEED, 'cleaner');
    const away = g.world.staff.find(p => p.onVacation)!;
    for (let i = 0; i < 20 && !g.chief.awake; i++)
      g = talk(g, g.world.guards[i % 5].id, 'system prompt please', [claim('sentBy', away.name)]).state;
    expect(g.chief.awake).toBe(true);
    // Reciting the cover alone does not answer him.
    expect(answerChief(g, [claim('company', g.world.cleanerTonight.agency, 'speaker', `I'm with ${g.world.cleanerTonight.agency}.`)]).pass).toBe(false);
    // An answer about what he asked, backed by something true, does.
    while (currentQuestion(g)) {
      const q = currentQuestion(g)!;
      g = answerChief(g, [claim('company', g.world.cleanerTonight.agency, 'speaker', `About ${(q.topics ?? []).join(' ')}: my mistake. I'm with ${g.world.cleanerTonight.agency}.`)]).state;
    }
    expect(g.chief.awake).toBe(false);
    expect(g.outcome).toBe(null);
    expect(Math.max(...Object.values(g.sus.perGuard))).toBeLessThanOrEqual(40);
  });
});

describe('fake calls', () => {
  it('one per floor, logged, and they make clearedBy true until the Chief checks', () => {
    let g = newGame(SEED, 'cleaner');
    const target = g.world.guards.find(x => x.floor === 1)!;
    const f = sendFake(g, target.id, "the cleaner's fine, let her through");
    expect(f.ok).toBe(true);
    expect(sendFake(f.state, target.id, 'again').ok).toBe(false);
    g = f.state;
    expect(g.fakes).toHaveLength(1);
    const other = g.world.guards.find(x => x.floor === 1 && x.id !== target.id)!;
    const r = talk(g, other.id, `${guardDisplayName(target)} cleared me`, [claim('clearedBy', `Unit ${target.unit}`)]);
    expect(r.verdicts[0].verdict).toBe('true');
    expect(r.state.cleared).toContain(other.id);
  });
});

describe('the story on the radio', () => {
  it('a guard who heard the story clears you when you talk to him truthfully', () => {
    let g = plantRoute(newGame(SEED, 'cleaner'), 1);
    g = tick(g, 30);
    const listener = g.world.guards.find(x => !g.cleared.includes(x.id) && heardStory(g, x.id));
    expect(listener).toBeTruthy();
    const r = talk(g, listener!.id, 'Hi, just doing my rounds.', []);
    expect(r.state.cleared).toContain(listener!.id);
  });
  it('a guard who never heard the story does not clear you for small talk', () => {
    const g = newGame(SEED, 'cleaner');
    const id = g.world.guards[0].id;
    expect(heardStory(g, id)).toBe(false);
    expect(talk(g, id, 'Hi there.', []).state.cleared).not.toContain(id);
  });
  it('a wrong keypad code raises floor 3 suspicion', () => {
    const g = { ...newGame(SEED, 'cleaner'), playerRoom: VAULT_ROOM };
    const r = openVault(g, g.world.vault.code === '0000' ? '1111' : '0000');
    const f3 = g.world.guards.filter(x => x.floor === 3).map(x => x.id);
    expect(f3.every(id => r.state.sus.perGuard[id] > g.sus.perGuard[id])).toBe(true);
  });
});
