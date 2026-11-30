'use client';

import { useActionState, useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { ActionResult } from '../leads/[id]/actions';
import DateTimePicker from '../DateTimePicker';
import admin from '../../admin.module.css';
import s from '../crm.module.css';

type FormAction = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;

function Status({ state, pending, okText }: { state: ActionResult | null; pending: boolean; okText?: string }) {
  if (pending) return <span className={s.saving}>Saving…</span>;
  if (!state) return null;
  return state.ok ? (okText ? <span className={s.saving} role="status">{okText}</span> : null) : <span className={s.error} role="alert">{state.error}</span>;
}

/* ── clock in ─────────────────────────────────────────────────────────────── */

export interface ShiftChoice { id: string; label: string; when: string; running: boolean }
export interface CustomerChoice { id: string; name: string; shifts: ShiftChoice[] }

export function ClockInForm({ action, customers }: { action: FormAction; customers: CustomerChoice[] }) {
  const [state, formAction, pending] = useActionState(action, null);
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? '');
  const shifts = customers.find((c) => c.id === customerId)?.shifts ?? [];
  return (
    <form action={formAction} className={s.cardBody}>
      <div className={s.fieldGrid}>
        <div>
          <label className={s.label} htmlFor="ci-customer">Customer</label>
          <select id="ci-customer" name="engagementId" className={s.select} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className={s.label} htmlFor="ci-shift">Shift</label>
          <select id="ci-shift" name="slotId" className={s.select} key={customerId} defaultValue={shifts[0]?.id ?? ''} required>
            {shifts.length === 0 && <option value="">You are not on this roster</option>}
            {shifts.map((x) => <option key={x.id} value={x.id}>{x.label} · {x.when}{x.running ? ' · now' : ''}</option>)}
          </select>
        </div>
      </div>
      <div className={s.formFoot}>
        <button type="submit" className={`${admin.btn} ${admin.btnPrimary}`} disabled={pending || shifts.length === 0}>Clock in</button>
        <Status state={state} pending={pending} />
      </div>
    </form>
  );
}

/* ── on shift ─────────────────────────────────────────────────────────────── */

/** Keeps the shift marked as connected while the desk is open; reloads if it was closed elsewhere. */
export function Heartbeat({ beat }: { beat: () => Promise<boolean> }) {
  const router = useRouter();
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const alive = await beat();
        if (!alive && !stopped) router.refresh();
      } catch { /* offline: the next beat retries; the gap shows in uptime */ }
    };
    void tick();
    const id = window.setInterval(tick, 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stopped = true; window.clearInterval(id); document.removeEventListener('visibilitychange', onVisible); };
  }, [beat, router]);
  return null;
}

export function ClockOutForm({ action }: { action: FormAction }) {
  const [state, formAction, pending] = useActionState(action, null);
  const [open, setOpen] = useState(false);
  if (!open) {
    return <button type="button" className={`${admin.btn} ${admin.btnGhost}`} onClick={() => setOpen(true)}>Clock out…</button>;
  }
  return (
    <form action={formAction} className={s.cardBody} style={{ padding: 0 }}>
      <label className={s.label} htmlFor="co-handoff">Handoff note for the next shift</label>
      <textarea id="co-handoff" name="handoff" className={s.textarea} rows={3} maxLength={2000}
        placeholder="Leads in progress, callbacks due, anything the next agent should know." />
      <div className={s.formFoot}>
        <button type="submit" className={`${admin.btn} ${admin.btnPrimary}`} disabled={pending}>Clock out</button>
        <button type="button" className={`${admin.btn} ${admin.btnGhost}`} onClick={() => setOpen(false)} disabled={pending}>Cancel</button>
        <Status state={state} pending={pending} />
      </div>
    </form>
  );
}

/* ── leads ────────────────────────────────────────────────────────────────── */

export function NewLeadForm({ action }: { action: FormAction }) {
  const [state, formAction, pending] = useActionState(action, null);
  const [key, setKey] = useState(0);
  useEffect(() => { if (state?.ok) setKey((k) => k + 1); }, [state]);
  return (
    <form key={key} action={formAction} className={s.cardBody}>
      <div className={s.fieldGrid}>
        <div className={s.fieldWide}>
          <label className={s.label} htmlFor="nl-ref">Lead link or ID in the customer&rsquo;s CRM *</label>
          <input id="nl-ref" name="ref" className={s.input} required maxLength={500} autoComplete="off" placeholder="https://crm.customer.com/leads/12345" />
          <span className={s.cardNote}>Only the link is kept here. Names and numbers stay in the customer&rsquo;s CRM.</span>
        </div>
        <div>
          <label className={s.label} htmlFor="nl-at">Received at</label>
          <DateTimePicker id="nl-at" name="receivedAt" emptyLabel="Just now" minuteStep={1}
            presets={[{ label: 'Just now', minutes: 0 }, { label: '2 min ago', minutes: -2 }, { label: '5 min ago', minutes: -5 }, { label: '15 min ago', minutes: -15 }, { label: '1 hour ago', minutes: -60 }]} />
          <span className={s.cardNote}>Leave as &ldquo;Just now&rdquo; when you log it the moment it arrives.</span>
        </div>
      </div>
      <div className={s.formFoot}>
        <button type="submit" className={`${admin.btn} ${admin.btnPrimary}`} disabled={pending}>Log lead</button>
        <Status state={state} pending={pending} okText="Logged" />
      </div>
    </form>
  );
}

/** Live "waiting" clock: green under the target, amber under the limit, red past it. */
function Waiting({ since, targetSec, limitSec }: { since: string; targetSec: number; limitSec: number }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (now === null) return <span className={s.deskTimer}>…</span>;
  const sec = Math.max(0, Math.round((now - new Date(since).getTime()) / 1000));
  const tone = sec <= targetSec ? s.deskOk : sec <= limitSec ? s.deskWarn : s.deskLate;
  const m = Math.floor(sec / 60);
  const text = m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m}:${String(sec % 60).padStart(2, '0')}`;
  return <span className={`${s.deskTimer} ${tone}`} aria-label={`Waiting ${text}`}>{text}</span>;
}

export interface DeskLead {
  id: string; ref: string; receivedAt: string; firstDialAt: string | null; speed: string | null; withinLimit: boolean;
  disposition: string | null; exclusion: string; appointments: number; dialledBy: string | null;
}

export function LeadRow({ lead, targetSec, limitSec, dispositions, exclusions, dial, outcome, book }: {
  lead: DeskLead;
  targetSec: number; limitSec: number;
  dispositions: Array<{ value: string; label: string }>;
  exclusions: Array<{ value: string; label: string }>;
  dial: () => Promise<ActionResult>;
  outcome: FormAction;
  book: FormAction;
}) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const [oState, oAction, oPending] = useActionState(outcome, null);
  const [bState, bAction, bPending] = useActionState(book, null);
  const [booking, setBooking] = useState(false);
  const isUrl = /^https?:\/\//i.test(lead.ref);

  return (
    <li className={s.deskLead}>
      <div className={s.deskLeadTop}>
        <span className={s.deskRef}>
          {isUrl ? <a href={lead.ref} target="_blank" rel="noopener noreferrer">{lead.ref}</a> : lead.ref}
        </span>
        {lead.firstDialAt ? (
          <span className={`${s.badge} ${lead.exclusion !== 'none' ? s.s_draft : lead.withinLimit ? s.s_paid : s.s_overdue}`}>
            {lead.exclusion !== 'none' ? 'Excluded' : `Called in ${lead.speed}`}
          </span>
        ) : lead.exclusion === 'after_hours' ? (
          <span className={`${s.badge} ${s.s_draft}`}>Out of hours</span>
        ) : (
          <Waiting since={lead.receivedAt} targetSec={targetSec} limitSec={limitSec} />
        )}
        {!lead.firstDialAt && (
          <button type="button" className={`${admin.btn} ${admin.btnPrimary}`} disabled={pending}
            onClick={() => start(async () => { setErr(null); const r = await dial(); if (!r.ok) setErr(r.error); })}>
            Dialled
          </button>
        )}
      </div>
      <span className={s.cardNote}>
        Received {new Date(lead.receivedAt).toLocaleString()}{lead.dialledBy ? ` · called by ${lead.dialledBy}` : ''}
        {lead.appointments ? ` · ${lead.appointments} ${lead.appointments === 1 ? 'appointment' : 'appointments'} booked` : ''}
      </span>
      {err && <span className={s.error} role="alert">{err}</span>}

      {lead.firstDialAt && (
        <form action={oAction} className={s.deskOutcome}>
          <select name="disposition" className={s.select} defaultValue={lead.disposition ?? ''} aria-label="Outcome">
            <option value="">Outcome…</option>
            {dispositions.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
          <select name="exclusion" className={s.select} defaultValue={lead.exclusion} aria-label="Counts toward speed-to-lead?">
            {exclusions.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
          <button type="submit" className={`${admin.btn} ${admin.btnGhost}`} disabled={oPending}>Save</button>
          <button type="button" className={`${admin.btn} ${admin.btnGhost}`} onClick={() => setBooking((b) => !b)}>Book appointment</button>
          <Status state={oState} pending={oPending} okText="Saved" />
        </form>
      )}
      {booking && (
        <form action={bAction} className={s.deskOutcome}>
          <DateTimePicker name="scheduledAt" required placeholder="Appointment date and time"
            presets={[{ label: 'Tomorrow, same time', minutes: 24 * 60 }, { label: 'In 2 days', minutes: 48 * 60 }, { label: 'Next week', minutes: 7 * 24 * 60 }]} />
          <button type="submit" className={`${admin.btn} ${admin.btnPrimary}`} disabled={bPending}>Book</button>
          <Status state={bState} pending={bPending} okText="Booked" />
        </form>
      )}
    </li>
  );
}
