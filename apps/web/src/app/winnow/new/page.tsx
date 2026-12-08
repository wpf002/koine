/**
 * Import a project from two USFM exports. The language list comes from Ford,
 * which owns Language; if Ford is down the form falls back to a typed ISO code
 * rather than blocking the import.
 */

import type { Metadata } from 'next';
import { FORD, request, toList } from '@/lib/api';
import type { LanguageSummary } from '@/lib/contracts';
import { SiteHeader } from '@/components/SiteHeader';
import { PageIntro, PageShell } from '@/components/Page';
import { ImportForm } from './ImportForm';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Import Project' };

const LANGUAGE_PAGE_LIMIT = 200;

export default async function ImportProjectPage() {
  const result = await request<unknown>(FORD, `/v1/languages?limit=${LANGUAGE_PAGE_LIMIT}`);
  const languages = result.ok
    ? toList<LanguageSummary>(result.data).sort((a, b) => a.name.localeCompare(b.name))
    : null;

  return (
    <>
      <SiteHeader />
      <PageShell>
        <PageIntro
          backTo={{ href: '/winnow', label: 'Projects' }}
          eyebrow="Winnow"
          title="Import Project"
        />
        <ImportForm languages={languages} />
      </PageShell>
    </>
  );
}
