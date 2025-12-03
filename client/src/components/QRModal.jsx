function QRModal({ qrCode, onClose }) {
  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg p-8 max-w-md w-full mx-4">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-2xl font-bold text-gray-900">
            Scan WhatsApp QR Code
          </h2>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-700"
          >
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
        
        <div className="text-center">
          <div className="bg-white p-4 rounded-lg inline-block mb-4">
            <img
              src={qrCode}
              alt="WhatsApp QR Code"
              className="w-64 h-64 mx-auto"
            />
          </div>
          <p className="text-gray-600 mb-2">
            Open WhatsApp on your phone
          </p>
          <p className="text-sm text-gray-500">
            Go to Settings → Linked Devices → Link a Device
          </p>
          <p className="text-sm text-gray-500 mt-1">
            Then scan this QR code
          </p>
        </div>

        <div className="mt-6 text-center">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-gray-200 text-gray-800 rounded hover:bg-gray-300"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

export default QRModal;

