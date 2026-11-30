import { isDatabaseConfigured } from '@/db';
import { cronAuthorised } from '@/lib/crm/automation';
import { formatSeconds } from '@/lib/crm/slaConfig';
import { slaCustomers } from '@/lib/crm/slaClientData';
import { lastWeek, slaPeriodFigures } from '@/lib/crm/slaReports';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { notifyText } from '@/lib/notify';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-dynamic';

/**
 * POST /api/cron/sla-weekly — once a week (e.g. Monday morning).
 *
 * One performance summary per customer with an SLA, for the last full
 * Monday–Sunday in that customer's time zone, measured against its own terms:
 * leads received and excused, speed to lead and share within the limit,
 * appointments booked, and connected vs scheduled hours (uptime).
 * Posts to Slack (LEAD_WEBHOOK_URL) and to SLA_REPORT_WEBHOOK_URL if set.
 */
export async function POST(req: Request) {
  if (!cronAuthorised(req.headers.get('x-cron-secret'))) {
    return new Response('Not found', { status: 404 });
  }
  if (!isDatabaseConfigured()) {
    return Response.json({ ok: false, error: 'database not configured' }, { status: 503 });
  }
  const ws = currentWorkspaceId();
  const dry = new URL(req.url).searchParams.get('dry') === '1';
  const reports: Array<{ customer: string; text: string }> = [];

  for (const c of await slaCustomers(ws)) {
    const period = lastWeek(c.sla);
    const f = await slaPeriodFigures(ws, c, period.from, period.to);
    const upOk = f.uptimePct >= c.sla.uptimePct;
    const speed = `Speed to lead: ${f.withinLimit}/${f.eligibleLeads} within ${formatSeconds(c.sla.limitSec)}`
      + (f.compliancePct === null ? '' : ` (${f.compliancePct}%, promise ${c.sla.compliancePct}%)`)
      + (f.avgSeconds === null ? '' : ` · average ${formatSeconds(f.avgSeconds)}`);
    reports.push({
      customer: c.name,
      text: [
        `📊 *${c.name} — weekly SLA summary, ${period.label}*`,
        `Leads: ${f.totalLeads} received, ${f.totalLeads - f.eligibleLeads} excused`,
        speed,
        `Appointments booked: ${f.appointmentsBooked}`,
        `${upOk ? '✅' : '⚠️'} Uptime: ${f.uptimePct}% (${(f.connectedMinutes / 60).toFixed(1)} of ${(f.scheduledMinutes / 60).toFixed(1)} scheduled hours; promise ${c.sla.uptimePct}%)`,
        `${SITE_URL}/admin/customers/${c.id}?tab=sla`,
      ].join('\n'),
    });
  }

  await post(reports.map((r) => r.text), dry);
  return Response.json({ ok: true, reports });
}

async function post(texts: string[], dry: boolean) {
  if (dry) return;
  const reportHook = process.env.SLA_REPORT_WEBHOOK_URL?.trim();
  for (const text of texts) {
    if (process.env.LEAD_WEBHOOK_URL) await notifyText(text);
    if (reportHook) {
      await fetch(reportHook, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }), signal: AbortSignal.timeout(5_000),
      }).catch(() => {});
    }
  }
}
