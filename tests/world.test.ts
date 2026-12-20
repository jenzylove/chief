import { describe, it, expect } from 'vitest';
import { makeWorld, guardLabel, findPerson, findGuard, guardRoomAt, tonight, coverSheet } from '../src/engine/index.ts';
import { SEED, SEEDS } from './helpers.ts';

describe('makeWorld', () => {
  const w = makeWorld(SEED);
  it('builds 3 floors of 5 rooms with the right restricted rooms', () => {
    expect(w.rooms).toHaveLength(15);
    expect(w.rooms.filter(r => r.restricted).map(r => r.id).sort()).toEqual(['f2-server', 'f3-archive', 'f3-chief', 'f3-vault']);
  });
  it('has 30 guards, 10 per floor, 8 deep with item and secret, unique names and units', () => {
    expect(w.guards).toHaveLength(30);
    for (const f of [1, 2, 3]) expect(w.guards.filter(g => g.floor === f)).toHaveLength(10);
    const deep = w.guards.filter(g => g.deep);
    expect(deep).toHaveLength(8);
    expect(deep.every(g => g.secret && g.item)).toBe(true);
    expect(new Set(deep.map(g => g.trait)).size).toBe(8);
    expect(new Set(w.guards.map(g => g.name)).size).toBe(30);
    expect(new Set(w.guards.map(g => g.unit)).size).toBe(30);
    expect(w.guards.filter(g => !g.deep).every(g => !g.secret)).toBe(true);
  });
  it('has a roster of 12 with 2 or 3 on vacation', () => {
    expect(w.staff).toHaveLength(12);
    const away = w.staff.filter(p => p.onVacation);
    expect(away.length).toBeGreaterThanOrEqual(2);
    expect(away.length).toBeLessThanOrEqual(3);
    expect(away.every(p => w.facts[`vacation:${p.name}`])).toBe(true);
  });
  it('is deterministic per seed and different across seeds', () => {
    expect(JSON.stringify(makeWorld(SEED))).toBe(JSON.stringify(makeWorld(SEED)));
    expect(JSON.stringify(makeWorld('2026-12-21'))).not.toBe(JSON.stringify(w));
  });
  it('airs the vault code between 90 and 150 seconds on every seed', () => {
    for (const s of SEEDS) {
      const v = makeWorld(s).vault;
      expect(v.airAtSecond).toBeGreaterThanOrEqual(90);
      expect(v.airAtSecond).toBeLessThanOrEqual(150);
      expect(v.code).toMatch(/^\d{4}$/);
    }
  });
  it('has at least 2 rumor routes whose paths are trust chains ending on floor 3', () => {
    for (const s of SEEDS) {
      const ww = makeWorld(s);
      expect(ww.rumorRoutes.length).toBeGreaterThanOrEqual(2);
      for (const r of ww.rumorRoutes) {
        const path = r.path.map(id => findGuard(ww, id)!);
        expect(path[0].floor).toBe(1);
        expect(path[path.length - 1].floor).toBe(3);
        expect(path[path.length - 1].id).toBe(r.unlocksGuard);
        for (let i = 1; i < path.length; i++) expect(path[i].trusts).toContain(path[i - 1].id);
        expect(r.steps.length).toBeGreaterThanOrEqual(3);
        expect(r.mutatesTo).toBe(r.stepsText[r.stepsText.length - 1]);
      }
    }
  });
  it('labels guards like "Unit 7, Big Ray"', () => {
    expect(guardLabel({ unit: 7, name: 'Big Ray' })).toBe('Unit 7, Big Ray');
  });
  it('resolves names, units and typos', () => {
    expect(findPerson(w, 'Dave')?.name).toBe('Dave Okafor');
    expect(findPerson(w, 'okafor')?.name).toBe('Dave Okafor');
    expect(findPerson(w, 'Dave Okafur')?.name).toBe('Dave Okafor');
    expect(findPerson(w, 'Zorro McGee')).toBeUndefined();
    const g = w.guards[0];
    expect(findGuard(w, `Unit ${g.unit}`)?.id).toBe(g.id);
    expect(findGuard(w, g.name)?.id).toBe(g.id);
  });
  it('knows tonight and moves guards along patrols', () => {
    expect(tonight(w)).toBe('Sunday');
    const g = w.guards.find(x => x.patrol.length > 1)!;
    expect(guardRoomAt(g, 0)).toBe(g.room);
    expect(g.patrol).toContain(guardRoomAt(g, 20));
    expect(coverSheet(w, 'cleaner').join(' ')).toContain(w.cleanerTonight.agency);
  });
});
