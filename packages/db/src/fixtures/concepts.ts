/**
 * Demo elicitation wordlist.
 *
 * Forty-four concepts: thirty-eight in the Swadesh tradition — basic
 * vocabulary that resists borrowing and is therefore diagnostic of
 * relatedness — plus six theologically load-bearing terms that a Bible
 * translation cannot get wrong and that a frequency-driven plan would
 * otherwise bury (`keyTerm`).
 *
 * WHICH LANGUAGES HAVE FORMS, AND WHY THE REST DO NOT
 *
 * Forms are given for Indonesian, Standard Malay, Minangkabau, Javanese and
 * Sundanese: five languages whose basic vocabulary is well documented and
 * which between them span the interesting range — two near-identical standards
 * (ind/zsm), a Malayic sister with regular sound correspondences
 * (min: air/aia, mata/mato, langit/langik), and two Malayo-Polynesian
 * languages whose core vocabulary is simply different (jav banyu, sun cai for
 * "water").
 *
 * The demo TARGET, Kerinci (kvr), deliberately has NO forms at all. That is
 * not an oversight and it is not a gap to be filled with plausible-looking
 * inventions. Kerinci is known for irregular final-syllable alternations, so a
 * form guessed from the Malay cognate would usually be wrong, and a wrong
 * wordlist entry is worse than a missing one: `compareWordlists` scores what
 * it is given, and invented cognates would inflate the very number the field
 * team is supposed to be checking. Omission is handled correctly — Ford's
 * `scoreDonor` shrinks the lexical weight toward the tree signal below 20
 * shared concepts and says so in its rationale ("thin wordlist evidence").
 *
 * So the demo shows both paths honestly:
 *   - rank donors for kvr  -> thin evidence, tree/scripture/geography decide,
 *                             and the elicitation plan tells the team which of
 *                             these 44 concepts to collect first to fix that.
 *   - rank donors for min  -> 44 shared concepts, full lexical evidence.
 *
 * `corpusFrequency` here is a plausible order-of-magnitude placeholder so the
 * elicitation planner has something to break ties on. Real values come from
 * @koine/corpus `summarizeConceptFrequency` run over a source translation.
 */

/** ISO 639-3 code -> orthographic form. A language absent from a concept has no attested form here. */
export type FormsByIso = Readonly<Record<string, string>>;

export interface ConceptFixture {
  /** Stable key used by the corpus loader's concept lexicon. */
  key: string;
  gloss: string;
  domain: string;
  /** Theologically load-bearing: elicited in the first pass regardless of frequency. */
  keyTerm: boolean;
  /** Placeholder corpus token frequency; see the module comment. */
  corpusFrequency: number;
  forms: FormsByIso;
}

export const CONCEPTS: readonly ConceptFixture[] = [
  // --- Nature -------------------------------------------------------------
  {
    key: 'water',
    gloss: 'water',
    domain: 'nature',
    keyTerm: false,
    corpusFrequency: 1_580,
    // The classic Malayic/non-Malayic split: air ~ aia against banyu, cai.
    forms: { ind: 'air', zsm: 'air', min: 'aia', jav: 'banyu', sun: 'cai' },
  },
  {
    key: 'fire',
    gloss: 'fire',
    domain: 'nature',
    keyTerm: false,
    corpusFrequency: 620,
    forms: { ind: 'api', zsm: 'api', min: 'api', jav: 'geni', sun: 'seuneu' },
  },
  {
    key: 'sun',
    gloss: 'sun',
    domain: 'nature',
    keyTerm: false,
    corpusFrequency: 190,
    // Transparent compounds in three of the five: "eye of the day".
    forms: {
      ind: 'matahari',
      zsm: 'matahari',
      min: 'matoari',
      jav: 'srengenge',
      sun: 'panonpoé',
    },
  },
  {
    key: 'moon',
    gloss: 'moon',
    domain: 'nature',
    keyTerm: false,
    corpusFrequency: 120,
    forms: { ind: 'bulan', zsm: 'bulan', min: 'bulan', jav: 'rembulan', sun: 'bulan' },
  },
  {
    key: 'star',
    gloss: 'star',
    domain: 'nature',
    keyTerm: false,
    corpusFrequency: 90,
    forms: { ind: 'bintang', zsm: 'bintang', min: 'bintang', jav: 'lintang', sun: 'bentang' },
  },
  {
    key: 'sky',
    gloss: 'sky, heaven',
    domain: 'nature',
    keyTerm: false,
    corpusFrequency: 700,
    // Minangkabau final -t > -k is regular: langit > langik.
    forms: { ind: 'langit', zsm: 'langit', min: 'langik', jav: 'langit', sun: 'langit' },
  },
  {
    key: 'earth',
    gloss: 'earth, ground, soil',
    domain: 'nature',
    keyTerm: false,
    corpusFrequency: 980,
    forms: { ind: 'tanah', zsm: 'tanah', min: 'tanah', jav: 'lemah', sun: 'taneuh' },
  },
  {
    key: 'stone',
    gloss: 'stone',
    domain: 'nature',
    keyTerm: false,
    corpusFrequency: 340,
    forms: { ind: 'batu', zsm: 'batu', min: 'batu', jav: 'watu', sun: 'batu' },
  },
  {
    key: 'tree',
    gloss: 'tree',
    domain: 'nature',
    keyTerm: false,
    corpusFrequency: 280,
    // The one place ind and zsm part company in this list.
    forms: { ind: 'pohon', zsm: 'pokok', min: 'batang', jav: 'wit', sun: 'tangkal' },
  },
  {
    key: 'rain',
    gloss: 'rain',
    domain: 'nature',
    keyTerm: false,
    corpusFrequency: 110,
    forms: { ind: 'hujan', zsm: 'hujan', min: 'hujan', jav: 'udan', sun: 'hujan' },
  },
  {
    key: 'night',
    gloss: 'night',
    domain: 'time',
    keyTerm: false,
    corpusFrequency: 300,
    forms: { ind: 'malam', zsm: 'malam', min: 'malam', jav: 'bengi', sun: 'peuting' },
  },

  // --- Body and person ----------------------------------------------------
  {
    key: 'eye',
    gloss: 'eye',
    domain: 'body',
    keyTerm: false,
    corpusFrequency: 480,
    forms: { ind: 'mata', zsm: 'mata', min: 'mato', jav: 'mripat', sun: 'panon' },
  },
  {
    key: 'hand',
    gloss: 'hand, arm',
    domain: 'body',
    keyTerm: false,
    corpusFrequency: 1_100,
    forms: { ind: 'tangan', zsm: 'tangan', min: 'tangan', jav: 'tangan', sun: 'leungeun' },
  },
  {
    key: 'head',
    gloss: 'head',
    domain: 'body',
    keyTerm: false,
    corpusFrequency: 420,
    forms: { ind: 'kepala', zsm: 'kepala', min: 'kapalo', jav: 'sirah', sun: 'sirah' },
  },
  {
    key: 'blood',
    gloss: 'blood',
    domain: 'body',
    keyTerm: false,
    corpusFrequency: 460,
    forms: { ind: 'darah', zsm: 'darah', min: 'darah', jav: 'getih', sun: 'getih' },
  },
  {
    key: 'person',
    gloss: 'person, human being',
    domain: 'person',
    keyTerm: false,
    corpusFrequency: 2_300,
    forms: { ind: 'orang', zsm: 'orang', min: 'urang', jav: 'wong', sun: 'jalma' },
  },
  {
    key: 'name',
    gloss: 'name',
    domain: 'person',
    keyTerm: false,
    corpusFrequency: 1_000,
    forms: { ind: 'nama', zsm: 'nama', min: 'namo', jav: 'jeneng', sun: 'ngaran' },
  },
  {
    key: 'mother',
    gloss: 'mother',
    domain: 'kinship',
    keyTerm: false,
    corpusFrequency: 340,
    forms: { ind: 'ibu', zsm: 'ibu', min: 'amak', jav: 'ibu', sun: 'indung' },
  },
  {
    key: 'father',
    gloss: 'father',
    domain: 'kinship',
    keyTerm: false,
    corpusFrequency: 1_200,
    forms: { ind: 'bapak', zsm: 'bapa', min: 'apak', jav: 'bapak', sun: 'bapa' },
  },
  {
    key: 'child',
    gloss: 'child, offspring',
    domain: 'kinship',
    keyTerm: false,
    corpusFrequency: 1_600,
    // Pan-Malayic and beyond: unchanged in all five.
    forms: { ind: 'anak', zsm: 'anak', min: 'anak', jav: 'anak', sun: 'anak' },
  },

  // --- Artifacts and animals ----------------------------------------------
  {
    key: 'house',
    gloss: 'house',
    domain: 'artifact',
    keyTerm: false,
    corpusFrequency: 900,
    forms: { ind: 'rumah', zsm: 'rumah', min: 'rumah', jav: 'omah', sun: 'imah' },
  },
  {
    key: 'road',
    gloss: 'road, way, path',
    domain: 'artifact',
    keyTerm: false,
    corpusFrequency: 520,
    forms: { ind: 'jalan', zsm: 'jalan', min: 'jalan', jav: 'dalan', sun: 'jalan' },
  },
  {
    key: 'fish',
    gloss: 'fish',
    domain: 'animal',
    keyTerm: false,
    corpusFrequency: 130,
    forms: { ind: 'ikan', zsm: 'ikan', min: 'ikan', jav: 'iwak', sun: 'lauk' },
  },
  {
    key: 'bird',
    gloss: 'bird',
    domain: 'animal',
    keyTerm: false,
    corpusFrequency: 110,
    forms: { ind: 'burung', zsm: 'burung', min: 'buruang', jav: 'manuk', sun: 'manuk' },
  },

  // --- Qualities ----------------------------------------------------------
  {
    key: 'big',
    gloss: 'big, great',
    domain: 'quality',
    keyTerm: false,
    corpusFrequency: 700,
    forms: { ind: 'besar', zsm: 'besar', min: 'gadang', jav: 'gedhe', sun: 'gedé' },
  },
  {
    key: 'small',
    gloss: 'small, little',
    domain: 'quality',
    keyTerm: false,
    corpusFrequency: 260,
    forms: { ind: 'kecil', zsm: 'kecil', min: 'ketek', jav: 'cilik', sun: 'leutik' },
  },
  {
    key: 'good',
    gloss: 'good',
    domain: 'quality',
    keyTerm: false,
    corpusFrequency: 640,
    forms: { ind: 'baik', zsm: 'baik', min: 'baiak', jav: 'becik', sun: 'hadé' },
  },
  {
    key: 'new',
    gloss: 'new',
    domain: 'quality',
    keyTerm: false,
    corpusFrequency: 330,
    forms: { ind: 'baru', zsm: 'baru', min: 'baru', jav: 'anyar', sun: 'anyar' },
  },

  // --- Numbers ------------------------------------------------------------
  {
    key: 'one',
    gloss: 'one',
    domain: 'number',
    keyTerm: false,
    corpusFrequency: 1_900,
    forms: { ind: 'satu', zsm: 'satu', min: 'ciek', jav: 'siji', sun: 'hiji' },
  },
  {
    key: 'two',
    gloss: 'two',
    domain: 'number',
    keyTerm: false,
    corpusFrequency: 810,
    forms: { ind: 'dua', zsm: 'dua', min: 'duo', jav: 'loro', sun: 'dua' },
  },
  {
    key: 'three',
    gloss: 'three',
    domain: 'number',
    keyTerm: false,
    corpusFrequency: 480,
    forms: { ind: 'tiga', zsm: 'tiga', min: 'tigo', jav: 'telu', sun: 'tilu' },
  },

  // --- Verbs --------------------------------------------------------------
  {
    key: 'to_eat',
    gloss: 'to eat',
    domain: 'action',
    keyTerm: false,
    corpusFrequency: 560,
    forms: { ind: 'makan', zsm: 'makan', min: 'makan', jav: 'mangan', sun: 'dahar' },
  },
  {
    key: 'to_drink',
    gloss: 'to drink',
    domain: 'action',
    keyTerm: false,
    corpusFrequency: 250,
    forms: { ind: 'minum', zsm: 'minum', min: 'minum', jav: 'ngombe', sun: 'nginum' },
  },
  {
    key: 'to_see',
    gloss: 'to see, to look',
    domain: 'perception',
    keyTerm: false,
    corpusFrequency: 1_400,
    forms: { ind: 'lihat', zsm: 'lihat', min: 'caliak', jav: 'deleng', sun: 'nempo' },
  },
  {
    key: 'to_say',
    gloss: 'to say, to speak',
    domain: 'speech',
    keyTerm: false,
    corpusFrequency: 3_100,
    forms: { ind: 'kata', zsm: 'kata', min: 'kato', jav: 'kandha', sun: 'omong' },
  },
  {
    key: 'to_die',
    gloss: 'to die',
    domain: 'action',
    keyTerm: false,
    corpusFrequency: 780,
    forms: { ind: 'mati', zsm: 'mati', min: 'mati', jav: 'mati', sun: 'paéh' },
  },
  {
    key: 'to_give',
    gloss: 'to give',
    domain: 'action',
    keyTerm: false,
    corpusFrequency: 950,
    forms: { ind: 'beri', zsm: 'beri', min: 'bari', jav: 'weneh', sun: 'béré' },
  },
  {
    key: 'to_come',
    gloss: 'to come',
    domain: 'motion',
    keyTerm: false,
    corpusFrequency: 1_050,
    forms: { ind: 'datang', zsm: 'datang', min: 'datang', jav: 'teka', sun: 'datang' },
  },

  // --- Key terms ----------------------------------------------------------
  // Low or moderate corpus frequency, non-negotiable importance. The planner
  // forces these to the front of the elicitation queue for exactly this
  // reason: a translation that renders "water" well and "covenant" badly is
  // not a usable translation.
  {
    key: 'god',
    gloss: 'God',
    domain: 'religion',
    keyTerm: true,
    corpusFrequency: 4_400,
    // Allah is the ordinary word for God in Malay-world Christian usage.
    forms: { ind: 'Allah', zsm: 'Allah', min: 'Allah', jav: 'Gusti Allah', sun: 'Allah' },
  },
  {
    key: 'spirit',
    gloss: 'spirit, breath',
    domain: 'religion',
    keyTerm: true,
    corpusFrequency: 850,
    forms: { ind: 'roh', zsm: 'roh', min: 'roh', jav: 'roh', sun: 'roh' },
  },
  {
    key: 'sin',
    gloss: 'sin, wrongdoing',
    domain: 'religion',
    keyTerm: true,
    corpusFrequency: 620,
    forms: { ind: 'dosa', zsm: 'dosa', min: 'doso', jav: 'dosa', sun: 'dosa' },
  },
  {
    key: 'holy',
    gloss: 'holy, set apart',
    domain: 'religion',
    keyTerm: true,
    corpusFrequency: 480,
    // Minangkabau omitted: the Christian register is not established enough
    // for a confident citation form. Better a gap than a guess.
    forms: { ind: 'kudus', zsm: 'kudus', jav: 'suci', sun: 'suci' },
  },
  {
    key: 'covenant',
    gloss: 'covenant',
    domain: 'religion',
    keyTerm: true,
    corpusFrequency: 290,
    // Minangkabau omitted for the same reason as "holy".
    forms: { ind: 'perjanjian', zsm: 'perjanjian', jav: 'prajanjian', sun: 'perjangjian' },
  },
  {
    key: 'to_forgive',
    gloss: 'to forgive',
    domain: 'religion',
    keyTerm: true,
    corpusFrequency: 210,
    forms: { ind: 'ampun', zsm: 'ampun', min: 'ampun', jav: 'ngapura', sun: 'hampura' },
  },
];

/** Every concept key this fixture owns. The seed deletes exactly these. */
export const CONCEPT_KEYS: readonly string[] = CONCEPTS.map((c) => c.key);

/** Flattened wordlist rows, one per (language, concept) pair that has a form. */
export interface WordlistRow {
  iso: string;
  conceptKey: string;
  form: string;
  source: string;
}

export const WORDLIST_ROWS: readonly WordlistRow[] = CONCEPTS.flatMap((concept) =>
  Object.entries(concept.forms).map(([iso, form]) => ({
    iso,
    conceptKey: concept.key,
    form,
    source: 'koine-demo-wordlist',
  })),
);
