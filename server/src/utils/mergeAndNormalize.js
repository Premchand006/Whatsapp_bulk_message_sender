const { normalizePhone } = require('./phoneNormalizer');

/**
 * Normalize and merge entries from text and CSV sources.
 * - Strips non-digits from phone numbers
 * - Filters out invalid/too-short numbers
 * - Deduplicates by number (string)
 * - Prefers CSV name over text name on conflict
 *
 * @param {Array<{number:string,name?:string}>} textEntries
 * @param {Array<{number:string,name?:string}>} csvEntries
 * @param {Object} options
 * @param {number} [options.minLength=8] - Minimum allowed phone length
 * @returns {{
 *   entries: Array<{number:string,name:string}>,
 *   duplicatesRemoved: number,
 *   sourceCounts: { csv: number, text: number }
 * }}
 */
function normalizeAndMergeEntries(
  textEntries = [],
  csvEntries = [],
  { minLength = 8 } = {}
) {
  const map = new Map(); // number -> { number, name, source: 'text' | 'csv' }

  const originalTextCount = Array.isArray(textEntries) ? textEntries.length : 0;
  const originalCsvCount = Array.isArray(csvEntries) ? csvEntries.length : 0;

  const addEntry = (entry, source) => {
    if (!entry || !entry.number) return;

    const normalizedNumber = normalizePhone(String(entry.number));
    if (!normalizedNumber || normalizedNumber.length < minLength) {
      return; // discard invalid / too short numbers
    }

    const incomingName = (entry.name || '').trim();
    const existing = map.get(normalizedNumber);

    if (!existing) {
      map.set(normalizedNumber, {
        number: normalizedNumber,
        name: incomingName,
        source
      });
      return;
    }

    // Deduplication conflict resolution:
    // - Prefer CSV name when conflict
    // - Keep existing name if new name is empty
    if (source === 'csv') {
      const nameToUse = incomingName || existing.name || '';
      map.set(normalizedNumber, {
        number: normalizedNumber,
        name: nameToUse,
        source: existing.source === 'csv' ? existing.source : source
      });
    } else if (!existing.name && incomingName) {
      // Only text name and no existing name
      map.set(normalizedNumber, {
        ...existing,
        name: incomingName
      });
    }
  };

  // Process text entries first, then CSV (so CSV can override)
  (textEntries || []).forEach((e) => addEntry(e, 'text'));
  (csvEntries || []).forEach((e) => addEntry(e, 'csv'));

  const mergedEntries = Array.from(map.values()).map((e) => ({
    number: e.number,
    name: e.name || ''
  }));

  const totalOriginal = originalTextCount + originalCsvCount;
  const duplicatesRemoved = totalOriginal > mergedEntries.length
    ? totalOriginal - mergedEntries.length
    : 0;

  return {
    entries: mergedEntries,
    duplicatesRemoved,
    sourceCounts: {
      csv: originalCsvCount,
      text: originalTextCount
    }
  };
}

module.exports = {
  normalizeAndMergeEntries
};


