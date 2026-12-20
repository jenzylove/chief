import { describe, it, expect } from 'vitest';
import { makeWorld, shouldWake, buildBoard, gradeAnswer, reportOnAir, newSuspicion, type FakeCall, type RadioLine } from '../src/engine/index.ts';
import { claim, SEED } from './helpers.ts';

const w = makeWorld(SEED);
const away = w.staff.find(p => p.onVacation)!;
const g = w.guards[0];

describe('shouldWake', () => {
  it('wakes at building 70 or any guard 90', () => {
    const s = newSuspicion(w);
    expect(shouldWake(s)).toBe(false);
    expect(shouldWake({ ...s, building: 70 })).toBe(true);
    expect(shouldWake({ perGuard: { ...s.perGuard, [g.id]: 90 }, building: 18 })).toBe(true);
    expect(shouldWake({ perGuard: { ...s.perGuard, [g.id]: 89 }, building: 69 })).toBe(false);
  });
});

describe('buildBoard', () => {
  it('pins false lines, fake calls and mismatched stories', () => {
    const lie = claim('sentBy', away.name, 'speaker', `${away.name} sent me`);
    const a = claim('company', 'Apex Pest Control', 'speaker', "I'm with Apex Pest Control");
    const b = claim('company', 'Northgate Insurance', 'speaker', "I'm with Northgate Insurance");
    const radio: RadioLine[] = [reportOnAir(w, g, [lie], 5), reportOnAir(w, w.guards[1], [a], 10), reportOnAir(w, w.guards[2], [b], 20)];
    const fake: FakeCall = { id: 'fake1-u1', t: 30, asUnit: w.guards[4].id, text: 'she is cleared', floor: 1 };
    radio.push({ id: fake.id, t: 30, from: fake.asUnit, text: 'x', kind: 'fake', claimIds: [], version: 0, heardBy: [] });
    const board = buildBoard(w, radio, [lie, a, b], [fake]);
    expect(board.some(i => i.factKey === `vacation:${away.name}` && i.lineIds.includes(radio[0].id))).toBe(true);
    expect(board.some(i => i.factKey === 'fake:fake1-u1')).toBe(true);
    expect(board.some(i => i.factKey === 'story:company')).toBe(true);
  });
  it('is empty for an honest night', () => {
    expect(buildBoard(w, [reportOnAir(w, g, [claim('other', 'nice rain')], 1)], [], [])).toEqual([]);
  });
});

describe('gradeAnswer', () => {
  const item = { lineIds: [], contradiction: 'x', factKey: `vacation:${away.name}` };
  it('fails on silence, lies, and uncheckable answers', () => {
    expect(gradeAnswer(w, item, [], []).pass).toBe(false);
    expect(gradeAnswer(w, item, [claim('sentBy', away.name)], []).pass).toBe(false);
    expect(gradeAnswer(w, item, [claim('other', 'trust me')], []).pass).toBe(false);
  });
  it('passes on a true claim with no false ones', () => {
    expect(gradeAnswer(w, item, [claim('company', w.cleanerTonight.agency)], []).pass).toBe(true);
  });
  it('a fake call no longer counts once the Chief has the fake log', () => {
    const fake: FakeCall = { id: 'f1', t: 5, asUnit: g.id, text: "she's cleared", floor: g.floor };
    const radio: RadioLine[] = [{ id: 'f1', t: 5, from: g.id, text: `Unit ${g.unit}: she's cleared`, kind: 'fake', claimIds: [], version: 0, heardBy: [] }];
    const r = gradeAnswer(w, { lineIds: ['f1'], contradiction: 'fake', factKey: 'fake:f1' }, [claim('clearedBy', `Unit ${g.unit}`)], [fake], radio);
    expect(r.pass).toBe(false);
  });
});
