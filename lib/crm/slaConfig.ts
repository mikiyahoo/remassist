import { z } from 'zod';

/**
 * Per-customer SLA settings — pure and unit-tested.
 *
 * Any customer engagement can carry a service-level agreement: when its
 * coverage runs (in the customer's own time zone), how fast a new lead must
 * be called, what uptime is promised and what credit applies when it is
 * missed, the per-meeting commission, and the shift roster that staffs it.
 * Stored on the engagement row (custom.sla); nothing here is specific to one
 * client. Reads and writes are in slaClientData.ts.
 */

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export const RosterSlot = z.object({
  id: z.string().min(1).max(40),
  label: z.string().trim().min(1, 'Give every shift a name.').max(60),
  /** 0 = Sunday … 6 = Saturday, in the SLA's time zone. */
  days: z.array(z.number().int().min(0).max(6)).min(1, 'Every shift needs at least one day.').max(7),
  start: z.string().regex(HHMM, 'Times are HH:MM, 24-hour.'),
  end: z.string().regex(HHMM, 'Times are HH:MM, 24-hour.'),
  /** Who works it; null = not yet assigned. */
  userId: z.string().max(100).nullable(),
});
export type RosterSlot = z.infer<typeof RosterSlot>;

export const ClientSla = z.object({
  enabled: z.boolean().default(false),
  /** IANA zone the coverage and roster are written in, e.g. America/New_York. */
  timezone: z.string().min(1).max(64).default('UTC').refine(isValidTimeZone, 'Choose a valid time zone.'),
  /** Call a new lead within this many seconds (target) … */
  targetSec: z.number().int().min(10).max(86_400).default(120),
  /** … and never later than this (the SLA limit). */
  limitSec: z.number().int().min(10).max(86_400).default(300),
  /** Share of eligible leads that must be called within the limit, per month. */
  compliancePct: z.number().min(0).max(100).default(90),
  /** Promised share of scheduled minutes staffed and connected, per month. */
  uptimePct: z.number().min(0).max(100).default(98),
  /** Credit per full point below the uptime promise, as % of the month's base fee. */
  creditPerPointPct: z.number().min(0).max(100).default(0),
  creditCapPct: z.number().min(0).max(100).default(0),
  /** Paid per completed meeting booked by an agent; 0 = no commission. */
  commissionCents: z.number().int().min(0).max(1_000_000).default(0),
  /** Repeat bookings for the same lead within this many days count once. */
  dedupeDays: z.number().int().min(0).max(365).default(30),
  /** More than this many leads in one limit window while on a call: excluded. */
  burstMax: z.number().int().min(0).max(100).default(2),
  /** A coverage gap longer than this many minutes is a critical incident. */
  gapMinutes: z.number().int().min(1).max(240).default(15),
  roster: z.array(RosterSlot).max(40).default([]),
  /** Trained stand-ins who can clock into any shift. */
  benchUserIds: z.array(z.string().max(100)).max(20).default([]),
}).refine((v) => v.limitSec >= v.targetSec, { message: 'The limit cannot be shorter than the target.', path: ['limitSec'] });
export type ClientSla = z.infer<typeof ClientSla>;

export function readClientSla(custom: Record<string, unknown> | null | undefined): ClientSla {
  const parsed = ClientSla.safeParse(custom?.sla ?? {});
  return parsed.success ? parsed.data : ClientSla.parse({});
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/* ── wall clock in any time zone ──────────────────────────────────────────── */

export interface WallParts { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number }

const formatters = new Map<string, Intl.DateTimeFormat>();
const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function wallParts(date: Date, tz: string): WallParts {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    });
    formatters.set(tz, f);
  }
  const parts = f.formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const hour = Number(get('hour'));
  return {
    year: Number(get('year')), month: Number(get('month')), day: Number(get('day')),
    hour: hour === 24 ? 0 : hour, minute: Number(get('minute')), second: Number(get('second')),
    weekday: WEEKDAYS[get('weekday')] ?? 0,
  };
}

/** A wall-clock time in `tz` as a UTC instant (exact across DST changes). */
export function wallToUtc(tz: string, year: number, month: number, day: number, hour: number, minute = 0): Date {
  const desired = Date.UTC(year, month - 1, day, hour, minute, 0);
  let utc = desired;
  for (let i = 0; i < 3; i++) {
    const p = wallParts(new Date(utc), tz);
    const diff = desired - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    if (diff === 0) break;
    utc += diff;
  }
  return new Date(utc);
}

const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Minutes a slot lasts; a slot ending at or before its start runs past midnight. */
export function slotMinutes(slot: Pick<RosterSlot, 'start' | 'end'>): number {
  const len = toMinutes(slot.end) - toMinutes(slot.start);
  return len > 0 ? len : len + 24 * 60;
}

/** Weekly scheduled hours across the roster. */
export function weeklyHours(sla: Pick<ClientSla, 'roster'>): number {
  return Math.round((sla.roster.reduce((n, s) => n + slotMinutes(s) * s.days.length, 0) / 60) * 10) / 10;
}

export interface SlotInstance { slot: RosterSlot; start: Date; end: Date }

/** Every scheduled shift that overlaps [from, to), as real instants. */
export function slotInstances(sla: Pick<ClientSla, 'roster' | 'timezone'>, from: Date, to: Date): SlotInstance[] {
  const out: SlotInstance[] = [];
  /* Walk calendar days in the SLA zone, one day before `from` so overnight shifts are caught. */
  const first = wallParts(new Date(from.getTime() - 86_400_000), sla.timezone);
  for (let i = 0; ; i++) {
    const day = new Date(Date.UTC(first.year, first.month - 1, first.day + i));
    const y = day.getUTCFullYear(), m = day.getUTCMonth() + 1, d = day.getUTCDate();
    const dayStart = wallToUtc(sla.timezone, y, m, d, 0, 0);
    if (dayStart >= to) break;
    for (const slot of sla.roster) {
      if (!slot.days.includes(day.getUTCDay())) continue;
      const start = wallToUtc(sla.timezone, y, m, d, Number(slot.start.slice(0, 2)), Number(slot.start.slice(3, 5)));
      const end = new Date(start.getTime() + slotMinutes(slot) * 60_000);
      if (end > from && start < to) out.push({ slot, start, end });
    }
    if (i > 400) break;
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** Shifts running at `at` (usually one; two during a handoff overlap). */
export function activeSlots(sla: Pick<ClientSla, 'roster' | 'timezone'>, at: Date): SlotInstance[] {
  return slotInstances(sla, at, new Date(at.getTime() + 1)).filter((x) => x.start <= at && x.end > at);
}

/** True when any shift is scheduled at `at` — the SLA's coverage hours. */
export function inCoverage(sla: Pick<ClientSla, 'roster' | 'timezone'>, at: Date): boolean {
  return activeSlots(sla, at).length > 0;
}

/**
 * Scheduled vs connected minutes over [from, to). Coverage is the union of
 * the roster's shifts (an overlap counts once); connected is the part of that
 * coverage during which at least one agent session was live.
 */
export function uptimeMinutes(
  sla: Pick<ClientSla, 'roster' | 'timezone'>,
  sessions: Array<{ start: Date; end: Date }>,
  from: Date,
  to: Date,
): { scheduled: number; connected: number } {
  const merge = (xs: Array<[number, number]>) => {
    const sorted = xs.filter(([a, b]) => b > a).sort((a, b) => a[0] - b[0]);
    const out: Array<[number, number]> = [];
    for (const [a, b] of sorted) {
      const last = out[out.length - 1];
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else out.push([a, b]);
    }
    return out;
  };
  const clip = (a: number, b: number): [number, number] => [Math.max(a, from.getTime()), Math.min(b, to.getTime())];
  const coverage = merge(slotInstances(sla, from, to).map((x) => clip(x.start.getTime(), x.end.getTime())));
  const live = merge(sessions.map((s) => clip(s.start.getTime(), s.end.getTime())));
  let scheduled = 0;
  let connected = 0;
  for (const [a, b] of coverage) {
    scheduled += b - a;
    for (const [c, d] of live) connected += Math.max(0, Math.min(b, d) - Math.max(a, c));
  }
  return { scheduled: Math.round(scheduled / 60_000), connected: Math.round(connected / 60_000) };
}

/** Speed-to-lead for one lead: seconds to first dial, and whether it met the target and limit. */
export function speedToLead(sla: Pick<ClientSla, 'targetSec' | 'limitSec'>, receivedAt: Date, firstDialAt: Date | null) {
  if (!firstDialAt) return { seconds: null, withinTarget: false, withinLimit: false };
  const seconds = Math.max(0, Math.round((firstDialAt.getTime() - receivedAt.getTime()) / 1000));
  return { seconds, withinTarget: seconds <= sla.targetSec, withinLimit: seconds <= sla.limitSec };
}

/** "2 min", "5 min 30 s", "45 s". */
export function formatSeconds(sec: number): string {
  if (sec < 60) return `${sec} s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
  }
  return s ? `${m} min ${s} s` : `${m} min`;
}

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
