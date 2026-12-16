const { toInternational, MAX_LENGTH } = require('./phoneNormalizer');

/**
 * Normalize and merge entries from text and CSV sources.
 * - Strips non-digits from phone numbers (and applies the optional default
 *   country code to national-format numbers)
 * - Filters out invalid (too short / too long) numbers
 * - Deduplicates by number
 * - Prefers CSV name over text name on conflict
 *
 * @param {Array<{number:string,name?:string}>} textEntries
 * @param {Array<{number:string,name?:string}>} csvEntries
 * @param {Object} options
 * @param {number} [options.minLength=8] - Minimum allowed phone length
 * @param {number} [options.maxLength=15] - Maximum allowed phone length
 * @param {string} [options.defaultCountryCode] - Prepended to national numbers
 * @returns {{
 *   entries: Array<{number:string,name:string}>,
 *   duplicatesRemoved: number,
 *   invalidRemoved: number,
 *   invalidSamples: string[],
 *   sourceCounts: { csv: number, text: number }
 * }}
 */
function normalizeAndMergeEntries(
  textEntries = [],
  csvEntries = [],
  { minLength = 8, maxLength = MAX_LENGTH, defaultCountryCode } = {}
) {
  const map = new Map(); // number -> { number, name, source: 'text' | 'csv' }
  let invalidRemoved = 0;
  const invalidSamples = [];

  const originalTextCount = Array.isArray(textEntries) ? textEntries.length : 0;
  const originalCsvCount = Array.isArray(csvEntries) ? csvEntries.length : 0;

  const addEntry = (entry, source) => {
    if (!entry || !entry.number) {
      invalidRemoved++;
      return;
    }

    const normalizedNumber = toInternational(String(entry.number), { defaultCountryCode });
    if (!normalizedNumber || normalizedNumber.length < minLength || normalizedNumber.length > maxLength) {
      invalidRemoved++;
      if (invalidSamples.length < 5) invalidSamples.push(String(entry.number));
      return;
    }

    let incomingName = (entry.name === undefined || entry.name === null ? '' : String(entry.name)).trim();
    // A name that is just the raw number is a parser fallback, not a real name
    if (incomingName && incomingName.replace(/\D/g, '') === String(entry.number).replace(/\D/g, '') && !/[a-z]/i.test(incomingName)) {
      incomingName = normalizedNumber;
    }
    const existing = map.get(normalizedNumber);

    if (!existing) {
      map.set(normalizedNumber, { number: normalizedNumber, name: incomingName, source });
      return;
    }

    // Deduplication conflict resolution:
    // - Prefer CSV name when conflict
    // - Keep existing name if new name is empty
    if (source === 'csv') {
      map.set(normalizedNumber, {
        number: normalizedNumber,
        name: incomingName || existing.name || '',
        source: 'csv'
      });
    } else if (!existing.name && incomingName) {
      map.set(normalizedNumber, { ...existing, name: incomingName });
    }
  };

  // Process text entries first, then CSV (so CSV can override)
  (textEntries || []).forEach((e) => addEntry(e, 'text'));
  (csvEntries || []).forEach((e) => addEntry(e, 'csv'));

  const mergedEntries = Array.from(map.values()).map((e) => ({
    number: e.number,
    name: e.name || e.number
  }));

  const totalOriginal = originalTextCount + originalCsvCount;
  const duplicatesRemoved = Math.max(0, totalOriginal - invalidRemoved - mergedEntries.length);

  return {
    entries: mergedEntries,
    duplicatesRemoved,
    invalidRemoved,
    invalidSamples,
    sourceCounts: {
      csv: originalCsvCount,
      text: originalTextCount
    }
  };
}

module.exports = {
  normalizeAndMergeEntries
};
