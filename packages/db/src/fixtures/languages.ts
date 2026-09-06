/**
 * Demo languages.
 *
 * Chosen to make Ford's donor ranking legible in a single screen. The set is a
 * real one: a tight Malayic cluster in western Indonesia, the wider
 * Malayo-Polynesian neighbourhood around it, two Austronesian outliers far
 * away, and two languages from other families entirely that must sink to the
 * bottom of every ranking. If Swahili or Amharic ever outranks Minangkabau as
 * a donor for a Sumatran Malayic lect, the scorer is broken.
 *
 * Classification follows Glottolog-style paths, root first, because that is
 * what `treeProximity` in @koine/ford-core consumes: it walks the shared
 * prefix of two paths and scores by Dice coefficient. Depth therefore matters
 * as much as membership — a path that stops at "Austronesian" claims less
 * than one that runs to "Malayic", and the scorer will believe it.
 *
 * A note on where Glottolog differs from the familiar Ethnologue trees:
 *   - Javanese and Madurese hang directly off Malayo-Polynesian in Glottolog
 *     (Javanesic, Madurese) rather than sitting inside a "Western
 *     Malayo-Polynesian" node, which Glottolog does not recognize.
 *   - Sundanese likewise sits in its own Sundanic branch.
 *   - Malayic, Chamic and Achinese group under Malayo-Chamic, which in turn
 *     joins Bali-Sasak-Sumbawa under Malayo-Chamic-Bal-Sas.
 *   - Swahili's top-level family in Glottolog is Atlantic-Congo, the node most
 *     other sources call Niger-Congo.
 *
 * Scripture status reflects roughly the state of published scripture in the
 * 2020s. Speaker counts are first-language estimates, rounded; several of
 * these languages have far larger second-language populations (Indonesian
 * most of all, at nearly 200 million including L2).
 */

import type { ScriptureStatus } from './types.js';

export interface LanguageFixture {
  iso: string;
  glottocode: string;
  name: string;
  autonym: string | null;
  family: string;
  /** Glottolog classification path, root first. */
  ancestry: string[];
  /** ISO 15924. */
  script: string;
  region: string;
  country: string;
  latitude: number;
  longitude: number;
  /** First-language speakers, rounded. */
  speakers: number;
  scriptureStatus: ScriptureStatus;
  /** Identifier of the best text to adapt from, or null when there is none. */
  scriptureSource: string | null;
  /** Why this language is in the demo set. Not persisted. */
  note: string;
}

// Shared prefixes, written once so the cluster cannot drift apart by typo.
const MALAYO_POLYNESIAN = ['Austronesian', 'Malayo-Polynesian'];
const MALAYO_CHAMIC = [...MALAYO_POLYNESIAN, 'Malayo-Chamic-Bal-Sas', 'Malayo-Chamic'];
const MALAYIC = [...MALAYO_CHAMIC, 'Malayic'];

export const LANGUAGES: readonly LanguageFixture[] = [
  // -------------------------------------------------------------------------
  // The Malayic core. These are the plausible donors.
  // -------------------------------------------------------------------------
  {
    iso: 'ind',
    glottocode: 'indo1316',
    name: 'Indonesian',
    autonym: 'Bahasa Indonesia',
    family: 'Austronesian',
    ancestry: [...MALAYIC, 'Malay', 'Indonesian'],
    script: 'Latn',
    region: 'Java',
    country: 'Indonesia',
    latitude: -6.2,
    longitude: 106.85,
    speakers: 43_000_000,
    scriptureStatus: 'FULL_BIBLE',
    // Alkitab Terjemahan Baru, LAI 1974.
    scriptureSource: 'ind-tb',
    note: 'The standard register of Malay used across Indonesia. Obvious first donor for any Indonesian lect.',
  },
  {
    iso: 'zsm',
    glottocode: 'stan1306',
    name: 'Standard Malay',
    autonym: 'Bahasa Melayu',
    family: 'Austronesian',
    ancestry: [...MALAYIC, 'Malay', 'Standard Malay'],
    script: 'Latn',
    region: 'Malay Peninsula',
    country: 'Malaysia',
    latitude: 3.14,
    longitude: 101.69,
    speakers: 16_000_000,
    scriptureStatus: 'FULL_BIBLE',
    // Alkitab Berita Baik.
    scriptureSource: 'zsm-abb',
    note: 'Sister standard to Indonesian. Nearly identical tree position, so lexical and geographic terms decide between them.',
  },
  {
    iso: 'min',
    glottocode: 'mina1268',
    name: 'Minangkabau',
    autonym: 'Baso Minangkabau',
    family: 'Austronesian',
    ancestry: [...MALAYIC, 'Minangkabau'],
    script: 'Latn',
    region: 'West Sumatra',
    country: 'Indonesia',
    latitude: -0.45,
    longitude: 100.4,
    speakers: 5_500_000,
    scriptureStatus: 'NEW_TESTAMENT',
    scriptureSource: 'min-nt',
    note: 'Closest tree neighbour to the Kerinci target and geographically adjacent, but only a New Testament exists — the scripture-weight term is what costs it the top spot.',
  },
  {
    iso: 'bjn',
    glottocode: 'banj1241',
    name: 'Banjar',
    autonym: 'Bahasa Banjar',
    family: 'Austronesian',
    ancestry: [...MALAYIC, 'Banjar'],
    script: 'Latn',
    region: 'South Kalimantan',
    country: 'Indonesia',
    latitude: -3.32,
    longitude: 114.59,
    speakers: 3_500_000,
    scriptureStatus: 'NEW_TESTAMENT',
    scriptureSource: 'bjn-nt',
    note: 'Malayic but across the Java Sea. Same subgroup, distant coordinates: exercises the geographic component.',
  },
  {
    iso: 'kvr',
    glottocode: 'keri1250',
    name: 'Kerinci',
    autonym: 'Baso Kincai',
    family: 'Austronesian',
    ancestry: [...MALAYIC, 'Kerinci'],
    script: 'Latn',
    region: 'Jambi, Sumatra',
    country: 'Indonesia',
    latitude: -2.06,
    longitude: 101.39,
    speakers: 290_000,
    // The demo target: a real Malayic lect of highland Sumatra with no
    // published scripture. Everything else in this file exists to be ranked
    // against it.
    scriptureStatus: 'NONE',
    scriptureSource: null,
    note: 'THE TARGET. No scripture, no wordlist in this fixture — see concepts.ts for why that omission is deliberate and what it demonstrates.',
  },

  // -------------------------------------------------------------------------
  // The wider Malayo-Polynesian neighbourhood. Related, but a branch or two out.
  // -------------------------------------------------------------------------
  {
    iso: 'ace',
    glottocode: 'achi1257',
    name: 'Acehnese',
    autonym: 'Basa Acèh',
    family: 'Austronesian',
    ancestry: [...MALAYO_CHAMIC, 'Achinese-Chamic', 'Achinese'],
    script: 'Latn',
    region: 'Aceh, Sumatra',
    country: 'Indonesia',
    latitude: 5.55,
    longitude: 95.32,
    speakers: 3_500_000,
    scriptureStatus: 'NEW_TESTAMENT',
    scriptureSource: 'ace-nt',
    note: 'Malayo-Chamic but not Malayic: its nearest relatives are the Chamic languages of Vietnam and Cambodia, not its Sumatran neighbours.',
  },
  {
    iso: 'ban',
    glottocode: 'bali1278',
    name: 'Balinese',
    autonym: 'Basa Bali',
    family: 'Austronesian',
    ancestry: [
      ...MALAYO_POLYNESIAN,
      'Malayo-Chamic-Bal-Sas',
      'Bali-Sasak-Sumbawa',
      'Balinese',
    ],
    script: 'Latn',
    region: 'Bali',
    country: 'Indonesia',
    latitude: -8.4,
    longitude: 115.19,
    speakers: 3_300_000,
    scriptureStatus: 'FULL_BIBLE',
    // Cakepan Suci.
    scriptureSource: 'ban-cs',
    note: 'A full Bible, but one node further out than Malayic. Shows scripture completeness failing to compensate for tree distance.',
  },
  {
    iso: 'jav',
    glottocode: 'java1254',
    name: 'Javanese',
    autonym: 'Basa Jawa',
    family: 'Austronesian',
    ancestry: [...MALAYO_POLYNESIAN, 'Javanesic', 'Javanese'],
    script: 'Latn',
    region: 'Central and East Java',
    country: 'Indonesia',
    latitude: -7.56,
    longitude: 110.83,
    speakers: 68_000_000,
    scriptureStatus: 'FULL_BIBLE',
    scriptureSource: 'jav-alkitab',
    note: 'Largest language in the set and fully translated, but its core vocabulary diverges sharply from Malayic (banyu vs air, wong vs orang). The wordlist should hold it back.',
  },
  {
    iso: 'sun',
    glottocode: 'sund1252',
    name: 'Sundanese',
    autonym: 'Basa Sunda',
    family: 'Austronesian',
    ancestry: [...MALAYO_POLYNESIAN, 'Sundanic', 'Sundanese'],
    script: 'Latn',
    region: 'West Java',
    country: 'Indonesia',
    latitude: -6.9,
    longitude: 107.6,
    speakers: 32_000_000,
    scriptureStatus: 'FULL_BIBLE',
    scriptureSource: 'sun-alkitab',
    note: 'Like Javanese: complete scripture, but lexically the most distant of the Indonesian languages here (cai, seuneu, jalma).',
  },
  {
    iso: 'mad',
    glottocode: 'madu1246',
    name: 'Madurese',
    autonym: 'Bhâsa Madhurâ',
    family: 'Austronesian',
    ancestry: [...MALAYO_POLYNESIAN, 'Madurese'],
    script: 'Latn',
    region: 'Madura and East Java',
    country: 'Indonesia',
    latitude: -7.0,
    longitude: 113.2,
    speakers: 7_700_000,
    scriptureStatus: 'NEW_TESTAMENT',
    scriptureSource: 'mad-nt',
    note: 'Its own primary branch of Malayo-Polynesian. Close geographically, far genealogically.',
  },

  // -------------------------------------------------------------------------
  // Austronesian, but the far ends of it. Family membership alone should not
  // be enough to make a donor.
  // -------------------------------------------------------------------------
  {
    iso: 'tgl',
    glottocode: 'taga1270',
    name: 'Tagalog',
    autonym: 'Wikang Tagalog',
    family: 'Austronesian',
    ancestry: [
      ...MALAYO_POLYNESIAN,
      'Greater Central Philippine',
      'Central Philippine',
      'Tagalogic',
      'Tagalog',
    ],
    script: 'Latn',
    region: 'Luzon',
    country: 'Philippines',
    latitude: 14.6,
    longitude: 121.0,
    speakers: 28_000_000,
    scriptureStatus: 'FULL_BIBLE',
    scriptureSource: 'tgl-abtag',
    note: 'Same family, different half of it. Shares only two ancestry nodes with Malayic, ~2,900 km away.',
  },
  {
    iso: 'plt',
    glottocode: 'plat1254',
    name: 'Plateau Malagasy',
    autonym: 'Malagasy',
    family: 'Austronesian',
    ancestry: [
      ...MALAYO_POLYNESIAN,
      'Greater Barito',
      'East Barito',
      'Malagasic',
      'Plateau Malagasy',
    ],
    script: 'Latn',
    region: 'Central Highlands',
    country: 'Madagascar',
    latitude: -18.91,
    longitude: 47.54,
    speakers: 10_900_000,
    scriptureStatus: 'FULL_BIBLE',
    scriptureSource: 'plt-baiboly',
    note: 'Austronesian, Borneo-derived, and 6,600 km from Sumatra. The clearest test that geography is weighted but not decisive.',
  },

  // -------------------------------------------------------------------------
  // Controls. Different families entirely. These must rank badly.
  // -------------------------------------------------------------------------
  {
    iso: 'swh',
    glottocode: 'swah1253',
    name: 'Swahili',
    autonym: 'Kiswahili',
    family: 'Atlantic-Congo',
    ancestry: [
      'Atlantic-Congo',
      'Volta-Congo',
      'Benue-Congo',
      'Bantoid',
      'Southern Bantoid',
      'Narrow Bantu',
      'Sabaki',
      'Swahili',
    ],
    script: 'Latn',
    region: 'Swahili Coast',
    country: 'Tanzania',
    latitude: -6.8,
    longitude: 39.28,
    speakers: 18_000_000,
    scriptureStatus: 'FULL_BIBLE',
    scriptureSource: 'swh-biblia',
    note: 'CONTROL. A complete Bible, a Latin script, and zero genealogical or lexical relationship. Should score near the floor.',
  },
  {
    iso: 'amh',
    glottocode: 'amha1245',
    name: 'Amharic',
    autonym: 'አማርኛ',
    family: 'Afro-Asiatic',
    ancestry: [
      'Afro-Asiatic',
      'Semitic',
      'West Semitic',
      'Ethiosemitic',
      'South Ethiopic',
      'Amharic-Argobba',
      'Amharic',
    ],
    script: 'Ethi',
    region: 'Amhara',
    country: 'Ethiopia',
    latitude: 9.03,
    longitude: 38.74,
    speakers: 35_000_000,
    scriptureStatus: 'FULL_BIBLE',
    scriptureSource: 'amh-1962',
    note: 'CONTROL. Unrelated and written in Ethiopic, so the script term goes to zero as well. Should be the worst donor in the set.',
  },
];

/** The demo target for donor ranking. */
export const DEMO_TARGET_ISO = 'kvr';

/** Every ISO code this fixture owns. The seed deletes exactly these. */
export const LANGUAGE_ISOS: readonly string[] = LANGUAGES.map((l) => l.iso);
