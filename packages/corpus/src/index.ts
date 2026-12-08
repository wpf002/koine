/**
 * Corpus loading for Koine.
 *
 * One job: turn the eBible corpus — ~1,000 line-aligned public-domain Bible
 * translations — into the two shapes the engines consume, without either
 * engine having to know that a network exists.
 *
 *   Ford   gets concept occurrences and verse token counts (./frequency.ts)
 *   Winnow gets referenced verses and parallel texts   (./ebible.ts)
 *
 * The format's one hazard is positional alignment; ./vref.ts explains it and
 * every function here is written to preserve it or fail loudly.
 */

export * from './vref.js';
export * from './ebible.js';
export * from './frequency.js';
export * from './translations.js';
