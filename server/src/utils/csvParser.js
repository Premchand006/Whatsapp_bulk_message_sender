const csv = require('csv-parser');
const { Readable } = require('stream');
const { normalizePhone } = require('./phoneNormalizer');

const NUMBER_COLUMNS = ['number', 'phone', 'phone number', 'phonenumber', 'mobile', 'mobile number', 'whatsapp', 'whatsapp number', 'contact'];
const NAME_COLUMNS = ['name', 'full name', 'fullname', 'first name', 'firstname', 'contact name'];

/**
 * Parse CSV text or file buffer
 * Accepts header variations (Number, Phone, Mobile, ...) and Excel's UTF-8 BOM.
 * If no recognised header exists, the first column is treated as the number
 * and the second as the name.
 *
 * @param {string|Buffer} input - CSV text or buffer
 * @returns {Promise<Array>} Array of { number, name } objects
 */
async function parseCSV(input) {
  let text = typeof input === 'string' ? input : input.toString('utf8');
  text = text.replace(/^﻿/, '');

  const firstLine = (text.split(/\r?\n/).find((l) => l.trim().length > 0) || '').toLowerCase();
  const firstCells = firstLine.split(/[,;\t]/).map((c) => c.trim().replace(/^"|"$/g, ''));
  const hasHeader = firstCells.some((c) => NUMBER_COLUMNS.includes(c));
  const separator = detectSeparator(firstLine);

  return new Promise((resolve, reject) => {
    const results = [];

    Readable.from([text])
      .pipe(csv({
        separator,
        headers: hasHeader ? undefined : false,
        mapHeaders: ({ header }) => header.trim().toLowerCase()
      }))
      .on('data', (row) => {
        let number;
        let name;
        if (hasHeader) {
          const numKey = NUMBER_COLUMNS.find((k) => row[k] !== undefined && String(row[k]).trim());
          const nameKey = NAME_COLUMNS.find((k) => row[k] !== undefined && String(row[k]).trim());
          number = numKey ? row[numKey] : '';
          name = nameKey ? row[nameKey] : '';
        } else {
          number = row[0] || '';
          name = row[1] || '';
        }

        const normalized = normalizePhone(String(number));
        if (normalized) {
          results.push({
            number: normalized,
            name: String(name || '').trim() || normalized
          });
        }
      })
      .on('end', () => resolve(results))
      .on('error', reject);
  });
}

function detectSeparator(line) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  for (const ch of line) {
    if (ch in counts) counts[ch]++;
  }
  const [best, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return count > 0 ? best : ',';
}

/**
 * Parse text input (number,name format - comma, semicolon or tab separated)
 * @param {string} text - Text input with lines like "number,name"
 * @returns {Array} Array of { number, name } objects
 */
function parseText(text) {
  if (!text || typeof text !== 'string') {
    return [];
  }

  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
  const results = [];

  for (const line of lines) {
    const parts = line.split(/[,;\t]/).map((part) => part.trim());
    const number = parts[0];

    // Skip header-like lines (no digits in the number column)
    if (!/\d/.test(number)) {
      continue;
    }

    const normalized = normalizePhone(number);
    if (normalized) {
      results.push({
        number: normalized,
        name: parts.slice(1).join(' ').trim() || normalized
      });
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
    }
    return parseText(input);
  } catch (error) {
    throw new Error(`Failed to parse input: ${error.message}`);
  }
}

module.exports = {
  parseCSV,
  parseText,
  parseInput
};
