'use client';

/**
 * Language list with search.
 *
 * Filtering is in-memory: the full list is fetched server-side and searched
 * locally. The demo set is small, and even a real Glottolog-scale list is
 * cheaper to filter in the browser than to round-trip per keystroke. If that
 * ever stops being true, this is the one component that has to change.
 */

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { SCRIPTURE_STATUSES } from '@koine/types';
import type { ScriptureStatus } from '@koine/types';
import type { LanguageSummary } from '@/lib/contracts';
import { compactNumber, SCRIPTURE_LABEL } from '@/lib/domain';
import { cx } from '@/lib/cx';
import { ScriptureBadge } from '@/components/Badge';
import { EmptyState } from '@/components/EmptyState';
import styles from './LanguageBrowser.module.css';

export function LanguageBrowser({ languages }: { languages: LanguageSummary[] }) {
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState<ScriptureStatus | 'ALL'>('ALL');

  const filtered = useMemo(() => {
    const needle = term.trim().toLowerCase();
    return languages
      .filter((language) => {
        if (status !== 'ALL' && language.scriptureStatus !== status) return false;
        if (needle === '') return true;
        // ISO codes are how field teams actually refer to languages, so they
        // are searched alongside the names people would type.
        return [
          language.name,
          language.iso,
          language.autonym ?? '',
          language.family ?? '',
          language.country ?? '',
          language.region ?? '',
        ]
          .join(' ')
          .toLowerCase()
          .includes(needle);
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [languages, term, status]);

  return (
    <>
      <div className={styles.controls}>
        <input
          type="search"
          className={styles.search}
          placeholder="Search by name, ISO code, family, or country"
          aria-label="Search languages"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
        />

        <label className={styles.filter}>
          Scripture
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as ScriptureStatus | 'ALL')}
          >
            <option value="ALL">Any</option>
            {SCRIPTURE_STATUSES.map((value) => (
              <option key={value} value={value}>
                {SCRIPTURE_LABEL[value]}
              </option>
            ))}
          </select>
        </label>

        <p className={styles.count} aria-live="polite">
          {filtered.length} of {languages.length}
        </p>
      </div>

      {filtered.length === 0 ? (
        <div className={styles.empty}>
          <EmptyState
            title="No languages match"
            body="Try a shorter search term, or clear the scripture filter."
          />
        </div>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Language</th>
                <th scope="col">ISO</th>
                <th scope="col" className={styles.hideNarrow}>
                  Family
                </th>
                <th scope="col" className={styles.hideNarrow}>
                  Where
                </th>
                <th scope="col" className={styles.hideNarrow}>
                  Speakers
                </th>
                <th scope="col">Scripture</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((language) => (
                <tr key={language.iso}>
                  <td className={styles.nameCell}>
                    <Link href={`/ford/${language.iso}`}>{language.name}</Link>
                    {language.autonym && <span className={styles.autonym}>{language.autonym}</span>}
                  </td>
                  <td className={styles.iso}>{language.iso}</td>
                  <td className={cx(styles.family, styles.hideNarrow)}>
                    {language.family ?? '—'}
                  </td>
                  <td className={cx(styles.place, styles.hideNarrow)}>
                    {language.country ?? language.region ?? '—'}
                  </td>
                  <td className={cx(styles.speakers, styles.hideNarrow)}>
                    {typeof language.speakers === 'number' ? compactNumber(language.speakers) : '—'}
                  </td>
                  <td>
                    <ScriptureBadge status={language.scriptureStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
