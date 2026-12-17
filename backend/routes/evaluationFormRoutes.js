const express = require('express');
const controller = require('../controllers/evaluationFormController');
const { requireAuth, requireAdmin, attachCurrentUserFromQuery } = require('../middleware/authMiddleware');
const { documentUpload, workImageUpload } = require('../middleware/uploadMiddleware');

const router = express.Router();

// ---- Real-time แจ้งเตือน Admin (SSE) ----
// EventSource ตั้ง Authorization header เองไม่ได้ => ยอมรับ token ผ่าน ?token= เฉพาะเส้นนี้
router.get('/notifications/stream', attachCurrentUserFromQuery, requireAdmin, controller.streamNotifications);

// ---- แบบประเมินผลการปฏิบัติราชการ (แบบที่ ๓) ----
router.get('/evaluation-forms', requireAuth, controller.listForms);
router.post('/evaluation-forms', requireAuth, controller.createForm);
router.get('/evaluation-forms/pending-summary', requireAuth, controller.pendingSummary);
router.get('/evaluation-forms/:id', requireAuth, controller.getForm);
router.put('/evaluation-forms/:id', requireAuth, controller.updateForm);

// ส่วนที่ 2 (สรุปผล/คะแนน) + ส่วนที่ 3 (แผนพัฒนา) + ส่วนที่ 5 (ความเห็นผู้บังคับบัญชา) — Admin เท่านั้น
router.post('/evaluation-forms/:id/review', requireAdmin, controller.reviewForm);
router.put('/evaluation-forms/:id/supervisor-opinion', requireAdmin, controller.updateSupervisorOpinion);
router.post('/evaluation-forms/:id/plans', requireAdmin, controller.addPlan);
router.delete('/evaluation-forms/:id/plans/:planId', requireAdmin, controller.removePlan);

// ส่วนที่ 4 (การรับทราบผล) — User เจ้าของ หรือ Admin บันทึกกรณีพิเศษ
router.put('/evaluation-forms/:id/acknowledgement', requireAuth, controller.updateAcknowledgement);

// ไฟล์แนบ: เอกสาร PDF + ภาพผลงาน .jpg
router.post('/evaluation-forms/:id/document', requireAuth, documentUpload, controller.uploadDocument);
router.post('/evaluation-forms/:id/images', requireAuth, workImageUpload, controller.uploadImages);
router.delete('/evaluation-forms/:id/images/:imageId', requireAuth, controller.removeImage);
router.get('/evaluation-forms/:id/files/:fileId', requireAuth, controller.downloadFile);

module.exports = router;
