const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const rules = require('../config/rules');

// โฟลเดอร์เก็บไฟล์จริง (binary) — DB เก็บเฉพาะ metadata/path เท่านั้น
const UPLOAD_ROOT = path.join(__dirname, '..', 'uploads');
const DOCUMENT_DIR = path.join(UPLOAD_ROOT, 'documents');
const WORK_IMAGE_DIR = path.join(UPLOAD_ROOT, 'work-images');
const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

function ensureUploadDirs() {
  [UPLOAD_ROOT, DOCUMENT_DIR, WORK_IMAGE_DIR].forEach(dir => {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  });
}

ensureUploadDirs();

function createError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

const MAX_DOCUMENT_SIZE = Number(rules.evaluation.maxDocumentSizeBytes) || 10485760;
const MAX_IMAGE_SIZE = Number(rules.evaluation.maxImageSizeBytes) || 5242880;
const MAX_IMAGES_PER_FORM = Number(rules.evaluation.maxImagesPerForm) || 10;

const documentStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, DOCUMENT_DIR),
  // ห้ามใช้ชื่อไฟล์เดิมจากผู้ใช้ — สุ่มใหม่เสมอ และบังคับนามสกุล .pdf
  filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.pdf`)
});

const workImageStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, WORK_IMAGE_DIR),
  // บังคับนามสกุล .jpg เสมอ (รับเฉพาะ mime image/jpeg)
  filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.jpg`)
});

const documentUpload = multer({
  storage: documentStorage,
  limits: { fileSize: MAX_DOCUMENT_SIZE, files: 1 },
  fileFilter: (req, file, cb) => {
    const allowed = rules.evaluation.allowedDocumentTypes || ['application/pdf'];
    if (!allowed.includes(file.mimetype)) {
      return cb(createError(400, 'ไฟล์เอกสารแบบประเมินต้องเป็น PDF เท่านั้น'));
    }
    cb(null, true);
  }
});

const workImageUpload = multer({
  storage: workImageStorage,
  limits: { fileSize: MAX_IMAGE_SIZE, files: MAX_IMAGES_PER_FORM },
  fileFilter: (req, file, cb) => {
    const allowed = rules.evaluation.allowedImageTypes || ['image/jpeg'];
    if (!allowed.includes(file.mimetype)) {
      return cb(createError(400, 'ภาพผลงานต้องเป็นไฟล์ JPG/JPEG เท่านั้น'));
    }
    cb(null, true);
  }
});

// แปลงข้อผิดพลาดของ multer ให้เป็น error ที่มี statusCode (400) ตามมาตรฐาน errorHandler
function wrapUpload(multerMiddleware) {
  return (req, res, next) => {
    multerMiddleware(req, res, err => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(createError(400, 'ขนาดไฟล์เกินขีดจำกัดที่อนุญาต'));
      }
      if (err.code === 'LIMIT_FILE_COUNT') {
        return next(createError(400, `อัปโหลดได้ครั้งละไม่เกิน ${MAX_IMAGES_PER_FORM} ไฟล์`));
      }
      if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(createError(400, 'ไม่รู้จักฟิลด์ไฟล์ที่อัปโหลด'));
      }
      next(err.statusCode ? err : createError(400, err.message || 'การอัปโหลดไฟล์ล้มเหลว'));
    });
  };
}

module.exports = {
  UPLOAD_ROOT,
  DOCUMENT_DIR,
  WORK_IMAGE_DIR,
  PROJECT_ROOT,
  ensureUploadDirs,
  maxDocumentSize: MAX_DOCUMENT_SIZE,
  maxImageSize: MAX_IMAGE_SIZE,
  maxImagesPerForm: MAX_IMAGES_PER_FORM,
  documentUpload: wrapUpload(documentUpload.single('document')),
  workImageUpload: wrapUpload(workImageUpload.array('images', MAX_IMAGES_PER_FORM))
};
