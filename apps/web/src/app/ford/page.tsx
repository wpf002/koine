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
  description: 'Donor-language ranking and elicitation planning for low-resource translation.',
};

export default async function FordLanguagesPage() {
  const result = await request<unknown>(FORD, '/v1/languages');
  const languages = result.ok ? toList<LanguageSummary>(result.data) : [];

  return (
    <>
      <SiteHeader />
      <PageShell>
        <PageIntro
          eyebrow="Ford"
          title="Languages"
          lede="Pick a target language to see which existing translations are the best candidates to adapt from, and which words to collect first. Scripture status is shown because a language with no published text cannot be a donor, however closely related it is."
        />

        {!result.ok ? (
          <ServiceDown problem={result.problem} />
        ) : languages.length === 0 ? (
          <EmptyState
            title="No languages loaded"
            body="Seed the demo language set to see the ranking work: pnpm db:seed from the repository root."
          />
        ) : (
          <LanguageBrowser languages={languages} />
        )}
      </PageShell>
    </>
  );
}
