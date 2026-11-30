import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { agentSessions, appointments, clientLeads, companies, engagements, slaIncidents, users } from '@/db/schema';
import { logActivity, recordEvent } from './events';
import { ClientSla, activeSlots, inCoverage, readClientSla, speedToLead, wallParts, wallToUtc } from './slaConfig';
import type { WorkspaceId } from './workspace';

/**
 * Per-customer SLA work: the settings stored on each engagement, agents'
 * shifts on the agent desk, and the customer leads they work. The rules are
 * in slaConfig.ts (pure, tested).
 */

type Tx = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

function fail(message: string): never {
  throw new Error(message);
}

/* ── settings ─────────────────────────────────────────────────────────────── */

/** Customers (onboarding or active) whose engagement has an SLA switched on. */
export async function slaCustomers(ws: WorkspaceId) {
  const rows = await getDb()
    .select({ id: engagements.id, title: engagements.title, companyName: companies.name, custom: engagements.custom, monthlyValueCents: engagements.monthlyValueCents })
    .from(engagements)
    .leftJoin(companies, eq(companies.id, engagements.companyId))
    .where(and(eq(engagements.workspaceId, ws), inArray(engagements.status, ['onboarding', 'active']), isNull(engagements.archivedAt)))
    .orderBy(asc(companies.name));
  return rows
    .map((r) => ({ id: r.id, title: r.title, name: r.companyName ?? r.title, sla: readClientSla(r.custom), monthlyValueCents: r.monthlyValueCents }))
    .filter((r) => r.sla.enabled);
}

export async function engagementSla(ws: WorkspaceId, engagementId: string) {
  const [row] = await getDb().select({ custom: engagements.custom, title: engagements.title, companyName: companies.name })
    .from(engagements).leftJoin(companies, eq(companies.id, engagements.companyId))
    .where(and(eq(engagements.workspaceId, ws), eq(engagements.id, engagementId))).limit(1);
  return row ? { sla: readClientSla(row.custom), name: row.companyName ?? row.title } : null;
}

export async function saveEngagementSla(tx: Tx, ws: WorkspaceId, engagementId: string, sla: ClientSla, actorId: string) {
  const [e] = await tx.select({ custom: engagements.custom }).from(engagements)
    .where(and(eq(engagements.workspaceId, ws), eq(engagements.id, engagementId))).for('update');
  if (!e) fail('That customer no longer exists.');
  await tx.update(engagements).set({ custom: { ...(e.custom ?? {}), sla }, updatedAt: new Date() }).where(eq(engagements.id, engagementId));
  await recordEvent(tx, { workspaceId: ws, type: 'engagement.updated', subjectType: 'engagement', subjectId: engagementId, actorId, payload: { sla: sla.enabled } });
  await logActivity(tx, {
    workspaceId: ws, type: 'system', engagementId, actorId,
    body: sla.enabled ? `SLA settings saved (${sla.roster.length} ${sla.roster.length === 1 ? 'shift' : 'shifts'} on the roster)` : 'SLA switched off',
  });
}

/* ── shifts ───────────────────────────────────────────────────────────────── */

/** The agent's open shift, if any, with the customer it is for. */
export async function openShift(ws: WorkspaceId, userId: string) {
  const [row] = await getDb()
    .select({ session: agentSessions, customerName: companies.name, engagementTitle: engagements.title })
    .from(agentSessions)
    .leftJoin(engagements, eq(engagements.id, agentSessions.engagementId))
    .leftJoin(companies, eq(companies.id, engagements.companyId))
    .where(and(eq(agentSessions.workspaceId, ws), eq(agentSessions.userId, userId), isNull(agentSessions.endedAt)))
    .orderBy(desc(agentSessions.startedAt)).limit(1);
  return row ? { ...row.session, customerName: row.customerName ?? row.engagementTitle ?? 'Customer' } : null;
}

/** Starts a shift on a customer's roster slot (closing any shift left open). */
export async function clockIn(ws: WorkspaceId, userId: string, engagementId: string, slotId: string) {
  return getDb().transaction(async (tx) => {
    const [e] = await tx.select({ custom: engagements.custom }).from(engagements)
      .where(and(eq(engagements.workspaceId, ws), eq(engagements.id, engagementId))).limit(1);
    if (!e) fail('That customer no longer exists.');
    const sla = readClientSla(e.custom);
    if (!sla.enabled) fail('This customer has no SLA switched on.');
    const slot = sla.roster.find((x) => x.id === slotId);
    if (!slot) fail('Choose a shift from the roster.');
    if (slot.userId !== userId && !sla.benchUserIds.includes(userId)) {
      fail('That shift is assigned to someone else. Ask the account manager to add you to the bench.');
    }
    const now = new Date();
    await tx.update(agentSessions).set({ endedAt: now })
      .where(and(eq(agentSessions.workspaceId, ws), eq(agentSessions.userId, userId), isNull(agentSessions.endedAt)));
    const [row] = await tx.insert(agentSessions).values({
      workspaceId: ws, userId, engagementId, slotLabel: slot.label, startedAt: now, lastHeartbeatAt: now,
    }).returning({ id: agentSessions.id });
    await logActivity(tx, { workspaceId: ws, type: 'system', engagementId, actorId: userId, body: `Clocked in: ${slot.label}` });
    return row.id;
  });
}

export async function clockOut(ws: WorkspaceId, userId: string, handoff: string | null) {
  return getDb().transaction(async (tx) => {
    const [s] = await tx.select().from(agentSessions)
      .where(and(eq(agentSessions.workspaceId, ws), eq(agentSessions.userId, userId), isNull(agentSessions.endedAt)))
      .orderBy(desc(agentSessions.startedAt)).limit(1).for('update');
    if (!s) fail('You are not clocked in.');
    const now = new Date();
    const [{ n }] = s.engagementId
      ? await tx.select({ n: sql<number>`count(*)::int` }).from(appointments)
        .where(and(eq(appointments.engagementId, s.engagementId), eq(appointments.bookedByUserId, userId), gte(appointments.createdAt, s.startedAt)))
      : [{ n: 0 }];
    await tx.update(agentSessions).set({ endedAt: now, handoffNotes: handoff, appointmentsBooked: n }).where(eq(agentSessions.id, s.id));
    if (s.engagementId) {
      await logActivity(tx, {
        workspaceId: ws, type: 'system', engagementId: s.engagementId, actorId: userId,
        body: `Clocked out: ${s.slotLabel ?? 'shift'} · ${n} ${n === 1 ? 'appointment' : 'appointments'} booked${handoff ? ` · Handoff: ${handoff}` : ''}`,
      });
    }
  });
}

/** Keeps the open shift alive; false when there is none (e.g. closed elsewhere). */
export async function heartbeat(ws: WorkspaceId, userId: string): Promise<boolean> {
  const rows = await getDb().update(agentSessions).set({ lastHeartbeatAt: new Date() })
    .where(and(eq(agentSessions.workspaceId, ws), eq(agentSessions.userId, userId), isNull(agentSessions.endedAt)))
    .returning({ id: agentSessions.id });
  return rows.length > 0;
}

/** Shifts (roster slots) this person may clock into, with the one running now first. */
export function shiftChoices(sla: ClientSla, userId: string, now = new Date()) {
  const mine = sla.roster.filter((s) => s.userId === userId || sla.benchUserIds.includes(userId));
  const running = new Set(activeSlots(sla, now).map((x) => x.slot.id));
  return mine.map((s) => ({ ...s, running: running.has(s.id) })).sort((a, b) => Number(b.running) - Number(a.running));
}

/* ── customer leads ───────────────────────────────────────────────────────── */

/**
 * Logs a lead an agent is about to work in the customer's CRM. Leads that
 * arrive outside the roster's hours are excluded from speed-to-lead
 * automatically (they are called at the start of the next shift).
 */
export async function logClientLead(ws: WorkspaceId, engagementId: string, externalRef: string, receivedAt: Date, userId: string) {
  return getDb().transaction(async (tx) => {
    const [e] = await tx.select({ custom: engagements.custom }).from(engagements)
      .where(and(eq(engagements.workspaceId, ws), eq(engagements.id, engagementId))).limit(1);
    if (!e) fail('That customer no longer exists.');
    const sla = readClientSla(e.custom);
    if (receivedAt.getTime() > Date.now() + 60_000) fail('The time received cannot be in the future.');
    const exclusion = inCoverage(sla, receivedAt) ? 'none' : 'after_hours';
    try {
      const [row] = await tx.insert(clientLeads).values({
        workspaceId: ws, engagementId, externalRef, receivedAt, exclusionReason: exclusion, loggedBy: userId,
      }).returning({ id: clientLeads.id });
      return row.id;
    } catch (err) {
      if (String((err as { code?: string })?.code) === '23505') fail('That lead is already logged.');
      throw err;
    }
  });
}

async function ownLead(ws: WorkspaceId, id: string) {
  const [l] = await getDb().select().from(clientLeads).where(and(eq(clientLeads.workspaceId, ws), eq(clientLeads.id, id))).limit(1);
  if (!l) fail('That lead no longer exists.');
  return l;
}

/** Records the first dial (only the first one counts for speed-to-lead). */
export async function markDialled(ws: WorkspaceId, id: string, userId: string) {
  const l = await ownLead(ws, id);
  if (l.firstDialAt) return;
  await getDb().update(clientLeads).set({ firstDialAt: new Date(), dialledBy: userId, updatedAt: new Date() }).where(eq(clientLeads.id, id));
}

export const EXCLUSIONS = ['none', 'after_hours', 'invalid_phone', 'burst', 'client_outage', 'maintenance'] as const;
export type Exclusion = (typeof EXCLUSIONS)[number];
export const EXCLUSION_LABELS: Record<Exclusion, string> = {
  none: 'Counts', after_hours: 'Arrived out of hours', invalid_phone: 'Missing or invalid number',
  burst: 'Arrived in a burst while on a call', client_outage: "Customer's system was down", maintenance: 'Agreed maintenance',
};

export async function setOutcome(ws: WorkspaceId, id: string, disposition: string | null, exclusion: Exclusion) {
  await ownLead(ws, id);
  await getDb().update(clientLeads).set({ disposition, exclusionReason: exclusion, updatedAt: new Date() }).where(eq(clientLeads.id, id));
}

export async function bookClientAppointment(ws: WorkspaceId, id: string, scheduledAt: Date, userId: string) {
  const l = await ownLead(ws, id);
  await getDb().transaction(async (tx) => {
    await tx.insert(appointments).values({
      workspaceId: ws, engagementId: l.engagementId, clientLeadId: l.id, bookedByUserId: userId,
      bookedByChannel: 'rem_agent', status: 'scheduled', scheduledAt, externalRef: l.externalRef,
    });
    await tx.update(clientLeads).set({ disposition: 'appointment_booked', updatedAt: new Date() }).where(eq(clientLeads.id, l.id));
  });
}

/** Leads logged for a customer in the last `hours`, newest first, with their appointment count. */
export async function deskLeads(ws: WorkspaceId, engagementId: string, hours = 24) {
  const since = new Date(Date.now() - hours * 3_600_000);
  return getDb()
    .select({
      lead: clientLeads,
      dialledByName: users.name,
      appointments: sql<number>`(select count(*)::int from ${appointments} a where a.client_lead_id = ${clientLeads.id})`,
    })
    .from(clientLeads)
    .leftJoin(users, eq(users.id, clientLeads.dialledBy))
    .where(and(eq(clientLeads.workspaceId, ws), eq(clientLeads.engagementId, engagementId), gte(clientLeads.receivedAt, since)))
    .orderBy(sql`${clientLeads.firstDialAt} is null desc`, desc(clientLeads.receivedAt))
    .limit(100);
}

/** Today (in the SLA's time zone) for one customer: leads, speed and bookings. */
export async function todayFigures(ws: WorkspaceId, engagementId: string, sla: ClientSla, now = new Date()) {
  const p = wallParts(now, sla.timezone);
  const start = wallToUtc(sla.timezone, p.year, p.month, p.day, 0, 0);
  const db = getDb();
  const [rows, [appts]] = await Promise.all([
    db.select({ receivedAt: clientLeads.receivedAt, firstDialAt: clientLeads.firstDialAt, exclusion: clientLeads.exclusionReason })
      .from(clientLeads)
      .where(and(eq(clientLeads.workspaceId, ws), eq(clientLeads.engagementId, engagementId), gte(clientLeads.receivedAt, start))),
    db.select({ n: sql<number>`count(*)::int` }).from(appointments)
      .where(and(eq(appointments.engagementId, engagementId), gte(appointments.createdAt, start))),
  ]);
  const eligible = rows.filter((r) => r.exclusion === 'none');
  const dialled = eligible.filter((r) => r.firstDialAt);
  const speeds = dialled.map((r) => speedToLead(sla, r.receivedAt, r.firstDialAt));
  const within = speeds.filter((x) => x.withinLimit).length;
  return {
    leads: rows.length,
    waiting: rows.filter((r) => !r.firstDialAt).length,
    avgSeconds: speeds.length ? Math.round(speeds.reduce((n, x) => n + (x.seconds ?? 0), 0) / speeds.length) : null,
    withinLimitPct: eligible.length ? Math.round((within / eligible.length) * 100) : null,
    appointments: appts?.n ?? 0,
  };
}

/* ── watchdog ─────────────────────────────────────────────────────────────── */

/** Leads that count, still not called past the customer's limit (last 24 hours). */
export async function overdueClientLeads(ws: WorkspaceId, engagementId: string, limitSec: number, now = new Date()) {
  return getDb().select({ id: clientLeads.id, externalRef: clientLeads.externalRef, receivedAt: clientLeads.receivedAt })
    .from(clientLeads)
    .where(and(
      eq(clientLeads.workspaceId, ws), eq(clientLeads.engagementId, engagementId), isNull(clientLeads.firstDialAt),
      eq(clientLeads.exclusionReason, 'none'),
      sql`${clientLeads.receivedAt} < ${new Date(now.getTime() - limitSec * 1000)}`,
      sql`${clientLeads.receivedAt} > ${new Date(now.getTime() - 86_400_000)}`,
    ))
    .orderBy(asc(clientLeads.receivedAt)).limit(20);
}

/** Agents clocked in for this customer with a heartbeat in the last `withinSec`. */
export async function connectedAgents(ws: WorkspaceId, engagementId: string, withinSec: number, now = new Date()) {
  const [row] = await getDb().select({ n: sql<number>`count(*)::int` }).from(agentSessions)
    .where(and(
      eq(agentSessions.workspaceId, ws), eq(agentSessions.engagementId, engagementId), isNull(agentSessions.endedAt),
      sql`${agentSessions.lastHeartbeatAt} > ${new Date(now.getTime() - withinSec * 1000)}`,
    ));
  return row?.n ?? 0;
}

/** Opens a critical incident for the customer unless one is already open. Returns true if it opened one. */
export async function openCoverageIncident(ws: WorkspaceId, engagementId: string, title: string, summary: string) {
  return getDb().transaction(async (tx) => {
    const [open] = await tx.select({ id: slaIncidents.id }).from(slaIncidents)
      .where(and(eq(slaIncidents.workspaceId, ws), eq(slaIncidents.engagementId, engagementId), eq(slaIncidents.severity, 'critical'), isNull(slaIncidents.resolvedAt)))
      .limit(1);
    if (open) return false;
    await tx.insert(slaIncidents).values({ workspaceId: ws, engagementId, severity: 'critical', title, summary });
    await logActivity(tx, { workspaceId: ws, type: 'system', engagementId, body: `Critical incident opened: ${title}` });
    return true;
  });
}
