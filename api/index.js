const { handleRequest } = require('../server');

module.exports = async (req, res) => {
  try {
    await handleRequest(req, res);
  } catch (err) {
    console.error('[RxPad Vercel Error]', err);
    const code = err.statusCode || 500;
    if (req.url && req.url.startsWith('/api/')) {
      res.statusCode = code;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: err.message || 'Internal server error' }));
    } else {
      res.statusCode = code;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(err.message || 'Internal server error');
    }
  }
};
