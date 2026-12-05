const path = require('path');

function resolveContainedFilePath(baseDir, rawFilename, validateFn) {
  const check = validateFn(rawFilename, arguments.length > 3 ? arguments[3] : null);
  if (!check.ok) return check;
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, check.safeStoredName);
  const baseWithSep = resolvedBase.endsWith(path.sep) ? resolvedBase : resolvedBase + path.sep;
  if (!resolvedTarget.startsWith(baseWithSep)) {
    return { ok: false, error: 'Resolved path escapes allowed directory.' };
  }
  return { ok: true, safeStoredName: check.safeStoredName, resolvedTarget };
}

module.exports = { resolveContainedFilePath };
