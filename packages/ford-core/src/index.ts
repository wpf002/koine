/**
 * Ford: donor-language ranking and elicitation planning.
 *
 * Two questions a translation project has to answer before it can start, and
 * currently answers by expert intuition:
 *
 *   1. Which existing translation should we adapt from?
 *   2. Given limited field time, which words do we collect first?
 *
 * Both are computable. Neither needs the target language to have any digital
 * text, which is the constraint that makes the remaining unstarted languages
 * hard in the first place.
 */

export * from './lexical.js';
export * from './rank.js';
export * from './elicitation.js';
export * from './wordlist.js';
