const { parseText, parseCSV } = require('../csvParser');

describe('CSV Parser', () => {
  describe('parseText', () => {
    test('should parse simple text input', () => {
      const text = '1234567890,John Doe\n0987654321,Jane Smith';
      const result = parseText(text);
      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({ number: '1234567890', name: 'John Doe' });
      expect(result[1]).toEqual({ number: '0987654321', name: 'Jane Smith' });
    });

    test('should handle numbers without names', () => {
      const text = '1234567890\n0987654321';
      const result = parseText(text);
      expect(result).toHaveLength(2);
      expect(result[0].number).toBe('1234567890');
      expect(result[1].number).toBe('0987654321');
    });

    test('should skip header row', () => {
      const text = 'number,name\n1234567890,John Doe';
      const result = parseText(text);
      expect(result).toHaveLength(1);
      expect(result[0].number).toBe('1234567890');
    });

    test('should normalize phone numbers', () => {
      const text = '+1-234-567-8900,John Doe';
      const result = parseText(text);
      expect(result[0].number).toBe('12345678900');
    });

    test('should handle empty input', () => {
      expect(parseText('')).toEqual([]);
      expect(parseText(null)).toEqual([]);
    });
  });

  describe('parseCSV', () => {
    test('should parse CSV buffer', async () => {
      const csvContent = 'number,name\n1234567890,John Doe\n0987654321,Jane Smith';
      const buffer = Buffer.from(csvContent);
      const result = await parseCSV(buffer);
      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({ number: '1234567890', name: 'John Doe' });
    });

    test('should handle different column name variations', async () => {
      const csvContent = 'Number,Name\n1234567890,John Doe';
      const buffer = Buffer.from(csvContent);
      const result = await parseCSV(buffer);
      expect(result).toHaveLength(1);
      expect(result[0].number).toBe('1234567890');
    });
  });
});

