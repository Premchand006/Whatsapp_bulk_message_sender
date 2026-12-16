/**
 * Phone number normalization and validation utilities
 */

const MIN_LENGTH = 10;
const MAX_LENGTH = 15; // E.164 maximum

/**
 * Normalize phone number - remove all non-digit characters
 * @param {string} phone - Phone number string
 * @returns {string} Normalized phone number (digits only)
 */
function normalizePhone(phone) {
  if (phone === null || phone === undefined) {
    return '';
  }
  if (typeof phone === 'number') {
    phone = String(phone);
  }
  if (typeof phone !== 'string') {
    return '';
  }

  // Remove all non-digit characters
  return phone.replace(/\D/g, '');
}

/**
 * Convert a phone number to international (E.164 digits-only) form.
 * - Strips the "00" international dialling prefix
 * - If a default country code is supplied and the number looks like a
 *   national number (leading 0 trunk prefix, or <= 10 digits), the trunk
 *   zeros are removed and the country code is prepended.
 *
 * @param {string} phone
 * @param {Object} [opts]
 * @param {string} [opts.defaultCountryCode] - e.g. "91" or "1"
 * @returns {string}
 */
function toInternational(phone, { defaultCountryCode } = {}) {
  let digits = normalizePhone(phone);
  if (!digits) return '';

  const hadPlus = typeof phone === 'string' && phone.trim().startsWith('+');
  if (!hadPlus && digits.startsWith('00')) {
    return digits.slice(2);
  }

  const cc = normalizePhone(defaultCountryCode || '');
  if (cc && !hadPlus && (digits.startsWith('0') || digits.length <= 10)) {
    digits = digits.replace(/^0+/, '');
    return digits ? `${cc}${digits}` : '';
  }

  return digits;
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

  if (normalized.length < MIN_LENGTH) {
    return { valid: false, error: `Phone number too short (minimum ${MIN_LENGTH} digits)` };
  }

  if (normalized.length > MAX_LENGTH) {
    return { valid: false, error: `Phone number too long (maximum ${MAX_LENGTH} digits)` };
  }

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
  MIN_LENGTH,
  MAX_LENGTH,
  normalizePhone,
  toInternational,
  validatePhone,
  formatForWhatsApp
};
