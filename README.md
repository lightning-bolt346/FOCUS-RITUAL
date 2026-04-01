# focus.ritual

> *Work in silence. Compound over time.*

A personal Pomodoro & deep work operating system. Calm, structured, and honest — built with no framework overhead, pure HTML/CSS/Vanilla JS, backed by Supabase.

---

## How to deploy and make it work — step by step

### 1. Supabase is already configured

The Supabase project (`focus-ritual`) was provisioned via MCP. The database schema, RLS policies, and anon key in `config.js` are already in place. **No Supabase setup needed.**

The anon key in `config.js` is intentionally committed. It is public-safe — Supabase's Row Level Security ensures each authenticated user can only read and write their own rows. See the [Supabase RLS docs](https://supabase.com/docs/guides/auth/row-level-security).

### 2. Enable Google OAuth (optional but recommended)

To make the "Continue with Google" button work:

1. Go to [supabase.com/dashboard](https://supabase.com/dashboard) → select the **focus-ritual** project
2. Navigate to **Authentication → Providers → Google**
3. Enable Google, then follow the instructions to create OAuth credentials in [Google Cloud Console](https://console.cloud.google.com/):
   - Create a project → APIs & Services → Credentials → OAuth 2.0 Client ID
   - Application type: **Web application**
   - Authorized redirect URIs: `https://cshvzccdklnwsutraudo.supabase.co/auth/v1/callback`
4. Paste the Client ID and Client Secret back into the Supabase Google provider settings
5. Add your GitHub Pages URL to **Authentication → URL Configuration → Redirect URLs** (e.g. `https://your-username.github.io/FOCUS-RITUAL/focus-ritual.html`)

Magic link (email) works out of the box with no extra configuration.

### 3. Deploy to GitHub Pages

#### Option A — GitHub Actions (auto-deploy, recommended)

The workflow in `.github/workflows/deploy.yml` is already configured. Just:

1. Go to your repository on GitHub → **Settings → Pages**
2. Under **Source**, select **GitHub Actions**
3. Push to `main` — the action will build and deploy automatically
4. Your app will be live at: `https://your-username.github.io/FOCUS-RITUAL/focus-ritual.html`

#### Option B — Manual (branch-based)

1. Go to **Settings → Pages → Source → Deploy from a branch**
2. Select `main` branch, `/ (root)` folder
3. GitHub Pages will serve `index.html` (which redirects to `focus-ritual.html`)

### 4. Update the site URL in Supabase Auth

After deploying, go to Supabase dashboard → **Authentication → URL Configuration**:
- **Site URL**: `https://your-username.github.io/FOCUS-RITUAL/focus-ritual.html`
- **Redirect URLs**: Add the same URL

This ensures magic link emails redirect to your deployed app, not localhost.

### 5. Run locally

Since this uses ES modules, you need an HTTP server (not `file://`):

```bash
# Python 3
python3 -m http.server 8080
# Node
npx serve .
# VS Code: use Live Server extension
```

Open [http://localhost:8080/focus-ritual.html](http://localhost:8080/focus-ritual.html).

For magic links to work locally, temporarily add `http://localhost:8080/**` to Supabase redirect URLs.

---

## Architecture

- **Frontend:** Pure HTML5 + CSS3 + Vanilla JS (ES2022 modules) — zero build step, zero npm
- **Auth:** Supabase Auth (magic link + Google OAuth)
- **Database:** Supabase PostgreSQL with Row Level Security
- **Offline:** Write-ahead `localStorage` queue, flush to Supabase on reconnect
- **PWA:** `manifest.json` + `service-worker.js` — installable on iOS/Android, works offline
- **Hosting:** GitHub Pages (auto-deploy via GitHub Actions on `main` push)

---

## Database schema (Supabase project: focus-ritual)

| Table | Purpose |
|---|---|
| `user_settings` | Per-user preferences (timer durations, theme, sounds) |
| `tasks` | Task list with recurrence, priority, pomodoro tracking |
| `sessions` | Every work/break session — completed or interrupted |
| `timer_state` | Heartbeated every 10s for cross-device resume |
| `daily_stats` | Pre-aggregated daily stats for fast stats view |

All tables have RLS — users see only their own rows.

---

## Features

| Feature | Details |
|---|---|
| Drift-resistant timer | Absolute `endTime` timestamp, 250ms tick, survives tab throttle |
| Offline-first | `localStorage` write-ahead queue, flushed on reconnect |
| Timer resume | 10s heartbeat; reconstructs state accurately on reopen |
| Task system | Drag-to-reorder, dot notation, active strips, recurring tasks |
| Focus log | Today's sessions, inline annotation (saved to `sessions.notes`) |
| Stats | Heatmap (52 weeks), Chart.js 7-day chart, weekly table |
| Ambient sound | Web Audio API: rain, binaural, cafe, forest — zero audio files |
| Focus mode | `⌘⇧F` — hides sidebar, dims log, enlarges timer |
| PWA | Installable, offline fallback, home screen icon |
| Accessibility | `aria-live` timer announcements, `focus-visible` outlines |
| Data export | CSV (sessions) + JSON (sessions + tasks) |

---

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Space` | Start / Pause |
| `S` | Skip phase |
| `R` | Reset |
| `T` | Add task |
| `1` `2` `3` | Work / Short break / Long break |
| `⌘,` | Settings |
| `⌘⇧F` | Focus mode |
| `?` | Show shortcuts |
| `Esc` | Close overlay |
