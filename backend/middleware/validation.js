/**
 * Email / password request validators.
 * isValidEmail is intentionally regex-free (linear scans) to avoid ReDoS.
 */

function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  // RFC 5321 practical upper bound; also caps work for any future checks
  if (email.length < 5 || email.length > 254) return false;

  for (let i = 0; i < email.length; i++) {
    const code = email.charCodeAt(i);
    // Reject whitespace / control chars (linear single pass)
    if (code <= 32 || code === 127) return false;
  }

  const at = email.indexOf('@');
  if (at <= 0) return false;
  if (at !== email.lastIndexOf('@')) return false;

  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (!local || !domain) return false;
  if (local.length > 64) return false;

  const dot = domain.lastIndexOf('.');
  if (dot <= 0 || dot >= domain.length - 1) return false;

  const label = domain.slice(0, dot);
  const tld = domain.slice(dot + 1);
  if (!label || !tld) return false;

  // TLD: letters only, at least 2 chars (linear)
  if (tld.length < 2) return false;
  for (let i = 0; i < tld.length; i++) {
    const c = tld.charCodeAt(i);
    const isLetter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    if (!isLetter) return false;
  }

  return true;
}

function validateEmail(req, res, next) {
  const { email } = req.body || {};
  if (!email || !isValidEmail(email)) {
    return res.status(400).json({ message: 'Bad request', data: 'Invalid email', error: 'BAD_REQUEST', status: false });
  }
  next();
}

function validatePassword(req, res, next) {
  const { password, newPassword } = req.body || {};
  const candidate = password || newPassword;
  if (!candidate || typeof candidate !== 'string' || candidate.length < 8) {
    return res.status(400).json({ message: 'Bad request', data: 'Weak or missing password', error: 'BAD_REQUEST', status: false });
  }
  next();
}

module.exports = {
  isValidEmail,
  validateEmail,
  validatePassword,
};
