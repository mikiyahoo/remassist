'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import styles from '../admin.module.css';

/**
 * The pill menu at the top of every admin page: the CRM's main areas, with
 * the current one filled. The sidebar still lists everything; this is the
 * short path between the screens used all day.
 */
const ITEMS = [
  { href: '/admin', label: 'Dashboard', exact: true },
  { href: '/admin/leads', label: 'Leads' },
  { href: '/admin/deals', label: 'Deals' },
  { href: '/admin/customers', label: 'Customers' },
  { href: '/admin/invoices', label: 'Invoices' },
  { href: '/admin/reports', label: 'Reports' },
] as const;

export default function TopMenu() {
  const pathname = usePathname() ?? '';
  return (
    <nav className={styles.topMenu} aria-label="Main areas">
      {ITEMS.map((item) => {
        const active = 'exact' in item && item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`${styles.topMenuItem} ${active ? styles.topMenuOn : ''}`}
            aria-current={active ? 'page' : undefined}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
