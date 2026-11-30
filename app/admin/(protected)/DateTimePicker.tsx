'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import s from './crm.module.css';

/**
 * Date-and-time picker in the admin's own style (the browser's built-in one
 * looks different on every system). A pill button opens a panel with a month
 * calendar, hour and minute choices and optional shortcuts; the chosen moment
 * is submitted as an ISO instant in a hidden input named `name`, so the
 * server gets the exact time whatever the agent's time zone.
 */
export interface Preset { label: string; minutes: number }

const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const pad = (n: number) => String(n).padStart(2, '0');

export default function DateTimePicker({
  name, id, defaultValue = null, placeholder = 'Choose date and time', presets = [], minuteStep = 5, emptyLabel, required = false,
}: {
  name: string;
  id?: string;
  defaultValue?: Date | null;
  placeholder?: string;
  /** Shortcuts relative to now, e.g. { label: 'Now', minutes: 0 }, { label: 'Tomorrow 10:00', … }. */
  presets?: Preset[];
  minuteStep?: number;
  /** When set, the value may be left empty and the button shows this text. */
  emptyLabel?: string;
  required?: boolean;
}) {
  const autoId = useId();
  const btnId = id ?? `dtp-${autoId}`;
  const [value, setValue] = useState<Date | null>(defaultValue);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => {
    const d = defaultValue ?? new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const wrap = useRef<HTMLDivElement>(null);

  /* Close on outside click and Escape. */
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const days = useMemo(() => {
    const first = new Date(view.y, view.m, 1);
    const lead = (first.getDay() + 6) % 7; // Monday first
    const count = new Date(view.y, view.m + 1, 0).getDate();
    return [...Array.from({ length: lead }, () => null), ...Array.from({ length: count }, (_, i) => i + 1)];
  }, [view]);

  const base = value ?? (() => { const d = new Date(); d.setSeconds(0, 0); d.setMinutes(Math.ceil(d.getMinutes() / minuteStep) * minuteStep); return d; })();
  const pick = (patch: { y?: number; m?: number; d?: number; h?: number; min?: number }) => {
    const d = new Date(base);
    if (patch.y !== undefined) d.setFullYear(patch.y);
    if (patch.m !== undefined) d.setMonth(patch.m);
    if (patch.d !== undefined) d.setDate(patch.d);
    if (patch.h !== undefined) d.setHours(patch.h);
    if (patch.min !== undefined) d.setMinutes(patch.min);
    d.setSeconds(0, 0);
    setValue(d);
  };
  const today = new Date();
  const sameDay = (a: Date, y: number, m: number, d: number) => a.getFullYear() === y && a.getMonth() === m && a.getDate() === d;
  const monthLabel = new Date(view.y, view.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const shown = value
    ? value.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : emptyLabel ?? placeholder;
  const minutes = Array.from({ length: 60 / minuteStep }, (_, i) => i * minuteStep);
  const shift = (delta: number) => setView((v) => { const d = new Date(v.y, v.m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  return (
    <div className={s.dtp} ref={wrap}>
      <input type="hidden" name={name} value={value ? value.toISOString() : ''} />
      <button
        type="button"
        id={btnId}
        className={`${s.dtpButton} ${value ? '' : s.dtpEmpty}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16" rx="3" /><path d="M8 2.5v4M16 2.5v4M3 10h18" /></svg>
        <span>{shown}</span>
      </button>
      {/* Lets a required picker block submit until a time is chosen. */}
      {required && !value && <input className={s.dtpRequired} tabIndex={-1} required value="" onChange={() => {}} aria-hidden="true" />}

      {open && (
        <div className={s.dtpPanel} role="dialog" aria-label="Choose date and time">
          {presets.length > 0 && (
            <div className={s.dtpPresets}>
              {presets.map((p) => (
                <button key={p.label} type="button" className={s.dtpChip}
                  onClick={() => { const d = new Date(Date.now() + p.minutes * 60_000); d.setSeconds(0, 0); setValue(d); setView({ y: d.getFullYear(), m: d.getMonth() }); }}>
                  {p.label}
                </button>
              ))}
            </div>
          )}
          <div className={s.dtpBody}>
            <div className={s.dtpCal}>
              <div className={s.dtpMonth}>
                <button type="button" className={s.dtpNav} onClick={() => shift(-1)} aria-label="Previous month">‹</button>
                <b>{monthLabel}</b>
                <button type="button" className={s.dtpNav} onClick={() => shift(1)} aria-label="Next month">›</button>
              </div>
              <div className={s.dtpGrid} role="grid">
                {WEEK.map((w) => <span key={w} className={s.dtpWeekday} aria-hidden="true">{w}</span>)}
                {days.map((d, i) => d === null ? <span key={`e${i}`} /> : (
                  <button
                    key={d}
                    type="button"
                    className={`${s.dtpDay} ${value && sameDay(value, view.y, view.m, d) ? s.dtpOn : ''} ${sameDay(today, view.y, view.m, d) ? s.dtpToday : ''}`}
                    aria-label={new Date(view.y, view.m, d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
                    aria-pressed={Boolean(value && sameDay(value, view.y, view.m, d))}
                    onClick={() => pick({ y: view.y, m: view.m, d })}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
            <div className={s.dtpTime}>
              <span className={s.dtpTimeLabel}>Hour</span>
              <div className={s.dtpCol} role="listbox" aria-label="Hour">
                {Array.from({ length: 24 }, (_, h) => (
                  <button key={h} type="button" role="option" aria-selected={value?.getHours() === h}
                    className={`${s.dtpSlot} ${value?.getHours() === h ? s.dtpOn : ''}`} onClick={() => pick({ h })}>
                    {pad(h)}
                  </button>
                ))}
              </div>
              <span className={s.dtpTimeLabel}>Min</span>
              <div className={s.dtpCol} role="listbox" aria-label="Minute">
                {minutes.map((m) => (
                  <button key={m} type="button" role="option" aria-selected={value?.getMinutes() === m}
                    className={`${s.dtpSlot} ${value?.getMinutes() === m ? s.dtpOn : ''}`} onClick={() => pick({ min: m })}>
                    {pad(m)}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className={s.dtpFoot}>
            {emptyLabel !== undefined && <button type="button" className={s.dtpChip} onClick={() => setValue(null)}>Clear</button>}
            <button type="button" className={s.dtpDone} onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}
