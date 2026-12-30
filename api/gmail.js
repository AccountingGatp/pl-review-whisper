'use strict';

// Google Identity Services uses a public web client ID, never a client secret.
module.exports = function gmailConfig(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json');
  const id = (process.env.GOOGLE_CLIENT_ID || '').trim();
  res.end(JSON.stringify({clientId: /^[\w-]+\.apps\.googleusercontent\.com$/.test(id) ? id : ''}));
};
