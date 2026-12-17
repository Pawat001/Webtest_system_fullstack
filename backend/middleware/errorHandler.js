function notFoundHandler(req, res) {
  res.status(404).json({
    error: `ไม่พบเส้นทาง API ที่ร้องขอ: ${req.method} ${req.originalUrl}`
  });
}

function errorHandler(err, req, res, next) {
  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    console.error('[Server Error]:', err);
  }
  res.status(statusCode).json({
    error: err.message || 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์'
  });
}

module.exports = {
  notFoundHandler,
  errorHandler
};
