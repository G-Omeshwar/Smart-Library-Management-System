const crypto = require('crypto');
const IdempotencyKey = require('../models/IdempotencyKey');
const AppError = require('../utils/AppError');

const POLL_INTERVAL_MS = 40;
const MAX_WAIT_MS = 10000;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function computeRequestHash(method, path, body) {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ method, path, body: body || {} }))
    .digest('hex');
}

async function idempotencyMiddleware(req, res, next) {
  if (req.method !== 'POST') {
    return next();
  }

  const rawKey = req.get('Idempotency-Key');
  if (rawKey === undefined) {
    return next();
  }

  const key = String(rawKey).trim();
  if (!key) {
    return next(AppError.validation('Idempotency-Key header cannot be empty.'));
  }

  const routePath = `${req.baseUrl || ''}${req.path || ''}`;
  const requestHash = computeRequestHash(req.method, routePath, req.body);

  try {
    await IdempotencyKey.create({
      key,
      method: req.method,
      path: routePath,
      requestHash,
      status: 'IN_PROGRESS',
    });
  } catch (err) {
    if (err && err.code === 11000) {
      const deadline = Date.now() + MAX_WAIT_MS;
      let existing = await IdempotencyKey.findOne({ key }).lean();

      while (existing && existing.status === 'IN_PROGRESS' && Date.now() < deadline) {
        await sleep(POLL_INTERVAL_MS);
        existing = await IdempotencyKey.findOne({ key }).lean();
      }

      if (!existing) {
        return next(AppError.duplicate('Concurrent idempotency conflict. Please retry.'));
      }

      if (existing.method !== req.method || existing.path !== routePath || existing.requestHash !== requestHash) {
        return next(
          AppError.duplicate('Idempotency-Key cannot be reused with a different endpoint or payload.')
        );
      }

      if (existing.status === 'COMPLETED') {
        return res.status(existing.statusCode || 200).json(existing.responseBody);
      }

      return next(AppError.duplicate('A request with this Idempotency-Key is still in progress.'));
    }
    return next(err);
  }

  let finalized = false;
  const originalJson = res.json.bind(res);

  res.json = body => {
    if (finalized) {
      return originalJson(body);
    }
    finalized = true;
    const statusCode = res.statusCode || 200;

    IdempotencyKey.updateOne(
      { key },
      {
        $set: {
          status: 'COMPLETED',
          statusCode,
          responseBody: body,
        },
      }
    )
      .then(() => originalJson(body))
      .catch(() => originalJson(body));

    return res;
  };

  res.on('close', () => {
    if (!finalized) {
      IdempotencyKey.deleteOne({ key, status: 'IN_PROGRESS' }).catch(() => {});
    }
  });

  return next();
}

module.exports = idempotencyMiddleware;
