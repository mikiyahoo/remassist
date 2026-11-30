import Link from 'next/link';
import { count, desc, sql } from 'drizzle-orm';
import { getDb, isDatabaseConfigured } from '@/db';
import { leads, quizSubmissions } from '@/db/schema';
import { requireUser } from '@/lib/auth/require';
import { formatDate, formatRelativeTime } from '@/lib/leads/display';
import { faqItems, posts, reviews } from '@/db/schema';
import {
  AtAGlance,
  SystemAlerts,
  LeadPipeline,
  SourceTag,
  TopSources,
} from './DashboardPanels';
import styles from '../admin.module.css';
import AdminTopbar from './AdminTopbar';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { activityStream, comingUp, dashboardNumbers, topOpenDeals } from '@/lib/crm/reportsData';
import { listOnlineAgents } from '@/lib/crm/slaData';
import { change } from '@/lib/crm/reports';
import { effectiveProbability, formatMoney, formatMoneyShort } from '@/lib/crm/money';
import { initials } from '@/lib/crm/display';
import { LocalTime } from './leads/[id]/LeadClient';
import s from './crm.module.css';

/**
 * The admin landing page.
 *
 * 1. Greeting header ("Good morning, {name}. {date} · {leads} new leads and {posts} published posts since yesterday — all systems go.")
 * 2. 4 Metric Stat cards with icon & top-right delta badge, vertical label & value, and bottom note + action button.
 * 3. Full-width Recent leads panel — the latest 5, with a "View more" link into /admin/leads
 * 4. 2-column grid: At a glance (2x2 site health grid) + System alerts (excluding rate catalog & export CSV)
 * 5. 2-column grid: Lead pipeline (left) + Stacked Lead activity & Top sources (right)
 */
export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Dashboard',
  robots: { index: false, follow: false },
};

const RECENT = 5;

export default async function DashboardPage() {
  const user = await requireUser();

  if (!isDatabaseConfigured()) {
    return (
      <>
        <AdminTopbar title="Dashboard" subtitle="Database not configured" />
        <div className={styles.view}>
          <div className={styles.notice}>
            <strong>No database configured</strong>
            There is no <code>DATABASE_URL</code> in this environment, so there is nothing to
            count. The public form degrades too — <code>/api/leads</code> answers 503 and
            visitors fall back to composing an email, so nothing is being lost.
          </div>
        </div>
      </>
    );
  }

  const db = getDb();

  const [
    byStatus,
    totals,
    quizTotals,
    recentLeads,
    bySource,
    byDay,
    faqCounts,
    reviewCounts,
    postCounts,
  ] = await Promise.all([
    db
      .select({ status: leads.status, n: count() })
      .from(leads)
      .groupBy(leads.status),
    db.select({ n: count() }).from(leads),
    db
      .select({
        n: count(),
        anonymous: sql<number>`count(*) filter (where ${quizSubmissions.leadId} is null)`,
        completed: sql<number>`count(*) filter (where ${quizSubmissions.completed})`,
      })
      .from(quizSubmissions),
    db
      .select({
        id: leads.id,
        createdAt: leads.createdAt,
        name: leads.name,
        email: leads.email,
        status: leads.status,
        source: leads.source,
      })
      .from(leads)
      .orderBy(desc(leads.createdAt))
      .limit(RECENT),
    db.select({ source: leads.source, n: count() }).from(leads).groupBy(leads.source),
    db
      .select({
        day: sql<string>`to_char(${leads.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`,
        n: count(),
      })
      .from(leads)
      .where(sql`${leads.createdAt} >= now() - interval '14 days'`)
      .groupBy(sql`1`),
    db
      .select({
        faqLive: sql<number>`count(*) filter (where ${faqItems.published})`,
        faqTotal: count(),
      })
      .from(faqItems),
    db
      .select({ n: sql<number>`count(*) filter (where ${reviews.published})` })
      .from(reviews),
    db
      .select({
        live: sql<number>`count(*) filter (where ${posts.published})`,
        total: count(),
      })
      .from(posts),
  ]);

  const statusCount = new Map(byStatus.map((r) => [r.status, Number(r.n)]));
  const leadTotal = Number(totals[0]?.n ?? 0);
  const quizzes = Number(quizTotals[0]?.n ?? 0);
  const anonymous = Number(quizTotals[0]?.anonymous ?? 0);
  const untouched = statusCount.get('new') ?? 0;

  const sourceRows = bySource
    .map((r) => ({ source: r.source, n: Number(r.n) }))
    .sort((a, b) => b.n - a.n);

  const perDay = new Map(byDay.map((r) => [r.day, Number(r.n)]));
  const today = new Date();
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.UTC(
      today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - (13 - i),
    ));
    const key = d.toISOString().slice(0, 10);
    const dayNum = d.getUTCDate();
    const monthStr = d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' });
    return {
      label: `${dayNum} ${monthStr}`,
      n: perDay.get(key) ?? 0,
      today: i === 13,
    };
  });

  /* The person's own first name, or the start of their email; never a placeholder. */
  const firstName = user.name?.trim() ? user.name.trim().split(/\s+/)[0] : user.email.split('@')[0];
  const todayFormatted = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(today);
  const ws = currentWorkspaceId();
  const [crm, topDeals, upcoming, stream, onlineAgents] = await Promise.all([
    dashboardNumbers(ws, user.id), topOpenDeals(ws), comingUp(ws, user.id), activityStream(ws), listOnlineAgents(ws),
  ]);
  const leadsChange = change(crm.leads30, crm.leadsPrev30);
  /* Weighted pipeline as a share of the full pipeline: the average chance an open deal closes. */
  const winChance = crm.pipeline > 0 ? Math.round((crm.weighted / crm.pipeline) * 100) : 0;
  const dayMax = Math.max(1, ...days.map((d) => d.n));

  return (
    <>
      <AdminTopbar
        title="Dashboard"
        subtitle={`Welcome back, ${firstName}. Here is the business at a glance.`}
      />

      <div className={styles.view}>
        {/* Row 1: revenue as the one coloured card, then what needs a reply and what is overdue. */}
        <div className={`${s.ovGrid} ${styles.section}`}>
          <Link href="/admin/customers" className={s.ovHero} aria-label={`Monthly recurring revenue ${formatMoney(crm.mrr)}, open customers`}>
            <span className={s.ovHeroLabel}>Monthly recurring revenue · {todayFormatted}</span>
            <span className={s.ovHeroValue}>{formatMoney(crm.mrr)}<small>/mo</small></span>
            <span className={s.ovHeroFoot}>
              <span className={s.ovHeroNote}>
                {crm.customers} live {crm.customers === 1 ? 'customer' : 'customers'} · {formatMoneyShort(crm.pipeline)}/mo in open deals
                {crm.pipeline > 0 ? `, ${winChance}% average win chance` : ''}
              </span>
              <span className={s.ovTicks} aria-hidden="true">
                {Array.from({ length: 40 }, (_, i) => <i key={i} data-on={i < Math.round(winChance * 0.4) ? '' : undefined} />)}
              </span>
            </span>
          </Link>

          <Link href="/admin/leads?status=new" className={s.ovCard}>
            <span className={s.ovCardHead}>Awaiting a first reply <span className={s.ovArrow} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9" /></svg></span></span>
            <span className={s.ovBig}>{String(untouched).padStart(2, '0')}</span>
            <span>
              <span className={s.ovBars} aria-hidden="true">
                {Array.from({ length: 4 }, (_, i) => <i key={i} data-on={i < Math.min(4, untouched) ? '' : undefined} />)}
              </span>
              <span className={`${s.ovHint} ${untouched ? s.ovHintAlert : s.ovHintGood}`}>{untouched ? 'Reply to these first' : 'Every lead has had a reply'}</span>
            </span>
          </Link>

          <Link href="/admin/tasks?view=overdue" className={`${s.ovCard} ${s.ovCardSoft}`}>
            <span className={s.ovCardHead}>My overdue tasks <span className={s.ovArrow} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9" /></svg></span></span>
            <span className={s.ovBig}>{String(crm.overdueMine).padStart(2, '0')}<small>{crm.overdueAll > crm.overdueMine ? ` / ${crm.overdueAll}` : ''}</small></span>
            <span className={s.ovHint}>{crm.overdueAll > crm.overdueMine ? `${crm.overdueAll} overdue across the team` : crm.overdueMine ? 'Due before now' : 'Nothing overdue'}</span>
          </Link>
        </div>

        {/* Row 2: lead flow over two weeks, and the pipeline behind the revenue. */}
        <div className={`${s.ovWide} ${styles.section}`}>
          <section className={s.card} aria-label="New leads, last 14 days">
            <div className={s.cardHead}>
              <h2 className={s.cardTitle}>New leads</h2>
              <Link className={s.doneToggle} href="/admin/reports">Reports</Link>
            </div>
            <div className={s.ovChart}>
              <div className={s.ovChartNum}>
                <span className={s.ovBig}>{crm.leads30}</span>
                <span className={s.ovHint}>in the last 30 days</span>
                <span className={`${s.ovHint} ${leadsChange === null ? '' : leadsChange >= 0 ? s.ovHintGood : s.ovHintAlert}`}>
                  {leadsChange === null ? `${crm.leadsPrev30} in the 30 days before` : `${leadsChange > 0 ? '+' : ''}${leadsChange}% on the 30 days before`}
                </span>
              </div>
              <div className={s.ovChartBars} role="img" aria-label={`Leads per day over 14 days: ${days.map((d) => `${d.label} ${d.n}`).join(', ')}`}>
                {days.map((d) => (
                  <span key={d.label} className={s.ovBar} data-today={d.today ? '' : undefined} title={`${d.label}: ${d.n}`}>
                    <span style={{ height: `${Math.max(3, (d.n / dayMax) * 100)}%` }} />
                    {d.today && <b style={{ bottom: `calc(${Math.max(3, (d.n / dayMax) * 100)}% + 6px)` }}>{d.n} today</b>}
                  </span>
                ))}
              </div>
            </div>
            <div className={s.ovAxis} aria-hidden="true"><span>{days[0].label}</span><span>{days[7].label}</span><span>Today</span></div>
          </section>

          <Link href="/admin/deals" className={s.ovCard}>
            <span className={s.ovCardHead}>Open pipeline <span className={s.ovArrow} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M7 17 17 7M8 7h9v9" /></svg></span></span>
            <span className={s.ovBig}>{formatMoneyShort(crm.pipeline)}<small>/mo</small></span>
            <span className={s.ovHint}>{crm.openDeals} open {crm.openDeals === 1 ? 'deal' : 'deals'} · {formatMoneyShort(crm.weighted)}/mo weighted by win chance</span>
          </Link>
        </div>

        <div className={`${s.dashTriple} ${styles.section}`}>
          <section className={s.card}>
            <div className={s.cardHead}>
              <h2 className={s.cardTitle}>Top open deals</h2>
              <Link className={s.doneToggle} href="/admin/deals">Pipeline</Link>
            </div>
            {topDeals.length === 0 ? (
              <div className={s.compactEmpty}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="7" rx="1.5" /></svg>
                <strong>No open deals</strong>
                <span>Convert a qualified lead to start the pipeline.</span>
              </div>
            ) : (
              <ul className={s.miniList}>
                {topDeals.map((d) => (
                  <li key={d.id}>
                    <span>
                      <Link href={`/admin/deals/${d.id}`}>{d.title}</Link>
                      <span className={s.cardNote}> · {d.stage} · {effectiveProbability(d.probability, d.stageProbability)}%</span>
                    </span>
                    <span className={s.miniMeta}>{formatMoney(d.value, d.currency)}/mo</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={s.card}>
            <div className={s.cardHead}>
              <h2 className={s.cardTitle}>Coming up</h2>
              <Link className={s.doneToggle} href="/admin/tasks">My tasks</Link>
            </div>
            {upcoming.tasks.length === 0 && upcoming.renewals.length === 0 ? (
              <div className={s.compactEmpty}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M8 2v4M16 2v4M3 10h18M8 15h3" /></svg>
                <strong>Nothing due this week</strong>
                <span>Tasks due in the next 7 days and renewals in the next 60 show here.</span>
              </div>
            ) : (
              <ul className={s.miniList}>
                {upcoming.tasks.map((t) => {
                  const href = t.leadId ? `/admin/leads/${t.leadId}` : t.dealId ? `/admin/deals/${t.dealId}`
                    : t.engagementId ? `/admin/customers/${t.engagementId}` : t.companyId ? `/admin/companies/${t.companyId}` : '/admin/tasks';
                  const late = Boolean(t.dueAt && t.dueAt.getTime() < Date.now());
                  return (
                    <li key={t.id}>
                      <Link href={href}>{t.title}</Link>
                      <span className={`${s.miniMeta} ${late ? s.overdue : ''}`}>{late ? 'Overdue · ' : null}{t.dueAt && <LocalTime iso={t.dueAt.toISOString()} />}</span>
                    </li>
                  );
                })}
                {upcoming.renewals.map((r) => (
                  <li key={r.id}>
                    <span><Link href={`/admin/customers/${r.id}`}>{r.companyName ?? r.title}</Link><span className={s.cardNote}> · renewal · {formatMoney(r.value, r.currency)}/mo</span></span>
                    <span className={s.miniMeta}>{r.renewalDate}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className={s.card}>
            <div className={s.cardHead}>
              <h2 className={s.cardTitle}>Agents online ({onlineAgents.length})</h2>
              <span className={s.cardNote}>Last 5 minutes</span>
            </div>
            {onlineAgents.length === 0 ? (
              <div className={s.compactEmpty}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.4" /><path d="M3 20v-1.4A4.6 4.6 0 0 1 7.6 14h2.8a4.6 4.6 0 0 1 4.6 4.6V20" /><path d="M16.5 4.6a3.4 3.4 0 0 1 0 6.6M21 20v-1.4a4.6 4.6 0 0 0-3.2-4.4" /></svg>
                <strong>No agents online</strong>
                <span>Shift heartbeats appear here once an agent checks in.</span>
              </div>
            ) : (
              <ul className={s.miniList}>
                {onlineAgents.map((a) => {
                  const who = a.name?.trim() || a.email;
                  return (
                    <li key={a.sessionId}>
                      <span>
                        <span className={`${s.avatar} ${s.avatarXs} ${s.inlineAvatar}`} aria-hidden="true">{initials(who)}</span>
                        <b>{who}</b>
                        <span className={s.cardNote}> · {a.shiftType.replace('_', ' ')}</span>
                      </span>
                      <span className={s.miniMeta}><LocalTime iso={a.lastHeartbeatAt.toISOString()} /></span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className={`${s.dashMain} ${styles.section}`}>
          <section className={styles.panel}>
            <div className={styles.panelHead}>
              <div>
                <h2 className={styles.panelTitle}>Recent leads</h2>
                <p className={styles.panelSub}>Newest submissions across the site</p>
              </div>
              <Link className={styles.panelLink} href="/admin/leads">View more →</Link>
            </div>
            {recentLeads.length === 0 ? (
              <p className={styles.empty}>
                <strong>Nothing captured yet</strong>
                Leads from the contact form, the fit finder and the pricing CTA all land here.
              </p>
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th>Lead</th>
                      <th>Source</th>
                      <th>Submitted</th>
                      <th>Status</th>
                      <th style={{ width: 44 }} aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody>
                    {recentLeads.map((l) => (
                      <tr key={l.id}>
                        <td>
                          <Link className={styles.rowLink} href={`/admin/leads/${l.id}`}>
                            <span className={styles.cellPrimary}>
                              {l.name ?? 'No name given'}
                            </span>
                          </Link>
                          <span className={`${styles.cellSecondary} ${styles.mono}`}>{l.email}</span>
                        </td>
                        <td className={styles.nowrap}>
                          <SourceTag source={l.source} />
                        </td>
                        <td className={styles.nowrap}>
                          <time
                            dateTime={new Date(l.createdAt).toISOString()}
                            title={formatDate(l.createdAt)}
                            className={styles.relativeTime}
                          >
                            {formatRelativeTime(l.createdAt)}
                          </time>
                        </td>
                        <td>
                          <span className={`${styles.pill} ${styles[`s_${l.status}`]}`}>
                            {l.status}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <Link
                            className={styles.iconBtn}
                            href={`/admin/leads/${l.id}`}
                            aria-label={`Open the lead${l.name ? ` from ${l.name}` : ''}`}
                          >
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                              <path d="m9 5 7 7-7 7" />
                            </svg>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={s.card}>
            <div className={s.cardHead}>
              <h2 className={s.cardTitle}>Activity</h2>
              <span className={s.cardNote}>Latest {Math.min(stream.length, 6)} of {stream.length}</span>
            </div>
            {stream.length === 0 ? (
              <div className={s.compactEmpty}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 8v4l3 2" /></svg>
                <strong>No activity yet</strong>
                <span>Notes, calls, status changes and new leads appear here.</span>
              </div>
            ) : (
              <ul className={s.miniList}>
                {stream.slice(0, 6).map((a) => {
                  const target = a.dealId ? { href: `/admin/deals/${a.dealId}`, name: a.dealTitle }
                    : a.engagementId ? { href: `/admin/customers/${a.engagementId}`, name: a.engagementTitle }
                    : a.leadId ? { href: `/admin/leads/${a.leadId}`, name: a.leadName }
                    : a.companyId ? { href: `/admin/companies/${a.companyId}`, name: a.companyName } : null;
                  const who = a.actorName?.trim() || a.actorEmail || 'System';
                  return (
                    <li key={a.id}>
                      <span>
                        <span className={`${s.avatar} ${s.avatarXs} ${s.inlineAvatar}`} aria-hidden="true">{initials(who)}</span>
                        <b>{who}</b> {ACTIVITY_VERBS[a.type] ?? 'updated'}{' '}
                        {target && target.name ? <Link href={target.href}>{target.name}</Link> : null}
                      </span>
                      <span className={s.miniMeta}><LocalTime iso={a.occurredAt.toISOString()} /></span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Site health and configuration alerts. */}
        <div className={styles.grid2eq}>
          <AtAGlance
            counts={{
              faqLive: Number(faqCounts[0]?.faqLive ?? 0),
              faqTotal: Number(faqCounts[0]?.faqTotal ?? 0),
              reviewsLive: Number(reviewCounts[0]?.n ?? 0),
              postsLive: Number(postCounts[0]?.live ?? 0),
              postsTotal: Number(postCounts[0]?.total ?? 0),
              quizzes,
              anonymous,
            }}
          />

          <SystemAlerts
            counts={{
              mailConfigured: Boolean(process.env.AUTH_RESEND_KEY),
              anonymous,
            }}
          />
        </div>

        {/* ROW 4: 2 columns - Lead pipeline on left, stacked Activity & Sources on right */}
        <div className={styles.grid2eq}>
          <LeadPipeline statusCounts={statusCount} leadTotal={leadTotal} />
          <div className={styles.colStack}>
            <TopSources rows={sourceRows} total={leadTotal} />
          </div>
        </div>
      </div>
    </>
  );
}

const ACTIVITY_VERBS: Record<string, string> = {
  note: 'added a note on',
  call: 'logged a call with',
  email: 'emailed',
  meeting: 'met',
  status_change: 'changed the status of',
  owner_change: 'reassigned',
  stage_change: 'moved',
  file: 'added a file to',
  system: 'updated',
};
