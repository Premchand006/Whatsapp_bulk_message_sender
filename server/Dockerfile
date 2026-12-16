FROM node:22-bookworm-slim

# Chromium for whatsapp-web.js (puppeteer), plus build tools for better-sqlite3 fallback builds
RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium fonts-liberation ca-certificates python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    NODE_ENV=production

WORKDIR /app

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY src ./src

RUN mkdir -p /app/data /app/logs

EXPOSE 3001

CMD ["node", "src/index.js"]
