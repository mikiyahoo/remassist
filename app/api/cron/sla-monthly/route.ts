import { isDatabaseConfigured } from '@/db';
import { cronAuthorised } from '@/lib/crm/automation';
import { slaCustomers } from '@/lib/crm/slaClientData';
import { lastMonth, slaPeriodFigures } from '@/lib/crm/slaReports';
import { formatMoney } from '@/lib/crm/money';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { notifyText } from '@/lib/notify';
import { SITE_URL } from '@/lib/site';

export const dynamic = 'force-dynamic';

/**
 * POST /api/cron/sla-monthly — early each month.
 *
 * Per customer with an SLA, for last month in its time zone: the meetings
 * that earn commission under its terms, and the uptime credit if uptime fell
 * below its promise (credit % per point of its monthly value, up to its cap).
 * Posts a summary for review; it does not create or issue invoices — an
 * admin does that from Invoices.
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
  const reports: Array<{ customer: string; commissionCents: number; creditCents: number; text: string }> = [];

  for (const c of await slaCustomers(ws)) {
    const period = lastMonth(c.sla);
    const f = await slaPeriodFigures(ws, c, period.from, period.to);
    const open = f.items.filter((i) => i.status === 'scheduled').length;
    const lines = [
      `💰 *${c.name} — ${period.label} reconciliation*`,
      c.sla.commissionCents > 0
        ? `Commission: ${f.commissionCount} completed agent-booked meetings × ${formatMoney(c.sla.commissionCents)} = ${formatMoney(f.commissionCents)}`
        : 'No per-meeting commission on this account.',
      f.creditCents > 0
        ? `⚠️ Uptime ${f.uptimePct}% (promise ${c.sla.uptimePct}%): credit ${formatMoney(f.creditCents)} on the next invoice`
        : `✅ Uptime ${f.uptimePct}%: no credit due`,
      open ? `${open} appointments still marked scheduled; update them before invoicing.` : '',
      `Review and invoice: ${SITE_URL}/admin/invoices`,
    ];
    reports.push({ customer: c.name, commissionCents: f.commissionCents, creditCents: f.creditCents, text: lines.filter(Boolean).join('\n') });
  }

  if (!dry) {
    const reportHook = process.env.SLA_REPORT_WEBHOOK_URL?.trim();
    for (const r of reports) {
      if (process.env.LEAD_WEBHOOK_URL) await notifyText(r.text);
      if (reportHook) {
        await fetch(reportHook, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text: r.text }), signal: AbortSignal.timeout(5_000),
        }).catch(() => {});
      }
    }
  }
  return Response.json({ ok: true, reports });
}
