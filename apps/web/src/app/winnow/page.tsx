/**
 * Winnow project list.
 *
 * Server component. `force-dynamic` is load-bearing: without it Next would
 * try to fetch the project list at build time, and the build must succeed
 * with neither API running.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { request, toList, WINNOW } from '@/lib/api';
import type { ProjectSummary } from '@/lib/contracts';
import { formatTimestamp, integer } from '@/lib/domain';
import { cx } from '@/lib/cx';
import { SiteHeader } from '@/components/SiteHeader';
import { PageIntro, PageShell } from '@/components/Page';
import { ServiceDown } from '@/components/ServiceDown';
import { EmptyState } from '@/components/EmptyState';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Winnow',
  description: 'Translation QA triage: ranked review queues per project.',
};

const RUN_STATUS_CLASS: Record<string, string | undefined> = {
  FAILED: styles.runFAILED,
  RUNNING: styles.runRUNNING,
};

export default async function WinnowProjectsPage() {
  const result = await request<unknown>(WINNOW, '/v1/projects');

  return (
    <>
      <SiteHeader />
      <PageShell>
        <PageIntro
          eyebrow="Winnow"
          title="Projects"
          lede="Each project holds a source text, a draft, and the key-term list the team agreed on. Open one to work its review queue, highest-priority finding first."
        />
        {result.ok ? <ProjectList projects={toList<ProjectSummary>(result.data)} /> : <ServiceDown problem={result.problem} />}
      </PageShell>
    </>
  );
}

function ProjectList({ projects }: { projects: ProjectSummary[] }) {
  if (projects.length === 0) {
    return (
      <EmptyState
        title="No projects yet"
        body="Seed the demo project to see a populated queue: pnpm db:seed from the repository root."
      />
    );
  }

  return (
    <ul className={styles.list}>
      {projects.map((project) => (
        <li key={project.id}>
          <Link href={`/winnow/${project.id}`} className={styles.row}>
            <div className={styles.rowHead}>
              <h2 className={styles.name}>{project.name}</h2>
              {project.targetLang && (
                <span className={styles.lang}>
                  <span className={styles.iso}>{project.targetLang.iso}</span>{' '}
                  {project.targetLang.name}
                </span>
              )}
            </div>
            <p className={styles.source}>Source: {project.sourceLabel}</p>

            <dl className={styles.stats}>
              <Stat label="Verses" value={project.counts?.verses} />
              <Stat label="Drafted" value={project.counts?.drafted} />
              <Stat label="Findings" value={project.counts?.findings} />
              <Stat label="Open" value={project.counts?.open} emphasis />
              <LastRun project={project} />
            </dl>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Stat({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: number | undefined;
  emphasis?: boolean;
}) {
  // An absent count is not zero. Showing an em dash keeps the distinction
  // between "the API did not report this" and "there are none".
  return (
    <div className={cx(styles.stat, emphasis && styles.open)}>
      <dt>{label}</dt>
      <dd>{typeof value === 'number' ? integer(value) : '—'}</dd>
    </div>
  );
}

function LastRun({ project }: { project: ProjectSummary }) {
  const run = project.lastRun;
  if (!run) {
    return (
      <div className={styles.runLine}>
        <span className={styles.runStatus}>Never run</span>
      </div>
    );
  }

  return (
    <div className={styles.runLine}>
      <span className={cx(styles.runStatus, RUN_STATUS_CLASS[run.status])}>
        {run.status === 'COMPLETE' ? 'Last run' : `Last run ${run.status.toLowerCase()}`}
      </span>
      <br />
      <time dateTime={run.startedAt}>{formatTimestamp(run.finishedAt ?? run.startedAt)}</time>
      {run.status === 'FAILED' && run.error && <> · {run.error}</>}
    </div>
  );
}
