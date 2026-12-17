const fs = require('fs');
const path = require('path');
const env = require('../config/env');

const DEFAULT_TOPICS = [
  {
    id: 'topic_service',
    label: 'ด้านการให้บริการและความสุภาพ',
    desc: 'ความเอาใจใส่ ความเต็มใจในการให้บริการ และการสื่อสารที่ชัดเจน',
    selected: true,
    score: 5,
    sortOrder: 1,
    createdAt: Date.now(),
    updatedAt: Date.now()
  },
  {
    id: 'topic_system',
    label: 'ด้านระบบสารสนเทศและความเสถียร',
    desc: 'ความง่ายในการใช้งาน ความถูกต้องของข้อมูล และความเสถียรของระบบ',
    selected: true,
    score: 5,
    sortOrder: 2,
    createdAt: Date.now(),
    updatedAt: Date.now()
  },
  {
    id: 'topic_speed',
    label: 'ด้านความรวดเร็วในการดำเนินงาน',
    desc: 'ระยะเวลาในการตอบสนอง การแก้ไขปัญหา และการส่งมอบงานตรงเวลา',
    selected: true,
    score: 4,
    sortOrder: 3,
    createdAt: Date.now(),
    updatedAt: Date.now()
  },
  {
    id: 'topic_facility',
    label: 'ด้านอุปกรณ์และสถานที่ปฏิบัติงาน',
    desc: 'ความพร้อมของอุปกรณ์ เครื่องมือ และความสะดวกของสถานที่',
    selected: false,
    score: 4,
    sortOrder: 4,
    createdAt: Date.now(),
    updatedAt: Date.now()
  }
];

function ensureDatabaseFile() {
  const dir = path.dirname(env.jsonDbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(env.jsonDbPath)) {
    const seed = {
      meta: {
        schemaVersion: '3.0.0',
        driver: 'json',
        createdAt: Date.now()
      },
      users: [],
      sessions: [],
      topics: DEFAULT_TOPICS,
      topic_requests: [],
      evaluations: [],
      evaluation_forms: [],
      evaluation_development_plans: [],
      evaluation_documents: [],
      evaluation_work_images: [],
      audit_logs: []
    };
    fs.writeFileSync(env.jsonDbPath, JSON.stringify(seed, null, 2), 'utf8');
  }
}

function readStore() {
  // Test mode uses this JSON adapter. For real SQL, replace readStore/writeStore with repository queries
  // using DB_HOST/DB_NAME/DB_USER/DB_PASSWORD from config/env.js and the account/session schema in database/schema.sql.
  ensureDatabaseFile();
  const raw = fs.readFileSync(env.jsonDbPath, 'utf8');
  const parsed = JSON.parse(raw);
  return {
    meta: parsed.meta || { schemaVersion: '3.0.0', driver: 'json' },
    users: Array.isArray(parsed.users) ? parsed.users : [],
    sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    topics: Array.isArray(parsed.topics) ? parsed.topics : DEFAULT_TOPICS,
    topic_requests: Array.isArray(parsed.topic_requests) ? parsed.topic_requests : [],
    evaluations: Array.isArray(parsed.evaluations) ? parsed.evaluations : [],
    evaluation_forms: Array.isArray(parsed.evaluation_forms) ? parsed.evaluation_forms : [],
    evaluation_development_plans: Array.isArray(parsed.evaluation_development_plans)
      ? parsed.evaluation_development_plans
      : [],
    evaluation_documents: Array.isArray(parsed.evaluation_documents) ? parsed.evaluation_documents : [],
    evaluation_work_images: Array.isArray(parsed.evaluation_work_images) ? parsed.evaluation_work_images : [],
    audit_logs: Array.isArray(parsed.audit_logs) ? parsed.audit_logs : []
  };
}

function writeStore(data) {
  ensureDatabaseFile();
  const tempPath = `${env.jsonDbPath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tempPath, env.jsonDbPath);
}

module.exports = {
  ensureDatabaseFile,
  readStore,
  writeStore
};
