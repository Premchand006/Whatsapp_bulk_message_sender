const { normalizeAndMergeEntries } = require('../mergeAndNormalize');
const { toInternational } = require('../phoneNormalizer');
const { parseCSV, parseText } = require('../csvParser');

describe('normalizeAndMergeEntries', () => {
  test('deduplicates and prefers CSV names', () => {
    const result = normalizeAndMergeEntries(
      [{ number: '+91 98765-43210', name: 'Text' }, { number: '919876543211', name: '' }],
      [{ number: '919876543210', name: 'Csv' }, { number: '919876543211', name: 'Bob' }]
    );
    expect(result.entries).toEqual([
      { number: '919876543210', name: 'Csv' },
      { number: '919876543211', name: 'Bob' }
    ]);
    expect(result.duplicatesRemoved).toBe(2);
    expect(result.invalidRemoved).toBe(0);
  });

  test('drops too short and too long numbers and counts them as invalid', () => {
    const result = normalizeAndMergeEntries([
      { number: '123', name: 'a' },
      { number: '1234567890123456', name: 'b' },
      { number: '919876543210', name: 'c' }
    ]);
    expect(result.entries).toHaveLength(1);
    expect(result.invalidRemoved).toBe(2);
    expect(result.duplicatesRemoved).toBe(0);
    expect(result.invalidSamples).toEqual(['123', '1234567890123456']);
  });

  test('uses the number as name when no name is given', () => {
    const result = normalizeAndMergeEntries([{ number: '919876543210' }]);
    expect(result.entries[0].name).toBe('919876543210');
  });
});

describe('toInternational', () => {
  test('strips 00 prefix', () => {
    expect(toInternational('0044 7700 900123')).toBe('447700900123');
  });

  test('adds default country code to national numbers only', () => {
    expect(toInternational('09876543210', { defaultCountryCode: '91' })).toBe('919876543210');
    expect(toInternational('9876543210', { defaultCountryCode: '+91' })).toBe('919876543210');
    expect(toInternational('+447700900123', { defaultCountryCode: '91' })).toBe('447700900123');
    expect(toInternational('919876543210', { defaultCountryCode: '91' })).toBe('919876543210');
  });

  test('leaves numbers alone without a default country code', () => {
    expect(toInternational('9876543210')).toBe('9876543210');
  });
});

describe('parser edge cases', () => {
  test('parseCSV handles BOM, semicolons and alternative headers', async () => {
    const rows = await parseCSV(Buffer.from('﻿Mobile;Full Name\r\n+91 98765 43210;Ann Lee\r\n'));
    expect(rows).toEqual([{ number: '919876543210', name: 'Ann Lee' }]);
  });

  test('parseCSV without header uses first two columns', async () => {
    const rows = await parseCSV('919876543210,Ann\n919876543211,Ben\n');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toEqual({ number: '919876543211', name: 'Ben' });
  });

  test('parseText accepts tab-separated input and ignores header lines', () => {
    expect(parseText('Phone\tName\n919876543210\tAnn')).toEqual([{ number: '919876543210', name: 'Ann' }]);
  });
});
