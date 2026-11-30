import Link from 'next/link';
import { isDatabaseConfigured } from '@/db';
import { requireUser } from '@/lib/auth/require';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { ACTIVITY_FILTERS, activityStream, type ActivityFilter } from '@/lib/crm/reportsData';
import { ACTIVITY_TYPE_LABELS, ACTIVITY_VERBS, activityTarget, initials } from '@/lib/crm/display';
import AdminTopbar from '../AdminTopbar';
import { LocalTime } from '../leads/[id]/LeadClient';
import admin from '../../admin.module.css';
import s from '../crm.module.css';

/**
 * Activity — everything the team has done across leads, deals, customers and
 * companies, newest first, filterable by kind. The dashboard shows the
 * latest few; this is the full record.
 */
export const dynamic = 'force-dynamic';

const PAGE = 50;

export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ type?: string; page?: string }> }) {
  const sp = await searchParams;
  await requireUser();
  if (!isDatabaseConfigured()) {
    return (
      <>
        <AdminTopbar title="Activity" subtitle="Database not configured" />
        <div className={admin.view}><p className={admin.empty}>No database is configured in this environment.</p></div>
      </>
    );
  }
  const type = (ACTIVITY_FILTERS as readonly string[]).includes(sp.type ?? '') ? (sp.type as ActivityFilter) : undefined;
  const page = Math.max(0, Math.min(200, Number(sp.page) || 0));
  /* One extra row tells us whether there is an older page. */
  const rows = await activityStream(currentWorkspaceId(), PAGE + 1, { offset: page * PAGE, type });
  const more = rows.length > PAGE;
  const list = rows.slice(0, PAGE);
  const href = (t: string | undefined, p: number) => {
    const q = new URLSearchParams();
    if (t) q.set('type', t);
    if (p > 0) q.set('page', String(p));
    const qs = q.toString();
    return `/admin/activity${qs ? `?${qs}` : ''}`;
  };

  return (
    <>
      <AdminTopbar title="Activity" subtitle="Everything the team has done, newest first" />
      <div className={admin.view}>
        <div className={s.listStack}>
          <nav className={s.tabs} aria-label="Kind of activity">
            <Link href={href(undefined, 0)} className={`${s.tab} ${!type ? s.tabOn : ''}`} aria-current={!type ? 'page' : undefined}>All</Link>
            {ACTIVITY_FILTERS.map((t) => (
              <Link key={t} href={href(t, 0)} className={`${s.tab} ${type === t ? s.tabOn : ''}`} aria-current={type === t ? 'page' : undefined}>
                {ACTIVITY_TYPE_LABELS[t] ?? t}
              </Link>
            ))}
          </nav>

          <section className={s.card}>
            {list.length === 0 ? (
              <p className={admin.empty}>
                <strong>Nothing {type ? 'of this kind ' : ''}yet</strong>
                Notes, calls, status changes, deal moves and updates appear here as the team works.
              </p>
            ) : (
              <ul className={s.activityList}>
                {list.map((a) => {
                  const target = activityTarget(a);
                  const who = a.actorName?.trim() || a.actorEmail || 'System';
                  return (
                    <li key={a.id} className={s.activityItem}>
                      <span className={`${s.avatar} ${s.avatarSm}`} aria-hidden="true">{initials(who)}</span>
                      <div className={s.activityText}>
                        <span>
                          <b>{who}</b> {ACTIVITY_VERBS[a.type] ?? 'updated'}{' '}
                          {target?.name ? <Link href={target.href}>{target.name}</Link> : null}
                        </span>
                        {a.body && <span className={s.activityBody}>{a.body}</span>}
                      </div>
                      <span className={s.activityMeta}>
                        <span className={s.activityKind}>{ACTIVITY_TYPE_LABELS[a.type] ?? a.type}</span>
                        <LocalTime iso={a.occurredAt.toISOString()} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {(page > 0 || more) && (
            <nav className={s.formFoot} aria-label="Pages">
              {page > 0 && <Link className={`${admin.btn} ${admin.btnGhost}`} href={href(type, page - 1)}>Newer</Link>}
              {more && <Link className={`${admin.btn} ${admin.btnGhost}`} href={href(type, page + 1)}>Older</Link>}
            </nav>
          )}
        </div>
      </div>
    </>
  );
}
