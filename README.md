# WhatsApp Web Bulk Messaging Platform

A production-oriented, locally hosted, secure web application for sending personalized WhatsApp messages in bulk using WhatsApp Web automation.

## ⚠️ **IMPORTANT SECURITY WARNING**

**Use responsibly. Do not send unsolicited messages.** This tool is designed for legitimate business communications and personal use only. Sending spam or unsolicited messages may violate WhatsApp's Terms of Service and local laws.

## 🏗️ Architecture

```
┌─────────────────────────────────────┐
│         FRONTEND (React)            │
│  - Input: CSV/Manual                │
│  - Template Editor                  │
│  - QR Modal                         │
│  - Real-time Progress               │
└──────────────┬──────────────────────┘
               │ REST + WebSocket
               ▼
┌─────────────────────────────────────┐
│      BACKEND (Node.js/Express)     │
│  - API Routes                       │
│  - Socket.IO Server                │
│  - WhatsApp Service (whatsapp-web.js)│
│  - Job Queue (BullMQ + Redis)      │
│  - Database (SQLite)               │
└──────────────┬──────────────────────┘
               │ Puppeteer
               ▼
┌─────────────────────────────────────┐
│      WhatsApp Web (Local)          │
│      (User scans QR locally)       │
└─────────────────────────────────────┘
```

## 🚀 Quick Start

### Prerequisites

- Node.js >= 18
- Docker and Docker Compose (for containerized setup)
- Redis (or use Docker Compose)

### Option 1: Docker Setup (Recommended)

1. **Clone and navigate to the project:**
   ```bash
   cd Whatsapp
   ```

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

### Option 2: Local Development Setup

1. **Install dependencies:**
   ```bash
   npm install
   cd server && npm install
   cd ../client && npm install
   ```

2. **Set up environment:**
   ```bash
   cp .env.example .env
   # Edit .env with your configuration
   ```

3. **Start Redis (if not using Docker):**
   ```bash
   # Using Docker:
   docker run -d -p 6379:6379 redis:7-alpine
   
   # Or install Redis locally
   ```

4. **Start development servers:**
   ```bash
   # From root directory
   npm run dev
   
   # Or separately:
   npm run dev:server  # Backend on :3001
   npm run dev:client  # Frontend on :5173
   ```

## 📋 Features

### 1. Data Input
- **Manual Input**: Paste phone numbers and names in text area
- **CSV Upload**: Upload CSV file with `number,name` format
- **Validation**: Automatic phone number normalization and validation
- **Preview**: See parsed data before sending

### 2. Message Template Engine
- **Placeholders**: Use `{{name}}` and `{{number}}` in templates
- **Preview**: See sample rendered messages before sending
- **Safe Rendering**: No code execution, only template substitution

### 3. WhatsApp Connection
- **QR Code Login**: Scan QR code in modal popup
- **Session Persistence**: Optional session saving for auto-reconnect
- **Auto-reconnect**: Automatic reconnection if session is saved
- **Status Monitoring**: Real-time connection status

### 4. Automated Sending
- **Sequential Sending**: One message at a time (no parallel sends)
- **Rate Limiting**: Configurable delays and limits
- **Randomized Delays**: Random delay between min/max values
- **Progress Tracking**: Real-time progress updates
- **Error Handling**: Automatic retry for transient errors

### 5. Control & Management
- **Pause/Resume**: Pause and resume sending jobs
- **Stop**: Stop entire job queue
- **Retry Failed**: Retry individual failed messages
- **Job Status**: View detailed job status and statistics

### 6. Logging & Audit
- **JSONL Logs**: Structured logging in `wa_sender_log.jsonl`
- **SQLite Database**: Persistent storage of jobs, messages, and errors
- **Real-time Logs**: Streaming logs in UI
- **API Access**: Fetch logs via REST API

## 🔧 Configuration

### Environment Variables

Edit `.env` file:

```env
# Server
PORT=3001
NODE_ENV=development

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379

# Database
DB_PATH=./data/wa_sender.db

# WhatsApp Session
WA_SESSION_PATH=./data/wa_session
WA_SESSION_SAVE_ENABLED=false

# Rate Limiting (seconds)
DEFAULT_MIN_DELAY=5
DEFAULT_MAX_DELAY=15
DEFAULT_MAX_PER_HOUR=50
DEFAULT_MAX_PER_DAY=500
```

### Rate Limiting Best Practices

- **Min Delay**: Minimum seconds between messages (recommended: 5-10s)
- **Max Delay**: Maximum seconds between messages (recommended: 15-30s)
- **Max Per Hour**: Maximum messages per hour (recommended: 30-50)
- **Max Per Day**: Maximum messages per day (recommended: 200-500)

**Important**: Start with conservative limits and adjust based on your use case. WhatsApp may rate-limit or ban accounts that send too many messages too quickly.

## 📡 API Endpoints

### POST `/api/validate`
Validate input data (text + CSV) and get a merged, deduplicated preview.

**Request (JSON - text only):**
```json
{
  "rawText": "1234567890,John Doe\n0987654321,Jane Smith",
  "template": "Hello {{name}}! Your number is {{number}}."
}
```

**Request (multipart/form-data - CSV and optional text):**
- `csvFile`: CSV file with `number,name` columns
- `rawText` (optional): text input in `number,name` format
- `template` (optional): message template

**Response:**
```json
{
  "entries": [
    { "number": "1234567890", "name": "John Doe" },
    { "number": "0987654321", "name": "Jane Smith" }
  ],
  "preview": [
    {
      "number": "1234567890",
      "name": "John Doe",
      "exampleMessage": "Hello John Doe! Your number is 1234567890."
    }
  ],
  "duplicatesRemoved": 1,
  "sourceCounts": {
    "csv": 2,
    "text": 1
  },
  "total": 2
}
```

### POST `/api/start`
Start a new sending job.

**Request:**
```json
{
  "entries": [
    { "number": "1234567890", "name": "John Doe" }
  ],
  "template": "Hello {{name}}! Your number is {{number}}.",
  "options": {
    "minDelay": 5,
    "maxDelay": 15,
    "randomize": true,
    "maxPerHour": 50,
    "maxPerDay": 500,
    "saveSession": false
  }
}
```

**Response:**
```json
{
  "jobId": "job-123"
}
```

### POST `/api/control`
Control job execution.

**Request:**
```json
{
  "jobId": "job-123",
  "action": "pause" | "resume" | "stop"
}
```

### GET `/api/status/:jobId`
Get job status.

**Response:**
```json
{
  "jobId": "job-123",
  "status": "active",
  "sent": 10,
  "failed": 2,
  "total": 100,
  "currentNumber": "1234567890"
}
```

### GET `/api/qr`
Get current QR code for WhatsApp login.

**Response:**
```json
{
  "qrBase64": "data:image/png;base64,...",
  "ttl": 60
}
```

### GET `/api/logs?jobId=job-123&limit=100`
Get logs for a job.

## 🔌 WebSocket Events (Socket.IO)

### Server → Client

- **`qr`**: QR code update
  ```json
  { "qrBase64": "data:image/png;base64,...", "ttl": 60 }
  ```

- **`status`**: Connection status
  ```json
  { "connected": true, "message": "Connected to WhatsApp" }
  ```

- **`progress`**: Job progress update
  ```json
  {
    "jobId": "job-123",
    "sent": 10,
    "failed": 2,
    "total": 100,
    "currentNumber": "1234567890"
  }
  ```

- **`log`**: Log entry
  ```json
  { "level": "info", "text": "Message sent successfully", "ts": "2024-01-01T12:00:00Z" }
  ```

### Client → Server

- **`subscribeJob`**: Subscribe to job updates
  ```javascript
  socket.emit('subscribeJob', 'job-123')
  ```

## 🧪 Testing

Run tests:

```bash
cd server
npm test
```

Tests include:
- CSV parser validation
- Template rendering
- Phone number normalization

## 🐛 Troubleshooting

### QR Code Not Appearing

1. Check browser console for errors
2. Verify WebSocket connection is established
3. Check backend logs for WhatsApp client errors
4. Try refreshing the page and starting a new session

### Messages Not Sending

1. **Check WhatsApp Connection**: Ensure QR code is scanned and status shows "Connected"
2. **Check Rate Limits**: Verify you haven't exceeded hourly/daily limits
3. **Check Logs**: Review error logs in the UI or log files
4. **Verify Numbers**: Ensure phone numbers are in international format (with country code)
5. **Check Session**: If session expired, scan QR code again

### Redis Connection Errors

1. Verify Redis is running: `docker ps` or `redis-cli ping`
2. Check Redis host/port in `.env`
3. For Docker setup, ensure Redis service is up: `docker-compose ps`

### Database Errors

1. Ensure `data/` directory exists and is writable
2. Check database path in `.env`
3. For Docker, check volume mounts in `docker-compose.yml`

### Port Already in Use

1. Change ports in `.env` and `docker-compose.yml`
2. Kill process using the port:
   ```bash
   # Windows
   netstat -ano | findstr :3001
   taskkill /PID <PID> /F
   
   # Linux/Mac
   lsof -ti:3001 | xargs kill
   ```

## 🔒 Security Considerations

1. **Local Only**: This application is designed to run locally. Do not expose to public internet.
2. **Session Data**: WhatsApp session data is stored locally. Keep it secure.
3. **Rate Limiting**: Always use conservative rate limits to avoid account bans.
4. **No Spam**: Only send messages to users who have consented to receive them.
5. **Data Privacy**: Phone numbers and messages are stored locally. Ensure proper data protection.

## 📝 License

This project is for educational and legitimate business use only. Users are responsible for complying with WhatsApp's Terms of Service and applicable laws.

## 🤝 Contributing

This is a private project. For issues or improvements, please contact the maintainer.

## 📞 Support

For issues or questions:
1. Check the Troubleshooting section
2. Review logs in `logs/wa_sender_log.jsonl`
3. Check browser console and server logs

---

**Remember**: Use responsibly. Do not send unsolicited messages.

