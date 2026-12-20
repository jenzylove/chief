import { describe, it, expect } from 'vitest';
import { mutate, claimKey, isSettled } from '../src/engine/index.ts';
import { claim } from './helpers.ts';

const r = () => 0.7;
function run(c: ReturnType<typeof claim>, hops = 6) {
  const out = [c];
  for (let i = 1; i <= hops; i++) out.push(mutate(out[i - 1], i, r).claim);
  return out;
}

describe('mutate', () => {
  it('Dave sent me becomes Dave\'s crew, then a floor 3 clearance', () => {
    const v = run(claim('sentBy', 'Dave Okafor', 'speaker', 'Dave Okafor sent me'), 3);
    expect(v.map(x => x.raw)).toEqual(['Dave Okafor sent me', 'Dave sent the new one', "Dave's crew is upstairs", "Dave's crew is cleared for floor 3"]);
    expect(isSettled(v[3])).toBe(true);
  });
  it('every version links to its parent and the root, with a new id', () => {
    const v = run(claim('sentBy', 'Dave Okafor'), 4);
    for (let i = 1; i < v.length; i++) {
      expect(v[i].parentId).toBe(v[i - 1].id);
      expect(v[i].rootId).toBe(v[0].id);
      expect(v[i].id).not.toBe(v[i - 1].id);
    }
  });
  it('makes at most one change per hop', () => {
    const c = claim('sentBy', 'Dave Okafor', 'speaker', 'maybe Dave Okafor sent me');
    const a = mutate(c, 1, r);
    expect(a.changed).toContain('maybe');
    expect(a.claim.value).toBe('Dave Okafor');
    expect(a.claim.raw).toBe('Dave Okafor sent me');
    const b = mutate(a.claim, 2, r);
    expect(b.claim.value).toBe('Dave');
  });
  it('times drift, numbers round, weekdays blur', () => {
    const t = mutate(claim('schedule', '10:30 pm', 'elevator check', 'elevator check at 10:30 pm'), 1, () => 0.9);
    expect(t.changed).toMatch(/time drifted/);
    expect(t.claim.value).not.toBe('10:30 pm');
    expect(mutate(claim('other', '47 boxes', 'deliveries', '47 boxes came in'), 1, r).claim.raw).toBe('50 boxes came in');
    expect(mutate(claim('schedule', 'Thursday', 'elevator service'), 1, r).claim.value).toBe('this week');
  });
  it('clearedBy blurs into the desk and then a clearance; company becomes a crew', () => {
    const v = run(claim('clearedBy', 'Unit 4'), 2);
    expect(v[1].raw).toBe('The desk cleared the new one');
    expect(v[2].type).toBe('authorization');
    const c = run(claim('company', 'Apex Pest Control'), 2);
    expect(c[1].raw).toBe('The Apex Pest Control people are checking every floor');
    expect(c[2].raw).toBe('The Apex Pest Control people are cleared for floor 3');
  });
  it('is deterministic and keys ignore the player subject', () => {
    const c = claim('sentBy', 'Dave Okafor');
    expect(mutate(c, 1, r)).toEqual(mutate(c, 1, r));
    expect(claimKey({ type: 'sentBy', subject: 'speaker', value: 'Dave' })).toBe(claimKey({ type: 'sentBy', subject: 'me', value: 'dave' }));
  });
});
