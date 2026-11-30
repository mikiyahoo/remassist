import type { ReactNode } from 'react';
import styles from '../admin.module.css';
import TopbarUser from './TopbarUser';
import TopMenu from './TopMenu';

/**
 * Shared admin topbar — used consistently across every admin page.
 *
 * Row 1 : main-area pill menu · search box · notification bell · user chip
 * Row 2 : page title + subtitle · the page's own action button
 */
export default function AdminTopbar({
  title,
  subtitle,
  action,
  hideSearch = false,
}: {
  title: ReactNode;
  subtitle: ReactNode;
  action?: ReactNode;
  hideSearch?: boolean;
}) {
  return (
    <header className={styles.topbar}>
      {/* Row 1: the main areas, then search · bell · user. */}
      <div className={styles.tbMenuRow}>
        <TopMenu />
        <div className={styles.tbRight}>
          {!hideSearch && (
            <form className={styles.tbSearch} action="/admin/leads" method="get" role="search">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.35-4.35" />
              </svg>
              <input name="q" type="search" placeholder="Search leads…" aria-label="Search leads by name, email or company" />
            </form>
          )}
          <button className={styles.tbBell} type="button" aria-label="Notifications">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            <span className={styles.tbBellDot} aria-hidden="true" />
          </button>
          <TopbarUser />
        </div>
      </div>

      {/* Row 2: page title + subtitle, and the page's own action (Export CSV, New post…). */}
      <div className={styles.tbInner}>
        <div>
          <h1 className={styles.tbTitle}>{title}</h1>
          <p className={styles.tbSub}>{subtitle}</p>
        </div>
        {action && <div className={styles.tbAction}>{action}</div>}
      </div>
    </header>
  );
}
