const express = require('express');
const controller = require('../controllers/systemController');
const evaluationFormRoutes = require('./evaluationFormRoutes');
const { attachCurrentUser, requireAuth, requireAdmin } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(attachCurrentUser);

router.get('/health', controller.healthCheck);
router.get('/system-rules', controller.getSystemRules);

// Authentication
router.post('/auth/login', controller.login);
router.post('/auth/logout', requireAuth, controller.logout);
router.get('/users', requireAdmin, controller.listUsers);
router.post('/users', requireAdmin, controller.createUser);
router.put('/users/:uid/account', requireAdmin, controller.updateUserAccount);
router.delete('/users/:uid/account', requireAdmin, controller.deleteUserAccount);
router.put('/users/:uid', requireAuth, controller.updateProfile);

// Topics (Admin เพิ่ม/แก้ไข/ลบตรงได้)
router.get('/topics', controller.listTopics);
router.post('/topics', requireAdmin, controller.addTopic);
router.put('/topics/:id', requireAdmin, controller.editTopic);
router.delete('/topics/:id', requireAdmin, controller.removeTopic);

// Topic Approval Requests (User เสนอขอเพิ่ม -> Admin อนุมัติ/ปฏิเสธ)
router.get('/topic-requests', requireAuth, controller.getTopicRequests);
router.post('/topic-requests', requireAuth, controller.submitTopicRequest);
router.post('/topic-requests/:id/review', requireAdmin, controller.handleTopicRequestReview);

// Evaluations, Reset, Reports & Audit Logs
router.get('/data', requireAuth, controller.getData);
router.post('/evaluations', requireAuth, controller.createEvaluation);
router.delete('/evaluations', requireAdmin, controller.resetEvaluations);
router.post('/reports/export-log', requireAuth, controller.logReportExport);

// แบบประเมินผลการปฏิบัติราชการ (แบบที่ ๓) + ไฟล์แนบ + SSE แจ้งเตือน Admin
router.use(evaluationFormRoutes);

module.exports = router;
