const fs = require('fs');
const rules = require('../config/rules');
const repo = require('../repositories/evaluationFormRepository');
const notificationService = require('./notificationService');
const { buildAuditLog, createId } = require('./systemService');

function createError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function requireString(value, label, maxLength) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) throw createError(400, `กรุณาระบุ${label}`);
  if (maxLength && text.length > maxLength) {
    throw createError(400, `${label}ต้องไม่เกิน ${maxLength} ตัวอักษร`);
  }
  return text;
}

function weights() {
  const w = rules.evaluation.componentWeights || {};
  return {
    achievement: Number(w.achievement) || 70,
    behavior: Number(w.behavior) || 30
  };
}

function resolvePerformanceLevel(totalScore) {
  const levels = rules.evaluation.performanceLevels || [];
  const found = levels.find(
    level => totalScore >= Number(level.minScore) && totalScore <= Number(level.maxScore)
  );
  return found ? found.code : null;
}

function isKnownPerformanceLevel(code) {
  return (rules.evaluation.performanceLevels || []).some(level => level.code === code);
}

function decorateForm(db, form) {
  const level = (rules.evaluation.performanceLevels || []).find(l => l.code === form.performanceLevel) || null;
  const round = (rules.evaluation.rounds || []).find(r => Number(r.round) === Number(form.evaluationRound)) || null;
  return {
    ...form,
    performanceLevelLabel: level ? level.label : null,
    roundLabel: round ? round.label : null,
    roundPeriod: round ? round.period : null,
    planCount: repo.countDevelopmentPlans(db, form.id),
    documentCount: repo.countDocuments(db, form.id),
    imageCount: repo.countWorkImages(db, form.id)
  };
}

function canManageOwn(actor, form) {
  return actor && (form.evaluateeUid === actor.uid || form.createdByUid === actor.uid);
}

function canView(actor, form) {
  return actor && (actor.role === 'admin' || canManageOwn(actor, form));
}

// เจ้าของฟอร์ม/ผู้สร้าง ระดับเดียวกับที่ User กรอกส่วนที่ 1 ได้
function assertCanEditPart1(actor, form) {
  if (!canManageOwn(actor, form)) {
    throw createError(403, 'เฉพาะเจ้าของแบบประเมินเท่านั้นที่แก้ไขข้อมูลส่วนที่ 1 ได้');
  }
}

function assertCanView(actor, form) {
  if (!canView(actor, form)) {
    throw createError(403, 'ไม่มีสิทธิ์เข้าถึงแบบประเมินนี้');
  }
}

function findFormOrThrow(db, formId) {
  const form = repo.findForm(db, formId);
  if (!form) throw createError(404, 'ไม่พบแบบประเมินที่ระบุ');
  return form;
}

// บังคับสิทธิ์ Admin ฝั่งเซิร์ฟเวอร์ซ้ำอีกชั้น (แม้ route จะมี requireAdmin แล้ว)
function assertAdmin(actor) {
  if (!actor || actor.role !== 'admin') {
    throw createError(403, 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่ทำรายการนี้ได้');
  }
}

function notifyAdmins(type, message) {
  const db = repo.loadStore();
  notificationService.broadcast({
    type,
    message,
    pendingEvaluationForms: repo.countPendingForms(db),
    pendingTopicRequests: repo.countPendingTopicRequests(db)
  });
}

function getPendingSummary() {
  const db = repo.loadStore();
  return {
    pendingEvaluationForms: repo.countPendingForms(db),
    pendingTopicRequests: repo.countPendingTopicRequests(db)
  };
}

function validatePart1(payload) {
  const p = payload || {};
  const evaluationRound = Number(p.evaluationRound);
  if (evaluationRound !== 1 && evaluationRound !== 2) {
    throw createError(400, 'กรุณาเลือกรอบการประเมิน (รอบที่ 1 หรือ รอบที่ 2)');
  }
  const fiscalYear = Number(p.fiscalYear);
  if (!Number.isInteger(fiscalYear) || fiscalYear < 2500 || fiscalYear > 2700) {
    throw createError(400, 'กรุณาระบุปีงบประมาณให้ถูกต้อง (เช่น 2568)');
  }
  return {
    evaluationRound,
    fiscalYear,
    position: requireString(p.position, 'ตำแหน่ง', 150),
    positionType: requireString(p.positionType, 'ประเภทตำแหน่ง', 100),
    positionLevel: requireString(p.positionLevel, 'ระดับตำแหน่ง', 100),
    department: requireString(p.department, 'สังกัด/หน่วยงาน', 150),
    evaluatorName: requireString(p.evaluatorName, 'ชื่อผู้ประเมิน', 150),
    evaluatorPosition: requireString(p.evaluatorPosition, 'ตำแหน่งผู้ประเมิน', 150)
  };
}

function listEvaluationForms(actor) {
  const db = repo.loadStore();
  const forms = actor.role === 'admin'
    ? repo.listForms(db)
    : repo.listFormsByUser(db, actor.uid);
  return {
    forms: forms.map(form => decorateForm(db, form)),
    ...getPendingSummary()
  };
}

function getEvaluationForm(formId, actor) {
  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  assertCanView(actor, form);
  return {
    form: decorateForm(db, form),
    developmentPlans: repo.listDevelopmentPlans(db, formId),
    documents: repo.listDocuments(db, formId),
    workImages: repo.listWorkImages(db, formId)
  };
}

function createEvaluationForm(payload, actor, reqMeta) {
  const p = payload || {};
  const db = repo.loadStore();

  const evaluateeUid = actor.role === 'admin' && p.evaluateeUid
    ? String(p.evaluateeUid)
    : actor.uid;
  const evaluatee = db.users.find(user => user.uid === evaluateeUid);
  if (!evaluatee) throw createError(404, 'ไม่พบข้อมูลผู้รับการประเมิน');

  const part1 = validatePart1({
    ...p,
    department: p.department || evaluatee.department
  });

  const defaults = weights();
  const now = Date.now();
  const form = {
    id: createId('evf'),
    evaluateeUid,
    evaluateeName: evaluatee.fullName,
    position: part1.position,
    positionType: part1.positionType,
    positionLevel: part1.positionLevel,
    department: part1.department,
    evaluationRound: part1.evaluationRound,
    fiscalYear: part1.fiscalYear,
    evaluatorName: part1.evaluatorName,
    evaluatorPosition: part1.evaluatorPosition,
    component1Score: null,
    component1Weight: defaults.achievement,
    component2Score: null,
    component2Weight: defaults.behavior,
    totalWeight: 100,
    totalScore: null,
    performanceLevel: null,
    acknowledgementStatus: 'pending',
    acknowledgedAt: null,
    refusalReason: null,
    witnessName: null,
    supervisorOpinionStatus: 'pending',
    supervisorOpinionDetail: null,
    supervisorOpinionDate: null,
    sourceType: p.sourceType === 'pdf_upload' ? 'pdf_upload' : 'web',
    status: 'submitted',
    createdByUid: actor.uid,
    createdAt: now,
    updatedAt: now
  };

  db.evaluation_forms.unshift(form);

  const log = buildAuditLog({
    actor,
    actionType: 'CREATE_EVALUATION_FORM',
    actionLabel: `สร้างแบบประเมินผลการปฏิบัติราชการ (แบบที่ ๓) ของ ${form.evaluateeName} รอบที่ ${form.evaluationRound}/${form.fiscalYear}`,
    details: {
      evaluationFormId: form.id,
      evaluateeUid,
      evaluationRound: form.evaluationRound,
      fiscalYear: form.fiscalYear,
      sourceType: form.sourceType
    },
    reqMeta
  });
  db.audit_logs.unshift(log);
  repo.saveStore(db);

  notifyAdmins(
    'evaluation_form.submitted',
    `${actor.fullName} ส่งแบบประเมิน (แบบที่ ๓) ของ ${form.evaluateeName} รอบที่ ${form.evaluationRound}/${form.fiscalYear}`
  );

  return { form: decorateForm(db, form), log };
}

function updateEvaluationForm(formId, payload, actor, reqMeta) {
  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  assertCanEditPart1(actor, form);

  if (form.status === 'acknowledged') {
    throw createError(400, 'แบบประเมินนี้รับทราบผลแล้ว ไม่สามารถแก้ไขได้');
  }

  const part1 = validatePart1(payload || {});
  form.position = part1.position;
  form.positionType = part1.positionType;
  form.positionLevel = part1.positionLevel;
  form.department = part1.department;
  form.evaluationRound = part1.evaluationRound;
  form.fiscalYear = part1.fiscalYear;
  form.evaluatorName = part1.evaluatorName;
  form.evaluatorPosition = part1.evaluatorPosition;
  if (payload && (payload.sourceType === 'web' || payload.sourceType === 'pdf_upload')) {
    form.sourceType = payload.sourceType;
  }
  form.updatedAt = Date.now();

  const log = buildAuditLog({
    actor,
    actionType: 'UPDATE_EVALUATION_FORM',
    actionLabel: `แก้ไขข้อมูลส่วนที่ 1 ของแบบประเมิน (แบบที่ ๓) ของ ${form.evaluateeName}`,
    details: { evaluationFormId: form.id, evaluationRound: form.evaluationRound, fiscalYear: form.fiscalYear },
    reqMeta
  });
  db.audit_logs.unshift(log);
  repo.saveStore(db);

  return { form: decorateForm(db, form), log };
}

function reviewEvaluationForm(formId, payload, actor, reqMeta) {
  assertAdmin(actor);
  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  const p = payload || {};

  const toScore = (value, label) => {
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      throw createError(400, `${label} ต้องเป็นตัวเลขระหว่าง 0 ถึง 100`);
    }
    return Number(num.toFixed(2));
  };

  const component1Score = toScore(p.component1Score, 'คะแนนองค์ประกอบที่ 1 (ผลสัมฤทธิ์ของงาน)');
  const component2Score = toScore(p.component2Score, 'คะแนนองค์ประกอบที่ 2 (พฤติกรรมการปฏิบัติราชการ)');

  const defaults = weights();
  const component1Weight = p.component1Weight !== undefined ? Number(p.component1Weight) : defaults.achievement;
  const component2Weight = p.component2Weight !== undefined ? Number(p.component2Weight) : defaults.behavior;
  if (!Number.isFinite(component1Weight) || !Number.isFinite(component2Weight) ||
    component1Weight < 0 || component2Weight < 0) {
    throw createError(400, 'น้ำหนักคะแนน (ข) ต้องเป็นตัวเลขที่ไม่ติดลบ');
  }

  const totalWeight = Number((component1Weight + component2Weight).toFixed(2));
  if (Math.abs(totalWeight - 100) > 0.001) {
    throw createError(400, `น้ำหนักรวมของทั้งสององค์ประกอบต้องเท่ากับ 100 (ปัจจุบัน ${totalWeight})`);
  }

  const totalScore = Number(
    ((component1Score * component1Weight + component2Score * component2Weight) / 100).toFixed(2)
  );

  let performanceLevel = resolvePerformanceLevel(totalScore);
  if (p.performanceLevel !== undefined && p.performanceLevel !== null && p.performanceLevel !== '') {
    if (!isKnownPerformanceLevel(p.performanceLevel)) {
      throw createError(400, 'ระดับผลการประเมินที่เลือกไม่ถูกต้อง');
    }
    performanceLevel = p.performanceLevel;
  }

  form.component1Score = component1Score;
  form.component1Weight = component1Weight;
  form.component2Score = component2Score;
  form.component2Weight = component2Weight;
  form.totalWeight = totalWeight;
  form.totalScore = totalScore;
  form.performanceLevel = performanceLevel;
  form.status = 'admin_reviewed';
  form.updatedAt = Date.now();

  const log = buildAuditLog({
    actor,
    actionType: 'ADMIN_REVIEW_EVALUATION_FORM',
    actionLabel: `บันทึกผลการประเมิน (แบบที่ ๓) ของ ${form.evaluateeName}: รวม ${totalScore} คะแนน`,
    details: {
      evaluationFormId: form.id,
      component1Score,
      component1Weight,
      component2Score,
      component2Weight,
      totalWeight,
      totalScore,
      performanceLevel
    },
    reqMeta
  });
  db.audit_logs.unshift(log);
  repo.saveStore(db);

  return { form: decorateForm(db, form), log };
}

function updateAcknowledgement(formId, payload, actor, reqMeta) {
  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  const p = payload || {};

  const isOwner = canManageOwn(actor, form);
  if (!isOwner && actor.role !== 'admin') {
    throw createError(403, 'เฉพาะเจ้าของแบบประเมินหรือผู้ดูแลระบบเท่านั้นที่บันทึกการรับทราบผลได้');
  }
  if (form.status === 'submitted' && actor.role !== 'admin') {
    throw createError(400, 'ยังไม่สามารถรับทราบผลได้ เพราะผู้ประเมินยังไม่บันทึกผลการประเมิน');
  }

  const decision = p.status === 'refused' ? 'refused' : 'acknowledged';
  form.acknowledgementStatus = decision;
  form.acknowledgedAt = Date.now();

  if (decision === 'refused') {
    form.refusalReason = requireString(p.refusalReason, 'เหตุผลที่ไม่ลงนาม', 500);
    form.witnessName = requireString(p.witnessName, 'ชื่อพยาน', 150);
  } else {
    form.refusalReason = null;
    form.witnessName = null;
  }
  form.status = 'acknowledged';
  form.updatedAt = Date.now();

  const log = buildAuditLog({
    actor,
    actionType: 'ACKNOWLEDGE_EVALUATION_FORM',
    actionLabel: decision === 'refused'
      ? `บันทึกกรณีไม่ลงนามรับทราบผล (แบบที่ ๓) ของ ${form.evaluateeName}`
      : `บันทึกการรับทราบผลการประเมิน (แบบที่ ๓) ของ ${form.evaluateeName}`,
    details: {
      evaluationFormId: form.id,
      acknowledgementStatus: decision,
      refusalReason: form.refusalReason,
      witnessName: form.witnessName
    },
    reqMeta
  });
  db.audit_logs.unshift(log);
  repo.saveStore(db);

  return { form: decorateForm(db, form), log };
}

function updateSupervisorOpinion(formId, payload, actor, reqMeta) {
  assertAdmin(actor);
  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  const p = payload || {};

  const decision = p.status === 'disagree' ? 'disagree' : 'agree';
  form.supervisorOpinionStatus = decision;
  form.supervisorOpinionDetail = decision === 'disagree'
    ? requireString(p.detail, 'รายละเอียดความเห็นที่ต่าง', 1000)
    : (typeof p.detail === 'string' && p.detail.trim() ? p.detail.trim().slice(0, 1000) : null);
  form.supervisorOpinionDate = p.date ? Number(p.date) : Date.now();
  form.updatedAt = Date.now();

  const log = buildAuditLog({
    actor,
    actionType: 'SUBMIT_SUPERVISOR_OPINION',
    actionLabel: decision === 'disagree'
      ? `บันทึกความเห็นผู้บังคับบัญชา (มีความเห็นต่าง) ของ ${form.evaluateeName}`
      : `บันทึกความเห็นผู้บังคับบัญชา (เห็นด้วย) ของ ${form.evaluateeName}`,
    details: {
      evaluationFormId: form.id,
      supervisorOpinionStatus: decision,
      supervisorOpinionDetail: form.supervisorOpinionDetail
    },
    reqMeta
  });
  db.audit_logs.unshift(log);
  repo.saveStore(db);

  return { form: decorateForm(db, form), log };
}

function addDevelopmentPlan(formId, payload, actor, reqMeta) {
  assertAdmin(actor);
  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  const p = payload || {};

  const plan = {
    id: createId('plan'),
    evaluationFormId: formId,
    knowledge: requireString(p.knowledge, 'ความรู้/ทักษะ/สมรรถนะที่ต้องพัฒนา', 500),
    developmentMethod: requireString(p.developmentMethod, 'วิธีการพัฒนา', 500),
    timeframe: requireString(p.timeframe, 'ช่วงเวลาที่ต้องการการพัฒนา', 200),
    sortOrder: repo.countDevelopmentPlans(db, formId) + 1,
    createdAt: Date.now()
  };
  db.evaluation_development_plans.push(plan);
  form.updatedAt = Date.now();

  const log = buildAuditLog({
    actor,
    actionType: 'UPDATE_EVALUATION_FORM',
    actionLabel: `เพิ่มแผนพัฒนารายบุคคล (แบบที่ ๓) ของ ${form.evaluateeName}`,
    details: { evaluationFormId: form.id, planId: plan.id, knowledge: plan.knowledge },
    reqMeta
  });
  db.audit_logs.unshift(log);
  repo.saveStore(db);

  return { plan, plans: repo.listDevelopmentPlans(db, formId), log };
}

function deleteDevelopmentPlan(formId, planId, actor, reqMeta) {
  assertAdmin(actor);
  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  const plan = repo.listDevelopmentPlans(db, formId).find(item => item.id === planId);
  if (!plan) throw createError(404, 'ไม่พบแผนพัฒนารายการนี้');

  repo.removeDevelopmentPlan(db, planId);
  form.updatedAt = Date.now();

  const log = buildAuditLog({
    actor,
    actionType: 'UPDATE_EVALUATION_FORM',
    actionLabel: `ลบแผนพัฒนารายบุคคล (แบบที่ ๓) ของ ${form.evaluateeName}`,
    details: { evaluationFormId: form.id, planId, knowledge: plan.knowledge },
    reqMeta
  });
  db.audit_logs.unshift(log);
  repo.saveStore(db);

  return { plans: repo.listDevelopmentPlans(db, formId), log };
}

function assertCanAttach(actor, form) {
  if (!canManageOwn(actor, form) && actor.role !== 'admin') {
    throw createError(403, 'ไม่มีสิทธิ์แนบไฟล์กับแบบประเมินนี้');
  }
}

function addDocument(formId, file, actor, reqMeta) {
  if (!file) throw createError(400, 'กรุณาเลือกไฟล์เอกสาร PDF ที่ต้องการอัปโหลด');

  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  assertCanAttach(actor, form);

  const now = Date.now();
  const record = {
    id: createId('doc'),
    evaluationFormId: formId,
    originalName: String(file.originalname || 'document.pdf'),
    storedName: file.filename,
    mimeType: file.mimetype,
    sizeBytes: file.size,
    relativePath: repo.toRelativePath(file.path),
    uploadedByUid: actor.uid,
    createdAt: now
  };
  db.evaluation_documents.push(record);
  form.updatedAt = now;

  const log = buildAuditLog({
    actor,
    actionType: 'UPLOAD_EVALUATION_DOCUMENT',
    actionLabel: `อัปโหลดเอกสารแบบประเมิน (PDF) ของ ${form.evaluateeName}: ${record.originalName}`,
    details: { evaluationFormId: form.id, documentId: record.id, sizeBytes: record.sizeBytes },
    reqMeta
  });
  db.audit_logs.unshift(log);
  repo.saveStore(db);

  notifyAdmins(
    'evaluation_document.uploaded',
    `${actor.fullName} อัปโหลดเอกสารแบบประเมิน (PDF) ของ ${form.evaluateeName}`
  );

  return { document: record, log };
}

function addWorkImages(formId, files, actor, reqMeta) {
  const list = Array.isArray(files) ? files.filter(Boolean) : [];
  if (!list.length) throw createError(400, 'กรุณาเลือกภาพผลงาน (.jpg) ที่ต้องการอัปโหลด');

  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  assertCanAttach(actor, form);

  const maxImages = Number(rules.evaluation.maxImagesPerForm) || 10;
  const currentCount = repo.countWorkImages(db, formId);
  if (currentCount + list.length > maxImages) {
    throw createError(400, `อัปโหลดภาพผลงานได้ไม่เกินฟอร์มละ ${maxImages} ภาพ (ปัจจุบัน ${currentCount} ภาพ)`);
  }

  const now = Date.now();
  const records = list.map(file => ({
    id: createId('img'),
    evaluationFormId: formId,
    originalName: String(file.originalname || 'work-image.jpg'),
    storedName: file.filename,
    mimeType: file.mimetype,
    sizeBytes: file.size,
    relativePath: repo.toRelativePath(file.path),
    caption: null,
    uploadedByUid: actor.uid,
    createdAt: now
  }));

  db.evaluation_work_images.push(...records);
  form.updatedAt = now;

  const log = buildAuditLog({
    actor,
    actionType: 'UPLOAD_WORK_IMAGE',
    actionLabel: `อัปโหลดภาพผลงาน (${records.length} ภาพ) ของ ${form.evaluateeName}`,
    details: {
      evaluationFormId: form.id,
      imageIds: records.map(record => record.id)
    },
    reqMeta
  });
  db.audit_logs.unshift(log);
  repo.saveStore(db);

  notifyAdmins(
    'evaluation_work_image.uploaded',
    `${actor.fullName} อัปโหลดภาพผลงาน ${records.length} ภาพของ ${form.evaluateeName}`
  );

  return { images: records, log };
}

function deleteWorkImage(formId, imageId, actor, reqMeta) {
  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  const image = repo.listWorkImages(db, formId).find(item => item.id === imageId);
  if (!image) throw createError(404, 'ไม่พบภาพผลงานรายการนี้');

  if (!canManageOwn(actor, form) && actor.role !== 'admin') {
    throw createError(403, 'ไม่มีสิทธิ์ลบภาพผลงานนี้');
  }

  repo.removeWorkImage(db, imageId);
  repo.safeUnlink(image.relativePath);
  form.updatedAt = Date.now();

  const log = buildAuditLog({
    actor,
    actionType: 'DELETE_WORK_IMAGE',
    actionLabel: `ลบภาพผลงานของ ${form.evaluateeName}: ${image.originalName}`,
    details: { evaluationFormId: form.id, imageId, storedName: image.storedName },
    reqMeta
  });
  db.audit_logs.unshift(log);
  repo.saveStore(db);

  return { deletedId: imageId, log };
}

function getFileForDownload(formId, fileId, actor) {
  const db = repo.loadStore();
  const form = findFormOrThrow(db, formId);
  assertCanView(actor, form);

  const record = repo.findAttachedFile(db, fileId);
  if (!record || record.evaluationFormId !== formId) {
    throw createError(404, 'ไม่พบไฟล์แนบนี้');
  }

  const absolutePath = repo.resolveAbsolutePath(record.relativePath);
  if (!absolutePath || !fs.existsSync(absolutePath)) {
    throw createError(404, 'ไม่พบไฟล์บนเซิร์ฟเวอร์ (อาจถูกลบไปแล้ว)');
  }

  return {
    absolutePath,
    mimeType: record.mimeType,
    originalName: record.originalName,
    kind: (db.evaluation_documents || []).some(doc => doc.id === fileId) ? 'document' : 'image'
  };
}

module.exports = {
  listEvaluationForms,
  getEvaluationForm,
  createEvaluationForm,
  updateEvaluationForm,
  reviewEvaluationForm,
  updateAcknowledgement,
  updateSupervisorOpinion,
  addDevelopmentPlan,
  deleteDevelopmentPlan,
  addDocument,
  addWorkImages,
  deleteWorkImage,
  getFileForDownload,
  getPendingSummary
};
