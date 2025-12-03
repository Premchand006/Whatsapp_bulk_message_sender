# Quick Setup Guide

## Prerequisites

- Node.js >= 18
- Docker and Docker Compose (optional, for containerized setup)
- Redis (or use Docker Compose)

## Option 1: Docker Setup (Easiest)

1. **Clone the repository** (if applicable) or navigate to the project directory

2. **Copy environment file:**
   ```bash
   cp .env.example .env
   ```

3. **Start all services:**
   ```bash
   docker-compose up -d
   ```

4. **Access the application:**
   - Frontend: http://localhost:5173
   - Backend API: http://localhost:3001

5. **View logs:**
   ```bash
   docker-compose logs -f
   ```

## Option 2: Local Development Setup

### Step 1: Install Dependencies

```bash
# Install root dependencies (if using workspaces)
npm install

# Install server dependencies
cd server
npm install

# Install client dependencies
cd ../client
npm install
```

### Step 2: Set Up Redis

**Option A: Using Docker (Recommended)**
```bash
docker run -d -p 6379:6379 --name redis redis:7-alpine
```

**Option B: Install Redis Locally**
- Windows: Download from https://redis.io/download
- macOS: `brew install redis` then `brew services start redis`
- Linux: `sudo apt-get install redis-server` then `sudo systemctl start redis`

### Step 3: Configure Environment

```bash
# Copy environment file
cp .env.example server/.env

# Edit server/.env with your settings (optional)
```

### Step 4: Initialize Database

The database will be created automatically on first run. Ensure the `data/` directory exists:

```bash
mkdir -p server/data server/logs
```

### Step 5: Start Development Servers

**Terminal 1 - Backend:**
```bash
cd server
npm run dev
```

**Terminal 2 - Frontend:**
```bash
cd client
npm run dev
```

### Step 6: Access Application

- Frontend: http://localhost:5173
- Backend API: http://localhost:3001

## First Time Setup - WhatsApp Connection

1. **Start the application** (Docker or local)

2. **Open the frontend** in your browser (http://localhost:5173)

3. **A QR code modal will appear** automatically

4. **On your phone:**
   - Open WhatsApp
   - Go to Settings → Linked Devices
   - Tap "Link a Device"
   - Scan the QR code shown in the browser

5. **Wait for connection** - The status will change to "Connected" when successful

6. **You're ready to send messages!**

## Testing the Application

1. **Prepare your data:**
   - Option A: Paste numbers in the text area:
     ```
     1234567890,John Doe
     0987654321,Jane Smith
     ```
   - Option B: Upload a CSV file (see `sample_data.csv`)

2. **Enter a message template:**
   ```
   Hello {{name}}! Your number is {{number}}.
   ```

3. **Click "Validate Input"** to see a preview

4. **Configure sending options:**
   - Set delays (min/max seconds between messages)
   - Set rate limits (max per hour/day)
   - Enable/disable randomization

5. **Accept the consent checkbox**

6. **Click "Start Sending"**

7. **Monitor progress** in the right panel

## Troubleshooting

### QR Code Not Appearing

- Check browser console for errors
- Verify backend is running and accessible
- Check backend logs for WhatsApp client errors
- Try refreshing the page

### Messages Not Sending

- Ensure WhatsApp is connected (green status indicator)
- Check rate limits haven't been exceeded
- Review error logs in the UI
- Verify phone numbers are in international format (with country code, no + or 0 prefix)

### Redis Connection Errors

- Verify Redis is running: `docker ps` or `redis-cli ping`
- Check Redis host/port in `.env`
- For Docker setup, ensure Redis service is up: `docker-compose ps`

### Port Already in Use

- Change ports in `.env` and `docker-compose.yml`
- Kill process using the port (see README.md for commands)

## Stopping the Application

**Docker:**
```bash
docker-compose down
```

**Local:**
- Press `Ctrl+C` in each terminal running the servers
- Stop Redis if running locally

## Production Deployment

For production deployment:

1. **Build the frontend:**
   ```bash
   cd client
   npm run build
   ```

2. **Set production environment variables**

3. **Use a process manager** like PM2 for the backend:
   ```bash
   npm install -g pm2
   cd server
   pm2 start src/index.js --name wa-bulk-server
   ```

4. **Use a reverse proxy** like Nginx for the frontend

5. **Ensure Redis is running** and accessible

6. **Set up proper logging** and monitoring

---

For more details, see the main [README.md](README.md) file.

