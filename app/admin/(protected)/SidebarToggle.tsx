'use client';

import { useEffect, useState } from 'react';
import styles from '../admin.module.css';

/**
 * Opens and closes the admin sidebar. Closed, the sidebar is a slim rail of
 * icon buttons (styles: html[data-sidebar='collapsed'] in admin.module.css).
 *
 * The choice is remembered in localStorage (key below) and re-applied by an
 * inline script in the layout before the page paints, so a closed sidebar
 * never flashes open on load. Only the desktop layout collapses; on a phone
 * the sidebar is already a top strip.
 */
const SIDEBAR_KEY = 'rem-admin-sidebar';

export default function SidebarToggle() {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(document.documentElement.dataset.sidebar === 'collapsed');
  }, []);

  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    if (next) document.documentElement.dataset.sidebar = 'collapsed';
    else delete document.documentElement.dataset.sidebar;
    try { localStorage.setItem(SIDEBAR_KEY, next ? 'collapsed' : 'open'); } catch { /* private mode: not remembered */ }
  };

  return (
    <button
      type="button"
      className={styles.sideToggle}
      onClick={toggle}
      aria-controls="admin-sidebar"
      aria-expanded={!collapsed}
      aria-label={collapsed ? 'Open the sidebar' : 'Close the sidebar'}
      title={collapsed ? 'Open the sidebar' : 'Close the sidebar'}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="3" />
        <path d="M9 4v16" />
        <path d={collapsed ? 'm13 10 2 2-2 2' : 'm16 10-2 2 2 2'} />
      </svg>
    </button>
  );
}
