/**
 * Review queue route.
 *
 * The server component's only job is to get the first page of data and hand it
 * to the client component. Three requests go out in parallel and they fail
 * independently on purpose:
 *
 *   queue   — required. Without it there is nothing to review, so a failure
 *             here replaces the screen with the service panel.
 *   project — degraded. A missing name costs a heading, not the screen.
 *   stats   — degraded. Losing it costs the progress denominator; the
 *             queue itself still works.
 *   map     — degraded. Losing it costs the coverage curve and book map.
 *
 * Coupling all three would mean a stats bug takes down the reviewer's queue,
 * which is exactly backwards.
 */

import type { Metadata } from 'next';
import { request, toList, WINNOW } from '@/lib/api';
import {
  normalizeFinding,
  readCursor,
  readTotal,
  type ProjectDetail,
  type ProjectMap,
  type ProjectStats,
  type RawQueueFinding,
} from '@/lib/contracts';
import { SiteHeader } from '@/components/SiteHeader';
import { ServiceDown } from '@/components/ServiceDown';
import { ReviewQueue } from './ReviewQueue';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';

/** Big enough that filtering and keyboard work stay entirely local. */
const INITIAL_PAGE_SIZE = 200;

export const metadata: Metadata = {
  title: 'Review Queue',
};

export default async function ReviewQueuePage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;

  const [projectResult, statsResult, queueResult, mapResult] = await Promise.all([
    request<ProjectDetail>(WINNOW, `/v1/projects/${projectId}`),
    request<ProjectStats>(WINNOW, `/v1/projects/${projectId}/stats`),
    request<unknown>(WINNOW, `/v1/projects/${projectId}/queue?limit=${INITIAL_PAGE_SIZE}`),
    request<ProjectMap>(WINNOW, `/v1/projects/${projectId}/map`),
  ]);

  if (!queueResult.ok) {
    return (
      <div className={styles.frame}>
        <SiteHeader wide />
        <main id="main" className={styles.fallback}>
          <div className={styles.fallbackInner}>
            <ServiceDown problem={queueResult.problem} />
          </div>
        </main>
      </div>
    );
  }

  const project = projectResult.ok ? projectResult.data : null;
  const findings = toList<RawQueueFinding>(queueResult.data).map(normalizeFinding);

  return (
    <div className={styles.frame}>
      <SiteHeader wide />
      <main id="main" className={styles.main}>
        <ReviewQueue
          // A new run replaces every finding; remounting resets the client
          // state that was seeded from the previous run's queue.
          key={statsResult.ok ? (statsResult.data.runId ?? 'none') : 'unknown'}
          projectId={projectId}
          projectName={project?.name ?? 'Review Queue'}
          sourceLabel={project?.sourceLabel ?? 'Source text'}
          targetLang={project?.targetLang ?? null}
          draftedCount={project?.draftedCount ?? null}
          initialFindings={findings}
          initialCursor={readCursor(queueResult.data)}
          totalFindings={readTotal(queueResult.data)}
          stats={statsResult.ok ? statsResult.data : null}
          map={mapResult.ok ? mapResult.data : null}
        />
      </main>
    </div>
  );
}
