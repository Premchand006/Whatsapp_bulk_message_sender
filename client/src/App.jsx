import { useState, useEffect, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import InputPanel from './components/InputPanel';
import ProgressPanel from './components/ProgressPanel';
import JobHistory from './components/JobHistory';
import QRModal from './components/QRModal';
import WarningBanner from './components/WarningBanner';
import { api, API_URL, errorMessage } from './api';

const WS_URL = import.meta.env.VITE_WS_URL || API_URL || undefined;
const SELECTED_JOB_KEY = 'wa-bulk:selectedJobId';
const MAX_LOGS = 300;

function App() {
  const [serverOnline, setServerOnline] = useState(false);
  const [waStatus, setWaStatus] = useState({ connected: false, state: 'initializing', message: 'Connecting to server...' });
  const [qrCode, setQrCode] = useState(null);
  const [showQR, setShowQR] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [selectedJobId, setSelectedJobId] = useState(() => localStorage.getItem(SELECTED_JOB_KEY));
  const [logs, setLogs] = useState([]);
  const [notice, setNotice] = useState('');
  const qrDismissed = useRef(false);

  const upsertJob = useCallback((summary) => {
    setJobs((prev) => {
      const idx = prev.findIndex((j) => j.jobId === summary.jobId);
      if (idx === -1) return [summary, ...prev];
      const next = prev.slice();
      next[idx] = { ...prev[idx], ...summary };
      return next;
    });
  }, []);

  const loadJobs = useCallback(async () => {
    try {
      const { data } = await api.get('/api/jobs', { params: { limit: 30 } });
      setJobs(data.jobs || []);
    } catch (err) {
      console.error('Failed to load jobs', err);
    }
  }, []);

  useEffect(() => {
    const socket = io(WS_URL, { transports: ['websocket', 'polling'] });

    socket.on('connect', () => {
      setServerOnline(true);
      loadJobs();
    });
    socket.on('disconnect', () => {
      setServerOnline(false);
      setWaStatus((s) => ({ ...s, connected: false, message: 'Lost connection to server' }));
    });

    socket.on('qr', (data) => {
      setQrCode(data.qrBase64);
      if (!qrDismissed.current) setShowQR(true);
    });

    socket.on('status', (status) => {
      setWaStatus(status);
      if (status.state !== 'qr') {
        setQrCode(null);
        setShowQR(false);
      }
      if (status.connected) qrDismissed.current = false;
    });

    socket.on('progress', upsertJob);

    socket.on('log', (entry) => {
      setLogs((prev) => [...prev, entry].slice(-MAX_LOGS));
    });

    return () => socket.close();
  }, [loadJobs, upsertJob]);

  useEffect(() => {
    if (selectedJobId) localStorage.setItem(SELECTED_JOB_KEY, selectedJobId);
    else localStorage.removeItem(SELECTED_JOB_KEY);
  }, [selectedJobId]);

  // Drop a remembered job that no longer exists (e.g. database was reset)
  useEffect(() => {
    if (selectedJobId && jobs.length > 0 && !jobs.some((j) => j.jobId === selectedJobId)) {
      api.get(`/api/status/${selectedJobId}`)
        .then(({ data }) => upsertJob(data))
        .catch(() => setSelectedJobId(null));
    }
  }, [jobs, selectedJobId, upsertJob]);

  const handleJobStart = (jobId, summary) => {
    if (summary) upsertJob(summary);
    setSelectedJobId(jobId);
    api.get(`/api/status/${jobId}`).then(({ data }) => upsertJob(data)).catch(() => {});
  };

  const handleControl = async (action) => {
    if (!selectedJobId) return;
    setNotice('');
    try {
      const { data } = await api.post('/api/control', { jobId: selectedJobId, action });
      if (data.job) upsertJob(data.job);
    } catch (err) {
      setNotice(errorMessage(err));
    }
  };

  const handleLogout = async () => {
    if (!window.confirm('Unlink this WhatsApp account? You will need to scan a new QR code.')) return;
    try {
      qrDismissed.current = false;
      await api.post('/api/whatsapp/logout');
    } catch (err) {
      setNotice(errorMessage(err));
    }
  };

  const handleShowQR = async () => {
    qrDismissed.current = false;
    if (qrCode) {
      setShowQR(true);
      return;
    }
    try {
      const { data } = await api.get('/api/qr');
      setQrCode(data.qrBase64);
      setShowQR(true);
    } catch {
      setNotice('No QR code available yet - WhatsApp is still starting. It will appear automatically.');
    }
  };

  const handleCloseQR = () => {
    qrDismissed.current = true;
    setShowQR(false);
  };

  const selectedJob = jobs.find((j) => j.jobId === selectedJobId) || null;
  const jobLogs = logs.filter((l) => !selectedJobId || l.jobId === selectedJobId);

  return (
    <div className="min-h-screen bg-gray-50">
      <WarningBanner />

      {waStatus.simulated && (
        <div data-testid="simulation-banner" className="bg-purple-700 text-white text-sm text-center py-2 font-semibold">
          SIMULATION MODE - nothing is sent to WhatsApp. Numbers ending in 0000 fail, 1111 fail once then succeed.
        </div>
      )}

      {!serverOnline && (
        <div className="bg-red-600 text-white text-sm text-center py-2">
          Cannot reach the backend server. Make sure it is running (npm run dev) - reconnecting...
        </div>
      )}

      <div className="container mx-auto px-4 py-8">
        <header className="mb-8">
          <h1 className="text-3xl md:text-4xl font-bold text-gray-900 mb-2">
            WhatsApp Bulk Messaging Platform
          </h1>
          <p className="text-gray-600">
            Send personalized messages to contacts who have opted in, using WhatsApp Web
          </p>
        </header>

        {notice && (
          <div className="mb-6 flex items-start justify-between bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded-md px-4 py-3">
            <span>{notice}</span>
            <button onClick={() => setNotice('')} className="ml-4 font-semibold">Dismiss</button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="bg-white rounded-lg shadow-md p-6">
            <InputPanel onJobStart={handleJobStart} isConnected={waStatus.connected} />
          </div>

          <div className="space-y-8">
            <div className="bg-white rounded-lg shadow-md p-6">
              <ProgressPanel
                waStatus={waStatus}
                job={selectedJob}
                logs={jobLogs}
                onControl={handleControl}
                onShowQR={handleShowQR}
                onLogout={handleLogout}
              />
            </div>

            <div className="bg-white rounded-lg shadow-md p-6">
              <JobHistory jobs={jobs} selectedJobId={selectedJobId} onSelect={setSelectedJobId} onRefresh={loadJobs} />
            </div>
          </div>
        </div>
      </div>

      {showQR && qrCode && !waStatus.connected && (
        <QRModal qrCode={qrCode} onClose={handleCloseQR} />
      )}
    </div>
  );
}

export default App;
