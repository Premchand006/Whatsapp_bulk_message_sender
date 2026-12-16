# WhatsApp Bulk Message Sender

**Send personalized WhatsApp messages to a list of opted-in contacts, from a CSV file or pasted numbers, with rate limiting, pause/resume and live progress.** It's a free, open-source web app that runs on your own computer, using WhatsApp Web automation through [whatsapp-web.js](https://github.com/wwebjs/whatsapp-web.js). There's no WhatsApp Business API account to set up and no monthly fee.

![Node.js](https://img.shields.io/badge/Node.js-22_LTS-339933?logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![whatsapp-web.js](https://img.shields.io/badge/whatsapp--web.js-1.34-25D366?logo=whatsapp&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-local-003B57?logo=sqlite&logoColor=white)
![Tests](https://img.shields.io/badge/tests-62_passing-brightgreen)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)

![WhatsApp bulk message sender: recipients, message template and live sending progress](docs/screenshot.png)

**Quick links:** [Features](#-features) · [Quick start](#-quick-start) · [Simulation mode](#simulation-mode-no-phone-needed) · [API](#-rest-api) · [Troubleshooting](#-troubleshooting)

## Use cases

Use it for people who **asked** to hear from you:

- appointment and booking reminders for clinics, salons and tutors
- event, workshop and webinar notifications for registered attendees
- class and exam updates for students and parents
- order and delivery updates for existing customers
- announcements for clubs, societies, residents' associations and community groups

Each message is personalized with `{{name}}` and `{{number}}` placeholders, so every recipient gets their own message rather than a broadcast.

## ⚠️ Important: use responsibly

**Do not send unsolicited messages.** This tool is for legitimate communication with people who have agreed to hear from you (customers, members, students, event attendees, ...). Bulk messaging through WhatsApp Web is not an official WhatsApp API: sending spam, or sending too fast, violates WhatsApp's Terms of Service and can get your number banned. The app enforces delays, hourly/daily limits and an explicit consent confirmation, but you remain responsible for how you use it.

## 🏗️ Architecture

```
┌──────────────────────────────────────┐
│          FRONTEND (React + Vite)      │
│  - Recipients: paste text / CSV       │
│  - Template editor + live preview     │
│  - QR modal, live progress & logs     │
│  - Pause / Resume / Stop / Retry      │
│  - Job history + CSV report download  │
└──────────────────┬───────────────────┘
                   │ REST + WebSocket (Socket.IO)
                   ▼
┌──────────────────────────────────────┐
│        BACKEND (Node.js / Express)    │
│  - API routes + Socket.IO server      │
│  - Job runner (sequential, persistent)│
│  - WhatsApp service (whatsapp-web.js) │
│  - SQLite database (better-sqlite3)   │
│  - JSONL audit log (winston)          │
└──────────────────┬───────────────────┘
                   │ Puppeteer (headless Chrome)
                   ▼
┌──────────────────────────────────────┐
│   WhatsApp Web (your linked device)   │
└──────────────────────────────────────┘
```

**Job runner design.** There is a single WhatsApp session, so messages must go out one at a time. Instead of an external queue (earlier versions used BullMQ + Redis), the backend runs a small sequential runner whose whole state lives in SQLite:

- every recipient is a row with a status: `pending → sending → sent | failed | skipped | cancelled`
- pause / resume / stop / retry are simple status changes that take effect immediately (waiting delays are interrupted)
- jobs survive a server restart: active jobs continue automatically; a message that was mid-send during a crash is marked *failed (delivery unknown)* rather than being re-sent blindly
- jobs are processed in the order they were created; hourly/daily limits are counted across **all** jobs
- if WhatsApp disconnects, the job waits and continues once you reconnect

## 🚀 Quick start

### Prerequisites

- **Node.js 20.19+ or 22+** (https://nodejs.org)
- A phone with WhatsApp to link as a device
- Docker is optional

### Local setup (recommended)

```bash
# 1. Install dependencies (installs client + server via npm workspaces)
npm install

# 2. Configure (optional - defaults work out of the box)
cp .env.example server/.env        # Windows: copy .env.example server\.env

# 3. Run backend (:3001) and frontend (:5173) together
npm run dev
```

Open **http://localhost:5173**, scan the QR code with WhatsApp (*Settings → Linked devices → Link a device*), and you're ready.

The first `npm install` downloads a Chromium build for Puppeteer (~150 MB).

### Simulation mode (no phone needed)

```bash
npm run dev:sim
```

This runs the whole app against a **simulated** WhatsApp that never sends anything. It's for demos and for trying the workflow safely. A purple banner marks the mode. Numbers ending in `0000` fail as "not on WhatsApp", and numbers ending in `1111` fail once and then succeed on retry. Simulation uses a separate database (`wa_sender.simulation.db`), so fake sends never affect real duplicate protection or rate limits.

### Single-process mode

```bash
npm start          # builds the client, then the backend serves it at http://localhost:3001
```

### Docker

```bash
docker compose up -d --build
```

Frontend: http://localhost:5173 · Backend: http://localhost:3001 (both bound to localhost only). The session and database are stored in `server/data`, so you stay logged in across restarts. View the logs with `docker compose logs -f backend`.

## 📋 Features

| Area | What it does |
|---|---|
| **Input** | Paste `number,name` lines (comma, semicolon or tab separated) and/or upload a CSV. CSV headers such as `number`, `phone`, `mobile`, `name`, `full name` are recognized, as are Excel's UTF-8 BOM and files without headers. |
| **Validation** | Numbers are normalized to digits, `00` prefixes stripped, optional default country code applied, numbers outside 8–15 digits rejected, duplicates merged (CSV name wins). It shows counts of duplicates, invalid numbers and numbers already messaged before. |
| **Templates** | `{{name}}` and `{{number}}` placeholders, with a live WhatsApp-style preview. Rendering is plain string substitution (no code execution). |
| **WhatsApp connection** | QR code in a modal, live connection state, linked-account display, logout, automatic reconnect, optional saved session. |
| **Sending** | Strictly sequential, randomized delay between min/max, hourly and daily limits (global), and a pre-send check that the number is on WhatsApp (if not, it fails at once with no retries). Transient errors are retried up to 3 times. |
| **Control** | Pause, resume, stop (cancels remaining), retry all failed. |
| **Tracking** | Real-time progress (sent / failed / skipped / pending), live log, list of failed numbers with reasons, job history, CSV report per job. |
| **Duplicate protection** | Numbers that were messaged in earlier jobs are skipped by default (this can be turned off per job). |
| **Safety bounds** | The server enforces a minimum delay of 2 s, at most 200/hour, at most 1000/day, at most 5000 recipients per job, and requires consent on every job. |

## 🔧 Configuration (`server/.env`)

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3001` | Backend port |
| `HOST` | `127.0.0.1` | Bind address. Keep it local; set `0.0.0.0` only inside Docker |
| `FRONTEND_URL` | `http://localhost:5173` | Allowed CORS origin(s), comma separated |
| `DB_PATH` | `./data/wa_sender.db` | SQLite database file |
| `LOG_FILE` | `./logs/wa_sender_log.jsonl` | JSONL audit log |
| `WA_SESSION_PATH` | `./data/wa_session` | WhatsApp session directory |
| `WA_SESSION_SAVE_ENABLED` | `true` | `false` = log in with a QR code on every start |
| `PUPPETEER_EXECUTABLE_PATH` | *(Puppeteer's Chrome)* | Use an installed Chrome/Chromium instead |
| `DEFAULT_COUNTRY_CODE` | *(empty)* | Prefix for national numbers, e.g. `91` |
| `MIN_PHONE_LENGTH` | `8` | Minimum digits after normalization |
| `DEFAULT_MIN_DELAY` / `DEFAULT_MAX_DELAY` | `5` / `15` | Seconds between messages, used when the client doesn't send them |
| `DEFAULT_MAX_PER_HOUR` / `DEFAULT_MAX_PER_DAY` | `50` / `500` | Rate limits, used when the client doesn't send them |

**Rate-limit advice:** start conservatively (5–15 s delays, ≤ 50/hour) and only message people who expect to hear from you. New or rarely used WhatsApp accounts are restricted much faster.

## 📡 REST API

All endpoints are under `/api`. Errors return `{ "error": "<code>", "message": "<text>" }`.

| Method & path | Purpose |
|---|---|
| `POST /validate` | Parse & merge input. JSON `{ rawText, template }` or multipart (`csvFile`, `rawText`, `template`). Returns `{ entries, preview, total, duplicatesRemoved, invalidRemoved, invalidSamples, alreadyMessaged, sourceCounts, templateErrors }` |
| `POST /start` | `{ entries, template, options, consent: true }` → `{ jobId, total, options }`. Options: `minDelay, maxDelay, randomize, maxPerHour, maxPerDay, skipPreviouslySent` |
| `POST /control` | `{ jobId, action: "pause" \| "resume" \| "stop" \| "retry" }` → `{ success, job }` (409 if not allowed in the current state) |
| `POST /retry` | `{ jobId }`: re-queue all failed messages |
| `GET /status/:jobId` | Job summary: `{ jobId, status, total, sent, failed, skipped, pending, cancelled, currentNumber, ... }` |
| `GET /jobs?limit=20` | Recent jobs with summaries |
| `GET /jobs/:jobId/recipients?status=failed` | Per-recipient details |
| `GET /jobs/:jobId/export` | CSV report (number, name, status, attempts, sent_at, error, message) |
| `GET /logs?jobId=...&limit=100` | Recipients and error records for a job |
| `GET /qr` | Current QR `{ qrBase64, ttl }` (404 if none) |
| `GET /whatsapp/status` | `{ connected, state, message, account, sessionSaved }` |
| `POST /whatsapp/logout` | Unlink the device and generate a new QR code |
| `GET /health` | Liveness check (outside `/api`) |

Job statuses: `active`, `paused`, `stopped`, `completed`.

## 🔌 Socket.IO events (server → client)

| Event | Payload |
|---|---|
| `status` | WhatsApp state: `{ connected, state: initializing\|qr\|authenticated\|ready\|disconnected\|error, message, account }` |
| `qr` | `{ qrBase64, ttl }`, also sent to newly connected browsers if a QR is pending |
| `progress` | Job summary (same shape as `GET /status/:jobId`), broadcast on every change |
| `log` | `{ jobId, level, text, ts }` |

## 🧪 Testing

```bash
npm test            # runs the server test suite (Jest + Supertest)
```

The tests cover the parsers, phone normalization, the template engine, and the API end to end with a fake WhatsApp client. The job runner tests cover ordering, delays, retries, permanent failures, pause/resume/stop, rate limits, waiting for a connection, and crash recovery.

## 🐛 Troubleshooting

- **QR code doesn't appear:** WhatsApp Web takes 10–30 s to load on the first start. Check the backend terminal for errors. Click *Show QR code* in the status panel.
- **Chrome fails to launch:** reinstall dependencies (`npm install` downloads Chrome) or set `PUPPETEER_EXECUTABLE_PATH` to an installed Chrome.
- **"Not registered on WhatsApp":** the number has no WhatsApp account, or it is missing its country code. Set `DEFAULT_COUNTRY_CODE` if your list uses national numbers.
- **Job is "Sending" but nothing happens:** look at the live log. The job is either waiting for the rate limit, waiting for WhatsApp to reconnect, or sleeping the configured delay.
- **Stuck login / wrong account:** click *Log out*, or stop the server and delete `server/data/wa_session`.
- **Port already in use:** change `PORT` in `server/.env` (and `VITE_BACKEND_URL` for the dev proxy), or stop the other process (`netstat -ano | findstr :3001`, then `taskkill /PID <pid> /F`).

## 🔒 Security & privacy

1. **Local only.** The backend binds to `127.0.0.1` and has no authentication, so do not expose it to the internet. Other websites open in your browser are also blocked: the backend rejects requests and live-update (Socket.IO) connections from pages it didn't serve, rejects foreign `Host` headers (DNS rebinding), accepts only JSON request bodies (so cross-site forms don't work), and can't be embedded in other sites. Without this, any web page could read your linked account and recipient data, or log you out. Extra hosts/origins can be allowed with `ALLOWED_HOSTS` / `FRONTEND_URL`.
2. **Session data.** `server/data/wa_session` gives full access to the linked WhatsApp account. Keep it private, and use *Log out* when you are done on a shared machine.
3. **Personal data.** Phone numbers, names and messages are stored in `server/data/wa_sender.db` and the logs. Delete them when you no longer need them.
4. **Consent.** Every job requires an explicit confirmation that recipients have opted in.

## 📝 License

Released under the [MIT License](LICENSE).

This project is not affiliated with or endorsed by WhatsApp or Meta. Users are responsible for complying with WhatsApp's Terms of Service and applicable laws (e.g. anti-spam and data-protection regulations). Only message people who have opted in.
