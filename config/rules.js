const fs = require('fs');
const path = require('path');

const rulesPath = path.join(__dirname, 'system-rules.md');
const markdown = fs.readFileSync(rulesPath, 'utf8');
const jsonBlock = markdown.match(/```json\s*([\s\S]*?)\s*```/i);
if (!jsonBlock) {
  throw new Error(`Runtime rules JSON block is missing from ${rulesPath}.`);
}

const parsedRules = JSON.parse(jsonBlock[1]);

function requireInteger(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Runtime rule ${name} must be an integer between ${min} and ${max}.`);
  }
}

if (!parsedRules.authentication || !parsedRules.accounts || !parsedRules.evaluation) {
  throw new Error('Runtime rules must define authentication, accounts, and evaluation sections.');
}

requireInteger(parsedRules.authentication.passwordMinLength, 'authentication.passwordMinLength', 8, 128);
requireInteger(parsedRules.authentication.passwordMaxLength, 'authentication.passwordMaxLength', parsedRules.authentication.passwordMinLength, 128);
requireInteger(parsedRules.authentication.sessionHours, 'authentication.sessionHours', 1, 720);

if (
  !Array.isArray(parsedRules.accounts.roles) ||
  parsedRules.accounts.roles.length !== 2 ||
  !parsedRules.accounts.roles.includes('user') ||
  !parsedRules.accounts.roles.includes('admin')
) {
  throw new Error('Runtime rule accounts.roles must contain exactly "user" and "admin".');
}
if (parsedRules.accounts.requireUniqueEmail !== true) {
  throw new Error('Runtime rule accounts.requireUniqueEmail must remain true.');
}
if (parsedRules.accounts.protectLastActiveAdmin !== true) {
  throw new Error('Runtime rule accounts.protectLastActiveAdmin must remain true.');
}

requireInteger(parsedRules.evaluation.minTopics, 'evaluation.minTopics', 1, 100);
requireInteger(parsedRules.evaluation.minScore, 'evaluation.minScore', 1, 5);
requireInteger(parsedRules.evaluation.maxScore, 'evaluation.maxScore', parsedRules.evaluation.minScore + 1, 5);
if (
  typeof parsedRules.evaluation.resetConfirmation !== 'string' ||
  !parsedRules.evaluation.resetConfirmation.trim() ||
  parsedRules.evaluation.resetConfirmation.length > 32
) {
  throw new Error('Runtime rule evaluation.resetConfirmation must contain 1 to 32 characters.');
}

module.exports = Object.freeze({
  authentication: Object.freeze({ ...parsedRules.authentication }),
  accounts: Object.freeze({
    ...parsedRules.accounts,
    roles: Object.freeze([...parsedRules.accounts.roles])
  }),
  evaluation: Object.freeze({ ...parsedRules.evaluation })
});
