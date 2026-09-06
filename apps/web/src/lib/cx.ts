/**
 * Join class names, dropping anything falsy.
 *
 * CSS Module imports are typed as an index signature, so under
 * `noUncheckedIndexedAccess` every `styles.foo` is `string | undefined`.
 * Interpolating that into a template literal silently emits the string
 * "undefined" as a class. This drops it instead.
 */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter((part): part is string => typeof part === 'string' && part.length > 0).join(' ');
}
