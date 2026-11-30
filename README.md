# 🌿 Stonedle

Live at https://stonedle.com

A pixel-art trivia party game for the browser. Every correct answer makes your little stoner take a hit and get visibly higher. Players compete on two things: **most points** and **who gets the highest**.

- **Solo:** chase your high score (saved in your browser).
- **Party:** the host opens a room, friends join from their phones with a 4-letter code or an invite link, and everyone gets the same question at the same time.

> This is a cartoon game for adults (21+ or of legal age where you live). There's a one-time age check on first load.

---

## Run it locally

You need **Node.js 18.18+** (Node 20 or 22 recommended).

```bash
npm install
npm run dev
```

Then open **http://localhost:5173**.

`npm run dev` starts both halves at once:

| Process | Port | What it does |
|---|---|---|
| Vite (client) | 5173 | Serves the game with hot reload. Proxies `/api` and `/socket.io` to the server. |
| Node server | 3001 | Express API + Socket.IO rooms (auto-restarts on change). |

### Playing with phones on your Wi-Fi (no deploy needed)

When `npm run dev` starts, Vite prints a **Network** URL like `http://192.168.1.23:5173`. Phones on the same Wi-Fi can open that URL and join your room. (If it doesn't load, your OS firewall is probably blocking port 5173.)

### Run the production build locally

```bash
npm run build
npm start
```

Open **http://localhost:3001**. In production, one Node process serves the game, the API and the websockets on a single port (`PORT` env var, default 3001).

---

## Deploy it so friends can join from a link

The app is a single Node web service with no database: rooms live in memory. Both hosts below run it for free.

### Option A: Render (free, recommended)

1. Push this folder to a GitHub repo.
2. Go to [render.com](https://render.com) → **New → Blueprint** → pick your repo. Render reads `render.yaml` and sets everything up.
   - Or do it by hand: **New → Web Service**, then:
     - **Build command:** `npm install --include=dev && npm run build`
     - **Start command:** `npm start`
     - **Instance type:** Free
     - (optional) **Health check path:** `/api/health`
3. Wait for the deploy, then open your URL, e.g. `https://hit-or-miss-xxxx.onrender.com`.

**Free-tier notes:** a free Render service goes to sleep after ~15 minutes with no traffic. The first visit after that takes 30–60 s to wake up, so open the site a minute before the party starts. Redeploys and restarts clear any open rooms.

### Option B: Railway

1. Push to GitHub.
2. At [railway.com](https://railway.com): **New Project → Deploy from GitHub repo** → pick the repo. Railway reads `railway.json` (build: `npm install --include=dev && npm run build`, start: `npm start`).
3. In the service's **Settings → Networking**, click **Generate Domain** to get a public URL.

Railway's free usage comes as a trial or monthly credit rather than an always-free tier. Check their current pricing page.

### Inviting people

On the host's lobby screen, tap **SHARE INVITE LINK**. It opens the phone's share sheet (or copies the link), which looks like:

```
https://your-app.onrender.com/?room=ABCD
```

Friends tap it, confirm their age once, type a nickname, and they're in. They can also open the site and type the code.

---

## How to play

1. Pick a nickname, hoodie color, skin tone and hat on the home screen. Tap your character for a free hit.
2. **Solo:** choose category, difficulty and 10 / 15 / 20 questions, then go.
3. **Party:** the host taps **HOST PARTY** and picks the settings; everyone else taps **JOIN PARTY**. The host hits **START GAME**.
4. 4 options, 15 seconds per question. Answer fast for a bigger speed bonus.
5. After each question you see who got it right, everyone's characters react at once, then a quick leaderboard.
6. The final screen crowns the **Trivia Champ** (most points) and gives a separate **🌿 Highest of the Night** award (highest meter).

### Scoring

| Event | Points | High meter | Animation |
|---|---|---|---|
| Correct | 100 + up to 100 speed bonus | +9 | Single hit: arm up, ember flares, smoke cloud |
| Correct, 3rd+ in a row | ×1.5, +0.25 per extra (max ×2.5) | +15 | **Double puff** + giant cloud |
| Wrong / timeout | 0 | −5 | Coughing fit, sobers up a bit |

### High meter tiers

| Meter | Tier | What changes |
|---|---|---|
| 0–19 | **Sober** | Wide-open eyes |
| 20–39 | **Buzzed** | Half-lidded eyes, slight smile |
| 40–59 | **Lifted** | Red eyes, slower breathing bob, haze around him |
| 60–79 | **Baked** | Heavy squint, swaying, background color slowly shifts |
| 80–99 | **Cooked** | Dopey grin, floating sparkles, the whole screen gently wobbles |
| 100 | **Astral Plane** | Floats off the ground, psychedelic background, one-time ascension animation |

---

## Tuning the game

**Every gameplay number is in [`shared/config.ts`](shared/config.ts):** timer length, points, streak multipliers, meter gains and drops, tier thresholds and names, phase durations, room limits, categories and character colors and hats. It's shared by the client and server, so one edit changes both.

Want to see your changes on the characters? Open **`/?gallery`** (e.g. http://localhost:5173/?gallery) for a page with every tier and hat side by side and buttons to trigger hit / double hit / cough.

---

## How it works

```
hit-or-miss/
├─ shared/                     # used by BOTH client and server
│  ├─ config.ts                # ← all tunable numbers
│  ├─ types.ts                 # shared types + typed Socket.IO events
│  ├─ scoring.ts               # scoring + meter rules (pure functions)
│  ├─ trivia.ts                # Open Trivia DB fetch, HTML-entity decoding, fallback
│  └─ fallback-questions.json  # 73 bundled questions
├─ server/
│  ├─ index.ts                 # Express + Socket.IO; serves the built client in prod
│  └─ rooms.ts                 # in-memory rooms, game clock, reconnects, host hand-off
└─ client/
   ├─ index.html
   └─ src/
      ├─ main.ts               # boot: age gate, auto-rejoin, invite links
      ├─ audio.ts              # 8-bit sound effects (Web Audio API) + mute
      ├─ net.ts                # Socket.IO client
      ├─ storage.ts            # localStorage (age check, high score, look, mute, session)
      ├─ character/
      │  ├─ draw.ts            # the procedural 64×72 pixel sprite (faces, hats, arm, joint)
      │  ├─ Character.ts       # animation state machine + tier backdrops
      │  ├─ particles.ts       # smoke, wisps, haze, sparkles, stars
      │  ├─ paint.ts           # pixel drawing helpers
      │  ├─ card.ts            # canvas + tier label + meter bar
      │  └─ loop.ts            # one shared requestAnimationFrame loop
      └─ screens/              # home, solo, party (lobby/game/final), gallery, …
```

- **The character** is drawn every frame onto a tiny 64×72 offscreen canvas with plain rectangles, then scaled up with `imageSmoothingEnabled = false`. There are no image files.
- **Trivia:** the server asks Open Trivia DB (respecting its 1-request-per-5-seconds limit and retrying once if rate-limited). If OpenTDB is down, rate-limited or short on questions for a category, it fills in from `fallback-questions.json`. Solo mode also falls back to the bundled questions in the browser if the server can't be reached.
- **Multiplayer:** the server is the referee. It holds the questions, runs the clock, scores answers and broadcasts a full room snapshot whenever anything changes. Clients only render snapshots, so a phone that drops off Wi-Fi or reloads the page lands right back in the game (the player id + secret token are kept in localStorage).
  - A disconnected player stays in the game and counts as "no answer" until they're back. They don't hold up a question; it ends as soon as everyone *connected* has answered.
  - If the host disconnects, the host role moves to the next player after a 4-second grace period (so a quick refresh doesn't lose it). If the host taps **Leave**, it passes immediately.
  - Empty rooms are cleaned up after 5 minutes.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Client + server with hot reload |
| `npm run build` | Builds the client to `dist/client` and bundles the server to `dist/server` |
| `npm start` | Runs the production build |
| `npm run typecheck` | TypeScript check of the whole project |
