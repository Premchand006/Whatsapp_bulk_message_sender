function WarningBanner() {
  return (
    <div className="bg-yellow-50 border-b border-yellow-200 py-3">
      <div className="container mx-auto px-4">
        <div className="flex items-center">
          <svg
            className="w-5 h-5 text-yellow-600 mr-2"
            fill="currentColor"
            viewBox="0 0 20 20"
          >
            <path
              fillRule="evenodd"
              d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
              clipRule="evenodd"
            />
          </svg>
          <p className="text-sm text-yellow-800 font-medium">
            <strong>Warning:</strong> Use responsibly. Do not send unsolicited messages.
            This tool is for legitimate business communications and personal use only.
          </p>
        </div>
      </div>
    </div>
  );
}

export default WarningBanner;

