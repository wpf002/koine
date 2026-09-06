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
