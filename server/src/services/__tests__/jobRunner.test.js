const db = require('../../database/db');
const { JobRunner } = require('../jobRunner');

const silentLogger = { info() {}, warn() {}, error() {}, debug() {} };
const FAST = { minDelay: 0, maxDelay: 0, randomize: false, maxPerHour: 0, maxPerDay: 0 };
const TEMPLATE = 'Hi {{name}} ({{number}})';

function entries(n, start = 0) {
  return Array.from({ length: n }, (_, i) => ({ number: `9198765432${String(i + start).padStart(2, '0')}`, name: `User ${i + start}` }));
}

function fakeWhatsApp({ ready = true, sendImpl } = {}) {
  const wa = {
    ready,
    sent: [],
    isReady: () => wa.ready,
    sendMessage: jest.fn(async (number, text) => {
      if (sendImpl) return sendImpl(number, text, wa);
      wa.sent.push({ number, text });
      return { success: true, messageId: `msg-${wa.sent.length}` };
    })
  };
  return wa;
}

function makeRunner(whatsapp, extra = {}) {
  const io = { events: [], emit(event, data) { this.events.push({ event, data }); } };
  const runner = new JobRunner({
    db, whatsapp, io, logger: silentLogger,
    connectionPollMs: 5, delayScaleMs: 1, ...extra
  });
  return { runner, io };
}

const waitFor = async (cond, timeout = 2000) => {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeout) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

beforeEach(() => {
  db.init(':memory:');
});

afterEach(() => {
  db.close();
});

describe('JobRunner', () => {
  test('sends every recipient in order with rendered messages and completes the job', async () => {
    const wa = fakeWhatsApp();
    const { runner, io } = makeRunner(wa);

    runner.startJob('job-1', TEMPLATE, entries(3), FAST);
    await runner.idle();

    expect(wa.sent.map((s) => s.number)).toEqual(entries(3).map((e) => e.number));
    expect(wa.sent[0].text).toBe('Hi User 0 (919876543200)');

    const s = runner.getSummary('job-1');
    expect(s).toMatchObject({ status: 'completed', total: 3, sent: 3, failed: 0, pending: 0 });
    expect(db.hasNumberBeenSent(entries(1)[0].number)).toBe(true);
    expect(io.events.some((e) => e.event === 'progress' && e.data.status === 'completed')).toBe(true);
  });

  test('skips numbers already messaged in an earlier job unless disabled', async () => {
    const wa = fakeWhatsApp();
    const { runner } = makeRunner(wa);

    runner.startJob('job-a', TEMPLATE, entries(2), FAST);
    await runner.idle();
    runner.startJob('job-b', TEMPLATE, entries(3), FAST);
    await runner.idle();

    expect(runner.getSummary('job-b')).toMatchObject({ status: 'completed', sent: 1, skipped: 2 });

    runner.startJob('job-c', TEMPLATE, entries(2), { ...FAST, skipPreviouslySent: false });
    await runner.idle();
    expect(runner.getSummary('job-c')).toMatchObject({ sent: 2, skipped: 0 });
  });

  test('retries transient errors and records a single successful result', async () => {
    let calls = 0;
    const wa = fakeWhatsApp({
      sendImpl: async () => {
        calls++;
        if (calls === 1) throw new Error('Evaluation failed');
        return { messageId: 'ok' };
      }
    });
    const { runner } = makeRunner(wa);

    runner.startJob('job-r', TEMPLATE, entries(1), FAST);
    await runner.idle();

    const [r] = db.getJobRecipients('job-r');
    expect(r).toMatchObject({ status: 'sent', attempts: 2, error: null });
    expect(runner.getSummary('job-r')).toMatchObject({ sent: 1, failed: 0 });
  });

  test('gives up after max attempts and Retry failed resends them', async () => {
    let failing = true;
    const wa = fakeWhatsApp({
      sendImpl: async () => {
        if (failing) throw new Error('boom');
        return { messageId: 'ok' };
      }
    });
    const { runner } = makeRunner(wa);

    runner.startJob('job-f', TEMPLATE, entries(2), FAST);
    await runner.idle();

    expect(wa.sendMessage).toHaveBeenCalledTimes(6); // 2 recipients x 3 attempts
    expect(runner.getSummary('job-f')).toMatchObject({ status: 'completed', sent: 0, failed: 2 });
    expect(db.getJobErrors('job-f')).toHaveLength(6);

    failing = false;
    expect(runner.retryFailed('job-f')).toBe(2);
    await runner.idle();
    expect(runner.getSummary('job-f')).toMatchObject({ status: 'completed', sent: 2, failed: 0 });
  });

  test('permanent errors (number not on WhatsApp) fail immediately without retries', async () => {
    const wa = fakeWhatsApp({
      sendImpl: async () => {
        const err = new Error('This number is not registered on WhatsApp');
        err.permanent = true;
        throw err;
      }
    });
    const { runner } = makeRunner(wa);

    runner.startJob('job-p', TEMPLATE, entries(1), FAST);
    await runner.idle();

    expect(wa.sendMessage).toHaveBeenCalledTimes(1);
    expect(db.getJobRecipients('job-p')[0]).toMatchObject({ status: 'failed', attempts: 1 });
  });

  test('pause halts sending and resume continues with all remaining recipients', async () => {
    const wa = fakeWhatsApp();
    const { runner } = makeRunner(wa);
    const opts = { ...FAST, minDelay: 30, maxDelay: 30 }; // 30ms between messages

    runner.startJob('job-pr', TEMPLATE, entries(5), opts);
    await waitFor(() => wa.sent.length >= 1);
    runner.pause('job-pr');
    await runner.idle();

    const sentAtPause = wa.sent.length;
    expect(sentAtPause).toBeLessThan(5);
    expect(runner.getSummary('job-pr').status).toBe('paused');

    await new Promise((r) => setTimeout(r, 80));
    expect(wa.sent.length).toBe(sentAtPause); // nothing sent while paused

    runner.resume('job-pr');
    await runner.idle();
    expect(wa.sent).toHaveLength(5);
    expect(runner.getSummary('job-pr')).toMatchObject({ status: 'completed', sent: 5 });
  });

  test('stop cancels the remaining recipients', async () => {
    const wa = fakeWhatsApp();
    const { runner } = makeRunner(wa);

    runner.startJob('job-s', TEMPLATE, entries(5), { ...FAST, minDelay: 50, maxDelay: 50 });
    await waitFor(() => wa.sent.length >= 1);
    runner.stop('job-s');
    await runner.idle();

    const s = runner.getSummary('job-s');
    expect(s.status).toBe('stopped');
    expect(s.sent + s.cancelled).toBe(5);
    expect(s.pending).toBe(0);
    expect(() => runner.resume('job-s')).toThrow(/Cannot resume/);
  });

  test('waits for WhatsApp to connect before sending', async () => {
    const wa = fakeWhatsApp({ ready: false });
    const { runner } = makeRunner(wa);

    runner.startJob('job-w', TEMPLATE, entries(2), FAST);
    await new Promise((r) => setTimeout(r, 40));
    expect(wa.sendMessage).not.toHaveBeenCalled();
    expect(runner.getSummary('job-w').status).toBe('active');

    wa.ready = true;
    await runner.idle();
    expect(runner.getSummary('job-w')).toMatchObject({ status: 'completed', sent: 2 });
  });

  test('enforces the hourly limit across jobs instead of failing messages', async () => {
    const wa = fakeWhatsApp();
    const { runner } = makeRunner(wa);

    runner.startJob('job-l', TEMPLATE, entries(3), { ...FAST, maxPerHour: 2 });
    await waitFor(() => wa.sent.length === 2);
    await new Promise((r) => setTimeout(r, 40));

    const s = runner.getSummary('job-l');
    expect(s).toMatchObject({ status: 'active', sent: 2, failed: 0, pending: 1 });
    expect(runner.rateLimitWaitMs({ maxPerHour: 2 })).toBeGreaterThan(59 * 60 * 1000);

    await runner.shutdown();
  });

  test('processes jobs one at a time in creation order', async () => {
    const wa = fakeWhatsApp();
    const { runner } = makeRunner(wa);

    runner.startJob('job-1', TEMPLATE, entries(2, 0), FAST);
    runner.startJob('job-2', TEMPLATE, entries(2, 10), FAST);
    await runner.idle();

    expect(wa.sent.map((s) => s.number)).toEqual([...entries(2, 0), ...entries(2, 10)].map((e) => e.number));
  });

  test('recover() marks interrupted sends as failed and continues active jobs', async () => {
    const wa = fakeWhatsApp({ ready: false });
    const { runner } = makeRunner(wa);
    db.createJob('job-x', TEMPLATE, entries(2), FAST);
    const [first] = db.getJobRecipients('job-x');
    db.updateRecipient(first.id, { status: 'sending', attempts: 1 });

    wa.ready = true;
    runner.recover();
    await runner.idle();

    const rows = db.getJobRecipients('job-x');
    expect(rows[0].status).toBe('failed');
    expect(rows[0].error).toMatch(/Interrupted/);
    expect(rows[1].status).toBe('sent');
    expect(wa.sendMessage).toHaveBeenCalledTimes(1);
  });

  test('nextDelayMs respects min/max and randomize', () => {
    const { runner } = makeRunner(fakeWhatsApp(), { delayScaleMs: 1000, random: () => 0.5 });
    expect(runner.nextDelayMs({ minDelay: 5, maxDelay: 15, randomize: true })).toBe(10000);
    expect(runner.nextDelayMs({ minDelay: 5, maxDelay: 15, randomize: false })).toBe(5000);
    expect(runner.nextDelayMs({ minDelay: 8, maxDelay: 3, randomize: true })).toBe(8000);
  });
});
