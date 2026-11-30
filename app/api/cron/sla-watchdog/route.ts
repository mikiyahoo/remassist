import { isDatabaseConfigured } from '@/db';
import { cronAuthorised } from '@/lib/crm/automation';
import { formatSeconds, inCoverage } from '@/lib/crm/slaConfig';
import { connectedAgents, openCoverageIncident, overdueClientLeads, slaCustomers } from '@/lib/crm/slaClientData';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { notifyText } from '@/lib/notify';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-dynamic';

/**
 * POST /api/cron/sla-watchdog — every 5 minutes.
 *
 * For each customer with an SLA switched on, and only while its roster says
 * someone should be working:
 * 1. Speed to lead: leads that count and are still not called past the
 *    customer's limit → notify the team.
 * 2. Coverage gap: no agent connected for longer than the customer's critical
 *    gap → open a critical incident for that customer (once) and notify.
 *
 * Returns a JSON summary for the cron log. Protected by x-cron-secret.
 * ?dry=1 reports without notifying or writing.
 */
export async function POST(req: Request) {
  if (!cronAuthorised(req.headers.get('x-cron-secret'))) {
    return new Response('Not found', { status: 404 });
  }
  if (!isDatabaseConfigured()) {
    return Response.json({ ok: false, error: 'database not configured' }, { status: 503 });
  }

  const now = new Date();
  const ws = currentWorkspaceId();
  const dry = new URL(req.url).searchParams.get('dry') === '1';
  const customers = await slaCustomers(ws);
  const checked: Array<{ customer: string; inCoverage: boolean; overdue: number; coverageGap: boolean; incidentOpened: boolean }> = [];
  const notifications: string[] = [];

  for (const c of customers) {
    const covering = inCoverage(c.sla, now);
    const row = { customer: c.name, inCoverage: covering, overdue: 0, coverageGap: false, incidentOpened: false };
    checked.push(row);
    if (!covering) continue;

    const overdue = await overdueClientLeads(ws, c.id, c.sla.limitSec, now);
    row.overdue = overdue.length;
    for (const l of overdue) {
      const waited = Math.round((now.getTime() - l.receivedAt.getTime()) / 1000);
      notifications.push(`⏱ ${c.name}: a lead has waited ${formatSeconds(waited)} without a call (limit ${formatSeconds(c.sla.limitSec)}). ${l.externalRef}`);
    }

    const online = await connectedAgents(ws, c.id, c.sla.gapMinutes * 60, now);
    if (online === 0) {
      row.coverageGap = true;
      const title = `No agent connected for ${c.name}`;
      const summary = `No agent heartbeat for ${c.name} for over ${c.sla.gapMinutes} minutes during rostered hours. Detected ${now.toISOString()}.`;
      const opened = dry ? false : await openCoverageIncident(ws, c.id, title, summary);
      row.incidentOpened = opened;
      if (opened) notifications.push(`🚨 CRITICAL: ${title}. ${summary} ${SITE_URL}/admin/sla-incidents`);
    }
  }

  if (!dry) for (const m of notifications) await notifyText(m);
  return Response.json({ ok: true, checkedAt: now.toISOString(), customers: checked, notifications });
}
