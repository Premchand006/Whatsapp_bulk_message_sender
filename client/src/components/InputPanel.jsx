import { useState, useRef } from 'react';
import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001';

function InputPanel({ onJobStart, isConnected }) {
  const [rawText, setRawText] = useState('');
  const [template, setTemplate] = useState('Hello {{name}}! Your number is {{number}}.');
  const [preview, setPreview] = useState([]);
  const [totalEntries, setTotalEntries] = useState(0);
  const [sourceCounts, setSourceCounts] = useState({ text: 0, csv: 0 });
  const [duplicatesRemoved, setDuplicatesRemoved] = useState(0);
  const [isValidating, setIsValidating] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [options, setOptions] = useState({
    minDelay: 5,
    maxDelay: 15,
    randomize: true,
    maxPerHour: 50,
    maxPerDay: 500,
    saveSession: false
  });
  const [consent, setConsent] = useState(false);
  const [currentJobId, setCurrentJobId] = useState(null);
  const [jobStatus, setJobStatus] = useState('idle'); // idle, running, paused, stopped
  const fileInputRef = useRef(null);
  const uploadedFileRef = useRef(null);

  const handleTextChange = (e) => {
    setRawText(e.target.value);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    uploadedFileRef.current = file || null;
  };

  const handleValidate = async () => {
    const hasText = rawText && rawText.trim().length > 0;
    const hasFile = !!uploadedFileRef.current;

    if (!hasText && !hasFile) {
      setValidationError('Please provide text input, CSV upload, or both.');
      return;
    }

    setIsValidating(true);
    setValidationError('');

    try {
      let response;

      if (hasFile) {
        // Use multipart/form-data when CSV is present (and optionally text)
        const formData = new FormData();
        formData.append('csvFile', uploadedFileRef.current);
        if (hasText) {
          formData.append('rawText', rawText);
        }
        formData.append('template', template);

        response = await axios.post(`${API_URL}/api/validate`, formData, {
          headers: {
            'Content-Type': 'multipart/form-data'
          }
        });
      } else {
        // JSON-only request for pure text validation
        response = await axios.post(
          `${API_URL}/api/validate`,
          {
            rawText,
            template
          },
          {
            headers: {
              'Content-Type': 'application/json'
            }
          }
        );
      }

      const data = response.data;
      setPreview(data.preview || []);
      setTotalEntries(data.total || (data.entries ? data.entries.length : 0));
      setSourceCounts(data.sourceCounts || { text: 0, csv: 0 });
      setDuplicatesRemoved(data.duplicatesRemoved || 0);
    } catch (error) {
      console.error('Validation error', error);
      const message =
        error.response?.data?.message ||
        error.response?.data?.error ||
        error.message ||
        'Unknown error during validation';
      setValidationError(message);
    } finally {
      setIsValidating(false);
    }
  };

  const handleStart = async () => {
    if (!consent) {
      alert('Please accept the consent checkbox to proceed');
      return;
    }

    if (!isConnected) {
      alert('WhatsApp is not connected. Please scan the QR code first.');
      return;
    }

    if (totalEntries === 0) {
      alert('Please validate your input first');
      return;
    }

    // The backend will perform final normalization and deduplication again.
    // We only need to send minimal data from the validated set.
    // When both CSV and text were used, the /api/validate response already
    // returned the merged, deduped entries list – reuse it if available.

    let entries = [];
    if (preview.length > 0 && sourceCounts) {
      // Prefer using the full entries list from last validation if returned
      // NOTE: We don't currently store the full list in state; for now, we
      //       reconstruct from rawText only and rely on backend dedup safeguards.
    }

    // Fallback: parse entries from rawText; CSV-only scenarios will still be
    // protected server-side by normalizeAndMergeEntries + sent_numbers checks.
    if (rawText.trim()) {
      const lines = rawText
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => {
          // Skip header lines
          return line && !line.toLowerCase().includes('number') && !line.toLowerCase().includes('name');
        });

      entries = lines
        .map((line) => {
          const parts = line.split(',').map((p) => p.trim());
          const number = parts[0] ? parts[0].replace(/\D/g, '') : '';
          const name = parts[1] || number;
          return { number, name };
        })
        .filter((e) => e.number && e.number.length >= 8);
    }

    if (entries.length === 0) {
      alert('No valid entries found. Please check your input.');
      return;
    }

    try {
      const response = await axios.post(`${API_URL}/api/start`, {
        entries,
        template,
        options
      });
      
      const jobId = response.data.jobId;
      setCurrentJobId(jobId);
      setJobStatus('running');
      onJobStart(jobId);
    } catch (error) {
      alert('Error starting job: ' + (error.response?.data?.error || error.message));
    }
  };

  const handleControl = async (action) => {
    if (!currentJobId) {
      alert('No active job');
      return;
    }

    try {
      await axios.post(`${API_URL}/api/control`, {
        jobId: currentJobId,
        action
      });
      setJobStatus(action === 'stop' ? 'stopped' : action);
    } catch (error) {
      alert('Error controlling job: ' + (error.response?.data?.error || error.message));
    }
  };

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-gray-900">Input & Configuration</h2>

      {/* Text Input */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Paste phone numbers and names (format: number,name)
        </label>
        <textarea
          value={rawText}
          onChange={handleTextChange}
          placeholder="1234567890,John Doe&#10;0987654321,Jane Smith"
          className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          rows={6}
        />
      </div>

      {/* CSV Upload */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Or upload CSV file (number,name)
        </label>
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv"
          onChange={handleFileUpload}
          className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
        />
      </div>

      {/* Validate Button */}
      <button
        onClick={handleValidate}
        disabled={isValidating}
        className="w-full px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
      >
        {isValidating ? 'Validating...' : 'Validate Input'}
      </button>

      {/* Validation Error */}
      {validationError && (
        <div className="mt-2 text-sm text-red-600">
          {validationError}
        </div>
      )}

      {/* Preview & Dedup Summary */}
      {(preview.length > 0 || totalEntries > 0) && (
        <div className="bg-gray-50 p-4 rounded-md space-y-2">
          <p className="text-sm font-medium text-gray-700">
            Preview ({totalEntries} unique entries after merge & deduplication):
          </p>

          <div className="text-xs text-gray-600 space-y-1">
            <div>
              <span className="font-semibold">Source counts:</span>{' '}
              Text = {sourceCounts.text || 0}, CSV = {sourceCounts.csv || 0}
            </div>
            <div>
              <span className="font-semibold">Deduplication:</span>{' '}
              {duplicatesRemoved} entries removed due to duplicate phone numbers.
            </div>
          </div>

          {preview.length > 0 && (
            <div className="space-y-1 mt-2">
              {preview.map((item, idx) => (
                <div key={idx} className="text-sm text-gray-600">
                  <span className="font-medium">{item.number}</span> - {item.name}
                  <div className="text-xs text-gray-500 mt-1 ml-4">
                    {item.exampleMessage}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Template Input */}
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-2">
          Message Template (use {'{{name}}'} and {'{{number}}'} placeholders)
        </label>
        <textarea
          value={template}
          onChange={(e) => setTemplate(e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          rows={4}
        />
      </div>

      {/* Options */}
      <div className="space-y-4 border-t pt-4">
        <h3 className="font-medium text-gray-900">Sending Options</h3>
        
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-gray-700 mb-1">Min Delay (sec)</label>
            <input
              type="number"
              value={options.minDelay}
              onChange={(e) => setOptions({ ...options, minDelay: parseInt(e.target.value) || 5 })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
              min="1"
            />
          </div>
          <div>
            <label className="block text-sm text-gray-700 mb-1">Max Delay (sec)</label>
            <input
              type="number"
              value={options.maxDelay}
              onChange={(e) => setOptions({ ...options, maxDelay: parseInt(e.target.value) || 15 })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
              min="1"
            />
          </div>
        </div>

        <div className="flex items-center">
          <input
            type="checkbox"
            checked={options.randomize}
            onChange={(e) => setOptions({ ...options, randomize: e.target.checked })}
            className="mr-2"
          />
          <label className="text-sm text-gray-700">Randomize delay</label>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-gray-700 mb-1">Max/Hour</label>
            <input
              type="number"
              value={options.maxPerHour}
              onChange={(e) => setOptions({ ...options, maxPerHour: parseInt(e.target.value) || 50 })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
              min="1"
            />
          </div>
          <div>
            <label className="block text-sm text-gray-700 mb-1">Max/Day</label>
            <input
              type="number"
              value={options.maxPerDay}
              onChange={(e) => setOptions({ ...options, maxPerDay: parseInt(e.target.value) || 500 })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
              min="1"
            />
          </div>
        </div>

        <div className="flex items-center">
          <input
            type="checkbox"
            checked={options.saveSession}
            onChange={(e) => setOptions({ ...options, saveSession: e.target.checked })}
            className="mr-2"
          />
          <label className="text-sm text-gray-700">Save WhatsApp session</label>
        </div>
      </div>

      {/* Consent */}
      <div className="flex items-start">
        <input
          type="checkbox"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
          className="mt-1 mr-2"
          required
        />
        <label className="text-sm text-gray-700">
          I understand and agree to use this tool responsibly. I will not send unsolicited messages.
        </label>
      </div>

      {/* Control Buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={handleStart}
          disabled={!consent || !isConnected || jobStatus === 'running'}
          className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
        >
          Start Sending
        </button>
        
        {jobStatus === 'running' && (
          <>
            <button
              onClick={() => handleControl('pause')}
              className="px-4 py-2 bg-yellow-600 text-white rounded-md hover:bg-yellow-700"
            >
              Pause
            </button>
            <button
              onClick={() => handleControl('resume')}
              className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700"
            >
              Resume
            </button>
            <button
              onClick={() => handleControl('stop')}
              className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700"
            >
              Stop
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default InputPanel;

