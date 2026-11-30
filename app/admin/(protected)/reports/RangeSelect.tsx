'use client';

import { useRouter } from 'next/navigation';
import s from '../crm.module.css';

/**
 * The Reports time filter. A native select keeps the control accessible and
 * lets the page stay a server component; changing it pushes the same report
 * type with the new range, so a filtered report is still a shareable URL.
 */
export default function RangeSelect({
  value,
  type,
  options,
}: {
  value: string;
  type: string;
  options: Array<{ key: string; label: string }>;
}) {
  const router = useRouter();
  return (
    <label className={s.reportRange}>
      <span className={s.srOnlyLegend}>Date range</span>
      <select
        value={value}
        aria-label="Date range"
        onChange={(e) => router.push(`/admin/reports?type=${type}&range=${e.target.value}`, { scroll: false })}
      >
        {options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
      </select>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </label>
  );
}
