import { useEffect, useRef, useState } from 'react';
import { api, API_URL } from '../api';
import StatusBadge from './StatusBadge';

const STATE_COLORS = {
  ready: 'bg-green-500',
  authenticated: 'bg-yellow-400',
  qr: 'bg-yellow-400',
  initializing: 'bg-gray-400',
  disconnected: 'bg-red-500',
  error: 'bg-red-500'
};

const STATE_LABELS = {
  ready: 'Connected',
  authenticated: 'Connecting...',
  qr: 'Waiting for QR scan',
  initializing: 'Starting...',
  disconnected: 'Disconnected',
  error: 'Error'
};

function Counter({ value, label, color }) {
  return (
    <div className={`p-3 rounded-md text-center ${color}`}>
      <div className="text-2xl font-bold">{value || 0}</div>
      <div className="text-xs text-gray-600 mt-1">{label}</div>
    </div>
  );
}

function FailedList({ job }) {
  const [rows, setRows] = useState([]);

  useEffect(() => {
    let cancelled = false;
    if (!job || job.failed === 0) {
      setRows([]);
      return undefined;
    }
    api.get(`/api/jobs/${job.jobId}/recipients`, { params: { status: 'failed', limit: 100 } })
      .then(({ data }) => { if (!cancelled) setRows(data.recipients || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [job?.jobId, job?.failed]);

  if (rows.length === 0) return null;
  return (
    <div>
      <h3 className="text-sm font-medium text-gray-900 mb-2">Failed messages</h3>
      <div className="max-h-40 overflow-y-auto border border-red-100 rounded-md divide-y divide-red-50">
        {rows.map((r) => (
          <div key={r.id} className="px-3 py-2 text-xs">
            <span className="font-mono text-gray-800">{r.number}</span>
            <span className="text-gray-500"> ({r.name})</span>
            <div className="text-red-600">{r.error}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ProgressPanel({ waStatus, job, logs, onControl, onShowQR, onLogout }) {
  const logsEndRef = useRef(null);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [logs.length]);

  const processed = job ? job.sent + job.failed + job.skipped + (job.cancelled || 0) : 0;
  const progress = job && job.total > 0 ? (processed / job.total) * 100 : 0;
  const state = waStatus.state || (waStatus.connected ? 'ready' : 'initializing');

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-gray-900">Status & Progress</h2>

      {/* WhatsApp connection */}
      <div className="bg-gray-50 p-4 rounded-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center">
            <div className={`w-3 h-3 rounded-full mr-2 ${STATE_COLORS[state] || 'bg-gray-400'}`} />
            <span className="text-sm font-medium text-gray-800">WhatsApp: {STATE_LABELS[state] || state}</span>
          </div>
          <div className="flex gap-2">
            {state === 'qr' && (
              <button onClick={onShowQR} className="text-sm px-3 py-1 bg-green-600 text-white rounded hover:bg-green-700">
                Show QR code
              </button>
            )}
            {waStatus.connected && (
              <button onClick={onLogout} className="text-sm px-3 py-1 bg-gray-200 text-gray-800 rounded hover:bg-gray-300">
                Log out
              </button>
            )}
          </div>
        </div>
        <p className="text-xs text-gray-500 mt-1 ml-5">
          {waStatus.account?.number
            ? `Linked as ${waStatus.account.name || ''} (+${waStatus.account.number})`
            : waStatus.message}
        </p>
      </div>

      {!job ? (
        <p className="text-sm text-gray-500">No job selected. Start sending or pick a job from the history below.</p>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <div className="text-sm text-gray-600">
              Job <span className="font-mono">{job.jobId.slice(4, 12)}</span>
            </div>
            <StatusBadge status={job.status} />
          </div>

          {/* Progress bar */}
          <div>
            <div className="flex justify-between text-sm text-gray-700 mb-2">
              <span>{processed} of {job.total} processed</span>
              <span>{Math.round(progress)}%</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-4 overflow-hidden">
              <div className="bg-green-600 h-4 transition-all duration-300" style={{ width: `${progress}%` }} />
            </div>
          </div>

          {/* Counters */}
          <div className="grid grid-cols-4 gap-3">
            <Counter value={job.sent} label="Sent" color="bg-green-50 text-green-700" />
            <Counter value={job.failed} label="Failed" color="bg-red-50 text-red-700" />
            <Counter value={job.skipped} label="Skipped" color="bg-amber-50 text-amber-700" />
            <Counter value={job.pending} label="Pending" color="bg-gray-100 text-gray-700" />
          </div>

          {job.currentNumber && job.status === 'active' && (
            <p className="text-sm text-gray-700">
              <span className="font-medium">Last processed:</span> <span className="font-mono">{job.currentNumber}</span>
            </p>
          )}

          {/* Controls */}
          <div className="flex flex-wrap gap-2">
            {job.status === 'active' && (
              <button onClick={() => onControl('pause')} className="px-4 py-2 bg-yellow-500 text-white rounded-md hover:bg-yellow-600">
                Pause
              </button>
            )}
            {job.status === 'paused' && (
              <button onClick={() => onControl('resume')} className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700">
                Resume
              </button>
            )}
            {(job.status === 'active' || job.status === 'paused') && (
              <button
                onClick={() => window.confirm('Stop this job? Remaining messages will be cancelled.') && onControl('stop')}
                className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700"
              >
                Stop
              </button>
            )}
            {job.failed > 0 && job.status !== 'active' && (
              <button onClick={() => onControl('retry')} className="px-4 py-2 bg-indigo-600 text-white rounded-md hover:bg-indigo-700">
                Retry {job.failed} failed
              </button>
            )}
            <a
              href={`${API_URL}/api/jobs/${job.jobId}/export`}
              className="px-4 py-2 bg-gray-200 text-gray-800 rounded-md hover:bg-gray-300"
            >
              Download report (CSV)
            </a>
          </div>

          <FailedList job={job} />
        </>
      )}

      {/* Logs */}
      <div>
        <h3 className="text-lg font-medium text-gray-900 mb-2">Live log</h3>
        <div className="bg-gray-900 text-gray-100 p-4 rounded-md font-mono text-xs h-56 overflow-y-auto">
          {logs.length === 0 ? (
            <div className="text-gray-500">No activity yet in this session...</div>
          ) : (
            logs.map((log, idx) => (
              <div
                key={idx}
                className={`mb-1 ${
                  log.level === 'error' ? 'text-red-400' : log.level === 'warn' ? 'text-yellow-400' : 'text-green-400'
                }`}
              >
                <span className="text-gray-500">[{new Date(log.ts).toLocaleTimeString()}]</span> {log.text}
              </div>
            ))
          )}
          <div ref={logsEndRef} />
        </div>
      </div>
    </div>
  );
}

export default ProgressPanel;
