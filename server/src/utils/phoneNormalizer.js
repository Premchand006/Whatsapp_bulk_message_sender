/**
 * Phone number normalization and validation utilities
 */

/**
 * Normalize phone number - remove all non-digit characters
 * @param {string} phone - Phone number string
 * @returns {string} Normalized phone number (digits only)
 */
function normalizePhone(phone) {
  if (!phone || typeof phone !== 'string') {
    return '';
  }
  
  // Remove all non-digit characters
  return phone.replace(/\D/g, '');
}

/**
 * Validate phone number format
 * @param {string} phone - Phone number to validate
 * @returns {Object} { valid: boolean, error?: string, normalized?: string }
 */
function validatePhone(phone) {
  if (!phone) {
    return { valid: false, error: 'Phone number is required' };
  }

  const normalized = normalizePhone(phone);

  if (normalized.length < 10) {
    return { valid: false, error: 'Phone number too short (minimum 10 digits)' };
  }

  if (normalized.length > 15) {
    return { valid: false, error: 'Phone number too long (maximum 15 digits)' };
  }

  // Basic validation - should start with country code
  // WhatsApp requires international format (with country code, no + or 0 prefix)
  return {
    valid: true,
    normalized,
    error: null
  };
}

/**
 * Format phone number for WhatsApp (add @c.us suffix)
 * @param {string} phone - Normalized phone number
 * @returns {string} WhatsApp-formatted number
 */
function formatForWhatsApp(phone) {
  const normalized = normalizePhone(phone);
  if (!normalized) {
    throw new Error('Invalid phone number');
  }
  return `${normalized}@c.us`;
}

module.exports = {
  normalizePhone,
  validatePhone,
  formatForWhatsApp
};

