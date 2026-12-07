// express.Router() whose handlers may be async: a rejected promise goes to Express's error handler
// instead of being lost (Express 4 doesn't do this by itself).
const express = require('express');

function wrap(fn) {
  if (typeof fn !== 'function' || fn.length === 4) return fn; // error handlers stay as they are
  return function wrapped(req, res, next) {
    try {
      const out = fn(req, res, next);
      if (out && typeof out.catch === 'function') out.catch(next);
    } catch (e) { next(e); }
  };
}

module.exports = function Router() {
  const router = express.Router();
  for (const method of ['get', 'post', 'put', 'patch', 'delete', 'use']) {
    const original = router[method].bind(router);
    router[method] = (...args) => original(...args.map(wrap));
  }
  return router;
};
