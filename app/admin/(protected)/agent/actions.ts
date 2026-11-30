'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { isDatabaseConfigured } from '@/db';
import { assertUser } from '@/lib/auth/require';
import { canEditLeads } from '@/lib/auth/roles';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { SLA_DISPOSITION_CODES } from '@/lib/crm/sla';
import {
  EXCLUSIONS, bookClientAppointment, clockIn, clockOut, heartbeat, logClientLead, markDialled, setOutcome,
} from '@/lib/crm/slaClientData';
import type { ActionResult } from '../leads/[id]/actions';

/**
 * Agent desk writes. Server actions are not covered by the layout's gate, so
 * each re-checks the session and role. Agents, managers and admins can all
 * work the desk; every write is scoped to the signed-in person.
 */

const UUID = /^[0-9a-f-]{36}$/i;

async function worker() {
  const user = await assertUser();
  if (!canEditLeads(user.role)) throw new Error('forbidden');
  if (!isDatabaseConfigured()) throw new Error('database unavailable');
  return user;
}

const ok = (): ActionResult => ({ ok: true, at: Date.now() });
function msg(e: unknown, fallback: string): ActionResult {
  return { ok: false, error: e instanceof Error && /^(This|That|Choose|You|The)/.test(e.message) ? e.message : fallback };
}
const str = (fd: FormData, k: string) => (typeof fd.get(k) === 'string' ? (fd.get(k) as string).trim() : '');

export async function clockInAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await worker();
  const engagementId = str(fd, 'engagementId');
  const slotId = str(fd, 'slotId');
  if (!UUID.test(engagementId)) return { ok: false, error: 'Choose a customer.' };
  if (!slotId) return { ok: false, error: 'Choose a shift from the roster.' };
  try {
    await clockIn(currentWorkspaceId(), user.id, engagementId, slotId);
  } catch (e) {
    return msg(e, 'Could not clock in.');
  }
  revalidatePath('/admin/agent');
  return ok();
}

export async function clockOutAction(_prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await worker();
  try {
    await clockOut(currentWorkspaceId(), user.id, str(fd, 'handoff').slice(0, 2000) || null);
  } catch (e) {
    return msg(e, 'Could not clock out.');
  }
  revalidatePath('/admin/agent');
  return ok();
}

/** Called every minute by the desk while it is open. false = no open shift. */
export async function heartbeatAction(): Promise<boolean> {
  const user = await worker();
  return heartbeat(currentWorkspaceId(), user.id);
}

export async function logLeadAction(engagementId: string, _prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await worker();
  if (!UUID.test(engagementId)) return { ok: false, error: 'Unknown customer.' };
  const ref = str(fd, 'ref').slice(0, 500);
  if (!ref) return { ok: false, error: 'Paste the lead’s link or ID from the customer’s CRM.' };
  const iso = str(fd, 'receivedAt');
  const receivedAt = iso ? new Date(iso) : new Date();
  if (Number.isNaN(receivedAt.getTime())) return { ok: false, error: 'The time received is not valid.' };
  try {
    await logClientLead(currentWorkspaceId(), engagementId, ref, receivedAt, user.id);
  } catch (e) {
    return msg(e, 'Could not log the lead.');
  }
  revalidatePath('/admin/agent');
  return ok();
}

export async function dialledAction(id: string): Promise<ActionResult> {
  const user = await worker();
  if (!UUID.test(id)) return { ok: false, error: 'Unknown lead.' };
  try {
    await markDialled(currentWorkspaceId(), id, user.id);
  } catch (e) {
    return msg(e, 'Could not record the call.');
  }
  revalidatePath('/admin/agent');
  return ok();
}

export async function outcomeAction(id: string, _prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  await worker();
  if (!UUID.test(id)) return { ok: false, error: 'Unknown lead.' };
  const disposition = z.enum(SLA_DISPOSITION_CODES).safeParse(str(fd, 'disposition'));
  const exclusion = z.enum(EXCLUSIONS).safeParse(str(fd, 'exclusion') || 'none');
  if (!exclusion.success) return { ok: false, error: 'Choose whether the lead counts.' };
  try {
    await setOutcome(currentWorkspaceId(), id, disposition.success ? disposition.data : null, exclusion.data);
  } catch (e) {
    return msg(e, 'Could not save the outcome.');
  }
  revalidatePath('/admin/agent');
  return ok();
}

export async function bookAction(id: string, _prev: ActionResult | null, fd: FormData): Promise<ActionResult> {
  const user = await worker();
  if (!UUID.test(id)) return { ok: false, error: 'Unknown lead.' };
  const at = new Date(str(fd, 'scheduledAt'));
  if (Number.isNaN(at.getTime())) return { ok: false, error: 'Choose the appointment date and time.' };
  try {
    await bookClientAppointment(currentWorkspaceId(), id, at, user.id);
  } catch (e) {
    return msg(e, 'Could not book the appointment.');
  }
  revalidatePath('/admin/agent');
  revalidatePath('/admin/appointments');
  return ok();
}
