/**
 * Ford language list.
 *
 * Server component fetches; the browser only gets the search interaction.
 * `force-dynamic` keeps the list out of the build, which must succeed with
 * the Ford API stopped.
 */

import type { Metadata } from 'next';
import { FORD, request, toList } from '@/lib/api';
import type { LanguageSummary } from '@/lib/contracts';
import { SiteHeader } from '@/components/SiteHeader';
import { PageIntro, PageShell } from '@/components/Page';
import { ServiceDown } from '@/components/ServiceDown';
import { EmptyState } from '@/components/EmptyState';
import { LanguageBrowser } from './LanguageBrowser';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Ford',
  description: 'Which Bible to adapt from, and which words to collect first.',
};

export default async function FordLanguagesPage() {
  const result = await request<unknown>(FORD, '/v1/languages');
  const languages = result.ok ? toList<LanguageSummary>(result.data) : [];

  return (
    <>
      <SiteHeader />
      <PageShell>
        <PageIntro eyebrow="Ford" title="Languages" />

        {!result.ok ? (
          <ServiceDown problem={result.problem} />
        ) : languages.length === 0 ? (
          <EmptyState title="No Languages" body="Run pnpm db:seed from the repository root." />
        ) : (
          <LanguageBrowser languages={languages} />
        )}
      </PageShell>
    </>
  );
}
