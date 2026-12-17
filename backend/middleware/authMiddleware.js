const crypto = require('crypto');
const store = require('../repositories/jsonStore');

function resolveUserByToken(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) return null;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const db = store.readStore();
  const session = (db.sessions || []).find(
    item => item.tokenHash === tokenHash && item.expiresAt > Date.now()
  );
  const user = session && db.users.find(candidate => candidate.uid === session.uid);
  if (!user || user.isActive === false) return null;
  return { user, tokenHash };
}

function attachCurrentUser(req, res, next) {
  const authorization = req.get('authorization') || '';
  const tokenMatch = authorization.match(/^Bearer ([a-f0-9]{64})$/i);
  const resolved = tokenMatch ? resolveUserByToken(tokenMatch[1]) : null;
  req.currentUser = resolved ? resolved.user : null;
  req.authSessionTokenHash = resolved ? resolved.tokenHash : null;
  next();
}

// เฉพาะทาง SSE (EventSource ตั้ง Authorization header เองไม่ได้): ยอมรับ token ผ่าน query
// โดยใช้ต่อเมื่อยังไม่ยืนยันตัวตนจาก header เท่านั้น
function attachCurrentUserFromQuery(req, res, next) {
  if (req.currentUser) return next();
  const resolved = resolveUserByToken(req.query && req.query.token);
  if (resolved) {
    req.currentUser = resolved.user;
    req.authSessionTokenHash = resolved.tokenHash;
  }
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
  attachCurrentUserFromQuery,
  requireAuth,
  requireAdmin
};
