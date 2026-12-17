const crypto = require('crypto');
const env = require('../config/env');
const rules = require('../config/rules');
const store = require('../repositories/jsonStore');
const notificationService = require('./notificationService');

function createId(prefix = '') {
  const raw = typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}_${raw}` : raw;
}

function createError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function isValidEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validatePassword(password) {
  if (
    typeof password !== 'string' ||
    password.length < rules.authentication.passwordMinLength ||
    password.length > rules.authentication.passwordMaxLength
  ) {
    throw createError(
      400,
      `รหัสผ่านต้องมีความยาว ${rules.authentication.passwordMinLength} ถึง ${rules.authentication.passwordMaxLength} ตัวอักษร`
    );
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function isSupportedPasswordHash(passwordHash) {
  return typeof passwordHash === 'string' && /^scrypt\$[a-f0-9]{32}\$[a-f0-9]{128}$/i.test(passwordHash);
}

function verifyPassword(password, passwordHash) {
  if (typeof password !== 'string' || !isSupportedPasswordHash(passwordHash)) return false;
  const [algorithm, saltHex, hashHex] = passwordHash.split('$');
  const expectedHash = Buffer.from(hashHex, 'hex');
  const actualHash = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expectedHash.length);
  return crypto.timingSafeEqual(actualHash, expectedHash);
}

function toPublicUser(user) {
  return {
    uid: user.uid,
    fullName: user.fullName,
    department: user.department,
    email: user.email || '',
    role: user.role === 'admin' ? 'admin' : 'user',
    isActive: user.isActive !== false,
    hasPassword: isSupportedPasswordHash(user.passwordHash),
    photoURL: user.photoURL || '',
    createdAt: user.createdAt || null,
    updatedAt: user.updatedAt || null,
    lastActive: user.lastActive || null
  };
}

function buildAuditLog({ actor, actionType, actionLabel, details = {}, reqMeta = {} }) {
  const now = Date.now();
  return {
    id: createId('log'),
    uid: actor && actor.uid ? actor.uid : null,
    fullName: actor && actor.fullName ? actor.fullName : 'Unknown User',
    department: actor && actor.department ? actor.department : '-',
    role: actor && actor.role ? actor.role : 'user',
    email: actor && actor.email ? actor.email : '-',
    actionType,
    actionLabel,
    details,
    ipAddress: reqMeta.ipAddress || null,
    userAgent: (reqMeta.userAgent || '').slice(0, 120),
    createdAt: now,
    clientTimestamp: now
  };
}

function ensureBootstrapAdminAccount() {
  const email = normalizeEmail(env.bootstrapAdminEmail);
  const password = env.bootstrapAdminPassword;
  const db = store.readStore();
  const activeAdminExists = db.users.some(
    user => user.role === 'admin' && user.isActive !== false && isSupportedPasswordHash(user.passwordHash)
  );
  if (!email && !password) {
    if (!activeAdminExists) {
      throw new Error('No active Admin account exists. Configure BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD.');
    }
    return false;
  }
  if (!email || typeof password !== 'string') {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD must both be configured.');
  }
  if (!isValidEmail(email)) {
    throw new Error('BOOTSTRAP_ADMIN_EMAIL must be a valid email address.');
  }
  if (
    password.length < rules.authentication.passwordMinLength ||
    password.length > rules.authentication.passwordMaxLength
  ) {
    throw new Error(
      `BOOTSTRAP_ADMIN_PASSWORD must be between ${rules.authentication.passwordMinLength} and ${rules.authentication.passwordMaxLength} characters.`
    );
  }

  if (activeAdminExists) return false;

  const existingUser = db.users.find(user => normalizeEmail(user.email) === email);
  if (existingUser) {
    throw new Error('The configured bootstrap Admin email already belongs to a non-Admin or unusable account.');
  }

  const now = Date.now();
  db.users.push({
    uid: createId('usr'),
    fullName: env.bootstrapAdminName || 'ผู้ดูแลระบบ',
    department: env.bootstrapAdminDepartment || 'ผู้ดูแลระบบ',
    email,
    passwordHash: hashPassword(password),
    role: 'admin',
    isActive: true,
    photoURL: `https://ui-avatars.com/api/?name=${encodeURIComponent(env.bootstrapAdminName || 'ผู้ดูแลระบบ')}&background=7c3aed&color=fff`,
    createdAt: now,
    updatedAt: now,
    lastActive: now
  });
  store.writeStore(db);
  return true;
}

function loginUser({ email, password, role } = {}, reqMeta) {
  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail || typeof password !== 'string' || !password) {
    throw createError(400, 'กรุณากรอกอีเมลและรหัสผ่าน');
  }
  if (password.length > rules.authentication.passwordMaxLength) {
    throw createError(400, 'รหัสผ่านไม่ถูกต้อง');
  }
  if (!isValidEmail(cleanEmail)) {
    throw createError(400, 'รูปแบบอีเมลไม่ถูกต้อง');
  }

  const requestedRole = rules.accounts.roles.includes(role) ? role : '';
  if (!requestedRole) throw createError(400, 'ระดับสิทธิ์ที่เลือกไม่ถูกต้อง');
  const db = store.readStore();
  const user = db.users.find(candidate => normalizeEmail(candidate.email) === cleanEmail);
  if (
    !user ||
    user.isActive === false ||
    user.role !== requestedRole ||
    !verifyPassword(password, user.passwordHash)
  ) {
    throw createError(401, 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
  }

  const now = Date.now();
  const token = crypto.randomBytes(32).toString('hex');
  user.lastActive = now;
  user.updatedAt = now;
  db.sessions = (db.sessions || []).filter(session => session.expiresAt > now);
  db.sessions.unshift({
    tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
    uid: user.uid,
    createdAt: now,
    expiresAt: now + rules.authentication.sessionHours * 60 * 60 * 1000
  });

  const roleText = requestedRole === 'admin' ? 'ผู้ดูแลระบบ (Admin)' : 'ผู้ใช้งานทั่วไป (User)';
  const log = buildAuditLog({
    actor: user,
    actionType: 'LOGIN',
    actionLabel: `เข้าสู่ระบบในสิทธิ์ ${roleText}`,
    details: { role: requestedRole, authMode: 'email-password' },
    reqMeta
  });

  db.audit_logs.unshift(log);
  store.writeStore(db);

  return { user: toPublicUser(user), token, log };
}

function logoutUser(actor, sessionTokenHash, reqMeta) {
  const db = store.readStore();
  db.sessions = (db.sessions || []).filter(session => session.tokenHash !== sessionTokenHash);
  if (actor && actor.uid) {
    const log = buildAuditLog({
      actor,
      actionType: 'LOGOUT',
      actionLabel: 'ออกจากระบบ',
      details: { role: actor.role || 'user' },
      reqMeta
    });
    db.audit_logs.unshift(log);
  }
  store.writeStore(db);
  return { success: true };
}

function listUserAccounts() {
  const db = store.readStore();
  return {
    users: db.users
      .map(toPublicUser)
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'th'))
  };
}

function createUserAccount({ email, fullName, department, password, role } = {}, actor, reqMeta) {
  if (!actor || actor.role !== 'admin') throw createError(403, 'เฉพาะผู้ดูแลระบบเท่านั้นที่จัดการบัญชีได้');
  const cleanEmail = normalizeEmail(email);
  const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
  const cleanDepartment = typeof department === 'string' ? department.trim() : '';
  const cleanRole = rules.accounts.roles.includes(role) ? role : '';

  if (!isValidEmail(cleanEmail)) throw createError(400, 'กรุณาระบุอีเมลที่ถูกต้อง');
  if (!cleanName || cleanName.length > 150) throw createError(400, 'กรุณาระบุชื่อ-นามสกุลไม่เกิน 150 ตัวอักษร');
  if (!cleanDepartment || cleanDepartment.length > 150) throw createError(400, 'กรุณาระบุตำแหน่ง/แผนกไม่เกิน 150 ตัวอักษร');
  if (!cleanRole) throw createError(400, 'กรุณาเลือกระดับสิทธิ์');
  validatePassword(password);

  const db = store.readStore();
  if (
    rules.accounts.requireUniqueEmail &&
    db.users.some(user => normalizeEmail(user.email) === cleanEmail)
  ) {
    throw createError(409, 'อีเมลนี้มีบัญชีอยู่ในระบบแล้ว');
  }

  const now = Date.now();
  const user = {
    uid: createId('usr'),
    fullName: cleanName,
    department: cleanDepartment,
    email: cleanEmail,
    passwordHash: hashPassword(password),
    role: cleanRole,
    isActive: true,
    photoURL: `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanName)}&background=${cleanRole === 'admin' ? '7c3aed' : '2563eb'}&color=fff`,
    createdAt: now,
    updatedAt: now,
    lastActive: now
  };
  db.users.push(user);

  const log = buildAuditLog({
    actor,
    actionType: 'ADMIN_CREATE_USER',
    actionLabel: `สร้างบัญชีผู้ใช้ ${cleanEmail} (${cleanRole})`,
    details: { userUid: user.uid, email: cleanEmail, role: cleanRole },
    reqMeta
  });
  db.audit_logs.unshift(log);
  store.writeStore(db);
  return { user: toPublicUser(user), log };
}

function updateUserAccount(
  uid,
  { email, fullName, department, password, role, isActive } = {},
  actor,
  reqMeta,
  currentSessionTokenHash
) {
  if (!actor || actor.role !== 'admin') throw createError(403, 'เฉพาะผู้ดูแลระบบเท่านั้นที่จัดการบัญชีได้');
  const cleanEmail = normalizeEmail(email);
  const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
  const cleanDepartment = typeof department === 'string' ? department.trim() : '';
  const cleanRole = rules.accounts.roles.includes(role) ? role : '';
  if (!isValidEmail(cleanEmail)) throw createError(400, 'กรุณาระบุอีเมลที่ถูกต้อง');
  if (!cleanName || cleanName.length > 150) throw createError(400, 'กรุณาระบุชื่อ-นามสกุลไม่เกิน 150 ตัวอักษร');
  if (!cleanDepartment || cleanDepartment.length > 150) throw createError(400, 'กรุณาระบุตำแหน่ง/แผนกไม่เกิน 150 ตัวอักษร');
  if (!cleanRole || typeof isActive !== 'boolean') throw createError(400, 'ข้อมูลบัญชีไม่ถูกต้อง');
  if (password !== undefined && password !== '') validatePassword(password);
  if (uid === actor.uid && (cleanRole !== 'admin' || !isActive)) {
    throw createError(400, 'ไม่สามารถลดสิทธิ์หรือปิดใช้งานบัญชีที่กำลังใช้งานได้');
  }

  const db = store.readStore();
  const user = db.users.find(candidate => candidate.uid === uid);
  if (!user) throw createError(404, 'ไม่พบข้อมูลบัญชีผู้ใช้');
  if (!isSupportedPasswordHash(user.passwordHash) && !password) {
    throw createError(400, 'บัญชีนี้ยังไม่มีรหัสผ่าน กรุณากำหนดรหัสผ่านก่อนบันทึก');
  }
  if (
    rules.accounts.requireUniqueEmail &&
    db.users.some(candidate => candidate.uid !== uid && normalizeEmail(candidate.email) === cleanEmail)
  ) {
    throw createError(409, 'อีเมลนี้มีบัญชีอยู่ในระบบแล้ว');
  }

  const remainsActiveAdmin = user.role === 'admin' &&
    user.isActive !== false &&
    (cleanRole !== 'admin' || !isActive) &&
    db.users.some(candidate => candidate.uid !== uid && candidate.role === 'admin' && candidate.isActive !== false);
  if (
    rules.accounts.protectLastActiveAdmin &&
    user.role === 'admin' &&
    user.isActive !== false &&
    (cleanRole !== 'admin' || !isActive) &&
    !remainsActiveAdmin
  ) {
    throw createError(400, 'ต้องมีบัญชีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 บัญชี');
  }

  const accessChanged = user.role !== cleanRole || user.isActive !== isActive;
  user.email = cleanEmail;
  user.fullName = cleanName;
  user.department = cleanDepartment;
  user.role = cleanRole;
  user.isActive = isActive;
  user.photoURL = `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanName)}&background=${cleanRole === 'admin' ? '7c3aed' : '2563eb'}&color=fff`;
  user.updatedAt = Date.now();
  if (password) {
    user.passwordHash = hashPassword(password);
  }
  if (password || accessChanged) {
    db.sessions = (db.sessions || []).filter(
      session => session.uid !== uid || (uid === actor.uid && session.tokenHash === currentSessionTokenHash)
    );
  }

  const log = buildAuditLog({
    actor,
    actionType: 'ADMIN_UPDATE_USER',
    actionLabel: `แก้ไขบัญชีผู้ใช้ ${cleanEmail}`,
    details: { userUid: uid, email: cleanEmail, role: cleanRole, isActive },
    reqMeta
  });
  db.audit_logs.unshift(log);
  store.writeStore(db);
  return { user: toPublicUser(user), log };
}

function deleteUserAccount(uid, actor, reqMeta) {
  if (!actor || actor.role !== 'admin') throw createError(403, 'เฉพาะผู้ดูแลระบบเท่านั้นที่จัดการบัญชีได้');

  const db = store.readStore();
  const user = db.users.find(candidate => candidate.uid === uid);
  if (!user) throw createError(404, 'ไม่พบข้อมูลบัญชีผู้ใช้');
  if (uid === actor.uid) throw createError(400, 'ไม่สามารถลบบัญชีที่กำลังใช้งานได้');

  const hasAnotherActiveAdmin = db.users.some(
    candidate => candidate.uid !== uid && candidate.role === 'admin' && candidate.isActive !== false
  );
  if (
    rules.accounts.protectLastActiveAdmin &&
    user.role === 'admin' &&
    user.isActive !== false &&
    !hasAnotherActiveAdmin
  ) {
    throw createError(400, 'ต้องมีบัญชีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 บัญชี');
  }

  db.users = db.users.filter(candidate => candidate.uid !== uid);
  db.sessions = (db.sessions || []).filter(session => session.uid !== uid);

  const log = buildAuditLog({
    actor,
    actionType: 'ADMIN_DELETE_USER',
    actionLabel: `ลบบัญชีผู้ใช้ ${user.email || user.fullName}`,
    details: {
      userUid: user.uid,
      email: user.email || '',
      fullName: user.fullName || '',
      role: user.role === 'admin' ? 'admin' : 'user'
    },
    reqMeta
  });
  db.audit_logs.unshift(log);
  store.writeStore(db);
  return { success: true, deletedUid: uid, log };
}

function updateUserProfile(uid, { fullName, department } = {}, actor, reqMeta) {
  const cleanName = typeof fullName === 'string' ? fullName.trim() : '';
  const cleanDept = typeof department === 'string' ? department.trim() : '';

  if (!cleanName || !cleanDept) {
    throw createError(400, 'กรุณาระบุชื่อ-นามสกุล และแผนก/ตำแหน่งให้ครบถ้วน');
  }
  if (!actor || (actor.uid !== uid && actor.role !== 'admin')) {
    throw createError(403, 'ไม่มีสิทธิ์แก้ไขข้อมูลผู้ใช้งานรายนี้');
  }

  const db = store.readStore();
  const user = db.users.find(u => u.uid === uid);
  if (!user) {
    throw createError(404, 'ไม่พบข้อมูลผู้ใช้งานในระบบ');
  }

  const now = Date.now();
  const avatarBg = user.role === 'admin' ? '7c3aed' : '2563eb';
  user.fullName = cleanName;
  user.department = cleanDept;
  user.photoURL = `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanName)}&background=${avatarBg}&color=fff`;
  user.updatedAt = now;
  user.lastActive = now;

  const log = buildAuditLog({
    actor: user,
    actionType: 'UPDATE_PROFILE',
    actionLabel: 'แก้ไขข้อมูลโปรไฟล์ผู้ใช้งาน',
    details: { fullName: cleanName, department: cleanDept },
    reqMeta
  });

  db.audit_logs.unshift(log);
  store.writeStore(db);

  return { user: toPublicUser(user), log };
}

function getTopics() {
  const db = store.readStore();
  const sorted = [...db.topics].sort((a, b) => (a.sortOrder || 999) - (b.sortOrder || 999));
  return { topics: sorted };
}

function createTopic({ label, desc, selected }, actor, reqMeta) {
  const cleanLabel = typeof label === 'string' ? label.trim() : '';
  const cleanDesc = typeof desc === 'string' ? desc.trim() : '';
  if (!cleanLabel) {
    throw createError(400, 'กรุณาระบุชื่อหัวข้อประเมิน');
  }

  const db = store.readStore();
  const now = Date.now();
  const newTopic = {
    id: createId('topic'),
    label: cleanLabel,
    desc: cleanDesc || 'หัวข้อประเมินที่เพิ่มโดยผู้ดูแลระบบ',
    selected: selected !== false,
    score: rules.evaluation.maxScore,
    sortOrder: db.topics.length + 1,
    createdAt: now,
    updatedAt: now
  };

  db.topics.push(newTopic);

  const log = buildAuditLog({
    actor,
    actionType: 'ADMIN_ADD_TOPIC',
    actionLabel: `เพิ่มหัวข้อประเมิน: "${cleanLabel}"`,
    details: { topicId: newTopic.id, label: cleanLabel, desc: newTopic.desc },
    reqMeta
  });
  db.audit_logs.unshift(log);

  store.writeStore(db);
  return { topic: newTopic };
}

function requestNewTopic({ label, desc }, actor, reqMeta) {
  const cleanLabel = typeof label === 'string' ? label.trim() : '';
  const cleanDesc = typeof desc === 'string' ? desc.trim() : '';
  if (!cleanLabel) {
    throw createError(400, 'กรุณาระบุชื่อหัวข้อประเมินที่ต้องการเสนอ');
  }

  const db = store.readStore();
  const normLabel = cleanLabel.toLocaleLowerCase('th-TH');

  const alreadyTopic = db.topics.some(t => String(t.label || '').toLocaleLowerCase('th-TH') === normLabel);
  if (alreadyTopic) {
    throw createError(400, 'หัวข้อประเมินนี้มีอยู่ในระบบเรียบร้อยแล้ว');
  }

  const alreadyPending = db.topic_requests.some(
    r => r.status === 'pending' && String(r.label || '').toLocaleLowerCase('th-TH') === normLabel
  );
  if (alreadyPending) {
    throw createError(400, 'หัวข้อประเมินนี้ถูกส่งคำขอไว้แล้วและกำลังรอ Admin อนุมัติ');
  }

  const now = Date.now();
  const requestItem = {
    id: createId('req'),
    label: cleanLabel,
    desc: cleanDesc || 'หัวข้อที่เสนอโดยผู้ใช้งาน',
    selected: true,
    requestedByUid: actor.uid,
    requestedByName: actor.fullName,
    department: actor.department,
    status: 'pending',
    reviewedByUid: null,
    reviewedByName: null,
    reviewNote: null,
    reviewedAt: null,
    createdAt: now
  };

  db.topic_requests.unshift(requestItem);

  const log = buildAuditLog({
    actor,
    actionType: 'USER_REQUEST_TOPIC',
    actionLabel: `เสนอขอเพิ่มหัวข้อประเมิน: "${cleanLabel}" (รออนุมัติจาก Admin)`,
    details: { requestId: requestItem.id, label: cleanLabel, desc: requestItem.desc },
    reqMeta
  });
  db.audit_logs.unshift(log);

  store.writeStore(db);

  // แจ้งเตือน Admin แบบเรียลไทม์ (SSE) เมื่อมีคำขอเพิ่มหัวข้อใหม่
  notificationService.broadcast({
    type: 'topic_request.submitted',
    message: `${actor.fullName} เสนอขอเพิ่มหัวข้อประเมิน: "${cleanLabel}"`,
    pendingEvaluationForms: (db.evaluation_forms || []).filter(f => f.status === 'submitted').length,
    pendingTopicRequests: (db.topic_requests || []).filter(r => r.status === 'pending').length
  });

  return { request: requestItem };
}

function listTopicRequests(actor) {
  const db = store.readStore();
  if (actor.role === 'admin') {
    return {
      requests: db.topic_requests,
      pendingCount: db.topic_requests.filter(r => r.status === 'pending').length
    };
  }
  const ownRequests = db.topic_requests.filter(r => r.requestedByUid === actor.uid);
  return {
    requests: ownRequests,
    pendingCount: ownRequests.filter(r => r.status === 'pending').length
  };
}

function reviewTopicRequest(requestId, { decision, reviewNote }, actor, reqMeta) {
  if (decision !== 'approve' && decision !== 'reject') {
    throw createError(400, 'กรุณาระบุผลการพิจารณา (approve หรือ reject)');
  }

  const db = store.readStore();
  const reqItem = db.topic_requests.find(r => r.id === requestId);
  if (!reqItem) {
    throw createError(404, 'ไม่พบคำขอเพิ่มหัวข้อประเมินนี้');
  }
  if (reqItem.status !== 'pending') {
    throw createError(400, 'คำขอนี้ได้รับการพิจารณาเรียบร้อยแล้ว');
  }

  const now = Date.now();
  const cleanNote = typeof reviewNote === 'string' && reviewNote.trim() ? reviewNote.trim() : null;
  reqItem.reviewedByUid = actor.uid;
  reqItem.reviewedByName = actor.fullName;
  reqItem.reviewNote = cleanNote;
  reqItem.reviewedAt = now;

  let createdTopic = null;

  if (decision === 'approve') {
    reqItem.status = 'approved';
    createdTopic = {
      id: createId('topic'),
      label: reqItem.label,
      desc: reqItem.desc || `เสนอโดย ${reqItem.requestedByName}`,
      selected: true,
      score: rules.evaluation.maxScore,
      sortOrder: db.topics.length + 1,
      createdAt: now,
      updatedAt: now
    };
    db.topics.push(createdTopic);

    const log = buildAuditLog({
      actor,
      actionType: 'ADMIN_APPROVE_TOPIC',
      actionLabel: `อนุมัติคำขอเพิ่มหัวข้อ: "${reqItem.label}" (เสนอโดย ${reqItem.requestedByName})`,
      details: {
        requestId: reqItem.id,
        topicId: createdTopic.id,
        requestedBy: reqItem.requestedByName,
        reviewNote: cleanNote || '-'
      },
      reqMeta
    });
    db.audit_logs.unshift(log);
  } else {
    reqItem.status = 'rejected';
    const log = buildAuditLog({
      actor,
      actionType: 'ADMIN_REJECT_TOPIC',
      actionLabel: `ไม่อนุมัติคำขอเพิ่มหัวข้อ: "${reqItem.label}" (เสนอโดย ${reqItem.requestedByName})`,
      details: {
        requestId: reqItem.id,
        requestedBy: reqItem.requestedByName,
        reviewNote: cleanNote || '-'
      },
      reqMeta
    });
    db.audit_logs.unshift(log);
  }

  store.writeStore(db);
  return { request: reqItem, topic: createdTopic };
}

function updateTopic(topicId, { label, desc, selected }, actor, reqMeta) {
  const cleanLabel = typeof label === 'string' ? label.trim() : '';
  const cleanDesc = typeof desc === 'string' ? desc.trim() : '';
  if (!cleanLabel) {
    throw createError(400, 'กรุณาระบุชื่อหัวข้อประเมิน');
  }

  const db = store.readStore();
  const topic = db.topics.find(t => t.id === topicId);
  if (!topic) {
    throw createError(404, 'ไม่พบหัวข้อประเมินที่ต้องการแก้ไข');
  }

  const prevLabel = topic.label;
  topic.label = cleanLabel;
  topic.desc = cleanDesc;
  if (typeof selected === 'boolean') {
    topic.selected = selected;
  }
  topic.updatedAt = Date.now();

  const log = buildAuditLog({
    actor,
    actionType: 'ADMIN_EDIT_TOPIC',
    actionLabel: `แก้ไขหัวข้อประเมิน: "${prevLabel}" -> "${cleanLabel}"`,
    details: { topicId, prevLabel, newLabel: cleanLabel, desc: cleanDesc },
    reqMeta
  });
  db.audit_logs.unshift(log);

  store.writeStore(db);
  return { topic };
}

function deleteTopic(topicId, actor, reqMeta) {
  const db = store.readStore();
  const index = db.topics.findIndex(t => t.id === topicId);
  if (index === -1) {
    throw createError(404, 'ไม่พบหัวข้อประเมินที่ต้องการลบ');
  }

  const [removed] = db.topics.splice(index, 1);
  db.topics.forEach((t, idx) => {
    t.sortOrder = idx + 1;
  });

  const log = buildAuditLog({
    actor,
    actionType: 'ADMIN_DELETE_TOPIC',
    actionLabel: `ลบหัวข้อประเมิน: "${removed.label}"`,
    details: { topicId: removed.id, label: removed.label },
    reqMeta
  });
  db.audit_logs.unshift(log);

  store.writeStore(db);
  return { deletedId: removed.id };
}

function getDashboardData(actor) {
  const db = store.readStore();
  const requests = actor && actor.role === 'admin'
    ? db.topic_requests
    : db.topic_requests.filter(r => actor && r.requestedByUid === actor.uid);

  return {
    evaluations: db.evaluations,
    audit_logs: db.audit_logs,
    topic_requests: requests,
    pending_request_count: db.topic_requests.filter(r => r.status === 'pending').length
  };
}

function getPublicSystemRules() {
  return {
    authentication: {
      passwordMinLength: rules.authentication.passwordMinLength,
      passwordMaxLength: rules.authentication.passwordMaxLength,
      sessionHours: rules.authentication.sessionHours
    },
    accounts: {
      roles: [...rules.accounts.roles]
    },
    evaluation: { ...rules.evaluation }
  };
}

function submitEvaluation(payload, actor, reqMeta) {
  const { items, comment } = payload || {};
  if (!Array.isArray(items) || items.length < rules.evaluation.minTopics) {
    throw createError(400, `กรุณาเลือกหัวข้อประเมินอย่างน้อย ${rules.evaluation.minTopics} หัวข้อ`);
  }

  const normalizedItems = items.map(item => {
    const score = Number(item.score);
    if (
      !item.topicLabel ||
      !Number.isInteger(score) ||
      score < rules.evaluation.minScore ||
      score > rules.evaluation.maxScore
    ) {
      throw createError(
        400,
        `คะแนนแต่ละหัวข้อต้องเป็นจำนวนเต็มระหว่าง ${rules.evaluation.minScore} ถึง ${rules.evaluation.maxScore}`
      );
    }
    return {
      topicId: item.topicId || createId('topic'),
      topicLabel: String(item.topicLabel).trim(),
      score
    };
  });

  const db = store.readStore();
  const now = Date.now();
  const totalScore = normalizedItems.reduce((sum, item) => sum + item.score, 0);
  const averageScore = Number((totalScore / normalizedItems.length).toFixed(2));
  const cleanComment = typeof comment === 'string' && comment.trim() ? comment.trim() : '-';

  const evaluation = {
    id: createId('eval'),
    uid: actor.uid,
    evaluatorName: actor.fullName,
    department: actor.department,
    evaluatorRole: actor.role || 'user',
    items: normalizedItems,
    totalScore,
    averageScore,
    topicCount: normalizedItems.length,
    comment: cleanComment,
    createdAt: now,
    clientTimestamp: now
  };

  const log = buildAuditLog({
    actor,
    actionType: 'SUBMIT_EVALUATION',
    actionLabel: `ส่งแบบประเมิน (${evaluation.topicCount} หัวข้อ | เฉลี่ย ${evaluation.averageScore}/${rules.evaluation.maxScore})`,
    details: {
      evaluationId: evaluation.id,
      averageScore: evaluation.averageScore,
      topicCount: evaluation.topicCount,
      items: evaluation.items,
      comment: evaluation.comment
    },
    reqMeta
  });

  db.evaluations.unshift(evaluation);
  db.audit_logs.unshift(log);
  store.writeStore(db);

  return { evaluation, log };
}

function resetAllEvaluations({ confirmText, reason } = {}, actor, reqMeta) {
  if (String(confirmText || '').trim() !== rules.evaluation.resetConfirmation) {
    throw createError(
      400,
      `กรุณาพิมพ์คำว่า ${rules.evaluation.resetConfirmation} เพื่อยืนยันการล้างผลการประเมินทั้งหมด`
    );
  }

  const db = store.readStore();
  const clearedCount = db.evaluations.length;
  const cleanReason = typeof reason === 'string' && reason.trim() ? reason.trim() : 'เริ่มรอบการประเมินใหม่';

  db.evaluations = [];

  const log = buildAuditLog({
    actor,
    actionType: 'ADMIN_RESET_EVALUATIONS',
    actionLabel: `ล้างผลการประเมินทั้งหมด (${clearedCount} รายการ) | เหตุผล: ${cleanReason}`,
    details: {
      clearedCount,
      reason: cleanReason
    },
    reqMeta
  });
  db.audit_logs.unshift(log);

  store.writeStore(db);
  return { clearedCount };
}

// บันทึก Log เมื่อผู้ใช้งานออกรายงานเอกสาร (PDF/Print หรือ Word .doc)
function recordReportExport({ reportScope, format, targetId }, actor, reqMeta) {
  const db = store.readStore();
  const scopeLabel = reportScope === 'single' ? 'ใบสรุปผลการประเมินรายครั้ง' : 'รายงานสรุปผลการประเมินภาพรวม';
  const formatLabel = format === 'word' ? 'Microsoft Word (.doc)' : 'เอกสาร PDF / พิมพ์รายงาน';

  const log = buildAuditLog({
    actor,
    actionType: 'EXPORT_DOCUMENT_REPORT',
    actionLabel: `ออกรายงานเอกสาร: ${scopeLabel} (${formatLabel})`,
    details: {
      reportScope: reportScope || 'overall',
      format: format || 'print',
      targetId: targetId || null
    },
    reqMeta
  });

  db.audit_logs.unshift(log);
  store.writeStore(db);
  return { logged: true };
}

module.exports = {
  createId,
  buildAuditLog,
  ensureBootstrapAdminAccount,
  getPublicSystemRules,
  loginUser,
  logoutUser,
  listUserAccounts,
  createUserAccount,
  updateUserAccount,
  deleteUserAccount,
  updateUserProfile,
  getTopics,
  createTopic,
  requestNewTopic,
  listTopicRequests,
  reviewTopicRequest,
  updateTopic,
  deleteTopic,
  getDashboardData,
  submitEvaluation,
  resetAllEvaluations,
  recordReportExport
};
