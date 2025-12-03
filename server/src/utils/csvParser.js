const csv = require('csv-parser');
const { Readable } = require('stream');
const { validatePhone, normalizePhone } = require('./phoneNormalizer');

/**
 * Parse CSV text or file buffer
 * @param {string|Buffer} input - CSV text or buffer
 * @returns {Promise<Array>} Array of { number, name } objects
 */
async function parseCSV(input) {
  return new Promise((resolve, reject) => {
    const results = [];
    const stream = Readable.from(typeof input === 'string' ? input : input.toString());

    stream
      .pipe(csv())
      .on('data', (row) => {
        // Handle different column name variations
        const number = row.number || row.Number || row.NUMBER || row.phone || row.Phone || row.PHONE || '';
        const name = row.name || row.Name || row.NAME || '';

        if (number) {
          const normalized = normalizePhone(number);
          if (normalized) {
            results.push({
              number: normalized,
              name: name.trim() || normalized
            });
          }
        }
      })
      .on('end', () => {
        resolve(results);
      })
      .on('error', (error) => {
        reject(error);
      });
  });
}

/**
 * Parse text input (number,name format)
 * @param {string} text - Text input with lines like "number,name"
 * @returns {Array} Array of { number, name } objects
 */
function parseText(text) {
  if (!text || typeof text !== 'string') {
    return [];
  }

  const lines = text.split('\n').map(line => line.trim()).filter(line => line.length > 0);
  const results = [];

  for (const line of lines) {
    // Skip header if it looks like "number,name"
    if (line.toLowerCase().includes('number') && line.toLowerCase().includes('name')) {
      continue;
    }

    // Split by comma
    const parts = line.split(',').map(part => part.trim());
    
    if (parts.length >= 1) {
      const number = parts[0];
      const name = parts[1] || number; // Use number as name if name not provided
      
      const normalized = normalizePhone(number);
      if (normalized) {
        results.push({
          number: normalized,
          name: name || normalized
        });
      }
    }
  }

  return results;
}

/**
 * Validate and parse input (CSV or text)
 * @param {string|Buffer} input - CSV text, buffer, or plain text
 * @param {boolean} isCSV - Whether input is CSV format
 * @returns {Promise<Array>} Array of { number, name } objects
 */
async function parseInput(input, isCSV = false) {
  try {
    if (isCSV) {
      return await parseCSV(input);
    } else {
      return parseText(input);
    }
  } catch (error) {
    throw new Error(`Failed to parse input: ${error.message}`);
  }
}

module.exports = {
  parseCSV,
  parseText,
  parseInput
};

