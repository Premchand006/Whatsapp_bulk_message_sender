import { useState, useEffect } from 'react';
import { io } from 'socket.io-client';
import InputPanel from './components/InputPanel';
import ProgressPanel from './components/ProgressPanel';
import QRModal from './components/QRModal';
import WarningBanner from './components/WarningBanner';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';
const WS_URL = import.meta.env.VITE_WS_URL || 'http://localhost:3001';

function App() {
  const [socket, setSocket] = useState(null);
  const [qrCode, setQrCode] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState({ connected: false, message: '' });
  const [currentJobId, setCurrentJobId] = useState(null);
  const [jobStatus, setJobStatus] = useState(null);
  const [logs, setLogs] = useState([]);
  const [showQR, setShowQR] = useState(false);

  useEffect(() => {
    // Initialize Socket.IO connection
    const newSocket = io(WS_URL, {
      transports: ['websocket', 'polling']
    });

    newSocket.on('connect', () => {
      console.log('Connected to server');
      setIsConnected(true);
    });

    newSocket.on('disconnect', () => {
      console.log('Disconnected from server');
      setIsConnected(false);
    });

    newSocket.on('qr', (data) => {
      setQrCode(data.qrBase64);
      setShowQR(true);
    });

    newSocket.on('status', (status) => {
      setConnectionStatus(status);
      if (status.connected) {
        setShowQR(false);
      }
    });

    newSocket.on('progress', (progress) => {
      setJobStatus(progress);
    });

    newSocket.on('log', (logEntry) => {
      setLogs(prev => [...prev, logEntry].slice(-100)); // Keep last 100 logs
    });

    setSocket(newSocket);

    return () => {
      newSocket.close();
    };
  }, []);

  const handleJobStart = (jobId) => {
    setCurrentJobId(jobId);
    setJobStatus({ sent: 0, failed: 0, total: 0 });
    setLogs([]);
    if (socket) {
      socket.emit('subscribeJob', jobId);
    }
    // Fetch initial job status
    fetchJobStatus(jobId);
  };

  const fetchJobStatus = async (jobId) => {
    try {
      const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3001';
      const response = await fetch(`${apiUrl}/api/status/${jobId}`);
      if (response.ok) {
        const status = await response.json();
        setJobStatus(status);
      }
    } catch (error) {
      console.error('Error fetching job status:', error);
    }
  };

  // Poll job status if there's an active job
  useEffect(() => {
    if (!currentJobId) return;

    const interval = setInterval(() => {
      fetchJobStatus(currentJobId);
    }, 2000); // Poll every 2 seconds

    return () => clearInterval(interval);
  }, [currentJobId]);

  const handleCloseQR = () => {
    setShowQR(false);
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <WarningBanner />
      
      <div className="container mx-auto px-4 py-8">
        <header className="mb-8">
          <h1 className="text-4xl font-bold text-gray-900 mb-2">
            WhatsApp Bulk Messaging Platform
          </h1>
          <p className="text-gray-600">
            Send personalized messages in bulk using WhatsApp Web
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Left Panel - Input */}
          <div className="bg-white rounded-lg shadow-md p-6">
            <InputPanel
              onJobStart={handleJobStart}
              isConnected={connectionStatus.connected}
            />
          </div>

          {/* Right Panel - Progress */}
          <div className="bg-white rounded-lg shadow-md p-6">
            <ProgressPanel
              jobStatus={jobStatus}
              logs={logs}
              connectionStatus={connectionStatus}
            />
          </div>
        </div>
      </div>

      {/* QR Modal */}
      {showQR && qrCode && (
        <QRModal qrCode={qrCode} onClose={handleCloseQR} />
      )}
    </div>
  );
}

export default App;

