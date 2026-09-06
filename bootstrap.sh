#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Koine infrastructure bootstrap
#
# Creates the full monorepo tree, config, env, and Prisma schema for:
#   Winnow - translation QA triage engine
#   Ford   - donor-language ranking + elicitation planning
#
# Idempotent. Safe to re-run; it overwrites config, never your source.
# Usage: ./bootstrap.sh
# ---------------------------------------------------------------------------
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

say() { printf '\033[1;36m==>\033[0m %s\n' "$1"; }

# --- pinned versions -------------------------------------------------------
NODE_VERSION="22.22.2"
PNPM_VERSION="10.28.0"

V_TURBO="2.10.12"
V_TYPESCRIPT="7.0.2"
V_TSX="4.23.13"
V_VITEST="5.0.0"
V_ESLINT="10.10.0"
V_ESLINT_JS="10.0.1"
V_PRETTIER="3.9.6"
V_TYPES_NODE="26.4.1"

V_NEXT="16.3.4"
V_REACT="19.2.8"
V_TYPES_REACT="19.2.18"
V_TYPES_REACT_DOM="19.2.7"
V_ESLINT_CONFIG_NEXT="16.3.4"

V_FASTIFY="5.12.3"
V_FASTIFY_CORS="11.3.0"
V_PRISMA="7.10.0"
V_PRISMA_ADAPTER_PG="7.10.0"
V_PG="8.23.0"
V_TYPES_PG="8.23.1"
V_ZOD="4.5.4"
V_PINO="10.3.1"
V_PINO_PRETTY="13.1.3"
V_DOTENV="17.4.2"

# ---------------------------------------------------------------------------
say "Creating folder structure"
mkdir -p \
  apps/web/src/app \
  apps/winnow-api/src \
  apps/ford-api/src \
  apps/ml/koine_ml \
  packages/config \
  packages/types/src \
  packages/db/prisma \
  packages/db/src \
  packages/usfm/src \
  packages/corpus/src \
  packages/winnow-core/src \
  packages/ford-core/src \
  data \
  .github/workflows

# ---------------------------------------------------------------------------
say "Writing root config"

cat > .nvmrc <<EOF
${NODE_VERSION}
EOF

cat > pnpm-workspace.yaml <<'EOF'
packages:
  - "apps/*"
  - "packages/*"
EOF

cat > package.json <<EOF
{
  "name": "koine",
  "version": "0.1.0",
  "private": true,
  "description": "Open tooling for Bible translation into low-resource languages",
  "license": "MIT",
  "packageManager": "pnpm@${PNPM_VERSION}",
  "engines": {
    "node": ">=22.0.0"
  },
  "scripts": {
    "build": "turbo run build",
    "dev": "turbo run dev",
    "lint": "turbo run lint",
    "typecheck": "turbo run typecheck",
    "test": "turbo run test",
    "format": "prettier --write \\"**/*.{ts,tsx,js,json,md,yaml,yml}\\"",
    "db:generate": "pnpm --filter @koine/db exec prisma generate",
    "db:migrate": "pnpm --filter @koine/db exec prisma migrate dev",
    "db:deploy": "pnpm --filter @koine/db exec prisma migrate deploy",
    "db:seed": "pnpm --filter @koine/db run seed",
    "db:studio": "pnpm --filter @koine/db exec prisma studio"
  },
  "devDependencies": {
    "@eslint/js": "${V_ESLINT_JS}",
    "@types/node": "${V_TYPES_NODE}",
    "eslint": "${V_ESLINT}",
    "prettier": "${V_PRETTIER}",
    "tsx": "${V_TSX}",
    "turbo": "${V_TURBO}",
    "typescript": "${V_TYPESCRIPT}",
    "vitest": "${V_VITEST}"
  }
}
EOF

cat > turbo.json <<'EOF'
{
  "$schema": "https://turbo.build/schema.json",
  "globalDependencies": [".env", "tsconfig.base.json"],
  "globalEnv": ["DATABASE_URL", "NODE_ENV", "ML_SERVICE_URL"],
  "tasks": {
    "build": {
      "dependsOn": ["^build"],
      "outputs": ["dist/**", ".next/**", "!.next/cache/**"]
    },
    "dev": {
      "cache": false,
      "persistent": true
    },
    "lint": {
      "dependsOn": ["^build"]
    },
    "typecheck": {
      "dependsOn": ["^build"]
    },
    "test": {
      "dependsOn": ["^build"]
    }
  }
}
EOF

cat > tsconfig.base.json <<'EOF'
{
  "$schema": "https://json.schemastore.org/tsconfig",
  "compilerOptions": {
    "target": "ES2023",
    "lib": ["ES2023"],
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "exactOptionalPropertyTypes": false,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "verbatimModuleSyntax": false
  },
  "exclude": ["node_modules", "dist", ".next"]
}
EOF

cat > .prettierrc <<'EOF'
{
  "semi": true,
  "singleQuote": true,
  "trailingComma": "all",
  "printWidth": 100,
  "tabWidth": 2
}
EOF

cat > .prettierignore <<'EOF'
node_modules
dist
.next
.turbo
pnpm-lock.yaml
apps/ml/.venv
data/*.csv
EOF

cat > eslint.config.js <<'EOF'
import js from '@eslint/js';

export default [
  js.configs.recommended,
  {
    ignores: ['**/dist/**', '**/.next/**', '**/node_modules/**', '**/.turbo/**', 'apps/ml/**'],
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
    },
    rules: {
      'no-unused-vars': 'off',
      'no-undef': 'off',
    },
  },
];
EOF

cat > .gitignore <<'EOF'
node_modules/
dist/
.next/
.turbo/
out/

.env
.env.local
.env.*.local
!.env.example

*.log
npm-debug.log*
pnpm-debug.log*

.DS_Store
.idea/
.vscode/*
!.vscode/extensions.json

# Python
apps/ml/.venv/
__pycache__/
*.py[cod]
.pytest_cache/
.ruff_cache/

# Prisma
packages/db/prisma/dev.db*

# Local corpus cache - large, re-downloadable
data/ebible/
data/cache/
EOF

cat > .env.example <<'EOF'
# ---------------------------------------------------------------------------
# Koine environment. Copy to .env and fill in. Never commit .env.
# ---------------------------------------------------------------------------

# Postgres connection string.
# Local:   postgresql://postgres:postgres@localhost:5432/koine?schema=public
# Railway: injected automatically as DATABASE_URL by the Postgres plugin.
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/koine?schema=public"

# Winnow API (translation QA triage)
WINNOW_PORT=3001
WINNOW_HOST=0.0.0.0

# Ford API (donor-language ranking)
FORD_PORT=3002
FORD_HOST=0.0.0.0

# Python ML service. Winnow degrades gracefully to deterministic-only checks
# if this is unreachable, so it is optional for local dev.
ML_SERVICE_URL="http://localhost:8000"
ML_PORT=8000

# Sentence embedding model for semantic drift detection.
# Leave as the default to use the deterministic hashing fallback, which needs
# no download and no network. Set to a sentence-transformers model id
# (e.g. sentence-transformers/LaBSE) for real multilingual embeddings.
KOINE_EMBEDDING_MODEL="hashing-fallback"

# Web dashboard - where the browser reaches each API.
NEXT_PUBLIC_WINNOW_API_URL="http://localhost:3001"
NEXT_PUBLIC_FORD_API_URL="http://localhost:3002"

# Log level: fatal | error | warn | info | debug | trace
LOG_LEVEL=info

# Where the eBible corpus is downloaded to. Gitignored.
KOINE_DATA_DIR="./data"
EOF

# ---------------------------------------------------------------------------
say "Writing packages/config"

cat > packages/config/package.json <<'EOF'
{
  "name": "@koine/config",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "files": ["tsconfig.base.json", "tsconfig.lib.json", "tsconfig.next.json"],
  "scripts": {
    "lint": "echo 'no lint for config'",
    "typecheck": "echo 'no typecheck for config'",
    "build": "echo 'no build for config'",
    "test": "echo 'no tests for config'"
  }
}
EOF

cat > packages/config/tsconfig.lib.json <<'EOF'
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist",
    "composite": false
  },
  "include": ["src/**/*.ts"],
  "exclude": ["node_modules", "dist", "**/*.test.ts"]
}
EOF

cat > packages/config/tsconfig.next.json <<'EOF'
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["DOM", "DOM.Iterable", "ES2023"],
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "jsx": "preserve",
    "noEmit": true,
    "allowJs": true,
    "declaration": false,
    "declarationMap": false,
    "incremental": true,
    "plugins": [{ "name": "next" }]
  }
}
EOF

# ---------------------------------------------------------------------------
say "Writing packages/types"

cat > packages/types/package.json <<EOF
{
  "name": "@koine/types",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "eslint src",
    "test": "vitest run --passWithNoTests"
  },
  "dependencies": {
    "zod": "${V_ZOD}"
  },
  "devDependencies": {
    "@koine/config": "workspace:*",
    "typescript": "${V_TYPESCRIPT}",
    "vitest": "${V_VITEST}"
  }
}
EOF

cat > packages/types/tsconfig.json <<'EOF'
{
  "extends": "../config/tsconfig.lib.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*.ts"]
}
EOF

# ---------------------------------------------------------------------------
say "Writing packages/db (Prisma)"

cat > packages/db/package.json <<EOF
{
  "name": "@koine/db",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "prisma generate && tsc -p tsconfig.json",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "eslint src",
    "test": "vitest run --passWithNoTests",
    "seed": "tsx src/seed.ts"
  },
  "dependencies": {
    "@prisma/adapter-pg": "${V_PRISMA_ADAPTER_PG}",
    "@prisma/client": "${V_PRISMA}",
    "dotenv": "${V_DOTENV}",
    "pg": "${V_PG}"
  },
  "devDependencies": {
    "@koine/config": "workspace:*",
    "@types/pg": "${V_TYPES_PG}",
    "prisma": "${V_PRISMA}",
    "tsx": "${V_TSX}",
    "typescript": "${V_TYPESCRIPT}",
    "vitest": "${V_VITEST}"
  }
}
EOF

cat > packages/db/tsconfig.json <<'EOF'
{
  "extends": "../config/tsconfig.lib.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*.ts"]
}
EOF

cat > packages/db/prisma/schema.prisma <<'EOF'
// Koine data model.
//
// Two products share one Language table and nothing else:
//   Ford   - Language, Concept, WordlistEntry, DonorCandidate
//   Winnow - Project, Verse, TermEntry, CheckRun, Finding
//
// Keeping the split explicit means either product can be extracted into its
// own database later without untangling foreign keys.

generator client {
  provider = "prisma-client-js"
}

// Prisma 7 removed `url` from the datasource block. The connection string for
// migrate and introspect now lives in prisma.config.ts, and the client gets it
// through a driver adapter (see ../src/index.ts).
datasource db {
  provider = "postgresql"
}

// ===========================================================================
// Shared
// ===========================================================================

enum ScriptureStatus {
  NONE
  PORTIONS
  NEW_TESTAMENT
  FULL_BIBLE
}

model Language {
  id         String  @id @default(cuid())
  /// ISO 639-3 code, e.g. "kgv"
  iso        String  @unique
  /// Glottolog code, e.g. "kala1397"
  glottocode String? @unique
  name       String
  autonym    String?
  family     String?
  /// Glottolog classification path, root first. Used for tree distance.
  ancestry   String[] @default([])
  /// ISO 15924 script code, e.g. "Latn"
  script     String?
  region     String?
  country    String?
  latitude   Float?
  longitude  Float?
  speakers   Int?

  scriptureStatus ScriptureStatus @default(NONE)
  /// Identifier of the best available translation to adapt from, if any.
  scriptureSource String?

  wordlist       WordlistEntry[]
  donorsForMe    DonorCandidate[] @relation("target")
  targetsIServe  DonorCandidate[] @relation("donor")
  projects       Project[]

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([scriptureStatus])
  @@index([family])
  @@map("languages")
}

// ===========================================================================
// Ford - donor-language ranking and elicitation planning
// ===========================================================================

/// An elicitation concept (Swadesh-style, plus biblically weighted additions).
model Concept {
  id    String @id @default(cuid())
  /// Stable key, e.g. "water", "to_forgive"
  key   String @unique
  gloss String
  /// Semantic domain, e.g. "body", "kinship", "ritual"
  domain String?
  /// How often this concept's biblical vocabulary appears in the source corpus.
  /// Drives elicitation ordering. Populated by the corpus loader.
  corpusFrequency Int @default(0)
  /// True for concepts that carry theological weight and must be elicited even
  /// if frequency is low (e.g. "covenant", "atonement").
  keyTerm Boolean @default(false)

  entries WordlistEntry[]

  @@index([corpusFrequency])
  @@map("concepts")
}

model WordlistEntry {
  id         String  @id @default(cuid())
  languageId String
  conceptId  String
  /// Orthographic form in the language.
  form       String
  /// IPA transcription where known. Improves lexical distance accuracy.
  ipa        String?
  source     String?

  language Language @relation(fields: [languageId], references: [id], onDelete: Cascade)
  concept  Concept  @relation(fields: [conceptId], references: [id], onDelete: Cascade)

  @@unique([languageId, conceptId, form])
  @@index([conceptId])
  @@index([languageId])
  @@map("wordlist_entries")
}

/// A scored candidate donor language for adaptation into a target language.
model DonorCandidate {
  id       String @id @default(cuid())
  targetId String
  donorId  String

  /// Overall suitability, 0..1. Higher is a better donor.
  score Float
  /// Per-component breakdown so a human can see why, not just what.
  /// { treeDistance, lexicalSimilarity, scriptMatch, scriptureWeight, geoProximity, sharedConcepts }
  components Json
  /// Number of concepts both languages have wordlist entries for. Low counts
  /// mean the lexical component is weakly evidenced.
  evidenceCount Int @default(0)

  computedAt DateTime @default(now())

  target Language @relation("target", fields: [targetId], references: [id], onDelete: Cascade)
  donor  Language @relation("donor", fields: [donorId], references: [id], onDelete: Cascade)

  @@unique([targetId, donorId])
  @@index([targetId, score(sort: Desc)])
  @@map("donor_candidates")
}

// ===========================================================================
// Winnow - translation QA triage
// ===========================================================================

model Project {
  id           String @id @default(cuid())
  name         String
  targetLangId String
  /// Human label for the source text, e.g. "UST English" or "Indonesian TB".
  sourceLabel  String

  targetLang Language    @relation(fields: [targetLangId], references: [id])
  verses     Verse[]
  terms      TermEntry[]
  runs       CheckRun[]

  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([targetLangId])
  @@map("projects")
}

model Verse {
  id        String @id @default(cuid())
  projectId String
  /// USFM-style reference, e.g. "MAT 5:9"
  ref       String
  /// USFM 3-letter book id, e.g. "MAT"
  book      String
  chapter   Int
  verse     Int
  /// Canonical ordinal across the whole Bible. Cheap ordering key.
  ordinal   Int

  source    String
  draft     String?
  /// Back-translation of the draft into the source language, if produced.
  backTrans String?

  project  Project   @relation(fields: [projectId], references: [id], onDelete: Cascade)
  findings Finding[]

  @@unique([projectId, ref])
  @@index([projectId, ordinal])
  @@map("verses")
}

/// A key biblical term and the renderings approved for this project.
model TermEntry {
  id          String   @id @default(cuid())
  projectId   String
  /// Lemma as it appears in the source text, e.g. "covenant".
  sourceLemma String
  gloss       String?
  /// Renderings the team has approved. A draft verse containing the source
  /// lemma should contain at least one of these.
  approved    String[] @default([])
  /// Renderings explicitly rejected. Presence of one is a hard flag.
  rejected    String[] @default([])

  project Project @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@unique([projectId, sourceLemma])
  @@map("term_entries")
}

enum RunStatus {
  RUNNING
  COMPLETE
  FAILED
}

model CheckRun {
  id        String    @id @default(cuid())
  projectId String
  status    RunStatus @default(RUNNING)
  /// Which checks were enabled for this run.
  checksRun String[]  @default([])
  /// Verses examined.
  verseCount Int      @default(0)
  error      String?

  startedAt  DateTime  @default(now())
  finishedAt DateTime?

  project  Project   @relation(fields: [projectId], references: [id], onDelete: Cascade)
  findings Finding[]

  @@index([projectId, startedAt(sort: Desc)])
  @@map("check_runs")
}

enum CheckType {
  TERM_INCONSISTENCY
  TERM_REJECTED
  PARALLEL_PASSAGE_MISMATCH
  STRUCTURAL_OMISSION
  STRUCTURAL_ADDITION
  UNTRANSLATED
  ENCODING
  SEMANTIC_DRIFT
}

enum Severity {
  LOW
  MEDIUM
  HIGH
}

enum FindingStatus {
  OPEN
  REVIEWED
  DISMISSED
  FIXED
}

/// One thing worth a human's attention, with a priority score.
/// The product is the ordering of these, not their existence.
model Finding {
  id      String @id @default(cuid())
  runId   String
  verseId String

  checkType CheckType
  severity  Severity
  /// Priority, 0..1. The review queue is ordered by this descending.
  score     Float
  message   String
  /// Check-specific supporting data, rendered in the reviewer UI.
  evidence  Json

  status     FindingStatus @default(OPEN)
  reviewedAt DateTime?
  reviewNote String?

  run   CheckRun @relation(fields: [runId], references: [id], onDelete: Cascade)
  verse Verse    @relation(fields: [verseId], references: [id], onDelete: Cascade)

  createdAt DateTime @default(now())

  @@index([runId, score(sort: Desc)])
  @@index([runId, status])
  @@index([verseId])
  @@map("findings")
}
EOF

cat > packages/db/prisma.config.ts <<'EOF'
/**
 * Prisma CLI configuration.
 *
 * Prisma 7 no longer accepts `url` inside the datasource block in
 * schema.prisma. Connection details for the CLI (migrate, introspect, studio)
 * belong here; the runtime client gets its connection through a driver
 * adapter in src/index.ts. Two places, one environment variable.
 */

import 'dotenv/config';
import path from 'node:path';
import { defineConfig, env } from 'prisma/config';

export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  datasource: {
    url: env('DATABASE_URL'),
  },
  migrations: {
    path: path.join('prisma', 'migrations'),
    seed: 'tsx src/seed.ts',
  },
});
EOF

# ---------------------------------------------------------------------------
say "Writing packages/usfm"

cat > packages/usfm/package.json <<EOF
{
  "name": "@koine/usfm",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "eslint src",
    "test": "vitest run"
  },
  "devDependencies": {
    "@koine/config": "workspace:*",
    "typescript": "${V_TYPESCRIPT}",
    "vitest": "${V_VITEST}"
  }
}
EOF

cat > packages/usfm/tsconfig.json <<'EOF'
{
  "extends": "../config/tsconfig.lib.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
EOF

# ---------------------------------------------------------------------------
say "Writing packages/corpus"

cat > packages/corpus/package.json <<EOF
{
  "name": "@koine/corpus",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "eslint src",
    "test": "vitest run --passWithNoTests"
  },
  "dependencies": {
    "@koine/usfm": "workspace:*"
  },
  "devDependencies": {
    "@koine/config": "workspace:*",
    "typescript": "${V_TYPESCRIPT}",
    "vitest": "${V_VITEST}"
  }
}
EOF

cat > packages/corpus/tsconfig.json <<'EOF'
{
  "extends": "../config/tsconfig.lib.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
EOF

# ---------------------------------------------------------------------------
say "Writing packages/winnow-core"

cat > packages/winnow-core/package.json <<EOF
{
  "name": "@koine/winnow-core",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "eslint src",
    "test": "vitest run"
  },
  "dependencies": {
    "@koine/types": "workspace:*",
    "@koine/usfm": "workspace:*"
  },
  "devDependencies": {
    "@koine/config": "workspace:*",
    "typescript": "${V_TYPESCRIPT}",
    "vitest": "${V_VITEST}"
  }
}
EOF

cat > packages/winnow-core/tsconfig.json <<'EOF'
{
  "extends": "../config/tsconfig.lib.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
EOF

# ---------------------------------------------------------------------------
say "Writing packages/ford-core"

cat > packages/ford-core/package.json <<EOF
{
  "name": "@koine/ford-core",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "./dist/index.js",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc -p tsconfig.json",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "eslint src",
    "test": "vitest run"
  },
  "dependencies": {
    "@koine/types": "workspace:*"
  },
  "devDependencies": {
    "@koine/config": "workspace:*",
    "typescript": "${V_TYPESCRIPT}",
    "vitest": "${V_VITEST}"
  }
}
EOF

cat > packages/ford-core/tsconfig.json <<'EOF'
{
  "extends": "../config/tsconfig.lib.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
EOF

# ---------------------------------------------------------------------------
say "Writing apps/winnow-api"

cat > apps/winnow-api/package.json <<EOF
{
  "name": "@koine/winnow-api",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node dist/index.js",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "eslint src",
    "test": "vitest run --passWithNoTests"
  },
  "dependencies": {
    "@fastify/cors": "${V_FASTIFY_CORS}",
    "@koine/db": "workspace:*",
    "@koine/types": "workspace:*",
    "@koine/usfm": "workspace:*",
    "@koine/winnow-core": "workspace:*",
    "dotenv": "${V_DOTENV}",
    "fastify": "${V_FASTIFY}",
    "pino": "${V_PINO}",
    "zod": "${V_ZOD}"
  },
  "devDependencies": {
    "@koine/config": "workspace:*",
    "pino-pretty": "${V_PINO_PRETTY}",
    "tsx": "${V_TSX}",
    "typescript": "${V_TYPESCRIPT}",
    "vitest": "${V_VITEST}"
  }
}
EOF

cat > apps/winnow-api/tsconfig.json <<'EOF'
{
  "extends": "../../packages/config/tsconfig.lib.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
EOF

# ---------------------------------------------------------------------------
say "Writing apps/ford-api"

cat > apps/ford-api/package.json <<EOF
{
  "name": "@koine/ford-api",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc -p tsconfig.json",
    "start": "node dist/index.js",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "eslint src",
    "test": "vitest run --passWithNoTests"
  },
  "dependencies": {
    "@fastify/cors": "${V_FASTIFY_CORS}",
    "@koine/db": "workspace:*",
    "@koine/ford-core": "workspace:*",
    "@koine/types": "workspace:*",
    "dotenv": "${V_DOTENV}",
    "fastify": "${V_FASTIFY}",
    "pino": "${V_PINO}",
    "zod": "${V_ZOD}"
  },
  "devDependencies": {
    "@koine/config": "workspace:*",
    "pino-pretty": "${V_PINO_PRETTY}",
    "tsx": "${V_TSX}",
    "typescript": "${V_TYPESCRIPT}",
    "vitest": "${V_VITEST}"
  }
}
EOF

cat > apps/ford-api/tsconfig.json <<'EOF'
{
  "extends": "../../packages/config/tsconfig.lib.json",
  "compilerOptions": {
    "rootDir": "./src",
    "outDir": "./dist"
  },
  "include": ["src/**/*.ts"],
  "exclude": ["src/**/*.test.ts"]
}
EOF

# ---------------------------------------------------------------------------
say "Writing apps/web"

cat > apps/web/package.json <<EOF
{
  "name": "@koine/web",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev --port 3000",
    "build": "next build",
    "start": "next start --port \${PORT:-3000}",
    "typecheck": "tsc -p tsconfig.json --noEmit",
    "lint": "eslint src",
    "test": "vitest run --passWithNoTests"
  },
  "dependencies": {
    "@koine/types": "workspace:*",
    "next": "${V_NEXT}",
    "react": "${V_REACT}",
    "react-dom": "${V_REACT}"
  },
  "devDependencies": {
    "@koine/config": "workspace:*",
    "@types/react": "${V_TYPES_REACT}",
    "@types/react-dom": "${V_TYPES_REACT_DOM}",
    "eslint-config-next": "${V_ESLINT_CONFIG_NEXT}",
    "typescript": "${V_TYPESCRIPT}",
    "vitest": "${V_VITEST}"
  }
}
EOF

cat > apps/web/tsconfig.json <<'EOF'
{
  "extends": "../../packages/config/tsconfig.next.json",
  "compilerOptions": {
    // No baseUrl: TypeScript 7 removed it. Without one, "paths" targets
    // resolve relative to this file, which is what we want anyway.
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["next-env.d.ts", "src/**/*.ts", "src/**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
EOF

cat > apps/web/next.config.mjs <<'EOF'
/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@koine/types'],
};

export default nextConfig;
EOF

cat > apps/web/next-env.d.ts <<'EOF'
/// <reference types="next" />
/// <reference types="next/image-types/global" />

// NOTE: This file should not be edited.
EOF

# ---------------------------------------------------------------------------
say "Writing apps/ml (Python FastAPI)"

cat > apps/ml/requirements.txt <<'EOF'
fastapi==0.121.2
uvicorn[standard]==0.42.0
pydantic==2.13.1
numpy==2.3.4
python-dotenv==1.2.1

# Optional. Install these for real multilingual embeddings instead of the
# deterministic hashing fallback:
#   pip install -r requirements-ml.txt
EOF

cat > apps/ml/requirements-ml.txt <<'EOF'
-r requirements.txt
sentence-transformers==5.1.2
torch==2.9.1
EOF

cat > apps/ml/pyproject.toml <<'EOF'
[project]
name = "koine-ml"
version = "0.1.0"
description = "Alignment, embeddings, and quality estimation for Koine"
requires-python = ">=3.11"

[tool.ruff]
line-length = 100
target-version = "py311"

[tool.pytest.ini_options]
testpaths = ["tests"]
EOF

cat > apps/ml/Dockerfile <<'EOF'
FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY koine_ml ./koine_ml

ENV ML_PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "uvicorn koine_ml.main:app --host 0.0.0.0 --port ${ML_PORT:-8000}"]
EOF

# ---------------------------------------------------------------------------
say "Writing Railway config"

cat > railway.json <<'EOF'
{
  "$schema": "https://railway.app/railway.schema.json",
  "build": {
    "builder": "NIXPACKS"
  },
  "deploy": {
    "restartPolicyType": "ON_FAILURE",
    "restartPolicyMaxRetries": 3
  }
}
EOF

cat > RAILWAY.md <<'EOF'
# Railway deployment

Four services plus one Postgres, all in a single Railway project named `koine`.

| Service | Root directory | Build | Start |
|---|---|---|---|
| `koine-postgres` | (Postgres plugin) | - | - |
| `koine-winnow-api` | `/` | `pnpm install && pnpm build --filter @koine/winnow-api...` | `pnpm --filter @koine/winnow-api start` |
| `koine-ford-api` | `/` | `pnpm install && pnpm build --filter @koine/ford-api...` | `pnpm --filter @koine/ford-api start` |
| `koine-web` | `/` | `pnpm install && pnpm build --filter @koine/web...` | `pnpm --filter @koine/web start` |
| `koine-ml` | `apps/ml` | Dockerfile | (from Dockerfile) |

## DATABASE_URL wiring

Add the Postgres plugin first. Railway exposes it as `DATABASE_URL` on the
plugin service only. On each of `koine-winnow-api` and `koine-ford-api`, add a
variable reference rather than pasting the string:

```
DATABASE_URL=${{koine-postgres.DATABASE_URL}}
```

`koine-web` does not need `DATABASE_URL`. It talks to the two APIs over HTTP.

## Service URL wiring

```
# on koine-winnow-api
ML_SERVICE_URL=${{koine-ml.RAILWAY_PRIVATE_DOMAIN}}

# on koine-web
NEXT_PUBLIC_WINNOW_API_URL=https://${{koine-winnow-api.RAILWAY_PUBLIC_DOMAIN}}
NEXT_PUBLIC_FORD_API_URL=https://${{koine-ford-api.RAILWAY_PUBLIC_DOMAIN}}
```

`NEXT_PUBLIC_*` variables are inlined at build time, so a change to either
requires a rebuild of `koine-web`, not just a restart.

## Migrations

Run once per deploy, before the API services start:

```bash
railway run --service koine-winnow-api pnpm db:deploy
```

Never run `prisma migrate dev` against production. It can drop data.
EOF

# ---------------------------------------------------------------------------
say "Writing CI"

cat > .github/workflows/ci.yml <<'EOF'
name: CI

on:
  push:
    branches: [main]
  pull_request:

jobs:
  node:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: koine_test
        options: >-
          --health-cmd pg_isready --health-interval 10s
          --health-timeout 5s --health-retries 5
        ports: ['5432:5432']
    env:
      DATABASE_URL: postgresql://postgres:postgres@localhost:5432/koine_test?schema=public
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with:
          version: 10.28.0
      - uses: actions/setup-node@v4
        with:
          node-version-file: .nvmrc
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm db:generate
      - run: pnpm db:deploy
      - run: pnpm typecheck
      - run: pnpm build
      - run: pnpm test

  python:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: apps/ml
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: '3.11'
      - run: pip install -r requirements.txt
      - run: python -c "import koine_ml.main"
EOF

# ---------------------------------------------------------------------------
say "Writing LICENSE"

cat > LICENSE <<'EOF'
MIT License

Copyright (c) 2026 Will Foti

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
EOF

# ---------------------------------------------------------------------------
say "Installing dependencies"
if [ ! -f .env ]; then
  cp .env.example .env
  say "Created .env from .env.example"
fi

pnpm install

say "Generating Prisma client"
pnpm db:generate || say "prisma generate failed - check DATABASE_URL in .env"

cat <<'DONE'

Bootstrap complete.

Next:
  1. Make sure Postgres is running and DATABASE_URL in .env points at it.
  2. pnpm db:migrate      # create the schema
  3. pnpm db:seed         # load sample languages, wordlists, and a demo project
  4. pnpm dev             # web :3000, winnow-api :3001, ford-api :3002

  ML service (optional, separate terminal):
     cd apps/ml && pip install -r requirements.txt
     uvicorn koine_ml.main:app --reload --port 8000

DONE
