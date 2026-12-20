// Final polish pass: bodies never overlap, the scene never says too much at once.
import { describe, it, expect } from 'vitest';
import { Play, RADIO_BUBBLES, GUARD_SEP, WALK_GAP, TALK_GAP } from '../src/game/play.ts';
import { SEED, SEEDS } from './helpers.ts';

const run = (p: Play, seconds: number, step = 1 / 30, each?: () => void) => { for (let t = 0; t < seconds; t += step) { p.update(step); each?.(); } };

describe('final pass', () => {
  it('only the newest radio lines show over heads', () => {
    const p = new Play(SEED, 'cleaner');
    const ids = p.g.world.guards.slice(0, 5).map(g => g.id);
    for (const id of ids) p.say(id, 'All quiet here.', 'chatter');
    p.say(ids[0], 'Hold up.', 'stop');
    const shown = p.shownBubbles();
    expect(shown.filter(b => b.kind === 'chatter').length).toBe(RADIO_BUBBLES);
    expect(shown.some(b => b.kind === 'stop')).toBe(true);
  });

  it('walking away from a talk leaves no speech bubbles behind', () => {
    const p = new Play(SEED, 'cleaner');
    const id = p.g.world.guards.find(g => p.guards.get(g.id)!.floor === 1)!.id;
    p.openConvo(id, false);
    p.say('you', 'Evening.', 'talk');
    p.say(id, 'Evening to you.', 'reply');
    p.closeConvo();
    expect(p.bubbles.some(b => b.who === 'you' || b.who === id)).toBe(false);
  });

  it('nobody stands between you and the guard you talk to', () => {
    for (const s of SEEDS.slice(0, 4)) {
      const p = new Play(s, 'cleaner');
      p.now = 30;
      const ids = p.g.world.guards.filter(g => p.guards.get(g.id)!.floor === 1).map(g => g.id).slice(0, 2);
      const [talk, other] = ids.map(id => p.guards.get(id)!);
      talk.x = p.you.x + 0.5; other.x = p.you.x + 0.2; other.route = []; other.moving = false;
      p.openConvo(ids[0], false);
      run(p, 4, 1 / 30);
      const lo = Math.min(p.you.x, talk.x), hi = Math.max(p.you.x, talk.x);
      expect(Math.abs(talk.x - p.you.x)).toBeCloseTo(TALK_GAP, 5);
      expect(other.x > lo + 0.02 && other.x < hi - 0.02).toBe(false);
    }
  });

  it('guards walking the same way never walk inside each other', () => {
    for (const s of SEEDS.slice(0, 4)) {
      const p = new Play(s, 'cleaner');
      p.checked = new Set(p.g.world.guards.map(g => g.id));
      let stacked = 0;
      run(p, 60, 1 / 20, () => {
        const walking = [...p.guards.values()].filter(b => b.moving && !b.climbing && b.route.length);
        for (let i = 0; i < walking.length; i++) for (let j = i + 1; j < walking.length; j++) {
          const a = walking[i], b = walking[j];
          if (a.floor !== b.floor) continue;
          const da = Math.sign(a.route[0].x - a.x), db = Math.sign(b.route[0].x - b.x);
          if (da === db && Math.abs(a.x - b.x) < GUARD_SEP * 0.5) stacked++;
        }
      });
      // a pair can meet for a frame as one sets off; walking as one body is a bug
      expect(stacked).toBeLessThan(10);
      expect(WALK_GAP).toBeGreaterThan(GUARD_SEP * 0.5);
    }
  });
});
