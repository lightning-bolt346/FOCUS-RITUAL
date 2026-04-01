# focus.ritual

> *Work in silence. Compound over time.*

A personal Pomodoro & deep work operating system. Calm, structured, and honest — built with no framework overhead, pure HTML/CSS/Vanilla JS, backed by Supabase.

---

## Stack

- **Frontend:** Pure HTML5 + CSS3 + Vanilla JS (ES2022 modules) — zero build step
- **Auth:** Supabase Auth (magic link + Google OAuth)
- **Database:** Supabase PostgreSQL with Row Level Security
- **Hosting:** GitHub Pages (auto-deploy via GitHub Actions on `main` push)

---

## Setup

### 1. Clone & configure

```bash
git clone <your-repo>
cd focus-ritual
```

`config.js` is committed with the Supabase anon key. This is intentionally public — Supabase's anon key is safe to expose in client-side code. All data is protected by Row Level Security (RLS) policies, so each authenticated user can only read and write their own rows. See [Supabase RLS docs](https://supabase.com/docs/guides/auth/row-level-security) for details.

### 2. Run locally

Since this is a plain HTML app with ES modules, you need a local HTTP server (ES modules don't work over `file://`):

```bash
# Python 3
python3 -m http.server 8080
# or Node
npx serve .
```

Then open [http://localhost:8080/focus-ritual.html](http://localhost:8080/focus-ritual.html).

### 3. Deploy to GitHub Pages

Push to `main`. The GitHub Actions workflow in `.github/workflows/deploy.yml` will automatically deploy to GitHub Pages.

Make sure GitHub Pages is configured to use GitHub Actions as the source (Settings → Pages → Source → GitHub Actions).

---

## Features

- **Drift-resistant Pomodoro timer** — uses absolute `endTime` timestamps, not countdown counters
- **Offline-first** — all timer operations write to `localStorage` first, then async-sync to Supabase
- **Resume on reopen** — timer state is heartbeated every 10s; on reopen, elapsed time is reconstructed
- **Task system** — drag-to-reorder, pomodoro dot notation, active task strips
- **Focus log** — annotatable session history for today
- **Statistics** — GitHub-style heatmap, 7-day chart, weekly summary table
- **Ambient sound engine** — Web Audio API procedural generation: rain, deep focus binaural, cafe, forest
- **Keyboard shortcuts** — full keyboard control, `?` for overlay
- **Theme** — light / dark / system, warm graphite palette

---

## Design

The aesthetic draws from Japanese wabi-sabi, Dieter Rams' industrial minimalism, and editorial design. One non-neutral hue visible at any time — ember during work, moss green during breaks. The Zodiak display font at `clamp(4.5rem, 2rem + 8vw, 8rem)` is the centrepiece. No SVG rings, no confetti, no gamification.

---

## Supabase Schema

See the migration in the Supabase dashboard. Tables: `user_settings`, `sessions`, `tasks`, `timer_state`, `daily_stats`. All protected by RLS.
