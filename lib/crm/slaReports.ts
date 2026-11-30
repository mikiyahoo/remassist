import { and, eq, gte, isNull, lt, or, sql } from 'drizzle-orm';
import { getDb } from '@/db';
import { agentSessions, appointments as apptTable, clientLeads } from '@/db/schema';
import type { WorkspaceId } from './workspace';
import { calculateUptimeRemedy, reconcileCommissionAppointments, type CommissionCandidate } from './sla';
import { speedToLead, uptimeMinutes, wallParts, wallToUtc, type ClientSla } from './slaConfig';

/**
 * SLA figures for one customer over a period, measured against that
 * customer's own terms and roster: speed to lead from the leads logged on the
 * agent desk, uptime from agents' shifts versus the roster, the credit owed
 * if uptime fell short, and the per-meeting commission. Used by the weekly
 * and monthly report jobs.
 */

export interface SlaCustomer { id: string; name: string; sla: ClientSla; monthlyValueCents: number }

export interface SlaPeriodFigures {
  customer: string;
  from: Date;
  to: Date;
  totalLeads: number;
  eligibleLeads: number;
  withinLimit: number;
  compliancePct: number | null;
  avgSeconds: number | null;
  appointmentsBooked: number;
  scheduledMinutes: number;
  connectedMinutes: number;
  uptimePct: number;
  creditCents: number;
  commissionCount: number;
  commissionCents: number;
  items: ReturnType<typeof reconcileCommissionAppointments>['items'];
}

export async function slaPeriodFigures(ws: WorkspaceId, c: SlaCustomer, from: Date, to: Date): Promise<SlaPeriodFigures> {
  const db = getDb();
  const [leadRows, apptRows, sessions] = await Promise.all([
    db.select({ receivedAt: clientLeads.receivedAt, firstDialAt: clientLeads.firstDialAt, exclusion: clientLeads.exclusionReason })
      .from(clientLeads)
      .where(and(eq(clientLeads.workspaceId, ws), eq(clientLeads.engagementId, c.id), gte(clientLeads.receivedAt, from), lt(clientLeads.receivedAt, to))),
    db.select({
      id: apptTable.id,
      leadId: sql<string>`coalesce(${apptTable.clientLeadId}::text, ${apptTable.leadId}::text, ${apptTable.id}::text)`,
      bookedByChannel: apptTable.bookedByChannel, status: apptTable.status, scheduledAt: apptTable.scheduledAt, completedAt: apptTable.completedAt,
      createdAt: apptTable.createdAt,
    })
      .from(apptTable)
      .where(and(eq(apptTable.workspaceId, ws), eq(apptTable.engagementId, c.id), gte(apptTable.scheduledAt, from), lt(apptTable.scheduledAt, to))),
    db.select({ start: agentSessions.startedAt, end: agentSessions.endedAt, beat: agentSessions.lastHeartbeatAt })
      .from(agentSessions)
      .where(and(
        eq(agentSessions.workspaceId, ws), eq(agentSessions.engagementId, c.id), lt(agentSessions.startedAt, to),
        or(isNull(agentSessions.endedAt), gte(agentSessions.endedAt, from)),
      )),
  ]);

  const eligible = leadRows.filter((l) => l.exclusion === 'none');
  const speeds = eligible.map((l) => speedToLead(c.sla, l.receivedAt, l.firstDialAt));
  const dialled = speeds.filter((x) => x.seconds !== null);
  const within = speeds.filter((x) => x.withinLimit).length;

  /* A shift still open counts only up to its last heartbeat: a desk left
     open after the agent went away is not connected time. */
  const live = sessions.map((x) => ({ start: x.start, end: x.end ?? x.beat }));
  const up = uptimeMinutes(c.sla, live, from, to);
  const uptimePct = up.scheduled > 0 ? Math.round((up.connected / up.scheduled) * 10000) / 100 : 100;
  const remedy = calculateUptimeRemedy({
    connectedMinutes: up.connected, scheduledMinutes: up.scheduled, baseFeeCents: c.monthlyValueCents,
    thresholdPct: c.sla.uptimePct, creditPerPointPct: c.sla.creditPerPointPct, maxCreditPct: c.sla.creditCapPct,
  });
  const reconciled = reconcileCommissionAppointments(apptRows as CommissionCandidate[], { rateCents: c.sla.commissionCents, dedupeDays: c.sla.dedupeDays });

  return {
    customer: c.name, from, to,
    totalLeads: leadRows.length,
    eligibleLeads: eligible.length,
    withinLimit: within,
    compliancePct: eligible.length ? Math.round((within / eligible.length) * 10000) / 100 : null,
    avgSeconds: dialled.length ? Math.round(dialled.reduce((n, x) => n + (x.seconds ?? 0), 0) / dialled.length) : null,
    appointmentsBooked: apptRows.length,
    scheduledMinutes: up.scheduled,
    connectedMinutes: up.connected,
    uptimePct,
    creditCents: remedy.creditCents,
    commissionCount: c.sla.commissionCents > 0 ? reconciled.eligibleCount : 0,
    commissionCents: c.sla.commissionCents > 0 ? reconciled.totalCommissionCents : 0,
    items: reconciled.items,
  };
}

/** Last full Monday–Sunday week, in the customer's time zone. */
export function lastWeek(sla: Pick<ClientSla, 'timezone'>, now = new Date()) {
  const p = wallParts(now, sla.timezone);
  const back = ((p.weekday + 6) % 7) + 7; // days back to last week's Monday
  const mon = new Date(Date.UTC(p.year, p.month - 1, p.day - back));
  const from = wallToUtc(sla.timezone, mon.getUTCFullYear(), mon.getUTCMonth() + 1, mon.getUTCDate(), 0, 0);
  const next = new Date(Date.UTC(mon.getUTCFullYear(), mon.getUTCMonth(), mon.getUTCDate() + 7));
  const to = wallToUtc(sla.timezone, next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0);
  return { from, to, label: `week of ${mon.toISOString().slice(0, 10)}` };
}

/** Last full calendar month, in the customer's time zone. */
export function lastMonth(sla: Pick<ClientSla, 'timezone'>, now = new Date()) {
  const p = wallParts(now, sla.timezone);
  const start = new Date(Date.UTC(p.year, p.month - 2, 1));
  const from = wallToUtc(sla.timezone, start.getUTCFullYear(), start.getUTCMonth() + 1, 1, 0, 0);
  const to = wallToUtc(sla.timezone, p.year, p.month, 1, 0, 0);
  const label = start.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return { from, to, label };
}
