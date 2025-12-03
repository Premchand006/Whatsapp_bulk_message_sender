const { normalizePhone, validatePhone, formatForWhatsApp } = require('../phoneNormalizer');

describe('Phone Normalizer', () => {
  describe('normalizePhone', () => {
    test('should remove non-digit characters', () => {
      expect(normalizePhone('+1 (234) 567-8900')).toBe('12345678900');
      expect(normalizePhone('123-456-7890')).toBe('1234567890');
      expect(normalizePhone('123.456.7890')).toBe('1234567890');
    });

    test('should handle empty string', () => {
      expect(normalizePhone('')).toBe('');
    });

    test('should handle null/undefined', () => {
      expect(normalizePhone(null)).toBe('');
      expect(normalizePhone(undefined)).toBe('');
    });
  });

  describe('validatePhone', () => {
    test('should validate correct phone number', () => {
      const result = validatePhone('1234567890');
      expect(result.valid).toBe(true);
      expect(result.normalized).toBe('1234567890');
    });

    test('should reject too short number', () => {
      const result = validatePhone('123');
      expect(result.valid).toBe(false);
      expect(result.error).toContain('too short');
    });

    test('should reject too long number', () => {
      const result = validatePhone('12345678901234567890');
      expect(result.valid).toBe(false);
      expect(result.error).toContain('too long');
    });

    test('should reject empty number', () => {
      const result = validatePhone('');
      expect(result.valid).toBe(false);
      expect(result.error).toContain('required');
    });
  });

  describe('formatForWhatsApp', () => {
    test('should format number for WhatsApp', () => {
      expect(formatForWhatsApp('1234567890')).toBe('1234567890@c.us');
      expect(formatForWhatsApp('+1-234-567-8900')).toBe('12345678900@c.us');
    });

    test('should throw error for invalid number', () => {
      expect(() => {
        formatForWhatsApp('');
      }).toThrow('Invalid phone number');
    });
  });
});

