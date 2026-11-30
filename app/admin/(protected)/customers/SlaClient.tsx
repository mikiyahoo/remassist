'use client';

import { useActionState, useMemo, useState } from 'react';
import { WEEKDAY_SHORT, slotMinutes, type ClientSla, type RosterSlot } from '@/lib/crm/slaConfig';
import type { ActionResult } from '../leads/[id]/actions';
import admin from '../../admin.module.css';
import s from '../crm.module.css';

type FormAction = (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;

const ZONES = [
  'UTC', 'Africa/Addis_Ababa', 'Europe/London', 'Europe/Berlin', 'Asia/Dubai',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Australia/Sydney',
];

let seq = 0;
const newId = () => `s${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * A customer's SLA: the promises (speed to lead, uptime, credit, commission)
 * and the roster of shifts that staffs the coverage hours.
 */
export function SlaForm({ action, values, team }: {
  action: FormAction;
  values: ClientSla;
  team: Array<{ id: string; name: string }>;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const [enabled, setEnabled] = useState(values.enabled);
  const [roster, setRoster] = useState<RosterSlot[]>(values.roster);
  const [bench, setBench] = useState<string[]>(values.benchUserIds);
  const weekly = useMemo(() => Math.round((roster.reduce((n, x) => n + slotMinutes(x) * x.days.length, 0) / 60) * 10) / 10, [roster]);
  const zones = ZONES.includes(values.timezone) ? ZONES : [values.timezone, ...ZONES];
  const update = (i: number, patch: Partial<RosterSlot>) => setRoster((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const toggleDay = (i: number, d: number) => update(i, { days: roster[i].days.includes(d) ? roster[i].days.filter((x) => x !== d) : [...roster[i].days, d].sort() });
  const min = (sec: number) => String(Math.round((sec / 60) * 100) / 100);

  return (
    <form action={formAction} className={s.cardBody}>
      <input type="hidden" name="roster" value={JSON.stringify(roster)} />
      <input type="hidden" name="bench" value={JSON.stringify(bench)} />
      <label className={s.checkLine}>
        <input type="checkbox" name="enabled" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
        This customer has a service-level agreement (agents clock in to its roster on the agent desk)
      </label>

      <div className={s.fieldGrid}>
        <div>
          <label className={s.label} htmlFor="sla-tz">Time zone of the coverage hours</label>
          <select id="sla-tz" name="timezone" className={s.select} defaultValue={values.timezone}>
            {zones.map((z) => <option key={z} value={z}>{z.replace('_', ' ')}</option>)}
          </select>
        </div>
        <div>
          <label className={s.label} htmlFor="sla-target">Call new leads within (minutes, target)</label>
          <input id="sla-target" name="targetMin" className={s.input} inputMode="decimal" defaultValue={min(values.targetSec)} />
        </div>
        <div>
          <label className={s.label} htmlFor="sla-limit">… never later than (minutes, limit)</label>
          <input id="sla-limit" name="limitMin" className={s.input} inputMode="decimal" defaultValue={min(values.limitSec)} />
        </div>
        <div>
          <label className={s.label} htmlFor="sla-compliance">Leads called within the limit (% per month)</label>
          <input id="sla-compliance" name="compliancePct" className={s.input} inputMode="decimal" defaultValue={values.compliancePct} />
        </div>
        <div>
          <label className={s.label} htmlFor="sla-uptime">Uptime promised (% of scheduled hours)</label>
          <input id="sla-uptime" name="uptimePct" className={s.input} inputMode="decimal" defaultValue={values.uptimePct} />
        </div>
        <div>
          <label className={s.label} htmlFor="sla-gap">A gap longer than (minutes) is critical</label>
          <input id="sla-gap" name="gapMinutes" type="number" min={1} max={240} className={s.input} defaultValue={values.gapMinutes} />
        </div>
        <div>
          <label className={s.label} htmlFor="sla-credit">Credit per point below uptime (% of base fee)</label>
          <input id="sla-credit" name="creditPerPointPct" className={s.input} inputMode="decimal" defaultValue={values.creditPerPointPct} />
        </div>
        <div>
          <label className={s.label} htmlFor="sla-cap">Credit capped at (% of base fee)</label>
          <input id="sla-cap" name="creditCapPct" className={s.input} inputMode="decimal" defaultValue={values.creditCapPct} />
        </div>
        <div>
          <label className={s.label} htmlFor="sla-commission">Commission per completed meeting ($)</label>
          <input id="sla-commission" name="commission" className={s.input} inputMode="decimal" defaultValue={values.commissionCents ? String(values.commissionCents / 100) : ''} placeholder="0 = none" />
        </div>
        <div>
          <label className={s.label} htmlFor="sla-dedupe">Repeat bookings count once within (days)</label>
          <input id="sla-dedupe" name="dedupeDays" type="number" min={0} max={365} className={s.input} defaultValue={values.dedupeDays} />
        </div>
        <div>
          <label className={s.label} htmlFor="sla-burst">Excused when more than this many leads arrive at once</label>
          <input id="sla-burst" name="burstMax" type="number" min={0} max={100} className={s.input} defaultValue={values.burstMax} />
        </div>
      </div>

      <div className={s.cardHead} style={{ padding: '6px 0 0' }}>
        <h3 className={s.cardTitle}>Roster</h3>
        <span className={s.cardNote}>{weekly} hours a week covered · a shift ending before it starts runs past midnight</span>
      </div>
      <div className={s.lineList}>
        {roster.map((slot, i) => (
          <fieldset key={slot.id} className={s.lineRow}>
            <legend className={s.srOnlyLegend}>Shift {i + 1}</legend>
            <div className={s.lineTop}>
              <input aria-label={`Shift ${i + 1} name`} className={s.input} value={slot.label} maxLength={60}
                onChange={(e) => update(i, { label: e.target.value })} placeholder="e.g. Weekday day" />
              <select aria-label={`Shift ${i + 1} agent`} className={s.select} value={slot.userId ?? ''} onChange={(e) => update(i, { userId: e.target.value || null })}>
                <option value="">Not assigned</option>
                {team.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
              <button type="button" className={s.doneToggle} onClick={() => setRoster((r) => r.filter((_, j) => j !== i))} aria-label={`Remove shift ${i + 1}`}>Remove</button>
            </div>
            <div className={s.lineFields}>
              <span className={s.chips} role="group" aria-label={`Shift ${i + 1} days`}>
                {WEEKDAY_SHORT.map((d, di) => (
                  <label key={d} className={s.chip}>
                    <input type="checkbox" checked={slot.days.includes(di)} onChange={() => toggleDay(i, di)} />{d}
                  </label>
                ))}
              </span>
              <label className={s.miniField}>From<input type="time" className={s.input} value={slot.start} onChange={(e) => update(i, { start: e.target.value })} /></label>
              <label className={s.miniField}>To<input type="time" className={s.input} value={slot.end} onChange={(e) => update(i, { end: e.target.value })} /></label>
            </div>
          </fieldset>
        ))}
        {roster.length === 0 && <p className={s.cardNote}>No shifts yet. Add one for each block of coverage, e.g. a weekday day shift and an evening shift.</p>}
      </div>
      <div className={s.formFoot}>
        <button type="button" className={`${admin.btn} ${admin.btnGhost}`} disabled={roster.length >= 40}
          onClick={() => setRoster((r) => [...r, { id: newId(), label: '', days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00', userId: null }])}>
          Add shift
        </button>
      </div>

      <fieldset className={s.fieldWide} style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
        <legend className={s.label}>Bench: trained stand-ins who may clock into any shift</legend>
        <div className={s.chips}>
          {team.map((m) => (
            <label key={m.id} className={s.chip}>
              <input type="checkbox" checked={bench.includes(m.id)}
                onChange={(e) => setBench((b) => (e.target.checked ? [...b, m.id] : b.filter((x) => x !== m.id)))} />
              {m.name}
            </label>
          ))}
        </div>
      </fieldset>

      <div className={s.formFoot}>
        <button type="submit" className={`${admin.btn} ${admin.btnPrimary}`} disabled={pending}>Save SLA</button>
        {pending ? <span className={s.saving}>Saving…</span> : state ? (state.ok ? <span className={s.saving} role="status">Saved</span> : <span className={s.error} role="alert">{state.error}</span>) : null}
      </div>
    </form>
  );
}
