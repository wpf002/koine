'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { request, WINNOW } from '@/lib/api';
import type { ImportResult, LanguageSummary } from '@/lib/contracts';
import { integer } from '@/lib/domain';
import styles from './ImportForm.module.css';

/** Matches the API's body limit for the two files together. */
const MAX_TOTAL_BYTES = 24 * 1024 * 1024;
const USFM_ACCEPT = '.usfm,.sfm,.SFM,.txt';

/** Same shape the corpus package accepts, so a typo fails here, not after a fetch. */
const TRANSLATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

type Phase = 'idle' | 'importing' | 'running';
type Mode = 'files' | 'ebible';

interface FieldErrors {
  name?: string;
  targetIso?: string;
  sourceLabel?: string;
  source?: string;
  draft?: string;
  sourceId?: string;
  draftId?: string;
}

export function ImportForm({ languages }: { languages: LanguageSummary[] | null }) {
  const router = useRouter();
  const formId = useId();
  const [mode, setMode] = useState<Mode>('files');
  const [phase, setPhase] = useState<Phase>('idle');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [draftFile, setDraftFile] = useState<File | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get('name') ?? '').trim();
    const targetIso = String(data.get('targetIso') ?? '')
      .trim()
      .toLowerCase();
    const sourceLabel = String(data.get('sourceLabel') ?? '').trim();
    const sourceId = String(data.get('sourceId') ?? '').trim();
    const draftId = String(data.get('draftId') ?? '').trim();

    const nextErrors =
      mode === 'files'
        ? validateFiles({ name, targetIso, sourceLabel, sourceFile, draftFile })
        : validateIds({ name, targetIso, sourceId, draftId });
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setPhase('importing');
    const imported =
      mode === 'files'
        ? await request<ImportResult>(WINNOW, '/v1/projects', {
            method: 'POST',
            body: {
              name,
              targetIso,
              sourceLabel,
              sourceUsfm: await sourceFile!.text(),
              draftUsfm: await draftFile!.text(),
            },
          })
        : await request<ImportResult>(WINNOW, '/v1/projects/ebible', {
            method: 'POST',
            body: { name, targetIso, sourceTranslationId: sourceId, draftTranslationId: draftId },
          });
    if (!imported.ok) {
      setPhase('idle');
      setFormError(imported.problem.message);
      return;
    }

    setPhase('running');
    // A failed first run still opens the project: it exists, and the project
    // page shows the failed run with Run Checks one click away.
    await request(WINNOW, `/v1/projects/${imported.data.id}/runs`, { method: 'POST', body: {} });
    router.push(`/projects/${imported.data.id}`);
  }

  const busy = phase !== 'idle';

  return (
    <form
      className={styles.form}
      onSubmit={(event) => void submit(event)}
      noValidate
      aria-busy={busy}
    >
      <fieldset className={styles.group} disabled={busy}>
        <legend className={styles.legend}>Project</legend>

        <Field id={`${formId}-name`} label="Name" error={errors.name}>
          <input
            id={`${formId}-name`}
            name="name"
            placeholder="Mark, first draft"
            maxLength={120}
          />
        </Field>

        <div className={styles.pair}>
          <Field id={`${formId}-lang`} label="Target Language" error={errors.targetIso}>
            {languages ? (
              <select id={`${formId}-lang`} name="targetIso" defaultValue="">
                <option value="" disabled>
                  Choose
                </option>
                {languages.map((language) => (
                  <option key={language.iso} value={language.iso}>
                    {language.name} ({language.iso})
                  </option>
                ))}
              </select>
            ) : (
              <input id={`${formId}-lang`} name="targetIso" placeholder="kvr" maxLength={3} />
            )}
          </Field>

          {mode === 'files' && (
            <Field id={`${formId}-label`} label="Source Name" error={errors.sourceLabel}>
              <input
                id={`${formId}-label`}
                name="sourceLabel"
                placeholder="Indonesian TB"
                maxLength={120}
              />
            </Field>
          )}
        </div>
      </fieldset>

      <fieldset className={styles.group} disabled={busy}>
        <legend className={styles.legend}>Texts</legend>
        <div className={styles.modes} role="group" aria-label="Where the texts come from">
          {(
            [
              ['files', 'USFM Files'],
              ['ebible', 'eBible Corpus'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={styles.mode}
              aria-pressed={mode === value}
              onClick={() => {
                setMode(value);
                setErrors({});
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === 'files' ? (
          <div className={styles.pair}>
            <FileDrop
              id={`${formId}-source`}
              label="Source"
              file={sourceFile}
              onFile={setSourceFile}
              error={errors.source}
            />
            <FileDrop
              id={`${formId}-draft`}
              label="Draft"
              file={draftFile}
              onFile={setDraftFile}
              error={errors.draft}
            />
          </div>
        ) : (
          <div className={styles.pair}>
            <Field id={`${formId}-source-id`} label="Source ID" error={errors.sourceId}>
              <input
                id={`${formId}-source-id`}
                name="sourceId"
                placeholder="eng-engwebp"
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <Field id={`${formId}-draft-id`} label="Draft ID" error={errors.draftId}>
              <input
                id={`${formId}-draft-id`}
                name="draftId"
                placeholder="ind-ind"
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
          </div>
        )}
      </fieldset>

      <div className={styles.footer}>
        {formError && (
          <p role="alert" className={styles.formError}>
            {formError}
          </p>
        )}
        <button type="submit" className="btn btn--primary btn--lg" disabled={busy}>
          {phase === 'importing'
            ? 'Importing…'
            : phase === 'running'
              ? 'Running Checks…'
              : 'Import and Run'}
        </button>
      </div>
    </form>
  );
}

function validateProject(input: { name: string; targetIso: string }): FieldErrors {
  const errors: FieldErrors = {};
  if (input.name.length === 0) errors.name = 'Give the project a name.';
  if (!/^[a-z]{3}$/.test(input.targetIso))
    errors.targetIso = 'Choose a language, or type its three-letter ISO code.';
  return errors;
}

function validateIds(input: {
  name: string;
  targetIso: string;
  sourceId: string;
  draftId: string;
}): FieldErrors {
  const errors = validateProject(input);
  if (!TRANSLATION_ID.test(input.sourceId))
    errors.sourceId = 'Use an eBible id like eng-engwebp: language code, hyphen, project.';
  if (!TRANSLATION_ID.test(input.draftId))
    errors.draftId = 'Use an eBible id like ind-ind: language code, hyphen, project.';
  return errors;
}

function validateFiles(input: {
  name: string;
  targetIso: string;
  sourceLabel: string;
  sourceFile: File | null;
  draftFile: File | null;
}): FieldErrors {
  const errors = validateProject(input);
  if (input.sourceLabel.length === 0)
    errors.sourceLabel = 'Name the source text, e.g. the Bible it was adapted from.';
  if (!input.sourceFile) errors.source = 'Add the source USFM file.';
  if (!input.draftFile) errors.draft = 'Add the draft USFM file.';
  const total = (input.sourceFile?.size ?? 0) + (input.draftFile?.size ?? 0);
  if (total > MAX_TOTAL_BYTES)
    errors.draft = 'The two files are over 24 MB together. Import fewer books at once.';
  return errors;
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className={styles.field} data-invalid={error ? 'true' : undefined}>
      <label htmlFor={id} className={styles.label}>
        {label}
      </label>
      {children}
      {error && (
        <p className={styles.error} id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

function FileDrop({
  id,
  label,
  file,
  onFile,
  error,
}: {
  id: string;
  label: string;
  file: File | null;
  onFile: (file: File | null) => void;
  error: string | undefined;
}) {
  const [over, setOver] = useState(false);
  return (
    <div className={styles.field} data-invalid={error ? 'true' : undefined}>
      <span className={styles.label} id={`${id}-label`}>
        {label}
      </span>
      <label
        htmlFor={id}
        className={styles.drop}
        data-over={over ? 'true' : undefined}
        data-filled={file ? 'true' : undefined}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          onFile(event.dataTransfer.files[0] ?? null);
        }}
      >
        {file ? (
          <>
            <span className={styles.fileName}>{file.name}</span>
            <span className={styles.fileMeta}>
              {integer(Math.ceil(file.size / 1024))} KB · Replace
            </span>
          </>
        ) : (
          <>
            <span className={styles.dropTitle}>Drop .usfm or Browse</span>
            <span className={styles.fileMeta}>Paratext export, one or more books</span>
          </>
        )}
        <input
          id={id}
          type="file"
          accept={USFM_ACCEPT}
          className="visually-hidden"
          aria-labelledby={`${id}-label`}
          onChange={(event) => onFile(event.target.files?.[0] ?? null)}
        />
      </label>
      {error && <p className={styles.error}>{error}</p>}
    </div>
  );
}
