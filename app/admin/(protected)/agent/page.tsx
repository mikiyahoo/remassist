import Link from 'next/link';
import { isDatabaseConfigured } from '@/db';
import { requireUser } from '@/lib/auth/require';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { SLA_DISPOSITION_CODES } from '@/lib/crm/sla';
import { WEEKDAY_SHORT, formatSeconds, speedToLead } from '@/lib/crm/slaConfig';
import { EXCLUSIONS, EXCLUSION_LABELS, deskLeads, engagementSla, openShift, shiftChoices, slaCustomers, todayFigures } from '@/lib/crm/slaClientData';
import AdminTopbar from '../AdminTopbar';
import { LocalTime } from '../leads/[id]/LeadClient';
import { ClockInForm, ClockOutForm, Heartbeat, LeadRow, NewLeadForm, type CustomerChoice } from './DeskClient';
import { bookAction, clockInAction, clockOutAction, dialledAction, heartbeatAction, logLeadAction, outcomeAction } from './actions';
import admin from '../../admin.module.css';
import s from '../crm.module.css';

/**
 * Agent desk — where agents working a customer's leads clock in to a roster
 * shift and log each lead's timing and outcome. The leads themselves are
 * worked in the customer's own CRM; only links, times and outcomes are kept
 * here, which is what speed-to-lead, uptime and commission are measured from.
 */
export const dynamic = 'force-dynamic';

const DISPOSITION_LABELS: Record<string, string> = {
  appointment_booked: 'Appointment booked', qualified_callback: 'Qualified, call back', no_answer_voicemail: 'No answer / voicemail',
  busy: 'Busy', not_interested: 'Not interested', disqualified: 'Disqualified', wrong_number: 'Wrong number', dnc: 'Do not call',
};

function dayList(days: number[]) {
  const sorted = [...days].sort();
  if (sorted.join() === '1,2,3,4,5') return 'Mon–Fri';
  if (sorted.length === 7) return 'Every day';
  return sorted.map((d) => WEEKDAY_SHORT[d]).join(', ');
}

export default async function AgentDeskPage() {
  const me = await requireUser();
  if (!isDatabaseConfigured()) {
    return (
      <>
        <AdminTopbar title="Agent desk" subtitle="Database not configured" />
        <div className={admin.view}><p className={admin.empty}>No database is configured in this environment.</p></div>
      </>
    );
  }
  const ws = currentWorkspaceId();
  const [shift, customers] = await Promise.all([openShift(ws, me.id), slaCustomers(ws)]);

  /* ── not clocked in ── */
  if (!shift || !shift.engagementId) {
    const choices: CustomerChoice[] = customers.map((c) => ({
      id: c.id,
      name: c.name,
      shifts: shiftChoices(c.sla, me.id).map((x) => ({
        id: x.id, label: x.label, running: x.running,
        when: `${dayList(x.days)} ${x.start}–${x.end} (${c.sla.timezone.split('/').pop()?.replace('_', ' ')})`,
      })),
    }));
    const onAnyRoster = choices.some((c) => c.shifts.length > 0);
    return (
      <>
        <AdminTopbar title="Agent desk" subtitle="Clock in to start working a customer’s leads" hideSearch />
        <div className={admin.view}>
          <div className={`${s.listStack} ${s.narrowWide}`}>
            <section className={s.card}>
              <div className={s.cardHead}>
                <h2 className={s.cardTitle}>Clock in</h2>
                <span className={s.cardNote}>Your time on shift is what uptime is measured from</span>
              </div>
              {customers.length === 0 ? (
                <p className={admin.empty}>
                  <strong>No customer has an SLA yet</strong>
                  An account manager switches it on from the customer&rsquo;s SLA tab and puts agents on the roster.
                </p>
              ) : !onAnyRoster ? (
                <p className={admin.empty}>
                  <strong>You are not on any roster</strong>
                  Ask the account manager to add you to a shift or to the bench on the customer&rsquo;s SLA tab.
                </p>
              ) : (
                <ClockInForm action={clockInAction} customers={choices.filter((c) => c.shifts.length > 0)} />
              )}
            </section>
          </div>
        </div>
      </>
    );
  }

  /* ── on shift ── */
  const cfg = await engagementSla(ws, shift.engagementId);
  const sla = cfg?.sla;
  const [rows, today] = sla
    ? await Promise.all([deskLeads(ws, shift.engagementId), todayFigures(ws, shift.engagementId, sla)])
    : [[], null];
  const leads = rows.map(({ lead, dialledByName, appointments }) => {
    const sp = sla ? speedToLead(sla, lead.receivedAt, lead.firstDialAt) : { seconds: null, withinLimit: false };
    return {
      id: lead.id, ref: lead.externalRef, receivedAt: lead.receivedAt.toISOString(),
      firstDialAt: lead.firstDialAt?.toISOString() ?? null, speed: sp.seconds === null ? null : formatSeconds(sp.seconds),
      withinLimit: sp.withinLimit, disposition: lead.disposition, exclusion: lead.exclusionReason, appointments, dialledBy: dialledByName,
    };
  });
  const waiting = leads.filter((l) => !l.firstDialAt && l.exclusion === 'none').length;

  return (
    <>
      <Heartbeat beat={heartbeatAction} />
      <AdminTopbar title="Agent desk" subtitle={`${shift.customerName} · ${shift.slotLabel ?? 'Shift'}`} hideSearch />
      <div className={admin.view}>
        <div className={s.listStack}>
          <section className={`${s.card} ${s.deskShift}`}>
            <div className={s.cardBody}>
              <div className={s.deskShiftRow}>
                <span className={s.deskLive} aria-hidden="true" />
                <div>
                  <b>On shift for {shift.customerName}</b>
                  <span className={s.cardNote}> · {shift.slotLabel ?? 'Shift'} · since <LocalTime iso={shift.startedAt.toISOString()} /></span>
                </div>
                <div style={{ marginLeft: 'auto' }}><ClockOutForm action={clockOutAction} /></div>
              </div>
              {sla && (
                <span className={s.cardNote}>
                  Call every new lead within {formatSeconds(sla.targetSec)} (never later than {formatSeconds(sla.limitSec)}).
                  {waiting > 0 ? ` ${waiting} waiting now — oldest first.` : ''}
                </span>
              )}
            </div>
          </section>

          {today && (
            <div className={s.summary}>
              <div className={s.stat}><span className={s.statLabel}>Leads today</span><span className={s.statValue}>{today.leads}</span><span className={s.statHint}>{today.waiting} not called yet</span></div>
              <div className={s.stat}><span className={s.statLabel}>Average time to first call</span><span className={s.statValue}>{today.avgSeconds === null ? '—' : formatSeconds(today.avgSeconds)}</span><span className={s.statHint}>Leads that count only</span></div>
              <div className={s.stat}><span className={s.statLabel}>Called within the limit</span><span className={s.statValue}>{today.withinLimitPct === null ? '—' : `${today.withinLimitPct}%`}</span><span className={s.statHint}>Promise: {sla?.compliancePct}%</span></div>
              <div className={s.stat}><span className={s.statLabel}>Appointments today</span><span className={s.statValue}>{today.appointments}</span><span className={s.statHint}>Booked for this customer</span></div>
            </div>
          )}

          <section className={s.card}>
            <div className={s.cardHead}>
              <h2 className={s.cardTitle}>New lead</h2>
              <span className={s.cardNote}>Log it the moment the alert arrives, then call</span>
            </div>
            <NewLeadForm action={logLeadAction.bind(null, shift.engagementId)} />
          </section>

          <section className={s.card}>
            <div className={s.cardHead}>
              <h2 className={s.cardTitle}>Leads, last 24 hours</h2>
              <Link className={s.doneToggle} href="/admin/appointments">Appointments</Link>
            </div>
            {leads.length === 0 ? (
              <p className={admin.empty}><strong>No leads logged yet</strong>Each lead you log appears here with a timer until you call it.</p>
            ) : (
              <ul className={s.deskList}>
                {leads.map((l) => (
                  <LeadRow
                    key={l.id}
                    lead={l}
                    targetSec={sla?.targetSec ?? 120}
                    limitSec={sla?.limitSec ?? 300}
                    dispositions={SLA_DISPOSITION_CODES.map((c) => ({ value: c, label: DISPOSITION_LABELS[c] ?? c }))}
                    exclusions={EXCLUSIONS.map((e) => ({ value: e, label: EXCLUSION_LABELS[e] }))}
                    dial={dialledAction.bind(null, l.id)}
                    outcome={outcomeAction.bind(null, l.id)}
                    book={bookAction.bind(null, l.id)}
                  />
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
