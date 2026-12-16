const request = require('supertest');
const db = require('../../database/db');
const { JobRunner } = require('../../services/jobRunner');
const { createApp } = require('../../app');
const { normalizeOptions } = require('..');

const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };

function setup({ ready = true } = {}) {
  db.init(':memory:');
  const whatsapp = {
    ready,
    sent: [],
    isReady() { return this.ready; },
    async sendMessage(number, text) { this.sent.push({ number, text }); return { messageId: 'x' }; },
    getQR: () => null,
    getStatus() { return { connected: this.ready, state: this.ready ? 'ready' : 'qr', message: '' }; },
    logout: jest.fn(async () => {})
  };
  const runner = new JobRunner({ db, whatsapp, logger: silentLogger, delayScaleMs: 1, connectionPollMs: 5 });
  const app = createApp({ db, runner, whatsapp, logger: silentLogger, clientDist: '/nonexistent' });
  return { app, runner, whatsapp };
}

afterEach(() => db.close());

describe('POST /api/validate', () => {
  test('merges text and CSV, prefers CSV names and reports duplicates/invalid', async () => {
    const { app } = setup();
    const res = await request(app)
      .post('/api/validate')
      .field('rawText', '919876543210,Text Name\n123\n919876543211')
      .field('template', 'Hello {{name}}')
      .attach('csvFile', Buffer.from('﻿Phone,Name\n+91 98765 43210,Csv Name\n919876543212,Bob'), 'list.csv');

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.duplicatesRemoved).toBe(1);
    expect(res.body.invalidRemoved).toBe(1);
    expect(res.body.sourceCounts).toEqual({ text: 3, csv: 2 });
    expect(res.body.entries.find((e) => e.number === '919876543210').name).toBe('Csv Name');
    expect(res.body.preview[0].exampleMessage).toBe('Hello Csv Name');
  });

  test('accepts JSON text-only input', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/validate').send({ rawText: '919876543210,Ann' });
    expect(res.status).toBe(200);
    expect(res.body.entries).toEqual([{ number: '919876543210', name: 'Ann' }]);
  });

  test('applies DEFAULT_COUNTRY_CODE to national numbers', async () => {
    process.env.DEFAULT_COUNTRY_CODE = '91';
    try {
      const { app } = setup();
      const res = await request(app).post('/api/validate').send({ rawText: '09876543210,Ann\n9876543211,Ben\n+447700900123,Cat' });
      expect(res.body.entries.map((e) => e.number)).toEqual(['919876543210', '919876543211', '447700900123']);
    } finally {
      delete process.env.DEFAULT_COUNTRY_CODE;
    }
  });

  test('rejects empty input and non-CSV uploads', async () => {
    const { app } = setup();
    expect((await request(app).post('/api/validate').send({})).status).toBe(400);
    const res = await request(app).post('/api/validate').attach('csvFile', Buffer.from('x'), 'evil.exe');
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/csv/i);
  });
});

describe('POST /api/start and job lifecycle', () => {
  const body = {
    entries: [{ number: '919876543210', name: 'Ann' }, { number: '919876543211', name: 'Ben' }],
    template: 'Hi {{name}}',
    options: { minDelay: 2, maxDelay: 2 },
    consent: true
  };

  test('requires consent, a valid template and a WhatsApp connection', async () => {
    const { app, whatsapp } = setup();
    expect((await request(app).post('/api/start').send({ ...body, consent: false })).body.error).toBe('consent_required');
    expect((await request(app).post('/api/start').send({ ...body, template: 'Hi {{foo}}' })).status).toBe(400);
    whatsapp.ready = false;
    expect((await request(app).post('/api/start').send(body)).body.error).toBe('whatsapp_not_connected');
  });

  test('starts a job, sends messages and exposes status, jobs list and CSV export', async () => {
    const { app, runner, whatsapp } = setup();
    const start = await request(app).post('/api/start').send(body);
    expect(start.status).toBe(200);
    expect(start.body.options).toMatchObject({ minDelay: 2, maxDelay: 2, maxPerHour: 50, skipPreviouslySent: true });

    await runner.idle();
    expect(whatsapp.sent.map((s) => s.text)).toEqual(['Hi Ann', 'Hi Ben']);

    const status = await request(app).get(`/api/status/${start.body.jobId}`);
    expect(status.body).toMatchObject({ status: 'completed', sent: 2, failed: 0, total: 2 });

    const jobs = await request(app).get('/api/jobs');
    expect(jobs.body.jobs[0].jobId).toBe(start.body.jobId);

    const csv = await request(app).get(`/api/jobs/${start.body.jobId}/export`);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('919876543210,Ann,sent,1');

    const logs = await request(app).get(`/api/logs?jobId=${start.body.jobId}`);
    expect(logs.body.messages).toHaveLength(2);
  });

  test('control endpoint validates actions and job state', async () => {
    const { app } = setup();
    expect((await request(app).post('/api/control').send({ jobId: 'nope', action: 'pause' })).status).toBe(404);
    expect((await request(app).post('/api/control').send({ jobId: 'nope', action: 'explode' })).status).toBe(400);
    expect((await request(app).post('/api/retry').send({ jobId: 'nope' })).status).toBe(404);
    expect((await request(app).get('/api/status/nope')).status).toBe(404);
  });

  test('pause and resume through the API', async () => {
    const { app, runner, whatsapp } = setup();
    // A long delay plus a disconnected WhatsApp keep the job waiting so we can pause it deterministically
    const start = await request(app).post('/api/start').send({ ...body, options: { minDelay: 200, maxDelay: 200 } });
    whatsapp.ready = false;
    const paused = await request(app).post('/api/control').send({ jobId: start.body.jobId, action: 'pause' });
    expect(paused.body.job.status).toBe('paused');
    expect((await request(app).post('/api/control').send({ jobId: start.body.jobId, action: 'pause' })).status).toBe(409);

    whatsapp.ready = true;
    const resumed = await request(app).post('/api/control').send({ jobId: start.body.jobId, action: 'resume' });
    expect(resumed.body.job.status).toBe('active');
    await runner.idle();
    expect(runner.getSummary(start.body.jobId)).toMatchObject({ status: 'completed', sent: 2 });
  });

  test('whatsapp status and logout endpoints', async () => {
    const { app, whatsapp } = setup();
    expect((await request(app).get('/api/whatsapp/status')).body.connected).toBe(true);
    expect((await request(app).get('/api/qr')).status).toBe(404);
    await request(app).post('/api/whatsapp/logout').expect(200);
    expect(whatsapp.logout).toHaveBeenCalled();
  });
});

describe('local-only security', () => {
  test('blocks cross-site browser requests but allows local pages and non-browser clients', async () => {
    const { app } = setup();
    const evil = await request(app).post('/api/whatsapp/logout').set('Origin', 'http://evil.example');
    expect(evil.status).toBe(403);
    expect((await request(app).get('/api/jobs').set('Origin', 'null')).status).toBe(403);

    for (const origin of ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:3001']) {
      expect((await request(app).get('/api/jobs').set('Origin', origin)).status).toBe(200);
    }
    expect((await request(app).get('/api/jobs')).status).toBe(200); // curl-style, no Origin
  });

  test('blocks foreign Host headers (DNS rebinding)', async () => {
    const { app } = setup();
    expect((await request(app).get('/api/qr').set('Host', 'evil.example:3001')).status).toBe(403);
    expect((await request(app).get('/health').set('Host', 'localhost:3001')).status).toBe(200);
  });

  test('rejects form-encoded bodies and sets anti-framing headers', async () => {
    const { app } = setup();
    const res = await request(app).post('/api/start').type('form').send('consent=true&template=hi');
    expect(res.status).toBe(400);
    expect(res.headers['x-frame-options']).toBe('DENY');
  });
});

describe('normalizeOptions', () => {
  test('clamps unsafe values to safety floors', () => {
    expect(normalizeOptions({ minDelay: 0, maxDelay: 1, maxPerHour: 100000, maxPerDay: -5 })).toEqual({
      minDelay: 2,
      maxDelay: 2,
      randomize: true,
      maxPerHour: 200,
      maxPerDay: 1,
      skipPreviouslySent: true
    });
  });

  test('maxDelay is never below minDelay', () => {
    expect(normalizeOptions({ minDelay: 20, maxDelay: 5 })).toMatchObject({ minDelay: 20, maxDelay: 20 });
  });
});
