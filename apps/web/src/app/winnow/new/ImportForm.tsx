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

type Phase = 'idle' | 'importing' | 'running';

interface FieldErrors {
  name?: string;
  targetIso?: string;
  sourceLabel?: string;
  source?: string;
  draft?: string;
}

export function ImportForm({ languages }: { languages: LanguageSummary[] | null }) {
  const router = useRouter();
  const formId = useId();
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

    const nextErrors = validate({ name, targetIso, sourceLabel, sourceFile, draftFile });
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0 || !sourceFile || !draftFile) return;

    setPhase('importing');
    const [sourceUsfm, draftUsfm] = await Promise.all([sourceFile.text(), draftFile.text()]);
    const imported = await request<ImportResult>(WINNOW, '/v1/projects', {
      method: 'POST',
      body: { name, targetIso, sourceLabel, sourceUsfm, draftUsfm },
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
    router.push(`/winnow/${imported.data.id}`);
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

          <Field id={`${formId}-label`} label="Source Name" error={errors.sourceLabel}>
            <input
              id={`${formId}-label`}
              name="sourceLabel"
              placeholder="Indonesian TB"
              maxLength={120}
            />
          </Field>
        </div>
      </fieldset>

      <fieldset className={styles.group} disabled={busy}>
        <legend className={styles.legend}>USFM Files</legend>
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

function validate(input: {
  name: string;
  targetIso: string;
  sourceLabel: string;
  sourceFile: File | null;
  draftFile: File | null;
}): FieldErrors {
  const errors: FieldErrors = {};
  if (input.name.length === 0) errors.name = 'Give the project a name.';
  if (!/^[a-z]{3}$/.test(input.targetIso))
    errors.targetIso = 'Choose a language, or type its three-letter ISO code.';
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
