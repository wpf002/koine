/**
 * eBible corpus access for imports.
 *
 * Fetch options are injected through the server factory so tests can stub the
 * network. Every corpus failure maps to a client error the import form can show:
 * an unknown id is the caller's to fix, and an unreachable corpus is a 502.
 */

import {
  EBibleFetchError,
  fetchTranslation,
  fetchTranslationList,
  fetchVref,
  parseTranslationList,
  parseVref,
  type FetchOptions,
  type TranslationMeta,
  type VrefEntry,
} from '@koine/corpus';
import { HttpError, badRequest } from './errors.js';

const HTTP_NOT_FOUND = 404;

function toHttpError(error: unknown, id: string): unknown {
  if (!(error instanceof EBibleFetchError)) return error;
  if (error.kind === 'invalid-id') return badRequest(error.message);
  if (error.kind === 'http-status' && error.status === HTTP_NOT_FOUND) {
    return badRequest(
      `"${id}" is not in the eBible corpus. Check the id against its translation list.`,
    );
  }
  return new HttpError(
    502,
    'corpus_unavailable',
    'The eBible corpus could not be reached. Try again.',
  );
}

async function guarded<T>(id: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    throw toHttpError(error, id);
  }
}

export class CorpusClient {
  constructor(private readonly options: FetchOptions) {}

  async vrefs(): Promise<VrefEntry[]> {
    const file = await guarded('vref', () => fetchVref(this.options));
    return parseVref(file.text);
  }

  async translation(id: string): Promise<string> {
    const file = await guarded(id, () => fetchTranslation(id, this.options));
    return file.text;
  }

  async translationList(): Promise<TranslationMeta[]> {
    const file = await guarded('translations', () => fetchTranslationList(this.options));
    return parseTranslationList(file.text);
  }
}
