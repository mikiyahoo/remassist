import Link from 'next/link';
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import { getDb, isDatabaseConfigured } from '@/db';
import { companies, engagements, leads, tasks } from '@/db/schema';
import { requireUser } from '@/lib/auth/require';
import { getTeam } from '@/lib/crm/leads';
import { APPOINTMENT_STATUSES, type AppointmentChannel, type AppointmentStatus } from '@/lib/crm/sla';
import { listAppointments, appointmentWho } from '@/lib/crm/slaData';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { LocalTime } from '../leads/[id]/LeadClient';
import AdminTopbar from '../AdminTopbar';
import AppointmentStatusSelect from './AppointmentStatusSelect';
import SchedulingPanel from './SchedulingPanel';
import admin from '../../admin.module.css';
import s from '../crm.module.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Appointments', robots: { index: false, follow: false } };

const CHANNEL_LABEL: Record<AppointmentChannel, string> = {
  rem_agent: 'REM Agent ($10)',
  ai_assistant: 'AI Assistant ($0)',
  internal: 'Internal ($0)',
};

const STATUS_LABEL: Record<AppointmentStatus, string> = {
  scheduled: 'Scheduled',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No show',
  rescheduled: 'Rescheduled',
};

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function monthOf(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number);
  return monthOf(new Date(Date.UTC(y, m - 1 + delta, 1)));
}

function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

function clock(iso: Date): string {
  return iso.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
}

export default async function AppointmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; month?: string; layout?: string }>;
}) {
  const me = await requireUser();
  const sp = await searchParams;
  if (!isDatabaseConfigured()) {
    return (
      <>
        <AdminTopbar title="Appointments" subtitle="Database not configured" />
        <div className={admin.view}><p className={admin.empty}>No database is configured in this environment.</p></div>
      </>
    );
  }

  const filter = (APPOINTMENT_STATUSES as readonly string[]).includes(sp.status ?? '')
    ? (sp.status as AppointmentStatus)
    : undefined;

  const ws = currentWorkspaceId();
  const db = getDb();
  const now = new Date();
  const todayKey = now.toISOString().slice(0, 10);
  const weekStart = new Date(Date.UTC(
    now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7),
  ));
  const weekEnd = new Date(Date.UTC(
    weekStart.getUTCFullYear(), weekStart.getUTCMonth(), weekStart.getUTCDate() + 7,
  ));
  const [rows, leadRows, customerRows, team, weekRows] = await Promise.all([
    listAppointments(ws, filter),
    db.select({ id: leads.id, name: leads.name, email: leads.email })
      .from(leads)
      .where(eq(leads.workspaceId, ws))
      .orderBy(desc(leads.createdAt))
      .limit(100),
    db.select({ id: engagements.id, title: engagements.title, company: companies.name })
      .from(engagements)
      .leftJoin(companies, eq(companies.id, engagements.companyId))
      .where(eq(engagements.workspaceId, ws))
      .orderBy(desc(engagements.createdAt))
      .limit(50),
    getTeam(),
    db.select({
      done: sql<number>`count(*) filter (where ${tasks.doneAt} is not null)::int`,
      total: sql<number>`count(*)::int`,
    }).from(tasks).where(and(
      eq(tasks.workspaceId, ws),
      gte(tasks.dueAt, weekStart),
      lt(tasks.dueAt, weekEnd),
    )),
  ]);

  const leadOptions = leadRows.map((l) => ({ id: l.id, label: l.name?.trim() || l.email }));
  const customerOptions = customerRows.map((c) => ({
    id: c.id, label: [c.company, c.title].filter(Boolean).join(' · '),
  }));
  const teamOptions = team.map((m) => ({ id: m.id, label: m.id === me.id ? `${m.name} (me)` : m.name }));
  const week = { done: Number(weekRows[0]?.done ?? 0), total: Number(weekRows[0]?.total ?? 0) };

  const currentMonth = todayKey.slice(0, 7);
  const month = sp.month && MONTH_RE.test(sp.month) ? sp.month : currentMonth;
  const layout = sp.layout === 'list' ? 'list' : 'calendar';
  const [year, monthNum] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, monthNum - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const gridStart = new Date(Date.UTC(year, monthNum - 1, 1 - offset));
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart);
    d.setUTCDate(gridStart.getUTCDate() + i);
    return d;
  });

  const firstWeekday = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const miniCells = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => {
      const d = new Date(Date.UTC(year, monthNum - 1, i + 1));
      const key = d.toISOString().slice(0, 10);
      return { day: i + 1, key, today: key === todayKey };
    }),
  ];

  const monthRows = rows.filter((r) => r.scheduledAt.toISOString().slice(0, 7) === month);
  const byDay = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = r.scheduledAt.toISOString().slice(0, 10);
    const list = byDay.get(key);
    if (list) list.push(r);
    else byDay.set(key, [r]);
  }
  for (const list of byDay.values()) {
    list.sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
  }
  const nextUp = rows
    .filter((r) => r.scheduledAt.getTime() >= now.getTime() && r.status === 'scheduled')
    .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime())
    .slice(0, 4);

  const hrefFor = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const next = {
      status: filter,
      month: month === currentMonth ? undefined : month,
      layout: layout === 'list' ? 'list' : undefined,
      ...extra,
    };
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v);
    const q = p.toString();
    return `/admin/appointments${q ? `?${q}` : ''}`;
  };

  return (
    <>
      <AdminTopbar
        title="Appointments"
        subtitle="Booked calls, their status, and the commission trail"
        action={
          <span className={s.layoutToggle} role="group" aria-label="Appointments view">
            <Link className={layout === 'calendar' ? s.layoutOn : ''} href={hrefFor({ layout: undefined })}>Calendar</Link>
            <Link className={layout === 'list' ? s.layoutOn : ''} href={hrefFor({ layout: 'list' })}>List</Link>
          </span>
        }
      />
      <div className={admin.view}>
        <div className={s.listStack}>
          <nav className={s.tabs} aria-label="Appointment status filter">
            <Link href={hrefFor({ status: undefined })} className={`${s.tab} ${!filter ? s.tabOn : ''}`}>All</Link>
            {APPOINTMENT_STATUSES.map((st) => (
              <Link key={st} href={hrefFor({ status: st })} className={`${s.tab} ${filter === st ? s.tabOn : ''}`}>
                {STATUS_LABEL[st]}
              </Link>
            ))}
          </nav>

          {layout === 'calendar' ? (
            <div className={s.calendarLayout}>
              <section className={s.calendarPanel}>
                <header className={s.calendarHead}>
                  <div>
                    <h2>{monthLabel(month)}</h2>
                    <p>{monthRows.length} {monthRows.length === 1 ? 'appointment' : 'appointments'} this month</p>
                  </div>
                  <div className={s.calendarNav}>
                    <Link href={hrefFor({ month: shiftMonth(month, -1) })} aria-label="Previous month">‹</Link>
                    <Link href={hrefFor({ month: undefined })}>Today</Link>
                    <Link href={hrefFor({ month: shiftMonth(month, 1) })} aria-label="Next month">›</Link>
                  </div>
                </header>

                <div className={s.calendarGrid}>
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <div key={d} className={s.calendarDow}>{d}</div>
                  ))}
                  {cells.map((d) => {
                    const key = d.toISOString().slice(0, 10);
                    const dayRows = byDay.get(key) ?? [];
                    const outside = d.getUTCMonth() !== monthNum - 1;
                    return (
                      <div
                        key={key}
                        className={`${s.calendarCell} ${outside ? s.calendarOutside : ''} ${key === todayKey ? s.calendarToday : ''}`}
                      >
                        <span className={s.calendarDay}>{d.getUTCDate()}</span>
                        <div className={s.calendarEvents}>
                          {dayRows.slice(0, 3).map((r) => {
                            const who = appointmentWho(r);
                            return (
                              <Link
                                key={r.id}
                                href={who.href}
                                className={`${s.calendarEvent} ${s[`ev_${r.status}`]}`}
                                title={`${clock(r.scheduledAt)} · ${who.label} · ${STATUS_LABEL[r.status]}`}
                              >
                                <b>{clock(r.scheduledAt)}</b>
                                <span>{who.label}</span>
                              </Link>
                            );
                          })}
                          {dayRows.length > 3 && (
                            <span className={s.calendarMore}>+{dayRows.length - 3} more</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              <aside className={s.calendarSide}>
                <SchedulingPanel
                  leads={leadOptions}
                  customers={customerOptions}
                  team={teamOptions}
                  monthLabel={monthLabel(month)}
                  cells={miniCells}
                  prevMonthHref={hrefFor({ month: shiftMonth(month, -1) })}
                  nextMonthHref={hrefFor({ month: shiftMonth(month, 1) })}
                  week={week}
                />

                <section className={s.card}>
                  <div className={s.cardHead}>
                    <h2 className={s.cardTitle}>This month</h2>
                    <span className={s.cardNote}>{monthLabel(month)}</span>
                  </div>
                  <div className={s.cardBody}>
                    <div className={s.calendarStats}>
                      {APPOINTMENT_STATUSES.map((st) => (
                        <div key={st} className={s.calendarStat}>
                          <span className={`${s.calendarStatDot} ${s[`ev_${st}`]}`} aria-hidden="true" />
                          <span>{STATUS_LABEL[st]}</span>
                          <b>{monthRows.filter((r) => r.status === st).length}</b>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>

                <section className={s.card}>
                  <div className={s.cardHead}>
                    <h2 className={s.cardTitle}>Next up</h2>
                    <span className={s.cardNote}>Scheduled</span>
                  </div>
                  {nextUp.length === 0 ? (
                    <p className={s.cardNote} style={{ padding: '16px 18px' }}>Nothing scheduled ahead.</p>
                  ) : (
                    <ul className={s.calendarNextList}>
                      {nextUp.map((r) => (
                        <li key={r.id}>
                          <Link href={appointmentWho(r).href}>{appointmentWho(r).label}</Link>
                          <span><LocalTime iso={r.scheduledAt.toISOString()} /></span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </aside>
            </div>
          ) : (
            <section className={admin.panel}>
              {rows.length === 0 ? (
                <p className={admin.empty}>
                  <strong>No appointments recorded</strong>
                  Booked appointments from REM agents and AI assistants appear here for commission reconciliation.
                </p>
              ) : (
                <div className={admin.tableWrap}>
                  <table className={admin.table}>
                    <thead>
                      <tr>
                        <th>Lead</th>
                        <th>Booked By</th>
                        <th>Scheduled</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id}>
                          <td>
                            <Link className={admin.rowLink} href={appointmentWho(r).href}>
                              <span className={admin.cellPrimary}>{appointmentWho(r).label}</span>
                            </Link>
                            <span className={`${admin.cellSecondary} ${admin.mono}`}>{appointmentWho(r).sub}</span>
                          </td>
                          <td>
                            <span className={admin.cellPrimary}>{CHANNEL_LABEL[r.bookedByChannel]}</span>
                            {r.bookedByName ? <span className={admin.cellSecondary}>{r.bookedByName}</span> : null}
                          </td>
                          <td><LocalTime iso={r.scheduledAt.toISOString()} /></td>
                          <td><AppointmentStatusSelect id={r.id} status={r.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
