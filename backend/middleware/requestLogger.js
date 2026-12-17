function requestLogger(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    if (process.env.NODE_ENV === 'test' && process.env.DEBUG_LOGS !== 'true') {
      return;
    }
    const duration = Date.now() - start;
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
  });
  next();
}

module.exports = requestLogger;
