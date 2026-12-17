// Server-Sent Events (SSE) hub สำหรับแจ้งเตือน Admin แบบเรียลไทม์
// เก็บ client (response stream) ไว้ในหน่วยความจำของโปรเซสเดียว; ถ้าขยายหลาย instance
// ให้เปลี่ยน broadcast() ไปใช้ pub/sub ภายนอก (Redis) โดยที่ interface ด้านนอกไม่เปลี่ยน

const clients = new Set();

function registerClient(res) {
  clients.add(res);
}

function removeClient(res) {
  clients.delete(res);
}

function clientCount() {
  return clients.size;
}

// ส่ง event ให้ Admin ทุกคนที่กำลังเชื่อมต่ออยู่
// payload ตัวอย่าง: { type, message, pendingEvaluationForms, pendingTopicRequests }
function broadcast(payload) {
  if (!payload || typeof payload !== 'object') return 0;
  const envelope = { at: Date.now(), ...payload };
  const chunk = `data: ${JSON.stringify(envelope)}\n\n`;
  let delivered = 0;
  for (const res of clients) {
    try {
      res.write(chunk);
      delivered += 1;
    } catch (err) {
      clients.delete(res);
    }
  }
  return delivered;
}

module.exports = {
  registerClient,
  removeClient,
  clientCount,
  broadcast
};
