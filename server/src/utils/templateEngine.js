/**
 * Safe template engine for rendering messages with placeholders
 * Supports {{name}} and {{number}} placeholders (whitespace inside braces allowed)
 * No code execution, only string replacement
 */

const SUPPORTED = ['name', 'number'];
const PLACEHOLDER_RE = /\{\{\s*([^{}]*?)\s*\}\}/g;
const MAX_TEMPLATE_LENGTH = 4000;

/**
 * Render template with placeholders
 * @param {string} template - Template string with {{placeholder}} syntax
 * @param {Object} data - Data object with name and number
 * @returns {string} Rendered message
 */
function renderTemplate(template, data) {
  if (!template || typeof template !== 'string') {
    throw new Error('Template must be a non-empty string');
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Data must be an object');
  }

  return template.replace(PLACEHOLDER_RE, (match, key) => {
    if (!SUPPORTED.includes(key)) {
      return match; // leave unknown placeholders untouched
    }
    const value = data[key];
    return value === undefined || value === null ? '' : String(value).trim();
  });
}

/**
 * Validate template syntax
 * @param {string} template - Template string to validate
 * @returns {Object} { valid: boolean, errors: string[] }
 */
function validateTemplate(template) {
  const errors = [];

  if (!template || typeof template !== 'string') {
    errors.push('Template must be a non-empty string');
    return { valid: false, errors };
  }

  if (template.trim().length === 0) {
    errors.push('Template cannot be empty');
    return { valid: false, errors };
  }

  if (template.length > MAX_TEMPLATE_LENGTH) {
    errors.push(`Template is too long (maximum ${MAX_TEMPLATE_LENGTH} characters)`);
  }

  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    if (!SUPPORTED.includes(match[1])) {
      errors.push(`Invalid placeholder: ${match[0]}. Only {{name}} and {{number}} are supported.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

module.exports = {
  renderTemplate,
  validateTemplate,
  MAX_TEMPLATE_LENGTH
};
