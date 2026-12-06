# Self-hosted backend design

**Date:** 2026-12-06
**Status:** Built in the PR that adds this file. Merging it confirms the decisions below.

## Goal

Run Listi on our own server without Supabase. The app talked to Supabase straight from the browser for sign-in, data and avatar storage. All three now go through an API we run next to a PostgreSQL database on the same host.

## Decisions

1. **Our own API sits between the app and the database.** Supabase let the browser query tables directly because row-level security limited each user to their own rows. Without it, the API checks the signed-in user on every request and filters every query by that user's id.
2. **Fastify with the `pg` driver, no ORM.** The schema is eleven small tables, and plain SQL keeps each query easy to read and review.
3. **Email and password sign-in.** Passwords are hashed with argon2id. A signed token in an HTTP-only cookie keeps the user signed in for 30 days. The app and API share one address, so no cross-origin settings are needed. Signing out clears the cookie but does not revoke the token.
4. **Schema as numbered SQL files in `server/migrations/`.** The operator applies them. The old Supabase migrations are removed; `001_init.sql` replaces all ten, folds in the later column additions, and swaps the Supabase user table for a `users` table.
5. **API responses keep the old column names.** Each screen's types stay valid and the screens needed only their data calls replaced.
6. **Avatars are stored on disk** under a configurable folder and served at `/uploads`. Uploads accept PNG, JPEG, WebP and GIF up to 2 MB and are served with a header that stops browsers from guessing file types.
7. **The server records a payday cycle in one step.** It saves the cycle, funds only items the user owns, and updates the streak in a single transaction. Before, the browser did these as separate calls and a failure midway left a half-saved cycle.
8. **Expenses and category budgets are replaced as a whole list.** The Expenses screen edits everything at once, so one request that swaps the list inside a transaction replaces the old delete-then-insert sequence.
9. **Fixes found while testing in a browser:** tapping a wishlist card did nothing, and the item page never rendered; and the service worker kept the old page shell, so a new release would not reach returning visitors.

## Out of scope

- Google sign-in. The button is removed; adding it back needs a Google client from the owner.
- Email confirmation and password reset. The server has no mail sending wired up yet.
- Copying existing Supabase accounts and data. There are no real users, so nothing needs to move.
- Deleting an account, and rate limits on anything except sign-in and sign-up.
- Fixing the existing lint errors. The base branch already fails lint with 764 errors, almost all formatting, and a repo-wide reformat belongs in its own PR.
- Automated browser tests in CI. The flows were checked by hand; CI runs the API tests.

## Open question

The payday streak goes up every time a cycle is saved within 35 days of the last one, so two saves on the same day count twice. This matches how the app behaved before and was left alone.
