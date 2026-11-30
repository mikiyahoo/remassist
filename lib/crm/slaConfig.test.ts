import { describe, expect, it } from 'vitest';
import {
  ClientSla, activeSlots, formatSeconds, inCoverage, readClientSla, slotInstances, slotMinutes, speedToLead,
  uptimeMinutes, wallParts, wallToUtc, weeklyHours,
} from './slaConfig';

/* A two-shift weekday roster plus one weekend shift, in New York time. */
const sla = ClientSla.parse({
  enabled: true,
  timezone: 'America/New_York',
  roster: [
    { id: 'a', label: 'Weekday day', days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00', userId: 'u1' },
    { id: 'b', label: 'Weekday evening', days: [1, 2, 3, 4, 5], start: '17:00', end: '21:00', userId: 'u2' },
    { id: 's', label: 'Saturday', days: [6], start: '09:00', end: '21:00', userId: 'u2' },
  ],
});

describe('client SLA settings', () => {
  it('defaults to off with neutral values, and rejects nonsense', () => {
    const d = readClientSla(undefined);
    expect(d).toMatchObject({ enabled: false, timezone: 'UTC', commissionCents: 0, creditPerPointPct: 0, roster: [] });
    expect(readClientSla({ sla: { timezone: 'Mars/Olympus' } }).timezone).toBe('UTC');
    expect(ClientSla.safeParse({ targetSec: 300, limitSec: 120 }).success).toBe(false);
  });
  it('counts weekly hours, including shifts past midnight', () => {
    expect(weeklyHours(sla)).toBe(72);
    expect(slotMinutes({ start: '22:00', end: '02:00' })).toBe(240);
  });
});

describe('wall clock in the SLA zone', () => {
  it('converts across EST and EDT', () => {
    expect(wallToUtc('America/New_York', 2026, 12, 1, 9).toISOString()).toBe('2026-12-01T14:00:00.000Z');
    expect(wallToUtc('America/New_York', 2026, 7, 1, 9).toISOString()).toBe('2026-07-01T13:00:00.000Z');
    expect(wallParts(new Date('2026-12-01T14:00:00Z'), 'America/New_York')).toMatchObject({ hour: 9, weekday: 2 });
  });
});

describe('roster coverage', () => {
  it('knows which shift is on', () => {
    // Tue 1 Dec 2026, 10:00 ET
    expect(activeSlots(sla, new Date('2026-12-01T15:00:00Z')).map((x) => x.slot.id)).toEqual(['a']);
    // Tue 18:00 ET
    expect(activeSlots(sla, new Date('2026-12-01T23:00:00Z')).map((x) => x.slot.id)).toEqual(['b']);
    // Tue 22:00 ET: nobody scheduled
    expect(inCoverage(sla, new Date('2026-12-02T03:00:00Z'))).toBe(false);
    // Sunday: no shift
    expect(inCoverage(sla, new Date('2026-12-06T15:00:00Z'))).toBe(false);
  });
  it('lists shift instances in a range', () => {
    const week = slotInstances(sla, new Date('2026-11-30T05:00:00Z'), new Date('2026-12-07T05:00:00Z'));
    expect(week).toHaveLength(11);
  });
  it('measures uptime as connected share of scheduled minutes', () => {
    // Tue 1 Dec, 9:00–17:00 ET scheduled; agent online 9:00–16:00 ET.
    const from = new Date('2026-12-01T14:00:00Z');
    const to = new Date('2026-12-01T22:00:00Z');
    const u = uptimeMinutes(sla, [{ start: new Date('2026-12-01T13:50:00Z'), end: new Date('2026-12-01T21:00:00Z') }], from, to);
    expect(u).toEqual({ scheduled: 480, connected: 420 });
  });
});

describe('speed to lead', () => {
  it('compares the first dial with the target and the limit', () => {
    const at = new Date('2026-12-01T15:00:00Z');
    expect(speedToLead(sla, at, new Date('2026-12-01T15:01:30Z'))).toEqual({ seconds: 90, withinTarget: true, withinLimit: true });
    expect(speedToLead(sla, at, new Date('2026-12-01T15:04:00Z'))).toEqual({ seconds: 240, withinTarget: false, withinLimit: true });
    expect(speedToLead(sla, at, null).seconds).toBeNull();
    expect(formatSeconds(45)).toBe('45 s');
    expect(formatSeconds(330)).toBe('5 min 30 s');
    expect(formatSeconds(7200)).toBe('2 h');
  });
});
