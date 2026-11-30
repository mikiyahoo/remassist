'use server';

import { revalidatePath } from 'next/cache';
import { and, eq, isNull } from 'drizzle-orm';
import { getDb, isDatabaseConfigured } from '@/db';
import { appointments, leads, tasks, users } from '@/db/schema';
import { assertUser } from '@/lib/auth/require';
import { canEditLeads } from '@/lib/auth/roles';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { PRIORITIES, fromLocalInput } from '@/lib/crm/display';
import { addLeadNote, addLeadTask, logLeadCall, type ActionResult } from '../leads/[id]/actions';
import { uploadEngagementFile } from '../customers/actions';

/**
 * The Scheduling rail's write endpoints. Each one is a server action, so it
 * re-checks the session and role itself (the layout gate does not cover POSTs)
 * and delegates record-attached work to the existing, already-scoped actions.
 */

const UUID = /^[0-9a-f-]{36}$/i;

async function editor() {
  const user = await assertUser();
  if (!canEditLeads(user.role)) throw new Error('forbidden');
  if (!isDatabaseConfigured()) throw new Error('database unavailable');
  return user;
}

const fail = (error: string): ActionResult => ({ ok: false, error });
const pass = (): ActionResult => ({ ok: true, at: Date.now() });

export async function quickAppointment(
  _prev: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const user = await editor();
  const leadId = String(fd.get('leadId') ?? '');
  if (!UUID.test(leadId)) return fail('Choose a lead first.');
  const raw = String(fd.get('scheduledAt') ?? '');
  const scheduledAt = raw ? fromLocalInput(raw, Number(fd.get('tz') ?? 0)) : null;
  if (!scheduledAt) return fail('Choose a date and time.');
  const channelRaw = String(fd.get('channel') ?? 'internal');
  const channel = (['internal', 'rem_agent', 'ai_assistant'] as const).includes(channelRaw as never)
    ? (channelRaw as 'internal' | 'rem_agent' | 'ai_assistant')
    : 'internal';
  const notes = String(fd.get('notes') ?? '').trim().slice(0, 5000);
  const ws = currentWorkspaceId();

  try {
    const db = getDb();
    const [lead] = await db
      .select({ id: leads.id })
      .from(leads)
      .where(and(eq(leads.workspaceId, ws), eq(leads.id, leadId)))
      .limit(1);
    if (!lead) return fail('That lead no longer exists.');
    await db.insert(appointments).values({
      workspaceId: ws,
      leadId,
      bookedByUserId: user.id,
      bookedByChannel: channel,
      scheduledAt,
      notes: notes || null,
    });
  } catch {
    return fail('Could not schedule the meeting.');
  }

  revalidatePath('/admin/appointments');
  revalidatePath('/admin');
  revalidatePath(`/admin/leads/${leadId}`);
  return pass();
}

export async function quickTask(
  _prev: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const user = await editor();
  const leadId = String(fd.get('leadId') ?? '');
  if (leadId) return addLeadTask(leadId, null, fd);

  const title = String(fd.get('title') ?? '').trim();
  if (!title) return fail('Give the task a title.');
  if (title.length > 200) return fail('Keep the title under 200 characters.');
  const priority = (PRIORITIES as readonly string[]).includes(String(fd.get('priority')))
    ? (String(fd.get('priority')) as (typeof PRIORITIES)[number])
    : 'medium';
  const dueRaw = String(fd.get('due') ?? '');
  const dueAt = dueRaw ? fromLocalInput(dueRaw, Number(fd.get('tz') ?? 0)) : null;
  if (dueRaw && !dueAt) return fail('That due date is not valid.');
  const assigneeId = String(fd.get('assigneeId') ?? '') || user.id;
  const ws = currentWorkspaceId();

  try {
    const db = getDb();
    const [assignee] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, assigneeId), isNull(users.disabledAt)));
    if (!assignee) return fail('That person no longer has access.');
    await db.insert(tasks).values({
      workspaceId: ws,
      title,
      priority,
      dueAt,
      assigneeId,
      createdBy: user.id,
    });
  } catch {
    return fail('Could not add the task.');
  }

  revalidatePath('/admin/tasks');
  revalidatePath('/admin');
  return pass();
}

export async function quickCall(
  _prev: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const leadId = String(fd.get('leadId') ?? '');
  if (!UUID.test(leadId)) return fail('Choose a lead first.');
  return logLeadCall(leadId, null, fd);
}

export async function quickNote(
  _prev: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const leadId = String(fd.get('leadId') ?? '');
  if (!UUID.test(leadId)) return fail('Choose a lead first.');
  return addLeadNote(leadId, null, fd);
}

export async function quickDocument(
  _prev: ActionResult | null,
  fd: FormData,
): Promise<ActionResult> {
  const engagementId = String(fd.get('engagementId') ?? '');
  if (!UUID.test(engagementId)) return fail('Choose a customer first.');
  return uploadEngagementFile(engagementId, null, fd);
}
