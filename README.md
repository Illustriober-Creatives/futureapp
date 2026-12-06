# Listi: Intentional Wishlist & Payday Allocator 💸✨

Listi is a personal finance and lifestyle application designed to replace impulsive online shopping with intentional, budget-aware allocation. It allows you to capture the things you want, prioritize them, and allocate funds when "Payday" arrives based on your actual discretionary income.

## Features

- **Capture at the Speed of Thought**: Use the Floating Action Button (FAB) from any screen to instantly add a want with its estimated cost, category, and priority.
- **Smart Scoring Engine**: Listi uses a time-weighted scoring algorithm (`Score = (Priority × 2) + (Weeks on list × 0.5)`). Older, lower-priority wants naturally climb the ranks so they aren't forgotten.
- **Theatrical Payday Flow**: When salary arrives, enter your take-home pay. Listi automatically deducts fixed obligations and "Savings Locks," then calculates your discretionary balance and reveals exactly which items from your wishlist you can afford this month.
- **Fixed Expenses & Savings Locks**: Manage recurring bills (rent, utilities) and lock in savings goals so they are protected before discretionary spending occurs.
- **Rich User Profiles**: "Spotify Wrapped" style identity cards with auto-calculated Zodiac signs, MBTI types, Hobbies, and customizable Avatars (via DiceBear HTTP API or custom uploads).
- **Progressive Web App (PWA)**: Installable on mobile devices with support for offline viewing.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite
- **Styling**: Tailwind CSS v4, custom "Glide-inspired" CSS variables, Framer Motion (via `tw-animate-css`)
- **Routing**: TanStack Router (File-based routing)
- **Backend**: Fastify API (TypeScript) with PostgreSQL, email and password login, avatar uploads stored on disk
- **UI Components**: shadcn/ui (Radix UI), Lucide Icons
- **Avatars**: DiceBear HTTP API or an uploaded image

## Local Development

### Prerequisites
- Node.js 22 or newer
- PostgreSQL 15 or newer

### Setup

1. **Install dependencies** (frontend, then API):
   ```bash
   npm install
   cd server && npm install
   ```

2. **Create a database and the API settings:**
   ```bash
   createdb listi_dev
   cp server/.env.example server/.env
   ```
   Edit `server/.env`: point `DATABASE_URL` at `listi_dev` and set `JWT_SECRET` to a long random string.

3. **Create the tables:**
   ```bash
   cd server && npm run migrate
   ```

4. **Start both servers** in two terminals:
   ```bash
   cd server && npm run dev   # API on port 4100
   npm run dev                # app on port 5173, forwards /api to the API
   ```

To run the API tests, create a second database (for example `listi_test`), put its address in `server/.env.test` with `NODE_ENV=test`, run `npm run migrate` against it with that file, then `cd server && npm test`.

## Deployment

Listi runs on one server: nginx serves the built app and forwards `/api` and `/uploads` to the API, which stores data in PostgreSQL. The full steps, including the nginx and systemd files, are in [deploy/DEPLOY.md](deploy/DEPLOY.md).

The app can no longer be hosted on its own as a static site, because every screen needs the API.

## Architecture & Schema Highlights

- **`wishlist_items`**: Core table holding user desires. Uses a `status` enum (`active`, `purchased`, `archived`).
- **`fixed_expenses`**: Recurring costs. Includes a boolean `is_savings` to treat specific line items as protected savings.
- **`payday_cycles`**: A historical snapshot of a given payday, storing the total salary, deductions, and resulting discretionary balance.
- **`cycle_allocations`**: A junction table linking a `payday_cycle` to specific `wishlist_items` that were funded during that cycle.

---
*Built with 🖤 by Illustriober Creatives*
