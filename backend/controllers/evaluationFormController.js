const fs = require('fs');
const service = require('../services/evaluationFormService');
const notificationService = require('../services/notificationService');

function extractReqMeta(req) {
  return {
    ipAddress: req.ip || (req.socket && req.socket.remoteAddress) || null,
    userAgent: req.get('user-agent') || ''
  };
}

// เมื่อ service ปฏิเสธหลัง multer เขียนไฟล์ลงดิสก์แล้ว ต้องลบไฟล์ทิ้งไม่ให้ค้าง
function cleanupUploadedFiles(req) {
  const files = [];
  if (req.file) files.push(req.file);
  if (Array.isArray(req.files)) files.push(...req.files);
  files.forEach(file => {
    if (file && file.path) {
      try {
        fs.unlinkSync(file.path);
      } catch (_) {
        /* ไม่สนใจ: ไฟล์อาจถูกลบไปแล้ว */
      }
    }
  });
}

function listForms(req, res, next) {
  try {
    res.json(service.listEvaluationForms(req.currentUser));
  } catch (err) {
    next(err);
  }
}

function getForm(req, res, next) {
  try {
    res.json(service.getEvaluationForm(req.params.id, req.currentUser));
  } catch (err) {
    next(err);
  }
}

function createForm(req, res, next) {
  try {
    res.status(201).json(service.createEvaluationForm(req.body || {}, req.currentUser, extractReqMeta(req)));
  } catch (err) {
    next(err);
  }
}

function updateForm(req, res, next) {
  try {
    res.json(service.updateEvaluationForm(req.params.id, req.body || {}, req.currentUser, extractReqMeta(req)));
  } catch (err) {
    next(err);
  }
}

function reviewForm(req, res, next) {
  try {
    res.json(service.reviewEvaluationForm(req.params.id, req.body || {}, req.currentUser, extractReqMeta(req)));
  } catch (err) {
    next(err);
  }
}

function updateAcknowledgement(req, res, next) {
  try {
    res.json(service.updateAcknowledgement(req.params.id, req.body || {}, req.currentUser, extractReqMeta(req)));
  } catch (err) {
    next(err);
  }
}

function updateSupervisorOpinion(req, res, next) {
  try {
    res.json(service.updateSupervisorOpinion(req.params.id, req.body || {}, req.currentUser, extractReqMeta(req)));
  } catch (err) {
    next(err);
  }
}

function addPlan(req, res, next) {
  try {
    res.status(201).json(service.addDevelopmentPlan(req.params.id, req.body || {}, req.currentUser, extractReqMeta(req)));
  } catch (err) {
    next(err);
  }
}

function removePlan(req, res, next) {
  try {
    res.json(service.deleteDevelopmentPlan(req.params.id, req.params.planId, req.currentUser, extractReqMeta(req)));
  } catch (err) {
    next(err);
  }
}

function uploadDocument(req, res, next) {
  try {
    const result = service.addDocument(req.params.id, req.file, req.currentUser, extractReqMeta(req));
    res.status(201).json(result);
  } catch (err) {
    cleanupUploadedFiles(req);
    next(err);
  }
}

function uploadImages(req, res, next) {
  try {
    const result = service.addWorkImages(req.params.id, req.files, req.currentUser, extractReqMeta(req));
    res.status(201).json(result);
  } catch (err) {
    cleanupUploadedFiles(req);
    next(err);
  }
}

function removeImage(req, res, next) {
  try {
    res.json(service.deleteWorkImage(req.params.id, req.params.imageId, req.currentUser, extractReqMeta(req)));
  } catch (err) {
    next(err);
  }
}

function downloadFile(req, res, next) {
  try {
    const file = service.getFileForDownload(req.params.id, req.params.fileId, req.currentUser);
    res.setHeader('Content-Type', file.mimeType || 'application/octet-stream');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(file.originalName)}"`
    );
    res.sendFile(file.absolutePath);
  } catch (err) {
    next(err);
  }
}

function pendingSummary(req, res, next) {
  try {
    res.json(service.getPendingSummary());
  } catch (err) {
    next(err);
  }
}

// SSE: สตรีมเหตุการณ์ให้ Admin (badge/toast + รีเฟรชเฉพาะตารางรอตรวจ)
function streamNotifications(req, res) {
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();

  const summary = service.getPendingSummary();
  res.write(`data: ${JSON.stringify({ type: 'snapshot', at: Date.now(), ...summary })}\n\n`);

  notificationService.registerClient(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch (_) {
      /* connection อาจปิดแล้ว */
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    notificationService.removeClient(res);
  });
}

module.exports = {
  listForms,
  getForm,
  createForm,
  updateForm,
  reviewForm,
  updateAcknowledgement,
  updateSupervisorOpinion,
  addPlan,
  removePlan,
  uploadDocument,
  uploadImages,
  removeImage,
  downloadFile,
  pendingSummary,
  streamNotifications
};
