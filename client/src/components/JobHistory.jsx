import StatusBadge from './StatusBadge';

function formatDate(value) {
  if (!value) return '';
  // SQLite CURRENT_TIMESTAMP is UTC without a timezone marker
  const d = new Date(String(value).includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

function JobHistory({ jobs, selectedJobId, onSelect, onRefresh }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xl font-bold text-gray-900">Job history</h2>
        <button onClick={onRefresh} className="text-sm text-blue-600 hover:underline">Refresh</button>
      </div>

      {jobs.length === 0 ? (
        <p className="text-sm text-gray-500">No jobs yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100 max-h-72 overflow-y-auto">
          {jobs.map((job) => (
            <li key={job.jobId}>
              <button
                onClick={() => onSelect(job.jobId)}
                className={`w-full text-left px-3 py-2 rounded-md hover:bg-gray-50 ${
                  job.jobId === selectedJobId ? 'bg-blue-50 ring-1 ring-blue-200' : ''
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-800">{formatDate(job.createdAt)}</span>
                  <StatusBadge status={job.status} />
                </div>
                <div className="text-xs text-gray-500 mt-1 truncate">
                  {job.sent}/{job.total} sent
                  {job.failed > 0 && ` · ${job.failed} failed`}
                  {job.skipped > 0 && ` · ${job.skipped} skipped`}
                  {job.template && ` · "${job.template.slice(0, 50)}${job.template.length > 50 ? '...' : ''}"`}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default JobHistory;
