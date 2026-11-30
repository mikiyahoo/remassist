import Link from 'next/link';
import { requireUser } from '@/lib/auth/require';
import { getTeam } from '@/lib/crm/leads';
import { SERVICES } from '@/lib/services';
import AdminTopbar from '../../AdminTopbar';
import NewLeadForm from './NewLeadForm';
import admin from '../../../admin.module.css';
import s from '../../crm.module.css';

/** Add a lead by hand: a referral, an event contact, an outbound prospect. */
export const dynamic = 'force-dynamic';

export default async function NewLeadPage() {
  const me = await requireUser();
  const team = await getTeam();
  const services = SERVICES.map((x) => x.name).filter((n) => n !== 'All Services');

  return (
    <>
      <AdminTopbar title="Add lead" subtitle="Someone you met, were referred to, or are reaching out to" />
      <div className={admin.view}>
        <Link className={admin.memberBackBtn} href="/admin/leads">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M19 12H5" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
          Back to leads
        </Link>
        <div className={s.formLayout}>
          <section className={`${s.card} ${s.narrow}`}>
            <div className={s.cardHead}>
              <h2 className={s.cardTitle}>New lead</h2>
              <span className={s.cardNote}>Email is required; it is how duplicates are caught</span>
            </div>
            <NewLeadForm team={team} me={me.id} services={services} />
          </section>

          <aside className={s.formAside} aria-label="Lead capture help">
            <section className={s.card}>
              <div className={s.cardHead}>
                <h2 className={s.cardTitle}>What happens next</h2>
              </div>
              <div className={s.cardBody}>
                <ol className={s.sideSteps}>
                  <li><b>01</b><span>The lead appears in <strong>Leads</strong> immediately, with the owner you pick.</span></li>
                  <li><b>02</b><span>Its first-response clock starts now, so the 24-hour target is live.</span></li>
                  <li><b>03</b><span>Add a note or task from the lead record to plan the first contact.</span></li>
                </ol>
              </div>
            </section>

            <section className={s.card}>
              <div className={s.cardBody}>
                <p className={s.sideNote}>
                  <b>Duplicates:</b> the email address is the identity. If one already exists,
                  add what you learned to that lead instead of creating a second record.
                </p>
                <p className={s.sideNote}>
                  <b>Not sure of the source?</b> Use “Added by team” — it keeps manual
                  prospecting separate from the site’s forms and the fit finder.
                </p>
              </div>
            </section>
          </aside>
        </div>
      </div>
    </>
  );
}
