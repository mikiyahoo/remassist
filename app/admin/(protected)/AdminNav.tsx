'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import styles from '../admin.module.css';

/**
 * The sidebar links — MIGRATION-PLAN §10.
 *
 * A client component for one reason: which link is current. A server layout has
 * no access to the pathname, and the alternative — hardcoding `active` on Leads
 * — was already wrong the moment Settings existed, telling anyone on the
 * settings screen that they were looking at leads.
 *
 * It ships `usePathname` and nothing else. No data, no session, no fetching:
 * `canManageUsers` is resolved on the server and arrives as a boolean, so the
 * role never reaches the browser bundle, and hiding the Team link is cosmetic
 * anyway — the route and every action behind it re-check the role themselves.
 */
export default function AdminNav({ showTeam }: { showTeam: boolean }) {
  const pathname = usePathname() ?? '';
  const navRef = useRef<HTMLElement>(null);

  /* When the sidebar is closed only icons show, so each link carries its own
     name as a hover tooltip. Read from the label, so the two never differ. */
  useEffect(() => {
    navRef.current?.querySelectorAll('a').forEach((a) => {
      if (!a.title) a.title = a.textContent?.trim() ?? '';
    });
  }, []);

  /**
   * Prefix matching, so /admin/leads/<id> keeps Leads lit (and
   * /admin/settings/team keeps Account lit).
   *
   * Returns aria-current alongside the class because the active state is
   * carried visually by a colour and a left border, and neither reaches a
   * screen reader. Spread onto the Link so the two can never drift apart.
   */
  const link = (href: string, exact = false) => {
    const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
    return {
      className: `${styles.navLink} ${active ? styles.active : ''}`,
      'aria-current': active ? ('page' as const) : undefined,
    };
  };

  return (
    <nav ref={navRef} className={styles.navScroll} aria-label="Admin sections">

      <div className={styles.navGroup}>
        <div className={styles.navGroupTitle}>CRM</div>
        <Link {...link('/admin/leads')} href="/admin/leads">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 12h5l2 3h4l2-3h5" />
            <path d="M4 5h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" />
          </svg>
          <span>Leads</span>
        </Link>
        <Link {...link('/admin/deals')} href="/admin/deals">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="5" height="16" rx="1.5" />
            <rect x="10" y="4" width="5" height="11" rx="1.5" />
            <rect x="17" y="4" width="4" height="7" rx="1.5" />
          </svg>
          <span>Deals</span>
        </Link>
        <Link {...link('/admin/agent')} href="/admin/agent">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 13a8 8 0 0 1 16 0" />
            <rect x="2.5" y="13" width="4" height="6" rx="1.5" />
            <rect x="17.5" y="13" width="4" height="6" rx="1.5" />
            <path d="M20 19a4 4 0 0 1-4 3h-3" />
          </svg>
          <span>Agent desk</span>
        </Link>
        <Link {...link('/admin/tasks')} href="/admin/tasks">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="4" y="4" width="16" height="17" rx="2" />
            <path d="M9 2v4M15 2v4M8 11l2 2 4-4M8 17h8" />
          </svg>
          <span>Tasks</span>
        </Link>
        <Link {...link('/admin/appointments')} href="/admin/appointments">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="4" width="18" height="17" rx="2" />
            <path d="M8 2v4M16 2v4M3 10h18" />
          </svg>
          <span>Appointments</span>
        </Link>
        <Link {...link('/admin/sla-incidents')} href="/admin/sla-incidents">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m12 3 9 16H3z" />
            <path d="M12 9v4M12 17h.01" />
          </svg>
          <span>SLA Incidents</span>
        </Link>
        <Link {...link('/admin/proposals')} href="/admin/proposals">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" />
            <path d="M14 3v5h5M9 13h6M9 17h6M9 9h2" />
          </svg>
          <span>Proposals</span>
        </Link>
        <Link {...link('/admin/companies')} href="/admin/companies">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 21V5a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v16M15 9h4a1 1 0 0 1 1 1v11M3 21h18" />
            <path d="M8 8h3M8 12h3M8 16h3" />
          </svg>
          <span>Companies</span>
        </Link>
        <Link {...link('/admin/contacts')} href="/admin/contacts">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <circle cx="12" cy="10" r="3" />
            <path d="M7.5 17a4.5 4.5 0 0 1 9 0" />
          </svg>
          <span>Contacts</span>
        </Link>
        <Link {...link('/admin/quizzes')} href="/admin/quizzes">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 11l3 3 7-7" />
            <path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" />
          </svg>
          <span>Fit finder</span>
        </Link>
        <Link {...link('/admin/catalog')} href="/admin/catalog">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 6h18M3 12h18M3 18h18" />
            <circle cx="8" cy="6" r="1.6" />
            <circle cx="14" cy="12" r="1.6" />
            <circle cx="10" cy="18" r="1.6" />
          </svg>
          <span>Rates</span>
        </Link>
      </div>

      <details className={styles.navGroup} open={pathname.startsWith('/admin/content') || undefined}>
        <summary className={styles.navGroupToggle}>
          <span>Content</span>
          <svg className={styles.navGroupChevron} viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
        </summary>
        <Link {...link('/admin/content/faq')} href="/admin/content/faq">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7" />
            <path d="M12 17h.01" />
          </svg>
          <span>FAQ</span>
        </Link>
        <Link {...link('/admin/content/reviews')} href="/admin/content/reviews">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />
          </svg>
          <span>Reviews</span>
        </Link>
        <Link {...link('/admin/content/posts')} href="/admin/content/posts">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 4h9l5 5v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
            <path d="M14 4v5h5M8 13h8M8 17h5" />
          </svg>
          <span>Posts</span>
        </Link>
        <Link {...link('/admin/content/team')} href="/admin/content/team">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="9" cy="8" r="3.4" />
            <path d="M3 20v-1.4A4.6 4.6 0 0 1 7.6 14h2.8a4.6 4.6 0 0 1 4.6 4.6V20" />
            <path d="M16.5 4.6a3.4 3.4 0 0 1 0 6.6M21 20v-1.4a4.6 4.6 0 0 0-3.2-4.4" />
          </svg>
          <span>Team</span>
        </Link>
        <Link {...link('/admin/content/popups')} href="/admin/content/popups">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 4h16M4 9h16M4 14h16" />
            <rect x="17" y="4" width="4" height="4" rx="1" />
            <rect x="17" y="10" width="4" height="4" rx="1" />
          </svg>
          <span>Popups</span>
        </Link>
      </details>

      {showTeam && (
        <details className={styles.navGroup} open={pathname.startsWith('/admin/settings') || undefined}>
          <summary className={styles.navGroupToggle}>
            <span>Account</span>
            <svg className={styles.navGroupChevron} viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
          </summary>
          {/* Settings lives behind the identity chip in the topbar, so the only
              account item here is the one thing the chip cannot reach. */}
          <Link {...link('/admin/settings/team')} href="/admin/settings/team">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="9" cy="8" r="3.4" />
              <path d="M3 20v-1.4A4.6 4.6 0 0 1 7.6 14h2.8a4.6 4.6 0 0 1 4.6 4.6V20" />
              <path d="M16.5 4.6a3.4 3.4 0 0 1 0 6.6M21 20v-1.4a4.6 4.6 0 0 0-3.2-4.4" />
            </svg>
            <span>Manage team</span>
          </Link>
          <Link {...link('/admin/settings/crm')} href="/admin/settings/crm">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
              <circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" />
            </svg>
            <span>CRM settings</span>
          </Link>
        </details>
      )}
    </nav>
  );
}
