/**
 * Local mirrors of the Prisma enums.
 *
 * The fixtures are plain data and must stay importable without a generated
 * Prisma client — they are read by tests and by the seed alike, and
 * `prisma generate` is not always available (nor needed) to look at them.
 * These unions are structurally identical to the enums in schema.prisma, so
 * they assign straight into Prisma's input types.
 */

export type ScriptureStatus = 'NONE' | 'PORTIONS' | 'NEW_TESTAMENT' | 'FULL_BIBLE';
