/**
 * Winnow project list.
 *
 * `force-dynamic` is load-bearing: without it Next would fetch the project
 * list at build time, and the build must succeed with neither API running.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { request, toList, WINNOW } from '@/lib/api';
import type { ProjectSummary, RunSummary } from '@/lib/contracts';
import { formatTimestamp, integer, percent, relativeTime } from '@/lib/domain';
import { cx } from '@/lib/cx';
import { SiteHeader } from '@/components/SiteHeader';
import { PageIntro, PageShell } from '@/components/Page';
import { RunChecksButton } from '@/components/RunChecksButton';
import { ServiceDown } from '@/components/ServiceDown';
import { EmptyState } from '@/components/EmptyState';
import styles from './page.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Projects',
  description: 'Translation drafts and their ranked review queues.',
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
          aside={
            <Link href="/winnow/new" className="btn btn--primary">
              Import Project
            </Link>
          }
        />
        {result.ok ? (
          <ProjectList projects={toList<ProjectSummary>(result.data)} />
        ) : (
          <ServiceDown problem={result.problem} />
        )}
      </PageShell>
    </>
  );
}

function ProjectList({ projects }: { projects: ProjectSummary[] }) {
  if (projects.length === 0) {
    return (
      <EmptyState
        title="No Projects Yet"
        body="Import a source and draft exported from Paratext."
        action={
          <Link href="/winnow/new" className="btn btn--primary">
            Import Project
          </Link>
        }
      />
    );
  }

  return (
    <ul className={styles.list}>
      {projects.map((project) => {
        const run = project.latestRun;
        const reviewed = run ? run.findingCount - run.openCount : 0;
        return (
          <li key={project.id} className={styles.row}>
            <div className={styles.head}>
              <div className={styles.identity}>
                <h2 className={styles.name}>
                  <Link href={`/winnow/${project.id}`} className={styles.nameLink}>
                    {project.name}
                  </Link>
                </h2>
                <p className={styles.meta}>
                  <span className={styles.iso}>{project.targetLang.iso}</span>
                  {project.targetLang.name}
                  <span aria-hidden="true">·</span>
                  {project.sourceLabel}
                </p>
              </div>
              <div className={styles.actions}>
                <RunChecksButton projectId={project.id} hasRun={run !== null} />
              </div>
            </div>

            <dl className={styles.stats}>
              <Stat label="Verses" value={integer(project.verseCount)} />
              <Stat label="Findings" value={run ? integer(run.findingCount) : '—'} />
              <Stat
                label="Open"
                value={run ? integer(run.openCount) : '—'}
                emphasis={!!run && run.openCount > 0}
              />
              <Stat
                label="Reviewed"
                value={run && run.findingCount > 0 ? percent(reviewed / run.findingCount) : '—'}
              />
            </dl>

            <div className={styles.progressCell}>
              {run && run.findingCount > 0 ? (
                <ReviewProgress reviewed={reviewed} total={run.findingCount} />
              ) : (
                <span className={styles.runLine}>{run ? 'Clean run' : 'Not run'}</span>
              )}
              <RunLine run={run} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Stat({
  label,
  value,
  emphasis = false,
}: {
  label: string;
  value: string;
  emphasis?: boolean;
}) {
  return (
    <div className={cx(styles.stat, emphasis && styles.emphasis)}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function ReviewProgress({ reviewed, total }: { reviewed: number; total: number }) {
  return (
    <div
      className={styles.bar}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={reviewed}
      aria-label={`${reviewed} of ${total} findings reviewed`}
    >
      <span className={styles.barFill} style={{ transform: `scaleX(${reviewed / total})` }} />
    </div>
  );
}

function RunLine({ run }: { run: RunSummary | null }) {
  if (!run) return null;
  return (
    <span className={cx(styles.runLine, run.status === 'FAILED' && styles.failed)}>
      {run.status === 'FAILED' ? `Run failed${run.error ? `: ${run.error}` : ''}` : null}
      {run.status === 'RUNNING' ? 'Running' : null}
      {run.status === 'COMPLETE' ? (
        <time dateTime={run.startedAt} title={formatTimestamp(run.finishedAt ?? run.startedAt)}>
          Run {relativeTime(new Date(run.finishedAt ?? run.startedAt))}
        </time>
      ) : null}
    </span>
  );
}
