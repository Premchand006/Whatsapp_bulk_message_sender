# Quick Setup Guide

## 1. Install Node.js

Install **Node.js 22 LTS** (or 20.19+) from https://nodejs.org, then check it in a new terminal:

```bash
node -v
npm -v
```

No Redis or database server is needed: the app uses an embedded SQLite file.

## 2. Install dependencies

From the project root:

```bash
npm install
```

This installs both `client/` and `server/` (npm workspaces) and downloads a Chromium build that WhatsApp Web runs in.

## 3. Configure (optional)

```bash
cp .env.example server/.env          # Windows (cmd): copy .env.example server\.env
```

Useful settings:

- `DEFAULT_COUNTRY_CODE=91`: lets you paste 10-digit national numbers (example: India)
- `WA_SESSION_SAVE_ENABLED=false`: requires a QR scan on every start

## 4. Run

```bash
npm run dev
```

- Frontend: http://localhost:5173
- Backend API: http://localhost:3001

Or as one process: `npm start`, then open http://localhost:3001.

## 5. Link WhatsApp

1. Open the frontend. A QR code modal appears after 10–30 seconds.
2. On your phone, open WhatsApp → **Settings → Linked devices → Link a device**.
3. Scan the QR code. The status turns green ("Connected") and shows your number.

With session saving on (the default), you stay linked across restarts.

## 6. Send a campaign

1. **Recipients:** paste lines like `919876543210,John Doe` and/or upload a CSV (see `sample_data.csv`).
2. Click **Validate Recipients** and check the counts (duplicates, invalid numbers, already-messaged).
3. **Message:** write the template with `{{name}}` / `{{number}}` and check the live preview.
4. **Options:** delays and hourly/daily limits (the defaults are sensible).
5. Tick the **consent** box and click **Start Sending**.
6. Watch progress on the right. You can **Pause**, **Resume**, **Stop**, **Retry failed**, and **Download report (CSV)**.

## Testing

```bash
npm test
```

## Docker (alternative)

```bash
docker compose up -d --build
docker compose logs -f backend      # see the QR/connection logs
docker compose down
```

## Stopping

Press `Ctrl+C` in the terminal running `npm run dev`. Jobs that were in progress continue automatically the next time you start the server.

See [README.md](README.md) for the API reference and troubleshooting.
