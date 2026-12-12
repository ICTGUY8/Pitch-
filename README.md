# PitchIQ Web

Free, zero-login public football prediction website specializing exclusively in **Over 2.5 Goals** and **Both Teams To Score (BTTS Yes)**. Powered by Dixon-Coles bivariate Poisson modeling, a 12-agent verification funnel (including 10 model-diverse critic checks), cached Tavily web research, and Firebase Firestore.

## Architecture Overview
- **Zero Public Login**: Visitors immediately access `Today`, `Over 2.5`, `BTTS`, `Odds Picker` (`3`, `5`, `10`, `20`), and `Results` with no accounts, subscriptions, or payments.
- **Hidden Owner Admin Console**: Accessible strictly at `/ops-gate` (or `ADMIN_SECRET_PATH`) and gated by a server-side passphrase (`ADMIN_PASSCODE` env var) + signed `HttpOnly` cookie. All API keys live strictly on the server and are never sent to the browser.
- **Daily Pipeline (`00:00 UTC+3`)**:
  1. Fetches fixtures from `football-data.org` (12 major competitions, 10 calls/min) and `API-Football` (100/day).
  2. Scores every scheduled fixture using the statistical **Dixon-Coles Poisson Engine** (`src/engine/poissonEngine.ts`) with zero AI calls.
  3. Fetches bookmaker odds once per sport group from **The Odds API** strictly for shortlisted fixtures.
  4. Runs Researcher + cached **Tavily** search strictly on shortlisted matches, Specialist arguments, **10 Critic challenges** across diverse selected models with automatic fallback, Judges, and Chief Coordinator publication.
  5. Builds `3`, `5`, `10`, and `20` target accumulators (`src/engine/oddsCombinationEngine.ts`).
  6. Automatically settles completed matches as `WON`, `LOST`, `VOID`, or `POSTPONED`.

## Design System
- **Themes**: `Frost Sky` (default gradient + frosted glass cards), `Midnight` (deep navy dark mode), and `Obsidian Gold` (black & gold).
- **Accent Picker**: Instant CSS-variable switching across `blue`, `violet`, `rose`, `amber`, and `teal` persisted in `localStorage`.

## Running Locally
1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env` and set `ADMIN_PASSCODE` plus any free-tier keys (`FOOTBALL_DATA_API_KEY`, `API_FOOTBALL_KEY`, `THE_ODDS_API_KEY`, `TAVILY_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `ANTHROPIC_API_KEY`).
3. Start development server on port `3000`: `npm run dev`
4. Open `/` for the public site or `/ops-gate` to unlock the hidden Owner Console.

## Free-Tier Deployment Guide
1. **Build Frontend**: `npm run build` outputs static assets to `dist/`.
2. **Firebase Hosting & Rules**:
   - Deploy security rules (`public_fixtures`, `public_predictions`, `public_combinations`, `public_metadata` public read / zero public write): `firebase deploy --only firestore:rules,hosting`
   - Deploy scheduled Cloud Function (`0 0 * * *` `Africa/Kampala` UTC+3 in `functions/src/index.ts`): `firebase deploy --only functions`
3. **Free Backend Hosting (Express `server.ts`)**: Deploy `server.ts` on Render Free Tier / Fly.io / Railway / Cloudflare Worker or point GitHub Actions daily cron (`0 21 * * *` UTC = `00:00 UTC+3`) to `POST /api/cron/midnight-run` with header `x-admin-passcode`.

> Predictions are probabilities, not guarantees.
