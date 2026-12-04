async function demoIdentity(req, res, next) {
  // The A1 authentication middleware should set req.user before this route in production.
  if (req.user?.id) return next();

  const account = req.app.locals.accountAccess;
  if (account || process.env.ACCOUNT_API_URL) {
    res.set('Cache-Control', 'no-store');
    try {
      const { accountCredentials, accountWriteAllowed, verifyAccount } = await import('../../../integration/account-session.ts');
      const credentials = accountCredentials(req);
      if (!credentials) return res.status(401).json({ status: 'error', message: 'Vui lòng đăng nhập để tiếp tục.' });
      if (!accountWriteAllowed(req, credentials)) return res.status(403).json({ status: 'error', message: 'Yêu cầu từ web không hợp lệ.' });
      const identity = await (account ? account.verify(credentials) : verifyAccount(credentials));
      if (!identity) return res.status(401).json({ status: 'error', message: 'Phiên đăng nhập đã hết hạn.' });
      req.user = identity;
      return next();
    } catch {
      return res.status(503).json({ status: 'error', message: 'Chưa kết nối được dịch vụ tài khoản.' });
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    req.user = { id: 'local-demo-user' };
    return next();
  }

  return res.status(401).json({ status: 'error', message: 'Vui lòng đăng nhập để tiếp tục.' });
}

module.exports = demoIdentity;
