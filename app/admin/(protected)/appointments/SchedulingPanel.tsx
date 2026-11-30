'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import {
  CALL_OUTCOMES, CALL_OUTCOME_LABELS, PRIORITIES, PRIORITY_LABELS, type Priority,
} from '@/lib/crm/display';
import type { ActionResult } from '../leads/[id]/actions';
import {
  quickAppointment, quickCall, quickDocument, quickNote, quickTask,
} from './scheduling-actions';
import s from '../crm.module.css';

export type SchedOption = { id: string; label: string };
export type MiniCell = { day: number; key: string; today: boolean } | null;

type Mode = 'meeting' | 'call' | 'task' | 'reminder' | 'document' | 'note';

const ACTIONS: Array<{ mode: Mode; label: string; icon: React.ReactNode }> = [
  { mode: 'meeting', label: 'Meeting', icon: <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M8 2v4M16 2v4M3 10h18M12 14v4M10 16h4" /></> },
  { mode: 'call', label: 'Call', icon: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /> },
  { mode: 'task', label: 'Task', icon: <><rect x="4" y="4" width="16" height="17" rx="2" /><path d="M8 2v4M16 2v4M8 12l2 2 4-4" /></> },
  { mode: 'reminder', label: 'Reminder', icon: <><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" /></> },
  { mode: 'document', label: 'Document', icon: <><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" /><path d="M14 3v5h5" /></> },
  { mode: 'note', label: 'Note', icon: <><path d="M4 4h16v16H4z" /><path d="M8 9h8M8 13h6M8 17h4" /></> },
];

function stampTz(e: React.FormEvent<HTMLFormElement>) {
  const tz = e.currentTarget.elements.namedItem('tz');
  if (tz instanceof HTMLInputElement) tz.value = String(new Date().getTimezoneOffset());
}

function Feedback({ state, pending, okText }: { state: ActionResult | null; pending: boolean; okText: string }) {
  if (pending) return <p className={s.schedFeedback}>Saving…</p>;
  if (!state) return null;
  return state.ok
    ? <p className={`${s.schedFeedback} ${s.schedOk}`}>{okText}</p>
    : <p className={`${s.schedFeedback} ${s.schedErr}`} role="alert">{state.error}</p>;
}

function LeadField({ leads, optional }: { leads: SchedOption[]; optional?: boolean }) {
  return (
    <label className={s.schedField}>
      <span>{optional ? 'Lead (optional)' : 'Lead'}</span>
      <select name="leadId" defaultValue="" required={!optional}>
        <option value="">{optional ? 'No lead — general' : 'Choose a lead'}</option>
        {leads.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
      </select>
    </label>
  );
}

function Close({ onClose }: { onClose: () => void }) {
  return <button type="button" className={s.schedCancel} onClick={onClose}>Cancel</button>;
}

function MeetingForm({ leads, onClose }: { leads: SchedOption[]; onClose: () => void }) {
  const [state, action, pending] = useActionState(quickAppointment, null);
  return (
    <form action={action} onSubmit={stampTz} className={s.schedForm}>
      <input type="hidden" name="tz" defaultValue="0" />
      <h3 className={s.schedFormTitle}>Schedule a meeting</h3>
      <LeadField leads={leads} />
      <label className={s.schedField}><span>Date & time</span><input name="scheduledAt" type="datetime-local" required /></label>
      <label className={s.schedField}>
        <span>Booked by</span>
        <select name="channel" defaultValue="internal">
          <option value="internal">Internal</option>
          <option value="rem_agent">REM Agent</option>
          <option value="ai_assistant">AI Assistant</option>
        </select>
      </label>
      <label className={s.schedField}><span>Notes</span><textarea name="notes" rows={2} maxLength={5000} /></label>
      <div className={s.schedFormFoot}><button type="submit" disabled={pending}>Schedule meeting</button><Close onClose={onClose} /></div>
      <Feedback state={state} pending={pending} okText="Meeting scheduled." />
    </form>
  );
}

function CallForm({ leads, onClose }: { leads: SchedOption[]; onClose: () => void }) {
  const [state, action, pending] = useActionState(quickCall, null);
  return (
    <form action={action} className={s.schedForm}>
      <h3 className={s.schedFormTitle}>Log a call</h3>
      <LeadField leads={leads} />
      <label className={s.schedField}>
        <span>Outcome</span>
        <select name="outcome" defaultValue="connected">
          {CALL_OUTCOMES.map((o) => <option key={o} value={o}>{CALL_OUTCOME_LABELS[o]}</option>)}
        </select>
      </label>
      <label className={s.schedField}><span>Minutes</span><input name="minutes" type="number" min={0} max={600} placeholder="0" /></label>
      <label className={s.schedField}><span>Notes</span><textarea name="body" rows={2} maxLength={10000} /></label>
      <div className={s.schedFormFoot}><button type="submit" disabled={pending}>Log call</button><Close onClose={onClose} /></div>
      <Feedback state={state} pending={pending} okText="Call logged." />
    </form>
  );
}

function NoteForm({ leads, onClose }: { leads: SchedOption[]; onClose: () => void }) {
  const [state, action, pending] = useActionState(quickNote, null);
  return (
    <form action={action} className={s.schedForm}>
      <h3 className={s.schedFormTitle}>Add a note</h3>
      <LeadField leads={leads} />
      <label className={s.schedField}><span>Note</span><textarea name="body" rows={3} required maxLength={10000} placeholder="What did you learn?" /></label>
      <div className={s.schedFormFoot}><button type="submit" disabled={pending}>Add note</button><Close onClose={onClose} /></div>
      <Feedback state={state} pending={pending} okText="Note added." />
    </form>
  );
}

function TaskForm({ leads, team, reminder, onClose }: {
  leads: SchedOption[]; team: SchedOption[]; reminder: boolean; onClose: () => void;
}) {
  const [state, action, pending] = useActionState(quickTask, null);
  return (
    <form action={action} onSubmit={stampTz} className={s.schedForm}>
      <input type="hidden" name="tz" defaultValue="0" />
      <h3 className={s.schedFormTitle}>{reminder ? 'Set a reminder' : 'Add a task'}</h3>
      <label className={s.schedField}><span>Title</span><input name="title" required maxLength={200} placeholder={reminder ? 'Follow up with…' : 'What needs doing?'} /></label>
      <label className={s.schedField}><span>{reminder ? 'Remind at' : 'Due'}</span><input name="due" type="datetime-local" required={reminder} /></label>
      <div className={s.schedTwo}>
        <label className={s.schedField}>
          <span>Priority</span>
          <select name="priority" defaultValue="medium">
            {PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p as Priority]}</option>)}
          </select>
        </label>
        <label className={s.schedField}>
          <span>Assignee</span>
          <select name="assigneeId" defaultValue={team[0]?.id ?? ''}>
            {team.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </label>
      </div>
      <LeadField leads={leads} optional />
      <div className={s.schedFormFoot}><button type="submit" disabled={pending}>{reminder ? 'Set reminder' : 'Add task'}</button><Close onClose={onClose} /></div>
      <Feedback state={state} pending={pending} okText={reminder ? 'Reminder set.' : 'Task added.'} />
    </form>
  );
}

function DocumentForm({ customers, onClose }: { customers: SchedOption[]; onClose: () => void }) {
  const [state, action, pending] = useActionState(quickDocument, null);
  return (
    <form action={action} className={s.schedForm}>
      <h3 className={s.schedFormTitle}>Upload a document</h3>
      <label className={s.schedField}>
        <span>Customer</span>
        <select name="engagementId" required defaultValue="">
          <option value="">Choose a customer</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      <label className={s.schedField}>
        <span>Kind</span>
        <select name="kind" defaultValue="other">
          <option value="contract">Contract</option>
          <option value="proposal">Proposal</option>
          <option value="invoice">Invoice</option>
          <option value="other">Other</option>
        </select>
      </label>
      <label className={s.schedField}><span>File</span><input name="file" type="file" required /></label>
      <div className={s.schedFormFoot}><button type="submit" disabled={pending}>Upload</button><Close onClose={onClose} /></div>
      <Feedback state={state} pending={pending} okText="Document uploaded." />
    </form>
  );
}

export default function SchedulingPanel({
  leads, customers, team, monthLabel, cells, prevMonthHref, nextMonthHref, week,
}: {
  leads: SchedOption[];
  customers: SchedOption[];
  team: SchedOption[];
  monthLabel: string;
  cells: MiniCell[];
  prevMonthHref: string;
  nextMonthHref: string;
  week: { done: number; total: number };
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const close = () => setMode(null);
  const pct = week.total ? Math.round((week.done / week.total) * 100) : 0;

  return (
    <section className={s.schedPanel} aria-label="Scheduling">
      <div className={s.schedHead}>
        <h2 className={s.cardTitle}>Scheduling</h2>
        <span className={s.cardNote}>Quick create</span>
      </div>

      <div className={s.schedMini}>
        <div className={s.schedMonth}>
          <span>{monthLabel}</span>
          <div>
            <Link href={prevMonthHref} aria-label="Previous month">‹</Link>
            <Link href={nextMonthHref} aria-label="Next month">›</Link>
          </div>
        </div>
        <div className={s.schedDow} aria-hidden="true">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={`${d}${i}`}>{d}</span>)}
        </div>
        <div className={s.schedDays}>
          {cells.map((c, i) => c
            ? <span key={c.key} className={`${s.schedDay} ${c.today ? s.schedDayToday : ''}`}>{c.day}</span>
            : <span key={`blank-${i}`} />)}
        </div>
      </div>

      <div className={s.schedCreate}>
        <span className={s.schedLabel}>Create</span>
        <div className={s.schedActions}>
          {ACTIONS.map((a) => (
            <button
              key={a.mode}
              type="button"
              className={`${s.schedAction} ${mode === a.mode ? s.schedActionOn : ''}`}
              onClick={() => setMode(mode === a.mode ? null : a.mode)}
              aria-expanded={mode === a.mode}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">{a.icon}</svg>
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      </div>

      {mode && (
        <div className={s.schedFormWrap}>
          {mode === 'meeting' && <MeetingForm leads={leads} onClose={close} />}
          {mode === 'call' && <CallForm leads={leads} onClose={close} />}
          {mode === 'note' && <NoteForm leads={leads} onClose={close} />}
          {(mode === 'task' || mode === 'reminder') && (
            <TaskForm leads={leads} team={team} reminder={mode === 'reminder'} onClose={close} />
          )}
          {mode === 'document' && <DocumentForm customers={customers} onClose={close} />}
        </div>
      )}

      <div className={s.schedWeek}>
        <div className={s.schedWeekHead}>
          <span>Week overview</span>
          <b>{week.done} of {week.total} done</b>
        </div>
        <div className={s.schedTrack} aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
        <p className={s.cardNote}>Tasks due this week</p>
      </div>
    </section>
  );
}
