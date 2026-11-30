import { requireUser } from '@/lib/auth/require';
import { currentWorkspaceId } from '@/lib/crm/workspace';
import { getStages } from '@/lib/crm/deals';
import { getTeam } from '@/lib/crm/leads';
import { SERVICES } from '@/lib/services';
import AdminTopbar from '../../AdminTopbar';
import { BackLink } from '../../CrmParts';
import DealForm from '../DealForm';
import { createDealAction } from '../actions';
import admin from '../../../admin.module.css';
import s from '../../crm.module.css';

/** A deal that did not start as a lead: an upsell, a renewal, a referral by phone. */
export const dynamic = 'force-dynamic';

export default async function NewDealPage() {
  await requireUser();
  const ws = currentWorkspaceId();
  const [stages, team] = await Promise.all([getStages(ws), getTeam()]);
  return (
    <>
      <AdminTopbar title="New deal" subtitle="For an existing customer, a referral, or anything that skipped the lead stage" />
      <div className={admin.view}>
        <BackLink href="/admin/deals">Back to deals</BackLink>
        <div className={s.formLayout}>
          <section className={`${s.card} ${s.narrow}`}>
            <div className={s.cardHead}>
              <h2 className={s.cardTitle}>Deal</h2>
              <span className={s.cardNote}>An existing company is linked by name or website</span>
            </div>
            <DealForm
              mode="new"
              action={createDealAction}
              submitLabel="Create deal"
              stages={stages.filter((x) => x.kind === 'open').map((x) => ({ id: x.id, name: x.name }))}
              stageProbabilities={Object.fromEntries(stages.map((x) => [x.id, x.probability]))}
              team={team}
              services={SERVICES.map((x) => x.name).filter((n) => n !== 'All Services')}
            />
          </section>

          <aside className={s.formAside} aria-label="Deal guidance">
            <section className={s.card}>
              <div className={s.cardHead}>
                <h2 className={s.cardTitle}>The deal, in one line</h2>
              </div>
              <div className={s.cardBody}>
                <ol className={s.sideSteps}>
                  <li><b>01</b><span><strong>What</strong> are they buying? Service and tier set the shape.</span></li>
                  <li><b>02</b><span><strong>How much?</strong> Seats × hours × rate, or a fixed monthly value.</span></li>
                  <li><b>03</b><span><strong>When?</strong> The stage and close date drive the forecast.</span></li>
                </ol>
              </div>
            </section>

            <section className={s.card}>
              <div className={s.cardBody}>
                <p className={s.sideNote}>
                  <b>Monthly value wins.</b> If a fixed monthly figure is supplied it is used
                  as-is; otherwise the form derives it from hours × rate.
                </p>
                <p className={s.sideNote}>
                  <b>Stage probability</b> is the fallback for the weighted forecast. Set a
                  deal-specific probability only when you know better than the stage default.
                </p>
              </div>
            </section>
          </aside>
        </div>
      </div>
    </>
  );
}
