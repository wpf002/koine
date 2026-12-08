'use client';

/**
 * The review queue.
 *
 * This screen is the product. A consultant works it for hours at a stretch, so
 * three things drive every decision here:
 *
 *   1. The keyboard is the primary interface. j/k move, a accepts, d dismisses,
 *      and both actions advance — a queue you have to click through is a queue
 *      you work slower than you read.
 *   2. Nothing moves under the cursor. Resolved findings stay in place, greyed,
 *      rather than disappearing, so a mistyped key is always recoverable and
 *      the list never renumbers itself mid-keystroke.
 *   3. Filtering is local. A generous first page is fetched server-side and
 *      every filter runs in memory, because a network round trip between
 *      keystrokes is what makes a tool feel like a form instead of an editor.
 *
 * Client component throughout: all of the above is interaction state.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CHECK_TYPES, FINDING_STATUSES, SEVERITIES } from '@koine/types';
import type { CheckType, FindingStatus, Severity } from '@koine/types';
import { request, WINNOW } from '@/lib/api';
import {
  normalizeFinding,
  readCursor,
  type ProjectMap,
  type HumanPrecisionResult,
  type ProjectStats,
  type QueueFinding,
  type RawQueueFinding,
  type VerdictImportResponse,
} from '@/lib/contracts';
import { CHECK_META, integer, percent, SEVERITY_LABEL, STATUS_LABEL } from '@/lib/domain';
import { cx } from '@/lib/cx';
import { CheckBadge, SeverityBadge, StatusBadge } from '@/components/Badge';
import { BookMap, type MapVerse } from '@/components/BookMap';
import { CoverageCurve } from '@/components/CoverageCurve';
import { DraftUpload } from '@/components/DraftUpload';
import { EmptyState } from '@/components/EmptyState';
import { RunChecksButton } from '@/components/RunChecksButton';
import { VerdictImport } from '@/components/VerdictImport';
import { Evidence } from './Evidence';
import styles from './ReviewQueue.module.css';

const PAGE_SIZE = 100;

/** A finding is "resolved" once it has left OPEN, however it left. */
function isResolved(status: FindingStatus): boolean {
  return status !== 'OPEN';
}

interface Filters {
  checkType: CheckType | 'ALL';
  severity: Severity | 'ALL';
  status: FindingStatus | 'ALL';
  minScore: number;
}

const DEFAULT_FILTERS: Filters = {
  checkType: 'ALL',
  severity: 'ALL',
  // Defaults to ALL, not OPEN, so accepting a finding does not make it vanish.
  status: 'ALL',
  minScore: 0,
};

export interface ReviewQueueProps {
  projectId: string;
  projectName: string;
  sourceLabel: string;
  targetLang: { iso: string; name: string } | null;
  /** Verses with draft text, or null when the project detail failed to load. */
  draftedCount: number | null;
  initialFindings: QueueFinding[];
  initialCursor: string | null;
  /** Total findings on the server, which may exceed the loaded page. */
  totalFindings: number | null;
  stats: ProjectStats | null;
  map: ProjectMap | null;
}

export function ReviewQueue(props: ReviewQueueProps) {
  const [findings, setFindings] = useState<QueueFinding[]>(props.initialFindings);
  const [cursor, setCursor] = useState<string | null>(props.initialCursor);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  /*
   * Start on the highest-scoring finding, not on whatever the API listed
   * first. The two are the same when the API sorts correctly, but the queue's
   * entire promise is "the top of this list is the worst of it", and that
   * should not depend on a server-side ORDER BY staying right.
   */
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    let top: QueueFinding | null = null;
    for (const finding of props.initialFindings) {
      if (top === null || finding.score > top.score) top = finding;
    }
    return top?.id ?? null;
  });
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [pending, setPending] = useState<Set<string>>(new Set());

  /*
   * The status each finding had when it arrived. Progress is a server-wide
   * number (there may be pages we have not loaded), so it is computed as the
   * server's own resolved count plus the net change this session — not by
   * counting the rows currently in memory.
   */
  const baselineStatus = useRef(new Map<string, FindingStatus>());
  useEffect(() => {
    for (const finding of findings) {
      if (!baselineStatus.current.has(finding.id)) {
        baselineStatus.current.set(finding.id, finding.status);
      }
    }
  }, [findings]);

  /*
   * Imported verdicts are already on the server, and the refresh that follows
   * an upload brings a resolved count that includes them. Moving their
   * baseline keeps them out of the session delta so they are not counted twice.
   */
  const applyImported = useCallback((updated: VerdictImportResponse['updated']) => {
    const byId = new Map(updated.map((finding) => [finding.id, finding]));
    for (const finding of updated) baselineStatus.current.set(finding.id, finding.status);
    setFindings((current) =>
      current.map((finding) => {
        const imported = byId.get(finding.id);
        return imported ? { ...finding, ...imported } : finding;
      }),
    );
  }, []);

  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const hasMounted = useRef(false);

  // --- Derived list -------------------------------------------------------

  const visible = useMemo(() => {
    return (
      findings
        .filter((finding) => {
          if (filters.checkType !== 'ALL' && finding.checkType !== filters.checkType) return false;
          if (filters.severity !== 'ALL' && finding.severity !== filters.severity) return false;
          if (filters.status !== 'ALL' && finding.status !== filters.status) return false;
          if (finding.score < filters.minScore) return false;
          return true;
        })
        // The API returns ranked order, but pages arrive separately and later
        // pages contain lower scores, so the accumulated set is re-sorted.
        .sort((a, b) => b.score - a.score || a.verse.ref.localeCompare(b.verse.ref))
    );
  }, [findings, filters]);

  const selected = useMemo(
    () => visible.find((finding) => finding.id === selectedId) ?? null,
    [visible, selectedId],
  );

  // Keep a valid selection when filters remove the selected row.
  useEffect(() => {
    if (visible.length === 0) {
      if (selectedId !== null) setSelectedId(null);
      return;
    }
    if (selectedId === null || !visible.some((finding) => finding.id === selectedId)) {
      setSelectedId(visible[0]?.id ?? null);
    }
  }, [visible, selectedId]);

  // Bring the selected row into view. `block: 'nearest'` scrolls the minimum
  // distance, so working down the list does not jump the pane on every step.
  useEffect(() => {
    if (selectedId === null) return;
    const element = rowRefs.current.get(selectedId);
    if (!element) return;
    element.scrollIntoView({ block: 'nearest' });
    // Not on first paint: focusing on mount would scroll the page and steal
    // focus from whatever the reader was doing.
    if (hasMounted.current) element.focus({ preventScroll: true });
    hasMounted.current = true;
  }, [selectedId]);

  // --- Actions ------------------------------------------------------------

  const move = useCallback(
    (delta: number) => {
      setSelectedId((current) => {
        if (visible.length === 0) return null;
        const index = visible.findIndex((finding) => finding.id === current);
        const next = Math.min(visible.length - 1, Math.max(0, (index === -1 ? 0 : index) + delta));
        return visible[next]?.id ?? current;
      });
    },
    [visible],
  );

  const setStatus = useCallback(async (finding: QueueFinding, status: FindingStatus) => {
    const previous = finding.status;
    if (previous === status) return;

    // Optimistic: the row updates immediately and reverts only if the PATCH
    // actually fails. At queue speed a spinner per action is unusable.
    setFindings((list) =>
      list.map((item) =>
        item.id === finding.id ? { ...item, status, reviewedAt: new Date().toISOString() } : item,
      ),
    );
    setPending((current) => new Set(current).add(finding.id));
    setAnnouncement(`${finding.verse.ref} marked ${STATUS_LABEL[status].toLowerCase()}`);

    const result = await request(WINNOW, `/v1/findings/${finding.id}`, {
      method: 'PATCH',
      body: { status },
    });

    setPending((current) => {
      const next = new Set(current);
      next.delete(finding.id);
      return next;
    });

    if (!result.ok) {
      setFindings((list) =>
        list.map((item) =>
          item.id === finding.id
            ? { ...item, status: previous, reviewedAt: finding.reviewedAt }
            : item,
        ),
      );
      setError(
        `Could not save ${finding.verse.ref}: ${result.problem.message} The change was undone.`,
      );
    }
  }, []);

  const resolveAndAdvance = useCallback(
    (status: FindingStatus) => {
      if (!selected) return;
      void setStatus(selected, status);
      move(1);
    },
    [selected, setStatus, move],
  );

  const loadMore = useCallback(async () => {
    if (cursor === null || loadingMore) return;
    setLoadingMore(true);

    const result = await request<unknown>(
      WINNOW,
      `/v1/projects/${props.projectId}/queue?limit=${PAGE_SIZE}&cursor=${encodeURIComponent(cursor)}`,
    );

    setLoadingMore(false);

    if (!result.ok) {
      setError(`Could not load more findings: ${result.problem.message}`);
      return;
    }

    const payload = result.data;
    const raw = Array.isArray(payload)
      ? (payload as RawQueueFinding[])
      : (((payload as { items?: RawQueueFinding[] }).items ?? []) as RawQueueFinding[]);

    setFindings((list) => {
      const known = new Set(list.map((finding) => finding.id));
      return [...list, ...raw.map(normalizeFinding).filter((finding) => !known.has(finding.id))];
    });
    setCursor(readCursor(payload));
  }, [cursor, loadingMore, props.projectId]);

  // --- Keyboard -----------------------------------------------------------

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // Never swallow a keystroke aimed at a form control; the filter bar has
      // a text-editable range and several selects.
      const target = event.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || target.isContentEditable) {
          if (event.key === 'Escape') target.blur();
          return;
        }
      }
      // Leave browser and OS chords alone.
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      switch (event.key) {
        case 'j':
        case 'ArrowDown':
          event.preventDefault();
          move(1);
          break;
        case 'k':
        case 'ArrowUp':
          event.preventDefault();
          move(-1);
          break;
        case 'a':
          event.preventDefault();
          resolveAndAdvance('REVIEWED');
          break;
        case 'd':
          event.preventDefault();
          resolveAndAdvance('DISMISSED');
          break;
        case '?':
          event.preventDefault();
          setShowShortcuts((open) => !open);
          break;
        case 'Escape':
          setShowShortcuts(false);
          break;
        default:
          break;
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [move, resolveAndAdvance]);

  // --- Progress -----------------------------------------------------------

  const totalFindings = props.stats?.totalFindings ?? props.totalFindings ?? findings.length;

  // The server's resolved count when the run was loaded, plus the net change
  // this session, so the readout is right even when only part is loaded.
  const serverResolved = props.stats
    ? props.stats.byStatus
        .filter((row) => isResolved(row.status))
        .reduce((sum, row) => sum + row.count, 0)
    : null;

  const sessionDelta = useMemo(() => {
    let delta = 0;
    for (const finding of findings) {
      const baseline = baselineStatus.current.get(finding.id);
      if (baseline === undefined) continue;
      delta += (isResolved(finding.status) ? 1 : 0) - (isResolved(baseline) ? 1 : 0);
    }
    return delta;
  }, [findings]);

  const resolvedCount = Math.max(
    0,
    Math.min(
      totalFindings,
      serverResolved === null
        ? findings.filter((finding) => isResolved(finding.status)).length
        : serverResolved + sessionDelta,
    ),
  );

  // Verse-level state for the curve and map: a verse is open while any of its
  // loaded findings is open. Verses with no loaded finding keep the state the
  // server reported.
  const mapVerses: MapVerse[] = useMemo(() => {
    if (!props.map) return [];
    const openByVerse = new Map<string, boolean>();
    for (const finding of findings) {
      const open = finding.status === 'OPEN';
      openByVerse.set(finding.verseId, (openByVerse.get(finding.verseId) ?? false) || open);
    }
    return props.map.flagged.map((verse) => ({
      ...verse,
      open: openByVerse.get(verse.verseId) ?? verse.open,
    }));
  }, [props.map, findings]);

  const selectVerse = useCallback(
    (verseId: string) => {
      const target = findings
        .filter((finding) => finding.verseId === verseId)
        .sort((a, b) => b.score - a.score)[0];
      if (!target) return;
      setFilters(DEFAULT_FILTERS);
      setSelectedId(target.id);
    },
    [findings],
  );

  const filtersActive =
    filters.checkType !== 'ALL' ||
    filters.severity !== 'ALL' ||
    filters.status !== 'ALL' ||
    filters.minScore > 0;

  return (
    <div className={styles.screen}>
      <div className={styles.toolbar}>
        <div className={styles.identity}>
          <Link href="/winnow" className={styles.back}>
            ← Projects
          </Link>
          <h1 className={styles.projectName}>{props.projectName}</h1>
          <p className={styles.projectMeta}>
            {props.targetLang ? `${props.targetLang.name} (${props.targetLang.iso}) · ` : ''}
            {props.sourceLabel}
          </p>
        </div>

        <div className={styles.progress}>
          <span className={styles.progressCount}>
            {integer(resolvedCount)}
            <span className={styles.progressOf}> / {integer(totalFindings)}</span>
          </span>
          <span className={styles.progressLabel}>Reviewed</span>
          <div
            className={styles.bar}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={totalFindings}
            aria-valuenow={resolvedCount}
            aria-label="Findings reviewed"
          >
            <div
              className={styles.barFill}
              style={{
                transform: `scaleX(${totalFindings > 0 ? resolvedCount / totalFindings : 0})`,
              }}
            />
          </div>
        </div>

        {props.stats?.humanPrecision && <HumanPrecisionStat result={props.stats.humanPrecision} />}

        <div className={styles.toolbarActions}>
          <button
            type="button"
            className="btn btn--quiet"
            onClick={() => setShowShortcuts(true)}
            aria-haspopup="dialog"
          >
            Shortcuts <kbd className={styles.kbd}>?</kbd>
          </button>
          {props.stats?.runId && (
            <a
              className="btn btn--quiet"
              href={`${WINNOW.baseUrl.replace(/\/$/, '')}/v1/projects/${props.projectId}/findings.csv`}
            >
              Export CSV
            </a>
          )}
          {props.stats?.runId && (
            <VerdictImport projectId={props.projectId} onImported={applyImported} />
          )}
          {props.stats?.runId && <DraftUpload projectId={props.projectId} kind="revision" />}
          <RunChecksButton projectId={props.projectId} hasRun={props.stats?.runId != null} />
        </div>
      </div>

      {props.map && props.map.flagged.length > 0 && (
        <section className={styles.overview} aria-label="Coverage and book map">
          <div className={styles.overviewCurve}>
            <h2 className={styles.overviewTitle}>Coverage</h2>
            <CoverageCurve
              weights={mapVerses.map((verse) => verse.confidence)}
              read={mapVerses.map((verse) => !verse.open)}
              compact
            />
          </div>
          <div className={styles.overviewMap}>
            <h2 className={styles.overviewTitle}>Map</h2>
            <BookMap
              books={props.map.books}
              verses={mapVerses}
              selectedVerseId={selected?.verseId ?? null}
              onSelect={selectVerse}
            />
          </div>
        </section>
      )}

      {error && (
        <div className={styles.banner} role="alert">
          <span>{error}</span>
          <button type="button" className={styles.bannerDismiss} onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className={styles.filters}>
        <label className={styles.field}>
          Check
          <select
            value={filters.checkType}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                checkType: event.target.value as Filters['checkType'],
              }))
            }
          >
            <option value="ALL">All</option>
            {CHECK_TYPES.map((type) => (
              <option key={type} value={type}>
                {CHECK_META[type].label}
              </option>
            ))}
          </select>
        </label>

        <label className={styles.field}>
          Severity
          <select
            value={filters.severity}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                severity: event.target.value as Filters['severity'],
              }))
            }
          >
            <option value="ALL">All</option>
            {SEVERITIES.map((severity) => (
              <option key={severity} value={severity}>
                {SEVERITY_LABEL[severity]}
              </option>
            ))}
          </select>
        </label>

        <label className={styles.field}>
          Status
          <select
            value={filters.status}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                status: event.target.value as Filters['status'],
              }))
            }
          >
            <option value="ALL">All</option>
            {FINDING_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABEL[status]}
              </option>
            ))}
          </select>
        </label>

        <label className={styles.field}>
          Min score
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={filters.minScore}
            onChange={(event) =>
              setFilters((current) => ({ ...current, minScore: Number(event.target.value) }))
            }
          />
          <span className={styles.scoreValue}>{filters.minScore.toFixed(2)}</span>
        </label>

        {filtersActive && (
          <button
            type="button"
            className={styles.reset}
            onClick={() => setFilters(DEFAULT_FILTERS)}
          >
            Reset filters
          </button>
        )}

        <p className={styles.filterCount}>
          {integer(visible.length)} shown · {integer(findings.length)} loaded
          {cursor !== null ? ` of ${integer(totalFindings)}` : ''}
        </p>
      </div>

      <div className={styles.split}>
        <div className={styles.listPane}>
          {visible.length === 0 ? (
            <div className={styles.emptyWrap}>
              {findings.length === 0 && props.draftedCount === 0 ? (
                <EmptyState
                  compact
                  title="No Draft Yet"
                  body="Add the draft as a USFM export."
                  action={<DraftUpload projectId={props.projectId} />}
                />
              ) : findings.length === 0 ? (
                <EmptyState
                  compact
                  title="No Findings"
                  body="Not run yet, or every check came back clean."
                />
              ) : (
                <EmptyState
                  compact
                  title="No Matches"
                  body="Every loaded finding is filtered out."
                />
              )}
            </div>
          ) : (
            <ul className={styles.list} aria-label="Findings, highest priority first">
              {visible.map((finding) => {
                const isSelected = finding.id === selectedId;
                return (
                  <li key={finding.id}>
                    <button
                      type="button"
                      ref={(element) => {
                        if (element) rowRefs.current.set(finding.id, element);
                        else rowRefs.current.delete(finding.id);
                      }}
                      className={cx(
                        styles.item,
                        isSelected && styles.itemSelected,
                        isResolved(finding.status) && styles.itemResolved,
                      )}
                      // aria-current marks the one item in the set the reader
                      // is on, which is exactly what selection means here.
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => setSelectedId(finding.id)}
                    >
                      <span className={styles.itemTop}>
                        <span className={styles.itemRef}>{finding.verse.ref}</span>
                        <span className={styles.itemScore}>{finding.score.toFixed(2)}</span>
                      </span>
                      <span className={styles.itemMessage}>{finding.message}</span>
                      <span className={styles.itemTags}>
                        <CheckBadge type={finding.checkType} short />
                        <SeverityBadge severity={finding.severity} />
                        {isResolved(finding.status) && <StatusBadge status={finding.status} />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {cursor !== null && (
            <div className={styles.listFooter}>
              <button
                type="button"
                className={styles.loadMore}
                onClick={() => void loadMore()}
                disabled={loadingMore}
              >
                {loadingMore ? 'Loading…' : `Load ${PAGE_SIZE} more`}
              </button>
            </div>
          )}
        </div>

        <div className={styles.detailPane}>
          {selected ? (
            <Detail
              finding={selected}
              pending={pending.has(selected.id)}
              onStatus={(status) => void setStatus(selected, status)}
            />
          ) : (
            <div className={styles.emptyWrap}>
              <EmptyState
                compact
                title="Nothing selected"
                body="Choose a finding from the list, or press j to start at the top."
              />
            </div>
          )}
        </div>
      </div>

      <div className={styles.hints}>
        <Hint keys={['j', 'k']} label="move" />
        <Hint keys={['a']} label="worth reading" />
        <Hint keys={['d']} label="not worth it" />
        <Hint keys={['?']} label="all shortcuts" />
        <span className={styles.hintNote}>Actions advance to the next finding.</span>
      </div>

      {/* Announcements for keyboard actions; the visual change is the row itself. */}
      <p aria-live="polite" className="visually-hidden">
        {announcement}
      </p>

      {showShortcuts && <ShortcutOverlay onClose={() => setShowShortcuts(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Detail pane
// ---------------------------------------------------------------------------

function Detail({
  finding,
  pending,
  onStatus,
}: {
  finding: QueueFinding;
  pending: boolean;
  onStatus: (status: FindingStatus) => void;
}) {
  const { verse } = finding;

  return (
    <article className={styles.detail} aria-label={`Finding for ${verse.ref}`}>
      <header className={styles.detailHead}>
        <div>
          <h2 className={styles.detailRef}>{verse.ref}</h2>
          <div className={styles.detailTags}>
            <CheckBadge type={finding.checkType} />
            <SeverityBadge severity={finding.severity} />
            <StatusBadge status={finding.status} />
          </div>
        </div>
        <div className={styles.detailScore}>
          <div className={styles.detailScoreValue}>{finding.score.toFixed(2)}</div>
          <div className={styles.detailScoreLabel}>Priority</div>
        </div>
      </header>

      <p className={styles.claim}>{finding.message}</p>

      <div className={styles.texts}>
        <section className={styles.text}>
          <span className={styles.textLabel}>Source</span>
          <p className={styles.textBody}>{verse.source || '—'}</p>
        </section>

        <section className={styles.text}>
          <span className={styles.textLabel}>Draft</span>
          {verse.draft ? (
            <p className={styles.textBody}>{verse.draft}</p>
          ) : (
            <p className={styles.textMissing}>Not drafted.</p>
          )}
        </section>

        <section className={styles.text}>
          <span className={styles.textLabel}>Back-translation</span>
          {verse.backTrans ? (
            <p className={styles.textBody}>{verse.backTrans}</p>
          ) : (
            <p className={styles.textMissing}>None</p>
          )}
        </section>
      </div>

      <Evidence finding={finding} />

      <div className={styles.actions}>
        <button
          type="button"
          className={cx(
            styles.action,
            styles.accept,
            finding.status === 'REVIEWED' && styles.actionActive,
          )}
          onClick={() => onStatus('REVIEWED')}
          disabled={pending}
        >
          Worth Reading <kbd className={styles.kbd}>a</kbd>
        </button>
        <button
          type="button"
          className={cx(
            styles.action,
            styles.dismiss,
            finding.status === 'DISMISSED' && styles.actionActive,
          )}
          onClick={() => onStatus('DISMISSED')}
          disabled={pending}
        >
          Not Worth It <kbd className={styles.kbd}>d</kbd>
        </button>
        {finding.status !== 'OPEN' && (
          <button
            type="button"
            className={styles.action}
            onClick={() => onStatus('OPEN')}
            disabled={pending}
          >
            Reopen
          </button>
        )}
        <span className={styles.actionNote}>{pending ? 'Saving…' : 'Saved'}</span>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Shortcuts
// ---------------------------------------------------------------------------

function Hint({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className={styles.hint}>
      {keys.map((key) => (
        <kbd key={key} className={styles.kbd}>
          {key}
        </kbd>
      ))}
      {label}
    </span>
  );
}

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['j', '↓'], label: 'Next finding' },
  { keys: ['k', '↑'], label: 'Previous finding' },
  { keys: ['a'], label: 'Worth reading, then advance' },
  { keys: ['d'], label: 'Not worth it, then advance' },
  { keys: ['?'], label: 'Show or hide this list' },
  { keys: ['Esc'], label: 'Close this list, or leave a filter control' },
];

function ShortcutOverlay({ onClose }: { onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);

  // Move focus into the dialog so Escape and Tab behave, and so a screen
  // reader is told the context changed.
  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <div className={styles.overlayBackdrop} onClick={onClose} role="presentation">
      <div
        className={styles.overlay}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcut-title"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className={styles.overlayTitle} id="shortcut-title">
          Keyboard Shortcuts
        </h2>
        <dl className={styles.shortcutList}>
          {SHORTCUTS.map((shortcut) => (
            <div key={shortcut.label} className={styles.shortcut}>
              <dt>
                {shortcut.keys.map((key) => (
                  <kbd key={key} className={styles.kbd}>
                    {key}
                  </kbd>
                ))}
              </dt>
              <dd>{shortcut.label}</dd>
            </div>
          ))}
        </dl>
        <button type="button" className={styles.overlayClose} onClick={onClose} ref={closeRef}>
          Close
        </button>
      </div>
    </div>
  );
}

function HumanPrecisionStat({ result }: { result: HumanPrecisionResult }) {
  if (result.precision === null) return null;
  const depthNote = result.atDepth
    .map(
      (row) =>
        `Top ${row.depth}: ${row.precision === null ? 'none judged' : percent(row.precision, 0)}` +
        `${row.complete ? '' : ` (${row.judged} judged)`}`,
    )
    .join('. ');
  return (
    <div
      className={styles.progress}
      title={`Share of judged findings marked worth reading, as of page load. ${depthNote}`}
    >
      <span className={styles.progressCount}>{percent(result.precision, 0)}</span>
      <span className={styles.progressLabel}>Worth Reading</span>
      <span className={styles.precisionNote}>
        {integer(result.judged)} of {integer(result.goal)} judged
      </span>
    </div>
  );
}
