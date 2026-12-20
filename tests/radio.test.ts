import { describe, it, expect } from 'vitest';
import { makeWorld, reportOnAir, relay, lieChain, shownChange, rng, directListeners, MAX_CARRIERS, type RadioLine } from '../src/engine/index.ts';
import { claim, SEED, SEEDS } from './helpers.ts';

const w = makeWorld(SEED);

describe('reportOnAir', () => {
  it('reports a claim as natural radio speech, version 0, relay kind', () => {
    const g = w.guards[2];
    const c = claim('sentBy', 'Dave Okafor', 'speaker', 'Dave sent me');
    const l = reportOnAir(w, g, [c], 12);
    expect(l.kind).toBe('relay');
    expect(l.version).toBe(0);
    expect(l.claimIds).toEqual([c.id]);
    expect(l.text).toBe(`${g.name}: The new one on the ${['', 'first', 'second', 'third'][g.floor]} floor says Dave Okafor sent them.`);
    expect(l.heardBy).toEqual(directListeners(w, g.id));
    const sameFloor = w.guards.filter(x => x.floor === g.floor && x.id !== g.id).map(x => x.id);
    for (const id of sameFloor) expect(l.heardBy).toContain(id);
    for (const t of w.guards.filter(x => x.trusts.includes(g.id))) expect(l.heardBy).toContain(t.id);
    expect(l.heardBy).not.toContain(g.id);
  });
});

function runChain(world: ReturnType<typeof makeWorld>, start: RadioLine, seed: string): RadioLine[] {
  const r = rng(seed);
  const all = [start];
  let cur: RadioLine[] = [start];
  while (cur.length) {
    const next = cur.flatMap(l => relay(world, l, l.t, r));
    all.push(...next);
    cur = next;
  }
  return all;
}

describe('relay', () => {
  it('a trusted guard repeats after 3 to 8 seconds, chain stops at 8 guards or sooner', () => {
    let longest = 0;
    for (const s of SEEDS) {
      const ww = makeWorld(s);
      for (const g of ww.guards.slice(0, 10)) {
        const lines = runChain(ww, reportOnAir(ww, g, [claim('other', 'the boiler is leaking')], 0), s + g.id);
        expect(lines.length).toBeLessThanOrEqual(MAX_CARRIERS);
        expect(new Set(lines.map(l => l.from)).size).toBe(lines.length);
        longest = Math.max(longest, lines.length);
        for (let i = 1; i < lines.length; i++) {
          const dt = lines[i].t - lines[i - 1].t;
          expect(dt).toBeGreaterThanOrEqual(3);
          expect(dt).toBeLessThanOrEqual(8);
          expect(ww.guards.find(x => x.id === lines[i].from)!.trusts).toContain(lines[i - 1].from);
          expect(lines[i].parentId).toBe(lines[i - 1].id);
          expect(lines[i].version).toBe(i);
        }
      }
    }
    expect(longest).toBeGreaterThan(2);
  });
  it('rumor routes follow their path and reach the final version', () => {
    for (const s of SEEDS) {
      const ww = makeWorld(s);
      for (const route of ww.rumorRoutes) {
        const g0 = ww.guards.find(g => g.id === route.path[0])!;
        const c = claim(route.seedClaimType, route.seedValue, 'speaker', route.seedLine);
        const lines = runChain(ww, reportOnAir(ww, g0, [c], 0), s);
        expect(lines.slice(0, route.path.length).map(l => l.from)).toEqual(route.path);
        expect(lines.some(l => l.claims![0].raw === route.mutatesTo)).toBe(true);
      }
    }
  });
  it('does not relay chatter, chief or code lines', () => {
    const l: RadioLine = { id: 'x', t: 0, from: w.guards[0].id, text: 'hi', kind: 'chatter', claimIds: [], version: 0, heardBy: [] };
    expect(relay(w, l, 0, rng(1))).toEqual([]);
  });
});

describe('lieChain', () => {
  it('returns the ordered chain for any version id', () => {
    const route = w.rumorRoutes[0];
    const g0 = w.guards.find(g => g.id === route.path[0])!;
    const c = claim(route.seedClaimType, route.seedValue, 'speaker', route.seedLine);
    const lines = runChain(w, reportOnAir(w, g0, [c], 0), 'z');
    const chainA = lieChain(lines, c.id);
    const chainB = lieChain(lines, lines[3].claimIds[0]);
    expect(chainA.map(h => h.lineId)).toEqual(lines.map(l => l.id));
    expect(chainB).toEqual(chainA);
    expect(chainA[0].unit).toBe(g0.name);
    expect(chainA.slice(1).some(h => h.change)).toBe(true);
    expect(lieChain(lines, 'nope')).toEqual([]);
  });
});

describe('shownChange', () => {
  const route = w.rumorRoutes[0];
  const g0 = w.guards.find(g => g.id === route.path[0])!;
  const c = claim(route.seedClaimType, route.seedValue, 'speaker', route.seedLine);
  const lines = runChain(w, reportOnAir(w, g0, [c], 0), 'z');
  it('keeps the note when the words on air changed', () => {
    const hop = lines.find(l => l.change && l.parentId)!;
    const parent = lines.find(l => l.id === hop.parentId)!;
    const words = (l: RadioLine) => l.text.replace(/^[^:]+:\s*(Heads up\. |Word is |Copy that\. |Passing it on\. |Just heard )?/i, '').toLowerCase();
    if (words(hop) !== words(parent)) expect(shownChange(lines, hop)).toBe(hop.change);
  });
  it('hides the note when a hop reads the same as the line it repeats', () => {
    const hop = lines.find(l => l.parentId && l.version >= 2)!;
    const parent = lines.find(l => l.id === hop.parentId)!;
    const same: RadioLine = { ...hop, id: 'same', claims: parent.claims!.map(x => ({ ...x })), change: 'the "tonight" dropped' };
    expect(shownChange([...lines, same], same)).toBe(null);
  });
  it('a line repeated word for word shows nothing', () => {
    expect(shownChange(lines, { ...lines[1], change: null })).toBe(null);
  });
});
