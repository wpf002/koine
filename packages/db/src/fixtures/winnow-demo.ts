/**
 * Winnow demo project: a 61-verse sample with planted defects.
 *
 * WHAT THIS TEXT IS, AND IS NOT
 *
 * `source` is a plain-English rendering written for this fixture. It is not a
 * quotation of any published translation.
 *
 * `draft` is a CONSTRUCTED Malay-like register. It is not Kerinci, it is not
 * Indonesian, and it is not scripture. It exists because Winnow's checks
 * measure *internal consistency* — whether a term is rendered the same way in
 * every verse, whether the draft-to-source length ratio holds steady — and
 * those properties can be demonstrated with an invented but disciplined
 * register, whereas real scripture cannot be redistributed as freely. Nobody
 * should mistake this for a translation, and no translation decision should
 * ever be based on it.
 *
 * The register obeys a fixed glossary so the consistency checks have something
 * real to measure:
 *
 *   God -> Allah            Sabbath -> hari Sabat     spirit -> roh
 *   Lord -> Tuhan           sin -> dosa               holy -> kudus
 *   Son of Man -> Anak Manusia                        faith -> iman
 *   forgive -> mengampuni / diampuni                  word (of God) -> firman
 *   heaven -> surga         sky -> langit             earth -> bumi
 *
 * The demo target language is Kerinci (kvr), the same language Ford ranks
 * donors for. Kerinci has no published scripture, which is exactly why it is
 * the target; the constructed register stands in for a draft that does not yet
 * exist.
 *
 * THE PLANTED DEFECTS
 *
 * Nine verses are deliberately broken, one defect per check that Winnow can
 * run without the ML service. Every other verse is clean and consistent, which
 * matters more than it sounds: the structural check derives its baseline from
 * the project's own median draft-to-source token ratio, so a corpus of sloppy
 * "clean" verses would widen the threshold until the real omissions hid inside
 * it. The `defect` field on each row records the intent; it is documentation,
 * not data, and is not persisted.
 *
 *   MRK 1:5   STRUCTURAL_OMISSION       a 27-token verse drafted in 5
 *   MRK 1:6   UNTRANSLATED              draft is still the English source
 *   MRK 1:14  TERM_INCONSISTENCY        "God" rendered Tuhan, not Allah
 *   MRK 1:16  ENCODING                  a U+FFFD replacement character
 *   MRK 1:34  TERM_REJECTED             "hantu", rejected for "spirit"
 *   MRK 2:9   STRUCTURAL_OMISSION       a 23-token verse drafted in 5
 *   MRK 2:10  STRUCTURAL_ADDITION       an over-explained draft, 2.5x source
 *   MRK 2:12  TERM_INCONSISTENCY        "God" rendered Tuhan, not Allah
 *   MAT 12:8  PARALLEL_PASSAGE_MISMATCH its parallel MRK 2:28 drafted differently
 *
 * MAT 12:8 and MRK 2:28 are a real pair in
 * @koine/winnow-core/src/parallel-passages.ts, as are MAT 3:3 / MRK 1:3 and
 * MAT 24:35 / MRK 13:31. The latter two are drafted consistently on purpose,
 * so the parallel check is seen to stay quiet when it should.
 */

/** Check types, mirrored from @koine/types so fixtures stay dependency-free. */
export type DemoDefect =
  | 'TERM_INCONSISTENCY'
  | 'TERM_REJECTED'
  | 'PARALLEL_PASSAGE_MISMATCH'
  | 'STRUCTURAL_OMISSION'
  | 'STRUCTURAL_ADDITION'
  | 'UNTRANSLATED'
  | 'ENCODING';

export interface DemoVerse {
  /** Normalized "MRK 1:1". */
  ref: string;
  source: string;
  draft: string;
  /** The defect this verse was written to trigger. Documentation only. */
  defect?: DemoDefect;
  /** Why, in one line. Documentation only. */
  why?: string;
}

export interface DemoTerm {
  sourceLemma: string;
  gloss: string;
  approved: string[];
  rejected: string[];
  note: string;
}

export const DEMO_PROJECT = {
  name: 'Winnow demo — Mark 1–2 sample',
  /** ISO of the target language; must exist in languages.ts. */
  targetLangIso: 'kvr',
  sourceLabel: 'Demo English source (plain-English rendering)',
} as const;

// ---------------------------------------------------------------------------
// Key terms
// ---------------------------------------------------------------------------

/**
 * The project's term list. Two entries — covenant and glory — have no
 * occurrence anywhere in this 61-verse sample. That is deliberate and normal:
 * a term list covers the book, not the slice that happens to be drafted, and
 * the checks must tolerate terms that never fire.
 */
export const DEMO_TERMS: readonly DemoTerm[] = [
  {
    sourceLemma: 'God',
    gloss: 'God, the one God',
    approved: ['Allah'],
    rejected: ['Dewa'],
    note: 'Allah is the ordinary word for God in Malay-world Christian usage. "Dewa" means a pagan deity and was rejected early.',
  },
  {
    sourceLemma: 'spirit',
    gloss: 'spirit; the Holy Spirit',
    approved: ['Roh'],
    rejected: ['hantu'],
    note: '"hantu" is a ghost or a malevolent haunt. Rejected outright, including for demons, because the register would leak.',
  },
  {
    sourceLemma: 'holy',
    gloss: 'holy, set apart',
    approved: ['kudus'],
    rejected: ['sakti'],
    note: '"sakti" is supernatural potency, not holiness.',
  },
  {
    sourceLemma: 'sin',
    gloss: 'sin, wrongdoing',
    approved: ['dosa'],
    rejected: [],
    note: 'Rendered consistently in every occurrence in this sample; it is the control against which the God misses are scored.',
  },
  {
    sourceLemma: 'forgive',
    gloss: 'to forgive',
    approved: ['mengampuni', 'diampuni', 'pengampunan'],
    rejected: [],
    note: 'Three approved forms because the target marks voice morphologically: active, passive and nominal are all the same rendering.',
  },
  {
    sourceLemma: 'faith',
    gloss: 'faith, trust',
    approved: ['iman'],
    rejected: ['kepercayaan'],
    note: '"kepercayaan" drifts toward "belief system"; the team wanted the narrower word.',
  },
  {
    sourceLemma: 'covenant',
    gloss: 'covenant',
    approved: ['perjanjian'],
    rejected: ['kontrak'],
    note: 'No occurrence in this sample. Present so the term list is realistic.',
  },
  {
    sourceLemma: 'glory',
    gloss: 'glory, weight of honour',
    approved: ['kemuliaan'],
    rejected: ['kehebatan'],
    note: 'No occurrence in this sample. "kehebatan" is mere impressiveness.',
  },
];

// ---------------------------------------------------------------------------
// Verses
// ---------------------------------------------------------------------------

export const DEMO_VERSES: readonly DemoVerse[] = [
  // --- Mark 1:1-20 --------------------------------------------------------
  {
    ref: 'MRK 1:1',
    source: 'The beginning of the good news about Jesus the Messiah, the Son of God.',
    draft: 'Inilah permulaan kabar baik tentang Yesus Sang Mesias, Anak Allah.',
  },
  {
    ref: 'MRK 1:2',
    source:
      'As it is written in the prophet Isaiah: I will send my messenger ahead of you, who will prepare your way.',
    draft:
      'Seperti yang tertulis dalam kitab nabi Yesaya: Aku mengutus utusan-Ku mendahului engkau, yang akan menyiapkan jalan-Mu.',
  },
  {
    ref: 'MRK 1:3',
    source:
      'A voice of one calling in the wilderness: Prepare the way for the Lord, make straight paths for him.',
    draft:
      'Suara orang berseru di padang gurun: Siapkan jalan bagi Tuhan, luruskan jalan bagi Dia.',
    why: 'Half of a parallel pair with MAT 3:3. Drafted consistently, so the parallel check should stay quiet here.',
  },
  {
    ref: 'MRK 1:4',
    source:
      'So John came, baptizing in the wilderness and preaching a baptism of repentance for the forgiveness of sins.',
    draft:
      'Maka Yohanes datang, membaptis di padang gurun dan memberitakan baptisan pertobatan untuk pengampunan dosa.',
  },
  {
    ref: 'MRK 1:5',
    source:
      'The whole Judean countryside and all the people of Jerusalem went out to him, and confessing their sins they were baptized by him in the Jordan River.',
    draft: 'Orang Yerusalem datang mengaku dosa.',
    defect: 'STRUCTURAL_OMISSION',
    why: 'Twenty-seven source tokens drafted in five. The crowds, the confession and the river are all gone, but "dosa" survives, so only the structural check fires.',
  },
  {
    ref: 'MRK 1:6',
    source:
      'John wore clothing made of camel hair, with a leather belt around his waist, and he ate locusts and wild honey.',
    draft:
      'John wore clothing made of camel hair, with a leather belt around his waist, and he ate locusts and wild honey.',
    defect: 'UNTRANSLATED',
    why: 'The source survived into the draft column. Chosen because it contains no key term, so it fires exactly one check.',
  },
  {
    ref: 'MRK 1:7',
    source:
      'And this was his message: After me comes the one more powerful than I, the straps of whose sandals I am not worthy to stoop down and untie.',
    draft:
      'Inilah beritanya: Sesudah aku datang Dia yang lebih berkuasa daripada aku, dan aku tidak layak membungkuk untuk membuka tali sandal-Nya.',
  },
  {
    ref: 'MRK 1:8',
    source: 'I baptize you with water, but he will baptize you with the Holy Spirit.',
    draft: 'Aku membaptis kamu dengan air, tetapi Dia akan membaptis kamu dengan Roh Kudus.',
  },
  {
    ref: 'MRK 1:9',
    source:
      'At that time Jesus came from Nazareth in Galilee and was baptized by John in the Jordan.',
    draft:
      'Pada waktu itu Yesus datang dari Nazaret di Galilea dan dibaptis oleh Yohanes di Sungai Yordan.',
  },
  {
    ref: 'MRK 1:10',
    source:
      'Just as Jesus was coming up out of the water, he saw heaven being torn open and the Spirit descending on him like a dove.',
    draft:
      'Ketika Yesus keluar dari air, Dia melihat langit terbuka dan Roh turun ke atas Dia seperti burung merpati.',
  },
  {
    ref: 'MRK 1:11',
    source: 'And a voice came from heaven: You are my Son, whom I love; with you I am well pleased.',
    draft:
      'Dan terdengar suara dari surga: Engkau adalah Anak-Ku yang Kukasihi; kepada-Mu Aku berkenan.',
  },
  {
    ref: 'MRK 1:12',
    source: 'At once the Spirit sent him out into the wilderness.',
    draft: 'Segera Roh membawa Dia ke padang gurun.',
  },
  {
    ref: 'MRK 1:13',
    source:
      'And he was in the wilderness forty days, being tempted by Satan. He was with the wild animals, and angels attended him.',
    draft:
      'Dia berada di padang gurun empat puluh hari, dicobai oleh Iblis. Dia bersama binatang liar, dan para malaikat melayani Dia.',
  },
  {
    ref: 'MRK 1:14',
    source:
      'After John was put in prison, Jesus went into Galilee, proclaiming the good news of God.',
    draft:
      'Sesudah Yohanes dipenjarakan, Yesus pergi ke Galilea dan memberitakan kabar baik dari Tuhan.',
    defect: 'TERM_INCONSISTENCY',
    why: 'God rendered "Tuhan" instead of the approved "Allah". Everything else about the verse is fine, which is what makes it a good test of the consistency score.',
  },
  {
    ref: 'MRK 1:15',
    source:
      'The time has come, he said. The kingdom of God has come near. Repent and believe the good news!',
    draft:
      'Waktunya telah genap, kata-Nya. Kerajaan Allah sudah dekat. Bertobatlah dan percayalah kepada kabar baik itu!',
  },
  {
    ref: 'MRK 1:16',
    source:
      'As Jesus walked beside the Sea of Galilee, he saw Simon and his brother Andrew casting a net into the lake, for they were fishermen.',
    draft:
      'Ketika Yesus berjalan di tepi danau Galil�a, Dia melihat Simon dan Andreas saudaranya sedang menebarkan jala ke danau, sebab mereka nelayan.',
    defect: 'ENCODING',
    why: 'A U+FFFD replacement character where "Galilea" lost a byte. The signature of a mis-decoded import, and the cheapest real signal in the system.',
  },
  {
    ref: 'MRK 1:17',
    source: 'Come, follow me, Jesus said, and I will send you out to fish for people.',
    draft: 'Mari, ikutlah Aku, kata Yesus, dan Aku akan menjadikan kamu penjala orang.',
  },
  {
    ref: 'MRK 1:18',
    source: 'At once they left their nets and followed him.',
    draft: 'Segera mereka meninggalkan jala mereka dan mengikut Dia.',
  },
  {
    ref: 'MRK 1:19',
    source:
      'When he had gone a little farther, he saw James son of Zebedee and his brother John in a boat, preparing their nets.',
    draft:
      'Ketika Dia berjalan sedikit lebih jauh, Dia melihat Yakobus anak Zebedeus dan Yohanes saudaranya di dalam perahu sedang membereskan jala mereka.',
  },
  {
    ref: 'MRK 1:20',
    source:
      'Without delay he called them, and they left their father Zebedee in the boat with the hired men and followed him.',
    draft:
      'Segera Dia memanggil mereka, dan mereka meninggalkan Zebedeus ayah mereka di dalam perahu bersama orang upahan lalu mengikut Dia.',
  },

  // --- Mark 1:21-34 -------------------------------------------------------
  {
    ref: 'MRK 1:21',
    source:
      'They went to Capernaum, and when the Sabbath came, Jesus went into the synagogue and began to teach.',
    draft:
      'Mereka pergi ke Kapernaum, dan ketika hari Sabat tiba, Yesus masuk ke rumah ibadat dan mulai mengajar.',
  },
  {
    ref: 'MRK 1:22',
    source:
      'The people were amazed at his teaching, because he taught them as one who had authority, not as the teachers of the law.',
    draft:
      'Orang banyak takjub akan ajaran-Nya, sebab Dia mengajar mereka sebagai orang yang berkuasa, bukan seperti ahli Taurat.',
  },
  {
    ref: 'MRK 1:23',
    source:
      'Just then a man in their synagogue who was possessed by an impure spirit cried out.',
    draft: 'Tiba-tiba di rumah ibadat mereka ada orang yang dirasuk roh jahat berteriak.',
  },
  {
    ref: 'MRK 1:24',
    source:
      'What do you want with us, Jesus of Nazareth? Have you come to destroy us? I know who you are, the Holy One of God!',
    draft:
      'Apa urusan-Mu dengan kami, Yesus orang Nazaret? Adakah Engkau datang membinasakan kami? Aku tahu siapa Engkau, Yang Kudus dari Allah!',
  },
  {
    ref: 'MRK 1:25',
    source: 'Be quiet! said Jesus sternly. Come out of him!',
    draft: 'Diam! kata Yesus dengan keras. Keluarlah dari orang itu!',
  },
  {
    ref: 'MRK 1:26',
    source: 'The impure spirit shook the man violently and came out of him with a shriek.',
    draft: 'Roh jahat itu mengguncang orang itu dengan keras lalu keluar sambil menjerit.',
  },
  {
    ref: 'MRK 1:27',
    source:
      'The people were all so amazed that they asked each other: What is this? A new teaching with authority! He even gives orders to impure spirits and they obey him.',
    draft:
      'Semua orang begitu takjub sehingga mereka bertanya seorang kepada yang lain: Apa ini? Ajaran baru yang penuh kuasa! Dia memerintah roh jahat pun dan mereka menaati Dia.',
  },
  {
    ref: 'MRK 1:28',
    source: 'News about him spread quickly over the whole region of Galilee.',
    draft: 'Kabar tentang Dia segera tersebar ke seluruh daerah Galilea.',
  },
  {
    ref: 'MRK 1:29',
    source:
      'As soon as they left the synagogue, they went with James and John to the home of Simon and Andrew.',
    draft:
      'Begitu mereka keluar dari rumah ibadat, mereka pergi bersama Yakobus dan Yohanes ke rumah Simon dan Andreas.',
  },
  {
    ref: 'MRK 1:30',
    source:
      'The mother-in-law of Simon was in bed with a fever, and they immediately told Jesus about her.',
    draft:
      'Ibu mertua Simon terbaring sakit demam, dan mereka segera memberitahu Yesus tentang dia.',
  },
  {
    ref: 'MRK 1:31',
    source:
      'So he went to her, took her hand and helped her up. The fever left her and she began to wait on them.',
    draft:
      'Maka Dia mendekati dia, memegang tangannya dan membangunkan dia. Demam itu meninggalkan dia dan dia mulai melayani mereka.',
  },
  {
    ref: 'MRK 1:32',
    source:
      'That evening after sunset the people brought to Jesus all who were sick and all who were possessed.',
    draft:
      'Petang itu sesudah matahari terbenam orang membawa kepada Yesus semua yang sakit dan semua yang kerasukan.',
  },
  {
    ref: 'MRK 1:33',
    source: 'The whole town gathered at the door.',
    draft: 'Seluruh penduduk kota berkumpul di depan pintu.',
  },
  {
    ref: 'MRK 1:34',
    source:
      'And he healed many who had various diseases. He also drove out many demons, but he would not let them speak, because they knew who he was.',
    draft:
      'Dia menyembuhkan banyak orang yang menderita berbagai penyakit. Dia juga mengusir banyak hantu, tetapi Dia tidak mengizinkan mereka berbicara, sebab mereka mengenal Dia.',
    defect: 'TERM_REJECTED',
    why: 'The draft reaches for "hantu" to render "demons". The source says nothing about a spirit, so the consistency check has no occurrence to score — only the rejected-rendering flag fires, which is exactly the case that check exists for.',
  },

  // --- Mark 2:1-12 --------------------------------------------------------
  {
    ref: 'MRK 2:1',
    source:
      'A few days later, when Jesus again entered Capernaum, the people heard that he had come home.',
    draft:
      'Beberapa hari kemudian, ketika Yesus kembali masuk ke Kapernaum, orang mendengar bahwa Dia sudah pulang.',
  },
  {
    ref: 'MRK 2:2',
    source:
      'They gathered in such large numbers that there was no room left, not even outside the door, and he preached the word of God to them.',
    draft:
      'Mereka berkumpul begitu banyak sehingga tidak ada tempat lagi, bahkan di luar pintu pun tidak, dan Dia memberitakan firman Allah kepada mereka.',
  },
  {
    ref: 'MRK 2:3',
    source: 'Some men came, bringing to him a paralyzed man, carried by four of them.',
    draft: 'Beberapa orang datang membawa kepada Dia seorang lumpuh, yang diusung oleh empat orang.',
  },
  {
    ref: 'MRK 2:4',
    source:
      'They could not get him to Jesus because of the crowd, so they made an opening in the roof above Jesus and lowered the mat the man was lying on.',
    draft:
      'Mereka tidak dapat membawa dia kepada Yesus karena orang banyak, jadi mereka membuka atap di atas Yesus dan menurunkan tikar tempat orang itu berbaring.',
  },
  {
    ref: 'MRK 2:5',
    source:
      'When Jesus saw their faith, he said to the paralyzed man, Son, your sins are forgiven.',
    draft: 'Ketika Yesus melihat iman mereka, Dia berkata kepada orang lumpuh itu, Anak-Ku, dosamu diampuni.',
  },
  {
    ref: 'MRK 2:6',
    source: 'Now some teachers of the law were sitting there, thinking to themselves,',
    draft: 'Beberapa ahli Taurat sedang duduk di situ dan berpikir dalam hati mereka,',
  },
  {
    ref: 'MRK 2:7',
    source:
      'Why does this fellow talk like that? He is blaspheming! Who can forgive sins but God alone?',
    draft:
      'Mengapa orang ini berkata begitu? Dia menghujat! Siapa yang dapat mengampuni dosa selain Allah saja?',
  },
  {
    ref: 'MRK 2:8',
    source:
      'Immediately Jesus knew in his spirit that this was what they were thinking in their hearts, and he said to them, Why are you thinking these things?',
    draft:
      'Segera Yesus mengetahui dalam Roh bahwa itulah yang mereka pikirkan dalam hati mereka, dan Dia berkata kepada mereka, Mengapa kamu memikirkan hal itu?',
  },
  {
    ref: 'MRK 2:9',
    source:
      'Which is easier: to say to this paralyzed man, Your sins are forgiven, or to say, Get up, take your mat and walk?',
    draft: 'Mana lebih mudah: dosamu diampuni?',
    defect: 'STRUCTURAL_OMISSION',
    why: 'The second half of the question — the whole point of it — is missing. Both key terms survive, so the term checks pass and only the ratio gives it away.',
  },
  {
    ref: 'MRK 2:10',
    source:
      'But I want you to know that the Son of Man has authority on earth to forgive sins.',
    draft:
      'Tetapi Aku mau supaya kamu semua sungguh tahu dan mengerti dengan jelas bahwa Anak Manusia, yaitu Dia yang diutus dari surga, memiliki kuasa penuh di atas bumi ini untuk mengampuni dosa manusia, dan kuasa itu tidak diberikan kepada siapa pun yang lain di antara manusia.',
    defect: 'STRUCTURAL_ADDITION',
    why: 'An explanation smuggled into the text. Two and a half times the source length; nothing in the source licenses the last clause.',
  },
  {
    ref: 'MRK 2:11',
    source: 'I tell you, get up, take your mat and go home.',
    draft: 'Aku berkata kepadamu, bangunlah, angkat tikarmu dan pulanglah ke rumahmu.',
  },
  {
    ref: 'MRK 2:12',
    source:
      'He got up, took his mat and walked out in full view of them all. This amazed everyone and they praised God, saying, We have never seen anything like this!',
    draft:
      'Orang itu bangun, mengangkat tikarnya dan berjalan keluar di depan mata mereka semua. Semua orang takjub dan memuliakan Tuhan, kata mereka, Belum pernah kami melihat hal seperti ini!',
    defect: 'TERM_INCONSISTENCY',
    why: 'The second "God" miss. Two misses against six correct renderings is what gives the check its consistency figure, and its confidence.',
  },

  // --- Mark 2:23-28 -------------------------------------------------------
  {
    ref: 'MRK 2:23',
    source:
      'One Sabbath Jesus was going through the grainfields, and as his disciples walked along, they began to pick some heads of grain.',
    draft:
      'Pada suatu hari Sabat Yesus berjalan melalui ladang gandum, dan sementara murid-Nya berjalan, mereka mulai memetik bulir gandum.',
  },
  {
    ref: 'MRK 2:24',
    source:
      'The Pharisees said to him, Look, why are they doing what is unlawful on the Sabbath?',
    draft:
      'Orang Farisi berkata kepada Dia, Lihat, mengapa mereka melakukan yang tidak boleh pada hari Sabat?',
  },
  {
    ref: 'MRK 2:25',
    source:
      'He answered, Have you never read what David did when he and his companions were hungry and in need?',
    draft:
      'Dia menjawab, Belum pernahkah kamu membaca apa yang dilakukan Daud ketika dia dan orang yang menyertainya lapar dan kekurangan?',
  },
  {
    ref: 'MRK 2:26',
    source:
      'In the days of Abiathar the high priest, he entered the house of God and ate the consecrated bread, which is lawful only for priests to eat. And he also gave some to his companions.',
    draft:
      'Pada zaman Abyatar imam besar, dia masuk ke rumah Allah dan makan roti persembahan, yang menurut hukum hanya boleh dimakan oleh para imam. Dan dia juga memberikannya kepada orang yang menyertainya.',
  },
  {
    ref: 'MRK 2:27',
    source: 'Then he said to them, The Sabbath was made for man, not man for the Sabbath.',
    draft:
      'Lalu Dia berkata kepada mereka, Hari Sabat dibuat untuk manusia, bukan manusia untuk hari Sabat.',
  },
  {
    ref: 'MRK 2:28',
    source: 'So the Son of Man is Lord even of the Sabbath.',
    draft: 'Jadi Putra Insan itu penguasa juga atas hari perhentian.',
    why: 'The divergent half of the mismatched pair. The source repeats MAT 12:8 almost word for word, but this draft abandons the register: Putra Insan for Anak Manusia, hari perhentian for hari Sabat. The finding is filed against MAT 12:8, the first reference of the pair.',
  },

  // --- Matthew 3:1-4 ------------------------------------------------------
  {
    ref: 'MAT 3:1',
    source: 'In those days John the Baptist came, preaching in the wilderness of Judea',
    draft: 'Pada hari itu Yohanes Pembaptis datang, memberitakan di padang gurun Yudea',
  },
  {
    ref: 'MAT 3:2',
    source: 'and saying, Repent, for the kingdom of heaven has come near.',
    draft: 'dan berkata, Bertobatlah, sebab Kerajaan Surga sudah dekat.',
  },
  {
    ref: 'MAT 3:3',
    source:
      'This is he who was spoken of through the prophet Isaiah: A voice of one calling in the wilderness, Prepare the way for the Lord, make straight paths for him.',
    draft:
      'Inilah orang yang disebut oleh nabi Yesaya: Suara orang berseru di padang gurun, Siapkan jalan bagi Tuhan, luruskan jalan bagi Dia.',
    why: 'Parallel with MRK 1:3 and drafted the same way. The check should produce nothing here — a demo of a passing case is worth as much as a failing one.',
  },
  {
    ref: 'MAT 3:4',
    source:
      'The clothes of John were made of camel hair, and he had a leather belt around his waist. His food was locusts and wild honey.',
    draft:
      'Pakaian Yohanes terbuat dari bulu unta, dan dia memakai ikat pinggang kulit. Makanannya adalah belalang dan madu hutan.',
  },

  // --- Matthew 12:6-8 -----------------------------------------------------
  {
    ref: 'MAT 12:6',
    source: 'I tell you that something greater than the temple is here.',
    draft: 'Aku berkata, di sini ada yang lebih besar dari Bait Allah.',
  },
  {
    ref: 'MAT 12:7',
    source:
      'If you had known what these words mean, I desire mercy, not sacrifice, you would not have condemned the innocent.',
    draft:
      'Jika kamu mengerti arti kata ini, Aku menghendaki belas kasihan, bukan korban, kamu tidak akan menghukum orang yang tidak bersalah.',
  },
  {
    ref: 'MAT 12:8',
    source: 'For the Son of Man is Lord of the Sabbath.',
    draft: 'Sebab Anak Manusia adalah Tuhan atas hari Sabat.',
    defect: 'PARALLEL_PASSAGE_MISMATCH',
    why: 'The register-conformant half of the pair, and where the finding lands: parallelPassageCheck files against the first reference of the pair it encounters, not against the verse that drifted. The divergent draft is MRK 2:28, carried in the finding evidence as pairedDraft.',
  },

  // --- The clean parallel pair --------------------------------------------
  {
    ref: 'MAT 24:35',
    source: 'Heaven and earth will pass away, but my words will never pass away.',
    draft: 'Langit dan bumi akan lenyap, tetapi perkataan-Ku tidak akan pernah lenyap.',
  },
  {
    ref: 'MRK 13:31',
    source: 'Heaven and earth will pass away, but my words will never pass away.',
    draft: 'Langit dan bumi akan lenyap, tetapi perkataan-Ku tidak akan pernah lenyap.',
    why: 'Identical source and identical draft. The parallel check must not fire; if it ever does, the overlap thresholds have drifted.',
  },
];

// ---------------------------------------------------------------------------
// Reference handling
// ---------------------------------------------------------------------------

/**
 * Book order for the books used here, matching the canonical index in
 * @koine/usfm's BOOKS array (39 Old Testament books, so MAT is 39).
 *
 * Duplicated rather than imported because @koine/db deliberately depends on
 * nothing but the Prisma client. If this fixture ever grows past a handful of
 * books, take the dependency instead of extending this table.
 */
const BOOK_INDEX: Readonly<Record<string, number>> = {
  MAT: 39,
  MRK: 40,
  LUK: 41,
  JHN: 42,
};

export interface ParsedDemoRef {
  book: string;
  chapter: number;
  verse: number;
  /** Same formula as @koine/usfm verseOrdinal: index*1e6 + chapter*1e3 + verse. */
  ordinal: number;
}

export function parseDemoRef(ref: string): ParsedDemoRef {
  const match = /^([A-Z0-9]{3}) (\d+):(\d+)$/.exec(ref);
  if (!match) throw new Error(`Demo fixture has a malformed reference: "${ref}"`);
  const [, book, chapterText, verseText] = match;
  const index = BOOK_INDEX[book!];
  if (index === undefined) {
    throw new Error(`Demo fixture uses book "${book}", which is missing from BOOK_INDEX.`);
  }
  const chapter = Number.parseInt(chapterText!, 10);
  const verse = Number.parseInt(verseText!, 10);
  return { book: book!, chapter, verse, ordinal: index * 1_000_000 + chapter * 1_000 + verse };
}

/** Verses with their reference parts resolved, in canonical order. */
export const DEMO_VERSE_ROWS = DEMO_VERSES.map((verse) => ({
  ...parseDemoRef(verse.ref),
  ref: verse.ref,
  source: verse.source,
  draft: verse.draft,
  defect: verse.defect ?? null,
})).sort((a, b) => a.ordinal - b.ordinal);

/** The defects this fixture claims to plant, for the seed's summary log. */
export const PLANTED_DEFECTS = DEMO_VERSES.filter((v) => v.defect).map((v) => ({
  ref: v.ref,
  defect: v.defect!,
}));
