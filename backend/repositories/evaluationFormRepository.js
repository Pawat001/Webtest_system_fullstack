const fs = require('fs');
const path = require('path');
const store = require('./jsonStore');

// root ของโปรเจกต์ (ใช้แปลง relative path <-> absolute path ของไฟล์แนบ)
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function loadStore() {
  return store.readStore();
}

function saveStore(db) {
  store.writeStore(db);
}

function findForm(db, formId) {
  return (db.evaluation_forms || []).find(form => form.id === formId) || null;
}

function listForms(db) {
  return [...(db.evaluation_forms || [])].sort(
    (a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0)
  );
}

function listFormsByUser(db, uid) {
  return listForms(db).filter(
    form => form.evaluateeUid === uid || form.createdByUid === uid
  );
}

function listDevelopmentPlans(db, formId) {
  return (db.evaluation_development_plans || [])
    .filter(plan => plan.evaluationFormId === formId)
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
}

function listDocuments(db, formId) {
  return (db.evaluation_documents || []).filter(doc => doc.evaluationFormId === formId);
}

function listWorkImages(db, formId) {
  return (db.evaluation_work_images || []).filter(img => img.evaluationFormId === formId);
}

function countDevelopmentPlans(db, formId) {
  return (db.evaluation_development_plans || []).filter(p => p.evaluationFormId === formId).length;
}

function countDocuments(db, formId) {
  return (db.evaluation_documents || []).filter(d => d.evaluationFormId === formId).length;
}

function countWorkImages(db, formId) {
  return (db.evaluation_work_images || []).filter(i => i.evaluationFormId === formId).length;
}

function removeDevelopmentPlan(db, planId) {
  db.evaluation_development_plans = (db.evaluation_development_plans || []).filter(
    plan => plan.id !== planId
  );
}

function removeWorkImage(db, imageId) {
  db.evaluation_work_images = (db.evaluation_work_images || []).filter(
    img => img.id !== imageId
  );
}

function findAttachedFile(db, fileId) {
  return (
    (db.evaluation_documents || []).find(doc => doc.id === fileId) ||
    (db.evaluation_work_images || []).find(img => img.id === fileId) ||
    null
  );
}

function countPendingForms(db) {
  return (db.evaluation_forms || []).filter(form => form.status === 'submitted').length;
}

function countPendingTopicRequests(db) {
  return (db.topic_requests || []).filter(req => req.status === 'pending').length;
}

// เก็บ path แบบ relative กับ root โปรเจกต์ (มี "/" คั่น) เพื่อให้ย้ายเครื่องได้
function toRelativePath(absolutePath) {
  return path.relative(PROJECT_ROOT, absolutePath).split(path.sep).join('/');
}

function resolveAbsolutePath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath) return null;
  return path.join(PROJECT_ROOT, relativePath.split('/').join(path.sep));
}

function safeUnlink(relativePath) {
  const absolutePath = resolveAbsolutePath(relativePath);
  if (!absolutePath) return false;
  try {
    if (fs.existsSync(absolutePath)) {
      fs.unlinkSync(absolutePath);
      return true;
    }
  } catch (err) {
    console.error('[Upload Cleanup] ไม่สามารถลบไฟล์ได้:', absolutePath, err.message);
  }
  return false;
}

module.exports = {
  PROJECT_ROOT,
  loadStore,
  saveStore,
  findForm,
  listForms,
  listFormsByUser,
  listDevelopmentPlans,
  listDocuments,
  listWorkImages,
  countDevelopmentPlans,
  countDocuments,
  countWorkImages,
  removeDevelopmentPlan,
  removeWorkImage,
  findAttachedFile,
  countPendingForms,
  countPendingTopicRequests,
  toRelativePath,
  resolveAbsolutePath,
  safeUnlink
};
