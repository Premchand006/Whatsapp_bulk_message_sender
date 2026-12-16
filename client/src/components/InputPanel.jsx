import { useState, useRef, useMemo } from 'react';
import { api, errorMessage, renderTemplate, templateErrors } from '../api';

const DEFAULT_TEMPLATE = 'Hello {{name}}! Your number is {{number}}.';

const DEFAULT_OPTIONS = {
  minDelay: 5,
  maxDelay: 15,
  randomize: true,
  maxPerHour: 50,
  maxPerDay: 500,
  skipPreviouslySent: true
};

function NumberField({ label, value, onChange, min = 1, max, hint }) {
  return (
    <div>
      <label className="block text-sm text-gray-700 mb-1">{label}</label>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
        className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      {hint && <p className="text-xs text-gray-500 mt-1">{hint}</p>}
    </div>
  );
}

function InputPanel({ onJobStart, isConnected }) {
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [validation, setValidation] = useState(null);
  const [isStale, setIsStale] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState('');
  const [options, setOptions] = useState(DEFAULT_OPTIONS);
  const [consent, setConsent] = useState(false);
  const fileInputRef = useRef(null);
  const uploadedFileRef = useRef(null);

  const tplErrors = useMemo(() => templateErrors(template), [template]);
  const sample = validation?.entries?.[0] || { name: 'John Doe', number: '919876543210' };
  const livePreview = renderTemplate(template, sample);

  const optionErrors = [];
  if (!(options.minDelay >= 2)) optionErrors.push('Min delay must be at least 2 seconds');
  if (!(options.maxDelay >= options.minDelay)) optionErrors.push('Max delay must be greater than or equal to min delay');
  if (!(options.maxPerHour >= 1)) optionErrors.push('Max/hour must be at least 1');
  if (!(options.maxPerDay >= 1)) optionErrors.push('Max/day must be at least 1');

  const markStale = () => {
    if (validation) setIsStale(true);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0] || null;
    uploadedFileRef.current = file;
    setFileName(file ? file.name : '');
    markStale();
  };

  const clearFile = () => {
    uploadedFileRef.current = null;
    setFileName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    markStale();
  };

  const handleValidate = async () => {
    const hasText = rawText.trim().length > 0;
    const hasFile = !!uploadedFileRef.current;

    if (!hasText && !hasFile) {
      setError('Paste phone numbers, upload a CSV file, or both.');
      return;
    }

    setIsValidating(true);
    setError('');

    try {
      const formData = new FormData();
      if (hasFile) formData.append('csvFile', uploadedFileRef.current);
      if (hasText) formData.append('rawText', rawText);
      formData.append('template', template);

      const { data } = await api.post('/api/validate', formData);
      setValidation(data);
      setIsStale(false);
    } catch (err) {
      setValidation(null);
      setError(errorMessage(err, 'Validation failed'));
    } finally {
      setIsValidating(false);
    }
  };

  const handleStart = async () => {
    setError('');
    if (!validation || isStale) {
      setError('Please validate your recipients first.');
      return;
    }
    const total = validation.total;
    const estimateMin = Math.ceil((total * ((options.minDelay + options.maxDelay) / 2)) / 60);
    if (!window.confirm(
      `Send this message to ${total} recipient(s)?\n\n` +
      `Estimated time: about ${estimateMin} minute(s) (longer if hourly/daily limits are reached).`
    )) {
      return;
    }

    setIsStarting(true);
    try {
      const { data } = await api.post('/api/start', {
        entries: validation.entries,
        template,
        options,
        consent
      });
      onJobStart(data.jobId, null);
    } catch (err) {
      setError(errorMessage(err, 'Failed to start sending'));
    } finally {
      setIsStarting(false);
    }
  };

  const canStart = validation && !isStale && consent && isConnected && tplErrors.length === 0 &&
    optionErrors.length === 0 && !isStarting;

  let startHint = '';
  if (!isConnected) startHint = 'Connect WhatsApp (scan the QR code) to start sending.';
  else if (!validation) startHint = 'Validate your recipients first.';
  else if (isStale) startHint = 'Recipients changed - validate again.';
  else if (!consent) startHint = 'Confirm the consent checkbox.';

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-gray-900">Recipients & Message</h2>

      {/* 1. Recipients */}
      <section className="space-y-4">
        <h3 className="font-semibold text-gray-800">1. Recipients</h3>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Paste phone numbers and names (one per line: <code>number,name</code>)
          </label>
          <textarea
            value={rawText}
            onChange={(e) => { setRawText(e.target.value); markStale(); }}
            placeholder={'919876543210,John Doe\n447700900123,Jane Smith'}
            className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            rows={6}
          />
          <p className="text-xs text-gray-500 mt-1">
            Use international format with country code (e.g. 91 for India, 1 for US). Spaces, dashes and + are ignored.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            And/or upload a CSV file (columns: <code>number,name</code>)
          </label>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              onChange={handleFileUpload}
              className="block w-full text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
            />
            {fileName && (
              <button onClick={clearFile} className="text-sm text-gray-600 hover:text-red-600 whitespace-nowrap">
                Remove
              </button>
            )}
          </div>
        </div>

        <button
          onClick={handleValidate}
          disabled={isValidating}
          className="w-full px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
        >
          {isValidating ? 'Validating...' : 'Validate Recipients'}
        </button>

        {validation && (
          <div className={`p-4 rounded-md space-y-2 border ${isStale ? 'bg-gray-50 border-amber-300' : 'bg-green-50 border-green-200'}`}>
            {isStale && <p className="text-sm text-amber-700 font-medium">Input changed - validate again before sending.</p>}
            <p className="text-sm font-medium text-gray-800">
              {validation.total} unique recipient(s) ready
            </p>
            <ul className="text-xs text-gray-600 space-y-1">
              <li>From text: {validation.sourceCounts?.text || 0} &middot; From CSV: {validation.sourceCounts?.csv || 0}</li>
              <li>Duplicates removed: {validation.duplicatesRemoved || 0}</li>
              {validation.invalidRemoved > 0 && (
                <li className="text-red-600">
                  Invalid numbers ignored: {validation.invalidRemoved}
                  {validation.invalidSamples?.length > 0 && ` (e.g. ${validation.invalidSamples.join(', ')})`}
                </li>
              )}
              {validation.alreadyMessaged > 0 && (
                <li className="text-amber-700">
                  {validation.alreadyMessaged} number(s) were already messaged in an earlier job
                  {options.skipPreviouslySent ? ' and will be skipped.' : '.'}
                </li>
              )}
            </ul>
            <div className="max-h-40 overflow-y-auto text-sm border-t border-gray-200 pt-2">
              {validation.entries.slice(0, 50).map((e) => (
                <div key={e.number} className="flex justify-between text-gray-700">
                  <span className="font-mono">{e.number}</span>
                  <span className="truncate ml-4">{e.name}</span>
                </div>
              ))}
              {validation.entries.length > 50 && (
                <div className="text-xs text-gray-500 mt-1">...and {validation.entries.length - 50} more</div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 2. Message */}
      <section className="space-y-2 border-t pt-4">
        <h3 className="font-semibold text-gray-800">2. Message</h3>
        <label className="block text-sm font-medium text-gray-700">
          Template - use {'{{name}}'} and {'{{number}}'} placeholders
        </label>
        <textarea
          value={template}
          onChange={(e) => setTemplate(e.target.value)}
          className="w-full px-3 py-2 border border-gray-300 rounded-md shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          rows={4}
          maxLength={4000}
        />
        <div className="flex justify-between text-xs text-gray-500">
          <span>
            <button type="button" className="text-blue-600 hover:underline mr-3" onClick={() => setTemplate((t) => t + '{{name}}')}>+ name</button>
            <button type="button" className="text-blue-600 hover:underline" onClick={() => setTemplate((t) => t + '{{number}}')}>+ number</button>
          </span>
          <span>{template.length}/4000</span>
        </div>
        {tplErrors.map((e) => <p key={e} className="text-sm text-red-600">{e}</p>)}
        <div className="bg-[#e7ffdb] border border-green-200 rounded-lg p-3">
          <p className="text-xs text-gray-500 mb-1">Preview for {sample.name}:</p>
          <p className="text-sm text-gray-900 whitespace-pre-wrap break-words">{livePreview}</p>
        </div>
      </section>

      {/* 3. Options */}
      <section className="space-y-4 border-t pt-4">
        <h3 className="font-semibold text-gray-800">3. Sending options</h3>

        <div className="grid grid-cols-2 gap-4">
          <NumberField label="Min delay (sec)" value={options.minDelay} min={2}
            onChange={(v) => setOptions({ ...options, minDelay: v })} />
          <NumberField label="Max delay (sec)" value={options.maxDelay} min={2}
            onChange={(v) => setOptions({ ...options, maxDelay: v })} />
          <NumberField label="Max messages / hour" value={options.maxPerHour} max={200}
            onChange={(v) => setOptions({ ...options, maxPerHour: v })} />
          <NumberField label="Max messages / day" value={options.maxPerDay} max={1000}
            onChange={(v) => setOptions({ ...options, maxPerDay: v })} />
        </div>

        <label className="flex items-center text-sm text-gray-700">
          <input type="checkbox" className="mr-2" checked={options.randomize}
            onChange={(e) => setOptions({ ...options, randomize: e.target.checked })} />
          Randomize delay between min and max (recommended)
        </label>

        <label className="flex items-center text-sm text-gray-700">
          <input type="checkbox" className="mr-2" checked={options.skipPreviouslySent}
            onChange={(e) => setOptions({ ...options, skipPreviouslySent: e.target.checked })} />
          Skip numbers already messaged in earlier jobs
        </label>

        {optionErrors.map((e) => <p key={e} className="text-sm text-red-600">{e}</p>)}
        <p className="text-xs text-gray-500">
          Limits apply across all jobs. Conservative limits reduce the risk of your WhatsApp account being restricted.
        </p>
      </section>

      {/* 4. Consent & start */}
      <section className="space-y-4 border-t pt-4">
        <label className="flex items-start text-sm text-gray-700">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 mr-2" />
          I confirm every recipient has agreed to receive messages from me, and I will not use this tool to send spam or unsolicited messages.
        </label>

        {error && (
          <div className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">{error}</div>
        )}

        <button
          onClick={handleStart}
          disabled={!canStart}
          className="w-full px-4 py-3 bg-green-600 text-white font-semibold rounded-md hover:bg-green-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
        >
          {isStarting ? 'Starting...' : `Start Sending${validation && !isStale ? ` to ${validation.total}` : ''}`}
        </button>
        {startHint && <p className="text-xs text-gray-500 text-center">{startHint}</p>}
      </section>
    </div>
  );
}

export default InputPanel;
