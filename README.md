# India Decides — The Choices That Shaped a Nation

A real-time, multiplayer policy-decision simulation. Participants step into the shoes of Indian policymakers at 25 pivotal moments in history — from Independence in 1947 to the AI regulation debates of today — and make a call. There are no right answers, only hidden weightages that build a personal **Leadership Archetype** over the course of the session.

Built for MBA classrooms, college events, and leadership workshops.

---

## Tech stack

| Layer        | Choice                                   |
|--------------|-------------------------------------------|
| Frontend     | HTML, Vanilla JS, Tailwind CSS (CDN)      |
| Backend      | Node.js + Express                         |
| Real-time    | Socket.io                                  |
| Database     | SQLite via Node's built-in `node:sqlite`   |

**Why `node:sqlite` instead of `better-sqlite3`?** It ships with Node 22+, so `npm install` never needs to compile a native module — the app installs and runs the same way on any machine, container, or free-tier host without a C++ toolchain. It is currently an *experimental* Node API; you'll see a one-line warning in the console on startup, which is expected and harmless.

---

## Project structure

```
india-decides/
├── package.json
├── .env.example
├── data/                  # SQLite database file lives here (auto-created)
├── seed/
│   ├── data.js            # The 25 historical scenarios (content + hidden weightages)
│   └── seed.js            # Loads scenarios into the DB, resets quiz state
├── server/
│   ├── server.js           # Express app, HTTP server, admin auth/export routes
│   ├── db.js                # SQLite schema + connection
│   ├── quizManager.js       # Quiz state machine, scoring, archetypes, timer
│   └── socketHandlers.js    # All Socket.io events (participant + admin)
└── public/
    ├── index.html           # Participant app
    ├── admin.html            # Quiz Master dashboard
    ├── css/style.css         # Design tokens, Ashoka Chakra timer, dossier UI
    └── js/
        ├── app.js            # Participant client logic
        └── admin.js           # Admin client logic
```

---

## Setup (local)

Requires **Node.js 22 or newer** (for the built-in `node:sqlite` module).

```bash
git clone <this-repo>            # or unzip the provided folder
cd india-decides
npm install
npm run seed     # loads the 25 scenarios into a fresh database
npm start
```

The server starts on **http://localhost:3000**.

- Participants open: `http://localhost:3000`
- Quiz Master opens: `http://localhost:3000/admin`

Default admin login (change via `.env`, see below):
```
Username: admin
Password: IndiaDecides@2026
```

### Configuration

Copy `.env.example` to `.env` to customise the port or admin credentials:

```bash
cp .env.example .env
```

```
PORT=3000
ADMIN_USERNAME=admin
ADMIN_PASSWORD=your-own-password
```

**Change the admin password before any real event** — the default is for local testing only.

---

## Running an event — quick walkthrough

1. Display `http://<your-server>:3000` on participants' devices (e.g. as a QR code) and `/admin` on your own laptop/projector.
2. Participants enter a name and land in the waiting lobby.
3. On the admin dashboard, click **Start Quiz** — this loads scenario 1 for everyone but doesn't start the clock yet.
4. Click **Start Round** to begin the 30-second countdown (rendered as a depleting Ashoka Chakra). Use **Pause / Resume / +15 Seconds** as needed.
5. When the timer hits zero (or you click **End Round**), every participant automatically sees:
   - **Vote Distribution** — what percentage chose each option
   - **What India Actually Did** — the real historical outcome, leaders, benefits, and trade-offs
6. Click **Show Leaderboard** any time to surface the live top-10 to all participants; **Hide Leaderboard** returns them to the results view.
7. Click **Next Question** to advance. After the 25th question, the quiz automatically finalises — each participant sees their personal rank, total score, and Leadership Archetype.
8. Use **Export CSV** to download all scores and archetype-category breakdowns, and **Reset Quiz** to wipe participants and scores for the next group (the 25 scenarios stay seeded).

### Reconnection & refresh handling

Participants are identified by an ID stored in their browser's `localStorage`, not by socket connection. If someone refreshes the page, loses Wi-Fi, or closes and reopens the tab, they automatically rejoin with their score, archetype progress, and current screen intact. Duplicate names are rejected at join time (case-insensitive).

---

## Database schema

| Table          | Purpose                                                              |
|----------------|-----------------------------------------------------------------------|
| `participants` | Name, live score, per-category point totals, connection status       |
| `questions`    | All scenario content: year, scenario text, 4 options, hidden weights/categories, historical outcome, benefits, trade-offs |
| `responses`    | One row per participant per question — enforces "answer once"        |
| `quiz_state`   | Singleton row tracking current question index, status, and timer     |

To edit, add, or remove scenarios, edit `seed/data.js` and re-run `npm run seed` (this clears participants/responses but keeps your edited question bank).

---

## Leadership archetypes

Each option on every question carries a hidden score (typically 4–10) and a hidden category. Categories accumulate across all 25 answers; the highest-scoring category at the end becomes the participant's archetype:

- **Nation Builder** — long-term development, institution building
- **Economic Reformer** — markets, innovation, growth
- **Strategic Realist** — defence, geopolitics, hard-power decisions
- **Welfare Champion** — inclusion and welfare
- **Institution Architect** — governance and constitutional values

---

## Deployment

### Render / Railway (recommended for a live event)

1. Push this folder to a GitHub repository.
2. Create a new **Web Service** (Render) or **Project** (Railway) from that repo.
3. Build command: `npm install`
4. Start command: `npm run seed && npm start` (re-seeds on every deploy — remove `npm run seed &&` after the first deploy if you want scores to persist across redeploys)
5. Set environment variables `ADMIN_USERNAME` / `ADMIN_PASSWORD` in the host's dashboard.
6. **Important:** both Render and Railway provide *ephemeral* or *persistent* disk depending on plan. For an event lasting a few hours, ephemeral storage is fine. For a database that must survive restarts, attach a persistent volume mounted at `data/`.
7. Make sure the Node version on the host is **22+** (set via `engines` in `package.json`, already configured; on Render set the `NODE_VERSION` env var if needed).

### Localhost for a single room/event

`npm start` and share your machine's local network IP (e.g. `http://192.168.1.42:3000`) with participants on the same Wi-Fi.

---

## Capacity & reliability notes

- Designed and tested for ~100 concurrent participants on a single small instance; Socket.io rooms keep broadcasts efficient (`participants` room for the crowd, `admins` room for the dashboard).
- SQLite with WAL mode handles this write volume comfortably for a live-event use case (not intended as a high-throughput production database).
- All quiz state lives in SQLite, not just memory — if the server process restarts mid-event, current question, timer, and scores are preserved; participants resume via the rejoin flow.

---

## Admin credentials reminder

```
URL:      /admin
Username: admin                (override with ADMIN_USERNAME)
Password: IndiaDecides@2026    (override with ADMIN_PASSWORD)
```

Change these in `.env` before any real event — anyone with the password has full control of the live session.

---

## Customising content

All 25 scenarios — year, situation text, four options, hidden weights/categories, and the "What India Actually Did" panel — live in `seed/data.js` as a single readable array. Add a 26th scenario, edit historical framing, or rebalance scoring by editing that file and re-running `npm run seed`.
