/**
 * Parallel passage map.
 *
 * Pairs of passages that say substantially the same thing in the source text:
 * Synoptic parallels, Kings/Chronicles overlaps, and Old Testament quotations
 * in the New Testament.
 *
 * The check built on this needs no linguistic knowledge of the target
 * language. If the source says the same thing twice and the draft says it two
 * different ways, that is worth a look. That makes it usable by a reviewer who
 * is not a consultant, which is the point.
 *
 * This is a starter set covering the highest-value pairs. Expand it from a
 * cross-reference dataset; the format is stable.
 */

export interface PassagePair {
  /** Normalized "BOOK C:V" references. */
  a: string;
  b: string;
  /** What kind of relationship this is. */
  kind: 'synoptic' | 'historical' | 'quotation';
  /** Short label shown to the reviewer. */
  label: string;
}

export const PARALLEL_PASSAGES: readonly PassagePair[] = [
  // --- Synoptic parallels -------------------------------------------------
  { a: 'MAT 3:3', b: 'MRK 1:3', kind: 'synoptic', label: 'Voice in the wilderness' },
  { a: 'MRK 1:3', b: 'LUK 3:4', kind: 'synoptic', label: 'Voice in the wilderness' },
  { a: 'MAT 4:4', b: 'LUK 4:4', kind: 'synoptic', label: 'Not by bread alone' },
  { a: 'MAT 9:6', b: 'MRK 2:10', kind: 'synoptic', label: 'Authority to forgive sins' },
  { a: 'MRK 2:10', b: 'LUK 5:24', kind: 'synoptic', label: 'Authority to forgive sins' },
  { a: 'MAT 12:8', b: 'MRK 2:28', kind: 'synoptic', label: 'Lord of the Sabbath' },
  { a: 'MRK 2:28', b: 'LUK 6:5', kind: 'synoptic', label: 'Lord of the Sabbath' },
  { a: 'MAT 16:16', b: 'MRK 8:29', kind: 'synoptic', label: "Peter's confession" },
  { a: 'MRK 8:29', b: 'LUK 9:20', kind: 'synoptic', label: "Peter's confession" },
  { a: 'MAT 22:37', b: 'MRK 12:30', kind: 'synoptic', label: 'Greatest commandment' },
  { a: 'MRK 12:30', b: 'LUK 10:27', kind: 'synoptic', label: 'Greatest commandment' },
  { a: 'MAT 24:35', b: 'MRK 13:31', kind: 'synoptic', label: 'Heaven and earth pass away' },
  { a: 'MRK 13:31', b: 'LUK 21:33', kind: 'synoptic', label: 'Heaven and earth pass away' },
  { a: 'MAT 26:26', b: 'MRK 14:22', kind: 'synoptic', label: 'Words of institution' },
  { a: 'MRK 14:22', b: 'LUK 22:19', kind: 'synoptic', label: 'Words of institution' },

  // --- Kings / Chronicles -------------------------------------------------
  { a: '2SA 5:1', b: '1CH 11:1', kind: 'historical', label: 'David made king' },
  { a: '2SA 7:13', b: '1CH 17:12', kind: 'historical', label: 'House for my name' },
  { a: '1KI 8:11', b: '2CH 5:14', kind: 'historical', label: 'Glory fills the temple' },
  { a: '2KI 25:9', b: '2CH 36:19', kind: 'historical', label: 'Temple burned' },

  // --- Old Testament quoted in the New ------------------------------------
  { a: 'ISA 40:3', b: 'MAT 3:3', kind: 'quotation', label: 'Isaiah 40:3 quoted' },
  { a: 'ISA 40:3', b: 'MRK 1:3', kind: 'quotation', label: 'Isaiah 40:3 quoted' },
  { a: 'DEU 8:3', b: 'MAT 4:4', kind: 'quotation', label: 'Deuteronomy 8:3 quoted' },
  { a: 'DEU 6:5', b: 'MRK 12:30', kind: 'quotation', label: 'Shema quoted' },
  { a: 'LEV 19:18', b: 'MAT 22:39', kind: 'quotation', label: 'Love your neighbour quoted' },
  { a: 'LEV 19:18', b: 'GAL 5:14', kind: 'quotation', label: 'Love your neighbour quoted' },
  { a: 'PSA 118:22', b: 'MAT 21:42', kind: 'quotation', label: 'Rejected cornerstone quoted' },
  { a: 'PSA 118:22', b: '1PE 2:7', kind: 'quotation', label: 'Rejected cornerstone quoted' },
  { a: 'HAB 2:4', b: 'ROM 1:17', kind: 'quotation', label: 'The righteous shall live by faith' },
  { a: 'HAB 2:4', b: 'GAL 3:11', kind: 'quotation', label: 'The righteous shall live by faith' },
  { a: 'GEN 15:6', b: 'ROM 4:3', kind: 'quotation', label: 'Abraham believed God' },
  { a: 'GEN 15:6', b: 'JAS 2:23', kind: 'quotation', label: 'Abraham believed God' },
  { a: 'ISA 53:7', b: 'ACT 8:32', kind: 'quotation', label: 'Lamb before its shearer' },
  { a: 'JOL 2:32', b: 'ROM 10:13', kind: 'quotation', label: 'Whoever calls on the name' },
  { a: 'EXO 20:12', b: 'EPH 6:2', kind: 'quotation', label: 'Honour your father and mother' },
];

/** Index from a reference to every pair it participates in. */
export function buildParallelIndex(
  pairs: readonly PassagePair[] = PARALLEL_PASSAGES,
): Map<string, PassagePair[]> {
  const index = new Map<string, PassagePair[]>();
  for (const pair of pairs) {
    for (const ref of [pair.a, pair.b]) {
      const existing = index.get(ref);
      if (existing) existing.push(pair);
      else index.set(ref, [pair]);
    }
  }
  return index;
}
