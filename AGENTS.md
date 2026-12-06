# Listi

Personal wishlist and payday allocator. Users capture wants with a price and priority, enter a salary on payday, and the app funds the highest-scoring items the budget allows.

## Branch model & deploy

- Production address: `listi.illustriober.com`, served from the VPS. DNS is in Cloudflare (A and AAAA records, DNS only). The old Vercel project `listi-app` is retired.
- On the VPS: code in `/opt/listi`, API service `listi-api` (user `listi`, port 4100), database `listi`, uploads in `/var/lib/listi/uploads`, nginx site `listi`, HTTPS certificate renewed by certbot. Settings live in `/opt/listi/server/.env`; never read or print it.
- `main` is production. Work lands through a PR from a `feat/`, `fix/`, `chore/`, `docs/`, `ci/` or `refactor/` branch.
- The app runs on one VPS: nginx serves the built frontend and proxies `/api` and `/uploads` to the API, which uses PostgreSQL on the same host. Steps are in `deploy/DEPLOY.md`.
- Migrations are applied by the operator, never by an agent. Each PR that adds a file under `server/migrations/` lists the command under `## Deployment`.
- CI runs the frontend type-check and build, then the API type-check and tests against a throwaway Postgres.

## Architecture

- `src/`: React 19 single-page app. TanStack Router with file routes in `src/routes/`, TanStack Query for server data, Tailwind v4 and shadcn/ui.
- `src/lib/api.ts`: the only way the frontend talks to the server. Same-origin `fetch` with the login cookie.
- `src/lib/auth.tsx`: `useAuth()` gives `user`, `loading`, `signIn`, `signUp`, `signOut`.
- `src/lib/db-types.ts`: row types that mirror the database. Update it by hand when a migration changes a table.
- `server/`: Fastify API, TypeScript, run with `tsx` in development and compiled to `server/dist` for production. Routes live in `server/src/routes/`, one file per area.
- `server/migrations/`: numbered SQL files applied in order by `npm run migrate` inside `server/`. Never edit an applied file; add a new one.
- Every API route except health and the auth routes requires the login cookie. Every query is filtered by the signed-in user's id. There is no row-level security in the database, so a missing `user_id` filter is a data leak.
- Money and dates: `numeric` columns come back as JS numbers and `date` columns as `YYYY-MM-DD` strings (set in `server/src/db.ts`).

## Environment & Secrets

All server variables are documented in `server/.env.example`. The frontend needs none.

| Variable | If missing |
|---|---|
| `DATABASE_URL` | Every request that touches the database fails with a 500. |
| `JWT_SECRET` | The API exits at startup. |
| `UPLOAD_DIR` | Avatars go to `./uploads` relative to where the API runs. |
| `PUBLIC_URL` | Login cookies are not marked Secure. |

`server/.env` and `server/.env.test` are ignored by git. Local development uses a database named `listi_dev` and tests use `listi_test`. Neither is the production database.

## Read Before Touching This

- `server/src/routes/auth.ts` verifies against a real dummy hash when the email is unknown. Replacing it with a constant string makes unknown emails fail faster than wrong passwords and leaks which emails have accounts.
- `src/components/WishlistCard.tsx`: the content layer is `pointer-events-none` so the whole card is one link to the item page. Interactive children opt back in with `pointer-events-auto`. Removing either breaks opening an item.
- `src/routes/app.wishlist.index.tsx` is the list and `app.wishlist.$id.tsx` the detail page. The list must stay an index route; as a parent route it hides the detail page because it renders no outlet.
- `public/sw.js`: never cache `/api` or `/uploads`. The page shell is fetched from the network first so a redeploy reaches returning visitors.
- `trustProxy` in `server/src/app.ts` trusts only the local nginx, and nginx sets `X-Forwarded-For` to the real client address. If either changes, clients can fake their address and skip the sign-in rate limit.
- Errors from route files are turned into a plain message by the handler registered before them. Register new route files after it, or database details reach the browser.
- The payday streak is computed in `server/src/routes/cycles.ts` inside the same transaction that records the cycle. Do not move it back to the client.

## Design source of truth

There is no design-system document yet. Tokens and the warm gradient palette live in `src/styles.css`; shared components are in `src/components/ui/`. The 2026-05-18 overhaul spec in `docs/superpowers/specs/` records the visual decisions.

## Code Intelligence

No code-intelligence index is configured for this repo. Find importers with `grep -rn "<name>" src server/src` before editing a shared file.

## Commands

| Task | Command |
|---|---|
| Frontend dev server (proxies `/api` to port 4100) | `npm run dev` |
| API dev server | `cd server && npm run dev` |
| Type-check, frontend / API | `npm run typecheck` / `cd server && npm run typecheck` |
| API tests (needs `server/.env.test`) | `cd server && npm test` |
| Build | `npm run build` and `cd server && npm run build` |
