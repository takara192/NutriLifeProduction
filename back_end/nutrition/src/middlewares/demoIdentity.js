function demoIdentity(req, res, next) {
  // The A1 authentication middleware should set req.user before this route in production.
  if (req.user?.id) return next();

  if (process.env.NODE_ENV !== 'production') {
    req.user = { id: 'local-demo-user' };
    return next();
  }

  return res.status(401).json({ status: 'error', message: 'Vui lòng đăng nhập để tiếp tục.' });
}

module.exports = demoIdentity;
