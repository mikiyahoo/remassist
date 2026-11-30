'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getDb, isDatabaseConfigured } from '@/db';
import { assertUser } from '@/lib/auth/require';
import { canManageCrmSettings } from '@/lib/auth/roles';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { ClientSla, RosterSlot } from '@/lib/crm/slaConfig';
import { saveEngagementSla } from '@/lib/crm/slaClientData';
import { parseMoneyToCents } from '@/lib/crm/money';
import type { ActionResult } from '../leads/[id]/actions';

/**
 * Saves a customer's SLA terms and roster. These are contract terms, so
 * only admins change them; re-checked here because server actions are not
 * covered by the layout's gate.
 */
export async function saveSlaAction(engagementId: string, _prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await assertUser();
  if (!canManageCrmSettings(user.role)) return { ok: false, error: 'Only an admin can change a customer’s SLA.' };
  if (!isDatabaseConfigured()) return { ok: false, error: 'The database is not available.' };
  if (!/^[0-9a-f-]{36}$/i.test(engagementId)) return { ok: false, error: 'Unknown customer.' };

  const str = (k: string) => (typeof fd.get(k) === 'string' ? (fd.get(k) as string).trim() : '');
  const num = (k: string) => (str(k) === '' ? undefined : Number(str(k)));
  let roster: unknown;
  let bench: unknown;
  try {
    roster = JSON.parse(str('roster') || '[]');
    bench = JSON.parse(str('bench') || '[]');
  } catch {
    return { ok: false, error: 'The roster could not be read. Reload and try again.' };
  }
  const slots = z.array(RosterSlot).safeParse(roster);
  if (!slots.success) return { ok: false, error: slots.error.issues[0].message };
  const commission = str('commission') ? parseMoneyToCents(str('commission')) : 0;
  if (commission === null) return { ok: false, error: 'The commission is not a valid amount.' };
  const target = num('targetMin');
  const limit = num('limitMin');

  const parsed = ClientSla.safeParse({
    enabled: fd.get('enabled') === 'on',
    timezone: str('timezone') || 'UTC',
    targetSec: target === undefined ? undefined : Math.round(target * 60),
    limitSec: limit === undefined ? undefined : Math.round(limit * 60),
    compliancePct: num('compliancePct'),
    uptimePct: num('uptimePct'),
    creditPerPointPct: num('creditPerPointPct'),
    creditCapPct: num('creditCapPct'),
    commissionCents: commission,
    dedupeDays: num('dedupeDays'),
    burstMax: num('burstMax'),
    gapMinutes: num('gapMinutes'),
    roster: slots.data,
    benchUserIds: bench,
  });
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    return { ok: false, error: i.message.startsWith('Expected') || i.message.startsWith('Number') ? `Check “${String(i.path[0] ?? 'the settings')}”: ${i.message}` : i.message };
  }
  if (parsed.data.enabled && parsed.data.roster.length === 0) return { ok: false, error: 'Add at least one shift to the roster before switching the SLA on.' };

  try {
    await getDb().transaction((tx) => saveEngagementSla(tx, currentWorkspaceId(), engagementId, parsed.data, user.id));
  } catch (e) {
    return { ok: false, error: e instanceof Error && e.message.startsWith('That') ? e.message : 'Could not save the SLA.' };
  }
  revalidatePath(`/admin/customers/${engagementId}`);
  revalidatePath('/admin/agent');
  return { ok: true, at: Date.now() };
}
