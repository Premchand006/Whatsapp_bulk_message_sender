const STYLES = {
  active: 'bg-green-100 text-green-800',
  paused: 'bg-yellow-100 text-yellow-800',
  stopped: 'bg-red-100 text-red-800',
  completed: 'bg-blue-100 text-blue-800'
};

const LABELS = {
  active: 'Sending',
  paused: 'Paused',
  stopped: 'Stopped',
  completed: 'Completed'
};

function StatusBadge({ status }) {
  return (
    <span className={`text-xs font-semibold px-2 py-1 rounded-full ${STYLES[status] || 'bg-gray-100 text-gray-700'}`}>
      {LABELS[status] || status}
    </span>
  );
}

export default StatusBadge;
