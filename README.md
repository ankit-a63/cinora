# CINORA — Immersive 3D Virtual Cinema & Watch Party Platform

**Distance Means Nothing When You Watch Together.**

> Designed & Developed by **Ankit Singh**

CINORA is a real-time, private two-person 3D virtual cinema where friends or couples can watch the same movie in sync while communicating via live WebRTC video camera, voice chat, screen mirroring, text chat, emoji reactions, virtual popcorn, and confetti.

---

## Features

- **3D Virtual Cinema & 6 Curated Themes**: Real-time Three.js / React Three Fiber auditoriums built with instanced seating, volumetric projector beam, atmospheric particles, and mouse parallax:
  - Classic Cinema
  - Luxury Cinema
  - Space Cinema
  - Cyberpunk Cinema
  - Romantic Ambient
  - Minimal Private Theater
- **Strictly Private 2-Seat Rooms**: Guest-based room creation (no paid auth required), cryptographically generated 6-character room codes, shareable invitation links, downloadable PNG cinema tickets, and atomic 2-participant enforcement (a 3rd visitor is blocked with `409 ROOM_FULL`).
- **Waiting Lounge**: Live camera preview, real microphone level meter (`AnalyserNode`), server ping latency check, ready toggle, and synchronized 3-second countdown into the theater.
- **Synchronized Movie Player & Screen Mirroring**:
  - **Live Screen Mirroring (`getDisplayMedia`)**: Stream any local movie from VLC, browser tab, or media player with system/tab audio directly onto your partner's main cinema screen — ideal for MKV/HEVC formats!
  - **Local Video Upload**: MP4, WebM, MOV, M4V, MKV, OGG with upload progress bar, HTTP Range streaming (`206 Partial Content`) for instant seeking, CORS headers, codec error diagnostics, and optional `.vtt`/`.srt` subtitles (`.srt` auto-converted to WebVTT).
  - **YouTube IFrame API**: Official embed player with synchronized play/pause/seek/speed and graceful fallback if a video restricts embedding.
  - **Anti-Loop & Drift Sync**: Monotonic sequence IDs, NTP-style clock offset estimation, remote-event suppression window, snappy 2.5s heartbeat, gentle playback-rate nudging (0.25s–1.2s drift), and hard seek above 1.2s.
- **Real WebRTC Video & Voice**:
  - Peer-to-peer camera and microphone with polite/impolite glare-free signaling over Socket.IO.
  - Camera ON/OFF, Mic ON/OFF, camera switching on multi-camera / mobile devices.
  - Compact camera tiles docked neatly inside the side drawer (zero overlap with the movie screen) and draggable/resizable `144px` floating corner PiP tiles when the drawer is closed.
  - Configurable STUN/TURN servers via server environment variables (`TURN_*` secrets never touch frontend code).
  - Live RTT connection quality indicator and automatic ICE restart on failure.
- **Watch Party Extras**: Real-time chat, typing indicators, floating emoji reactions, virtual popcorn burst, confetti celebrations, cinema ticket PNG download, isolated session timer, optional 3D background toggle for 60fps playback, ambient theater dimming, Picture-in-Picture, keyboard shortcuts (`Space`, `←/→`, `M`, `F`), and seamless rejoin tokens.
- **Performance & Accessibility**: Lazy-loaded 3D scenes, GPU-accelerated custom cursor, `High / Balanced / Lite (2D)` graphics quality toggle for 8 GB RAM laptops, WebGL error boundary fallback, native `<dialog>` modals with scroll containment, and `prefers-reduced-motion` support.

---

## Project Structure

```text
Cinora/
├── client/                  # React + TypeScript + Vite + Tailwind + R3F + GSAP + Framer Motion
│   └── src/
│       ├── components/      # CinoraLogo, Navbar, Footer, SyncMoviePlayer, DraggableCameraWindow, etc.
│       ├── contexts/        # PreferencesContext
│       ├── hooks/           # useWebRTC (Camera + Voice + Screen Mirroring)
│       ├── pages/           # All 11 pages (Home, Create, Join, Lounge, Room, Themes, About, FAQ, Privacy, Settings, 404)
│       ├── services/        # REST API client & Socket.IO singleton
│       ├── styles/          # Tailwind + custom cinema glassmorphism & film grain CSS
│       ├── three/           # CinemaEnvironment3D, CinemaBackdrop, WebGLErrorBoundary
│       └── utils/           # localStorage session helpers & Web Audio UI sounds
├── server/                  # Node.js + Express + Socket.IO + Multer + node:sqlite
│   ├── src/
│   │   ├── db/              # Embedded SQLite database (WAL mode)
│   │   ├── middleware/      # Express & Socket.IO rate limiters
│   │   ├── routes/          # REST API + safe HTTP Range media streaming
│   │   ├── services/        # Room lifecycle, atomic 2-seat enforcement, cleanup job
│   │   ├── socket/          # Real-time sync, chat, reactions, screen-mirror & WebRTC signaling
│   │   └── utils/           # Crypto room codes, sanitization, SRT->VTT converter
│   ├── data/                # SQLite DB file (auto-created, gitignored)
│   └── uploads/             # Uploaded videos & subtitles (auto-cleaned on expiry, gitignored)
├── shared/                  # Shared TypeScript contracts, theme metadata, avatar catalog, helpers
├── .env.example
├── .gitignore
├── package.json             # Root scripts for running client + server together
└── README.md
```

---

## Requirements

- **Node.js** `22.5+` (tested on **Node.js v24.19.0**, which includes `node:sqlite` natively with zero C++ build tools required)
- **npm** `10+`
- Modern browser (Chrome, Edge, Firefox, Safari) with WebGL and WebRTC support

---

## Installation & Running Locally

### 1. Install dependencies

```bash
npm run install:all
```

*(On Windows PowerShell if script execution policy blocks `npm`, use `npm.cmd`.)*

### 2. Configure environment variables

Copy `.env.example` to `server/.env`:

```env
PORT=4000
NODE_ENV=development
CLIENT_ORIGIN=http://localhost:5173
DATABASE_PATH=./data/cinesync.db
ROOM_EXPIRY_HOURS=12
MAX_UPLOAD_MB=500
RATE_LIMIT_WINDOW_MS=60000
RATE_LIMIT_MAX_REQUESTS=180
STUN_URLS=stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302
TURN_URLS=
TURN_USERNAME=
TURN_CREDENTIAL=
```

### 3. Start development servers

```bash
npm run dev
```

- Frontend (Vite): `http://localhost:5173`
- Backend (Express + Socket.IO): `http://localhost:4000`
- Health check: `http://localhost:4000/api/health`

### 4. Production build & single-server start

```bash
npm run build
npm run start
```

When `client/dist` is built, Express serves both the API/Socket.IO server and the production frontend on `http://localhost:4000`.

---

## Configuring TURN Servers (for Different Networks)

Public STUN servers work on most home Wi-Fi networks, but symmetric NATs (mobile carriers, corporate firewalls) require a TURN relay.

Set these **server-side only** variables in `server/.env`:

```env
TURN_URLS=turn:your-turn-host.example.com:3478,turns:your-turn-host.example.com:5349
TURN_USERNAME=your-turn-username
TURN_CREDENTIAL=your-turn-secret
```

Restart the backend — CINORA serves ICE config from `GET /api/ice-servers` without ever exposing credentials in the frontend bundle.

---

## License & Credits

**Designed & Developed by Ankit Singh**
