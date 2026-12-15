const crypto = require('crypto');
const store = require('../repositories/jsonStore');

function attachCurrentUser(req, res, next) {
  const authorization = req.get('authorization') || '';
  const tokenMatch = authorization.match(/^Bearer ([a-f0-9]{64})$/i);
  if (!tokenMatch) {
    req.currentUser = null;
    return next();
  }

  const tokenHash = crypto.createHash('sha256').update(tokenMatch[1]).digest('hex');
  const db = store.readStore();
  const session = (db.sessions || []).find(
    item => item.tokenHash === tokenHash && item.expiresAt > Date.now()
  );
  const user = session && db.users.find(candidate => candidate.uid === session.uid);
  req.currentUser = user && user.isActive !== false ? user : null;
  req.authSessionTokenHash = req.currentUser ? tokenHash : null;
  next();
}

function requireAuth(req, res, next) {
  if (!req.currentUser) {
    return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนทำรายการ' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.currentUser) {
    return res.status(401).json({ error: 'กรุณาเข้าสู่ระบบก่อนทำรายการ' });
  }
  if (req.currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่ทำรายการนี้ได้' });
  }
  next();
}

module.exports = {
  attachCurrentUser,
  requireAuth,
  requireAdmin
};
