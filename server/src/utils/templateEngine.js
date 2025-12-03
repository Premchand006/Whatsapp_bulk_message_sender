/**
 * Safe template engine for rendering messages with placeholders
 * Supports {{name}} and {{number}} placeholders
 * No code execution, only string replacement
 */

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

  let result = template;

  // Replace {{name}} placeholder
  if (data.name !== undefined && data.name !== null) {
    const nameValue = String(data.name).trim();
    result = result.replace(/\{\{name\}\}/g, nameValue);
  }

  // Replace {{number}} placeholder
  if (data.number !== undefined && data.number !== null) {
    const numberValue = String(data.number).trim();
    result = result.replace(/\{\{number\}\}/g, numberValue);
  }

  // Warn about unmatched placeholders (optional, for debugging)
  const unmatchedPlaceholders = result.match(/\{\{[^}]+\}\}/g);
  if (unmatchedPlaceholders && unmatchedPlaceholders.length > 0) {
    // Don't throw, just log - might be intentional
    console.debug('Unmatched placeholders:', unmatchedPlaceholders);
  }

  return result;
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

  // Check for valid placeholder syntax
  const placeholderRegex = /\{\{[^}]+\}\}/g;
  const placeholders = template.match(placeholderRegex) || [];
  
  const validPlaceholders = ['{{name}}', '{{number}}'];
  placeholders.forEach(placeholder => {
    if (!validPlaceholders.includes(placeholder)) {
      errors.push(`Invalid placeholder: ${placeholder}. Only {{name}} and {{number}} are supported.`);
    }
  });

  return {
    valid: errors.length === 0,
    errors
  };
}

module.exports = {
  renderTemplate,
  validateTemplate
};

