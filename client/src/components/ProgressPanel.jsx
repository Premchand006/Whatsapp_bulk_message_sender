import { useEffect, useRef } from 'react';

function ProgressPanel({ jobStatus, logs, connectionStatus }) {
  const logsEndRef = useRef(null);

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  const progress = jobStatus && jobStatus.total > 0
    ? ((jobStatus.sent + jobStatus.failed) / jobStatus.total) * 100
    : 0;

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-gray-900">Progress & Status</h2>

      {/* Connection Status */}
      <div className="bg-gray-50 p-4 rounded-md">
        <div className="flex items-center">
          <div className={`w-3 h-3 rounded-full mr-2 ${
            connectionStatus.connected ? 'bg-green-500' : 'bg-red-500'
          }`}></div>
          <span className="text-sm font-medium text-gray-700">
            {connectionStatus.connected ? 'Connected' : 'Not Connected'}
          </span>
        </div>
        <p className="text-xs text-gray-500 mt-1 ml-5">
          {connectionStatus.message}
        </p>
      </div>

      {/* Progress Bar */}
      {jobStatus && (
        <div>
          <div className="flex justify-between text-sm text-gray-700 mb-2">
            <span>Progress</span>
            <span>{Math.round(progress)}%</span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-4">
            <div
              className="bg-blue-600 h-4 rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            ></div>
          </div>
        </div>
      )}

      {/* Counters */}
      {jobStatus && (
        <div className="grid grid-cols-3 gap-4">
          <div className="bg-blue-50 p-4 rounded-md text-center">
            <div className="text-2xl font-bold text-blue-600">{jobStatus.sent || 0}</div>
            <div className="text-xs text-gray-600 mt-1">Sent</div>
          </div>
          <div className="bg-red-50 p-4 rounded-md text-center">
            <div className="text-2xl font-bold text-red-600">{jobStatus.failed || 0}</div>
            <div className="text-xs text-gray-600 mt-1">Failed</div>
          </div>
          <div className="bg-gray-50 p-4 rounded-md text-center">
            <div className="text-2xl font-bold text-gray-600">{jobStatus.total || 0}</div>
            <div className="text-xs text-gray-600 mt-1">Total</div>
          </div>
        </div>
      )}

      {/* Current Number */}
      {jobStatus && jobStatus.currentNumber && (
        <div className="bg-gray-50 p-4 rounded-md">
          <p className="text-sm text-gray-700">
            <span className="font-medium">Current:</span> {jobStatus.currentNumber}
          </p>
        </div>
      )}

      {/* Logs */}
      <div>
        <h3 className="text-lg font-medium text-gray-900 mb-2">Live Logs</h3>
        <div className="bg-gray-900 text-gray-100 p-4 rounded-md font-mono text-xs h-64 overflow-y-auto">
          {logs.length === 0 ? (
            <div className="text-gray-500">No logs yet...</div>
          ) : (
            logs.map((log, idx) => (
              <div
                key={idx}
                className={`mb-1 ${
                  log.level === 'error' ? 'text-red-400' :
                  log.level === 'warn' ? 'text-yellow-400' :
                  'text-green-400'
                }`}
              >
                <span className="text-gray-500">[{log.ts}]</span>{' '}
                <span className="uppercase text-gray-400">[{log.level}]</span>{' '}
                {log.text}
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

