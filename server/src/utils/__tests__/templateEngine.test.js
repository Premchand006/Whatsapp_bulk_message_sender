const { renderTemplate, validateTemplate } = require('../templateEngine');

describe('Template Engine', () => {
  describe('renderTemplate', () => {
    test('should render template with name placeholder', () => {
      const template = 'Hello {{name}}!';
      const data = { name: 'John', number: '1234567890' };
      const result = renderTemplate(template, data);
      expect(result).toBe('Hello John!');
    });

    test('should render template with number placeholder', () => {
      const template = 'Your number is {{number}}';
      const data = { name: 'John', number: '1234567890' };
      const result = renderTemplate(template, data);
      expect(result).toBe('Your number is 1234567890');
    });

    test('should render template with both placeholders', () => {
      const template = 'Hello {{name}}, your number is {{number}}';
      const data = { name: 'John', number: '1234567890' };
      const result = renderTemplate(template, data);
      expect(result).toBe('Hello John, your number is 1234567890');
    });

    test('should handle multiple occurrences of same placeholder', () => {
      const template = '{{name}} - {{name}} - {{name}}';
      const data = { name: 'John', number: '1234567890' };
      const result = renderTemplate(template, data);
      expect(result).toBe('John - John - John');
    });

    test('should handle missing name', () => {
      const template = 'Hello {{name}}!';
      const data = { number: '1234567890' };
      const result = renderTemplate(template, data);
      expect(result).toBe('Hello !');
    });

    test('should throw error for invalid template', () => {
      expect(() => {
        renderTemplate(null, { name: 'John' });
      }).toThrow('Template must be a non-empty string');
    });

    test('should throw error for invalid data', () => {
      expect(() => {
        renderTemplate('Hello {{name}}!', null);
      }).toThrow('Data must be an object');
    });
  });

  describe('validateTemplate', () => {
    test('should validate correct template', () => {
      const template = 'Hello {{name}}! Your number is {{number}}.';
      const result = validateTemplate(template);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    test('should reject empty template', () => {
      const result = validateTemplate('');
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    test('should reject null template', () => {
      const result = validateTemplate(null);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    test('should reject invalid placeholder', () => {
      const template = 'Hello {{invalid}}!';
      const result = validateTemplate(template);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });
  });
});

