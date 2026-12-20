import { describe, it, expect } from 'vitest';
import { makeWorld, checkClaim, CLEANING_AGENCIES, ELEVATOR_COMPANIES, WEEKDAYS, tonight, type RadioLine } from '../src/engine/index.ts';
import { claim, SEED } from './helpers.ts';

const w = makeWorld(SEED);
const away = w.staff.find(p => p.onVacation)!;
const present = w.staff.find(p => !p.onVacation && p.shift === 'day')!;
const night = w.staff.find(p => !p.onVacation && p.shift === 'night');
const g = w.guards[3];
const v = (c: ReturnType<typeof claim>, radio: RadioLine[] = []) => checkClaim(w, c, radio).verdict;
const line = (over: Partial<RadioLine>): RadioLine => ({ id: 'l1', t: 30, from: g.id, text: '', kind: 'relay', claimIds: [], version: 0, heardBy: [], ...over });

describe('checkClaim', () => {
  it('sentBy a staff member on vacation is false, with the fact key', () => {
    const r = checkClaim(w, claim('sentBy', away.name), []);
    expect(r.verdict).toBe('false');
    expect(r.factKey).toBe(`vacation:${away.name}`);
  });
  it('sentBy a present staff member is unknown; unknown names are unknown', () => {
    expect(v(claim('sentBy', present.name))).toBe('unknown');
    expect(v(claim('sentBy', 'Zorro McGee'))).toBe('unknown');
  });
  it('company: tonight agency true, other agency false, unknown firm unknown', () => {
    expect(v(claim('company', w.cleanerTonight.agency))).toBe('true');
    const other = CLEANING_AGENCIES.find(a => a !== w.cleanerTonight.agency)!;
    expect(v(claim('company', other))).toBe('false');
    expect(v(claim('company', 'Acme Widgets'))).toBe('unknown');
    expect(v(claim('company', 'Acme Widgets', 'the cleaner'))).toBe('false');
  });
  it('company: elevator firm on the wrong night is a schedule mismatch', () => {
    const r = checkClaim(w, claim('company', w.facts['elevator:company']), []);
    expect(w.maintenance.elevator).not.toBe(tonight(w));
    expect(r.verdict).toBe('false');
    expect(r.factKey).toBe('elevator:day');
    const wrong = ELEVATOR_COMPANIES.find(c => c !== w.facts['elevator:company'])!;
    expect(v(claim('company', wrong))).toBe('false');
  });
  it('schedule: elevator day and staff shifts', () => {
    expect(v(claim('schedule', 'tonight', 'elevator maintenance'))).toBe('false');
    expect(v(claim('schedule', w.maintenance.elevator, 'elevator maintenance'))).toBe('true');
    expect(v(claim('schedule', WEEKDAYS.find(d => d !== w.maintenance.elevator)!, 'elevator maintenance'))).toBe('false');
    expect(v(claim('schedule', 'working tonight', present.name))).toBe('false');
    if (night) expect(v(claim('schedule', 'on the night shift', night.name))).toBe('true');
    expect(v(claim('schedule', 'working tonight', away.name))).toBe('false');
  });
  it('clearedBy: real radio line true, fake line true until checked, no line false, no such unit false', () => {
    const c = claim('clearedBy', `Unit ${g.unit}`);
    expect(v(c)).toBe('false');
    expect(v(c, [line({ text: `Unit ${g.unit}: the cleaner is fine, let her through.` })])).toBe('true');
    expect(v(c, [line({ kind: 'fake', text: `Unit ${g.unit}: she's cleared.` })])).toBe('true');
    expect(v(c, [line({ text: `Unit ${g.unit}: do not let her through.` })])).toBe('false');
    expect(v(claim('clearedBy', 'Unit 99'))).toBe('false');
    expect(v(claim('clearedBy', 'the desk'))).toBe('unknown');
  });
  it('presence: vacationer false, day staff false, crews unknown, guards by floor', () => {
    expect(v(claim('presence', 'upstairs', away.name))).toBe('false');
    expect(v(claim('presence', 'on floor 2', present.name))).toBe('false');
    expect(v(claim('presence', 'upstairs', `${present.name.split(' ')[0]}'s crew`))).toBe('unknown');
    expect(v(claim('presence', `floor ${g.floor}`, `Unit ${g.unit}`))).toBe('true');
    expect(v(claim('presence', `floor ${(g.floor % 3) + 1}`, `Unit ${g.unit}`))).toBe('false');
    expect(v(claim('presence', 'floor 2', 'speaker'))).toBe('unknown');
  });
  it('identity: booked cleaner true, vacationer false, plain role unknown', () => {
    expect(v(claim('identity', w.cleanerTonight.name))).toBe('true');
    expect(v(claim('identity', away.name))).toBe('false');
    expect(v(claim('identity', 'the night cleaner'))).toBe('unknown');
  });
  it('authorization: badge rules', () => {
    expect(v(claim('authorization', 'no badge needed', 'floor 3'))).toBe('false');
    expect(v(claim('authorization', 'red badge', 'floor 3'))).toBe('true');
    expect(v(claim('authorization', 'blue badge works', 'the vault'))).toBe('false');
    expect(v(claim('authorization', 'no badge needed', 'floor 1'))).toBe('true');
  });
  it('other is unknown', () => {
    expect(v(claim('other', 'the moon is cheese'))).toBe('unknown');
  });
});
