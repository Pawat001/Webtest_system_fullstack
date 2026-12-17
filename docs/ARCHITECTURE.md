# ARCHITECTURE.md — สถาปัตยกรรมระบบ Evaluation & Audit Log

> เอกสารนี้บรรยายสถาปัตยกรรมจริงของโปรเจกต์ ณ สถานะปัจจุบัน (~10% MVP) พร้อมแผนขยายที่ปลอดภัย
> กฎการทำงานของ AI อ่านที่ [../AI_CONTEXT.md](../AI_CONTEXT.md) • ผังโฟลเดอร์ที่ [DIRECTORY_PLAN.md](DIRECTORY_PLAN.md)

---

## 1. ภาพรวม (High-Level)

```
Browser (vanilla JS + Tailwind CDN + Chart.js + Lucide)
        │  fetch(sessionStorage token)  Authorization: Bearer <token>
        ▼
Express app  (backend/server.js)
        │  express.json (limit 1MB) + static(frontend/)
        ▼
Routes  (backend/routes/api.js)  ── middleware ──▶  requireAuth / requireAdmin
        ▼
Controllers (backend/controllers/systemController.js)   [รับ/ตอบ HTTP เท่านั้น]
        ▼
Services (backend/services/systemService.js)            [business logic + validation]
        ▼
Repositories (backend/repositories/jsonStore.js)        [readStore / writeStore]
        ▼
Storage: backend/data/database.json   (อนาคต: SQL ตาม backend/database/schema.sql)
```

- Frontend เป็น SPAs หน้าเดียวสลับ 4 แท็บ ไม่มี build step
- Backend เป็น CommonJS (require/module.exports) ลําดับชั้น Routes -> Controllers -> Services -> Repositories

---

## 2. การไหลของคำขอ (Request Flow) ตัวอย่าง

**Login**
1. `POST /api/auth/login { email, password, role }`
2. `systemController.login` -> `systemService.loginUser`
3. service ตรวจ email/password (scrypt verify) + role ต้องตรงบัญชี
4. สร้าง token -> เก็บ `tokenHash` (sha256) + `expiresAt` ใน `db.sessions`
5. เขียน audit log `LOGIN` -> ตอบ `{ user, token, log }`

**เรียก endpoint ที่ต้องล็อกอิน**
1. Client แนบ `Authorization: Bearer <token>`
2. `attachCurrentUser` (routes-level `router.use`) -> hash token -> หา session ที่ยังไม่หมดอายุ -> `req.currentUser`
3. `requireAuth` / `requireAdmin` ตรวจสิทธิ์
4. controller -> service -> repository

**Bootstrap ตอนสตาร์ท (server.js)**
`ensureDatabaseFile()` (สร้างไฟล์/seed ถ้ายังไม่มี) -> `ensureBootstrapAdminAccount()` (สร้าง Admin ครั้งแรกถ้ายังไม่มี Admin ที่ Active)

---

## 3. REST API (จาก backend/routes/api.js จริง)

| Method | Path | สิทธิ์ | Controller |
|---|---|---|---|
| GET | `/api/health` | public | `healthCheck` |
| GET | `/api/system-rules` | public | `getSystemRules` |
| POST | `/api/auth/login` | public | `login` |
| POST | `/api/auth/logout` | auth | `logout` |
| GET | `/api/users` | admin | `listUsers` |
| POST | `/api/users` | admin | `createUser` |
| PUT | `/api/users/:uid/account` | admin | `updateUserAccount` |
| DELETE | `/api/users/:uid/account` | admin | `deleteUserAccount` |
| PUT | `/api/users/:uid` | auth | `updateProfile` |
| GET | `/api/topics` | public | `listTopics` |
| POST | `/api/topics` | admin | `addTopic` |
| PUT | `/api/topics/:id` | admin | `editTopic` |
| DELETE | `/api/topics/:id` | admin | `removeTopic` |
| GET | `/api/topic-requests` | auth | `getTopicRequests` |
| POST | `/api/topic-requests` | auth | `submitTopicRequest` |
| POST | `/api/topic-requests/:id/review` | admin | `handleTopicRequestReview` |
| GET | `/api/data` | auth | `getData` |
| POST | `/api/evaluations` | auth | `createEvaluation` |
| DELETE | `/api/evaluations` | admin | `resetEvaluations` |
| POST | `/api/reports/export-log` | auth | `logReportExport` |

> หมายเหตุ: `GET /api/topics`, `/api/health`, `/api/system-rules` เป็น public เพราะหน้า login ต้องเรียกก่อนล็อกอิน (เป็นข้อกำหนดที่ตั้งใจ)

### 3.1 REST API — แบบประเมินผลการปฏิบัติราชการ (แบบที่ ๓)

> สถานะ: **implement แล้ว** — โค้ดจริงอยู่ที่ [../backend/routes/evaluationFormRoutes.js](../backend/routes/evaluationFormRoutes.js), [../backend/controllers/evaluationFormController.js](../backend/controllers/evaluationFormController.js) และ [../backend/services/evaluationFormService.js](../backend/services/evaluationFormService.js); UI อยู่ที่ [../frontend/js/evaluationForm.js](../frontend/js/evaluationForm.js)

| Method | Path | สิทธิ์ | หน้าที่ |
|---|---|---|---|
| GET | `/api/evaluation-forms` | auth | รายการฟอร์ม (User เห็นของตัวเอง, Admin เห็นทั้งหมด) |
| POST | `/api/evaluation-forms` | auth | สร้างฟอร์ม (User กรอกส่วนที่ 1 / หรือสร้างเป็นการอัปโหลด PDF) |
| GET | `/api/evaluation-forms/:id` | auth | รายละเอียดฟอร์ม + แผนพัฒนา + ไฟล์แนบ (ตรวจเจ้าของ/Admin) |
| PUT | `/api/evaluation-forms/:id` | auth | แก้ส่วนที่ 1 (เจ้าของ) |
| POST | `/api/evaluation-forms/:id/review` | **admin** | กรอก/ยืนยันส่วนที่ 2 + ระดับผล (คำนวณคะแนน) |
| PUT | `/api/evaluation-forms/:id/acknowledgement` | auth | ส่วนที่ 4: User ยืนยันรับทราบ / Admin บันทึกกรณีไม่ลงนาม+พยาน |
| PUT | `/api/evaluation-forms/:id/supervisor-opinion` | **admin** | ส่วนที่ 5: ความเห็นผู้บังคับบัญชา |
| POST | `/api/evaluation-forms/:id/plans` | **admin** | เพิ่มแผนพัฒนา (ส่วนที่ 3) |
| DELETE | `/api/evaluation-forms/:id/plans/:planId` | **admin** | ลบแผนพัฒนา |
| POST | `/api/evaluation-forms/:id/document` | auth | อัปโหลดเอกสาร PDF (multipart) |
| POST | `/api/evaluation-forms/:id/images` | auth | อัปโหลดภาพผลงาน `.jpg` (multipart) |
| DELETE | `/api/evaluation-forms/:id/images/:imageId` | auth | ลบภาพผลงาน (เจ้าของ/Admin) |
| GET | `/api/evaluation-forms/pending-summary` | auth | สรุปจำนวนรายการรอตรวจ (ใช้กับ badge ของ Admin) |
| GET | `/api/notifications/stream` | **admin** | SSE สตรีมแจ้งเตือนเรียลไทม์ (EventSource รับ token ผ่าน `?token=`) |
| GET | `/api/evaluation-forms/:id/files/:fileId` | auth | ดาวน์โหลด/ดูไฟล์แนบ (ตรวจสิทธิ์ ไม่เสิร์ฟแบบ static เปิด) |

---

## 4. กฎ Runtime (system-rules.md + rules.js)

- แหล่งความจริง: [../backend/config/system-rules.md](../backend/config/system-rules.md) — แอปอ่าน **JSON block** ตอน startup
- ตัวโหลด/ตรวจสอบ: [../backend/config/rules.js](../backend/config/rules.js) — ตรวจรูปแบบ + ช่วงค่า แล้ว `Object.freeze`
- ถ้าไฟล์ผิด/ค่าไม่ผ่าน -> throw และเซิร์ฟเวอร์ไม่เริ่ม (fail-fast, ไม่ fallback)
- ฝั่ง client ดึงค่าที่เปิดเผยได้ผ่าน `GET /api/system-rules` (`getPublicSystemRules`) มาปรับ UI (ความยาวรหัสผ่าน, คำยืนยัน reset, ช่วงคะแนน ฯลฯ)

รายละเอียดเงื่อนไขครบดูได้ที่ [../AI_CONTEXT.md](../AI_CONTEXT.md) หัวข้อ 3.1

---

## 5. โมเดลความปลอดภัย (Security Model)

| ประเด็น | กลไกจริง |
|---|---|
| Hash รหัสผ่าน | `crypto.scryptSync` (salt 16 bytes, key 64) รูปแบบ `scrypt$salt$hash` |
| ตรวจรหัสผ่าน | `crypto.timingSafeEqual` |
| Session | token 32 bytes hex สุ่ม, เก็บเป็น sha256 hash, มี `expiresAt` |
| ส่ง token | `Authorization: Bearer <token>` ตรวจใน `attachCurrentUser` |
| RBAC | `requireAuth` / `requireAdmin` |
| Admin คนสุดท้าย | `protectLastActiveAdmin` — ห้ามลบ/ปิด/ลดสิทธิ์ถ้าเหลือคนเดียว |
| Self-protection | Admin ห้ามลดสิทธิ์/ปิด/ลบบัญชีตัวเอง |
| ยกเลิก session | เมื่อเปลี่ยนรหัสผ่าน/role/isActive (คง session ของ actor ถ้า token เดิม) และลบบัญชี = ลบ session |
| Audit log | สร้างทุก action หลัก, เก็บแม้ลบข้อมูล/reset |
| ความลับ | `.env` + `backend/data/database.json` ถูก ignore |

---

## 6. โมเดลข้อมูล (Data Model) และ Mapping JSON <-> SQL

ที่เก็บปัจจุบันคือ JSON ก้อนเดียว (`backend/data/database.json`) โครงสร้างหลัก:
`meta`, `users`, `sessions`, `topics`, `topic_requests`, `evaluations`, `audit_logs`

### 6.1 รูปร่างข้อมูลจริง (camelCase, จาก systemService.js)

- **user**: `uid, fullName, department, email, passwordHash, role, isActive, photoURL, createdAt, updatedAt, lastActive`
- **session**: `tokenHash, uid, createdAt, expiresAt`
- **topic**: `id, label, desc, selected, score, sortOrder, createdAt, updatedAt`
- **topic_request**: `id, label, desc, selected, requestedByUid, requestedByName, department, status, reviewedByUid, reviewedByName, reviewNote, reviewedAt, createdAt`
- **evaluation**: `id, uid, evaluatorName, department, evaluatorRole, items[{topicId,topicLabel,score}], totalScore, averageScore, topicCount, comment, createdAt, clientTimestamp`
- **audit_log**: `id, uid, fullName, department, role, email, actionType, actionLabel, details, ipAddress, userAgent, createdAt, clientTimestamp`

### 6.2 ตารางใน schema.sql (snake_case)

`users`, `auth_sessions`, `evaluation_topics`, `topic_requests`, `evaluations`, `evaluation_items`, `audit_logs`

### 6.3 ตาราง Mapping + ช่องที่ยังไม่ตรง (ต้องแก้ตอนย้าย SQL)

| JSON (service) | SQL (schema.sql) | สถานะ |
|---|---|---|
| `users.uid` | `users.uid` | ตรง |
| `users.fullName` | `users.full_name` | map ชื่อ |
| `users.passwordHash` | `users.password_hash` | map ชื่อ |
| `users.isActive` | `users.is_active` | map ชื่อ |
| `users.lastActive` | `users.last_active_at` | map ชื่อ |
| `users.photoURL` | — | **ขาดคอลัมน์** (เพิ่ม `photo_url`) |
| `sessions.tokenHash` | `auth_sessions.token_hash` | ตรง |
| `topic.desc` | `evaluation_topics.description` | map ชื่อ |
| `topic.selected` | `evaluation_topics.default_selected` | map ชื่อ |
| `topic.score` | `evaluation_topics.default_score` | map ชื่อ |
| — | `evaluation_topics.is_active` | **schema มี แต่ service ไม่ได้ใช้** |
| `topic_request.desc/selected` | `topic_requests.description/default_selected` | map ชื่อ |
| `evaluation.uid` | `evaluations.evaluator_uid` | map ชื่อ |
| `evaluation.evaluatorRole` | — | **ขาดคอลัมน์** (เพิ่ม `evaluator_role`) |
| `evaluation.items[]` (ฝังใน) | `evaluation_items` (แยกตาราง) | **ต้องแตกตาราง** |
| `evaluation.clientTimestamp` | — | **schema ไม่มี** (ตัดหรือเก็บเพิ่ม) |
| `audit_log.uid/fullName/role` | `audit_logs.actor_uid/actor_name/actor_role` | map ชื่อ |
| `audit_log.actionType/actionLabel` | `audit_logs.action_type/action_label` | map ชื่อ |
| `audit_log.details` | `audit_logs.details_json` | map ชื่อ |
| `audit_log.clientTimestamp` | — | **schema ไม่มี** |

### 6.4 คอลเลกชันใหม่สำหรับแบบประเมินแบบที่ ๓ (Form 3)

เก็บเป็น 4 คอลเลกชันแยก (1 คอลเลกชัน = 1 ตาราง เพื่อ mapping ตรงกับ SQL 100%):

**`evaluation_forms` (ตารางหลัก)**
`id, evaluateeUid, evaluateeName, position, positionType, positionLevel, department, evaluationRound,
fiscalYear, evaluatorName, evaluatorPosition, component1Score, component1Weight, component2Score,
component2Weight, totalWeight, totalScore, performanceLevel, acknowledgementStatus, acknowledgedAt,
refusalReason, witnessName, supervisorOpinionStatus, supervisorOpinionDetail, supervisorOpinionDate,
sourceType, status, createdByUid, createdAt, updatedAt`

**`evaluation_development_plans`** (1-to-many กับ form)
`id, evaluationFormId, knowledge, developmentMethod, timeframe, sortOrder, createdAt`

**`evaluation_documents`** (ไฟล์ PDF, 1-to-many กับ form)
`id, evaluationFormId, originalName, storedName, mimeType, sizeBytes, relativePath, uploadedByUid, createdAt`

**`evaluation_work_images`** (ภาพ `.jpg`, 1-to-many กับ form)
`id, evaluationFormId, originalName, storedName, mimeType, sizeBytes, relativePath, caption, uploadedByUid, createdAt`

| JSON field | SQL column | FK/หมายเหตุ |
|---|---|---|
| `evaluation_forms.evaluateeUid` | `evaluation_forms.evaluatee_uid` | FK → `users.uid` |
| `evaluation_forms.createdByUid` | `evaluation_forms.created_by_uid` | FK → `users.uid` |
| `evaluation_development_plans.evaluationFormId` | `evaluation_development_plans.evaluation_form_id` | FK → `evaluation_forms.id` (ON DELETE CASCADE) |
| `evaluation_documents.evaluationFormId` | `evaluation_documents.evaluation_form_id` | FK → `evaluation_forms.id` (ON DELETE CASCADE) |
| `evaluation_documents.uploadedByUid` | `evaluation_documents.uploaded_by_uid` | FK → `users.uid` |
| `evaluation_work_images.evaluationFormId` | `evaluation_work_images.evaluation_form_id` | FK → `evaluation_forms.id` (ON DELETE CASCADE) |
| `evaluation_work_images.uploadedByUid` | `evaluation_work_images.uploaded_by_uid` | FK → `users.uid` |

> ไฟล์จริง (binary) อยู่บน disk ที่ `backend/uploads/documents/` และ `backend/uploads/work-images/` — DB เก็บเฉพาะ `relative_path` + metadata

**ความเป็นเจ้าของระดับฟิลด์ (RBAC):** ฟิลด์ส่วนที่ 1 + ไฟล์แนบ = User เจ้าของเขียนได้; ฟิลด์ส่วนที่ 2/3/5 (`component*`, `total*`, `performanceLevel`, แผนพัฒนา, `supervisorOpinion*`) = **Admin เท่านั้น**; ส่วนที่ 4 = User ยืนยันของตัวเองได้ / Admin บันทึกกรณีพิเศษ

ดูรายละเอียด DDL/Data Type/ความสัมพันธ์ครบที่ [DATABASE_MIGRATION_GUIDE.md](DATABASE_MIGRATION_GUIDE.md)

---

## 7. กลยุทธ์การจัดเก็บข้อมูล & แผนย้าย SQL

**ปัจจุบัน**: JSON adapter + atomic write (`writeStore` เขียนไฟล์ `.tmp` แล้ว `renameSync`)

**เป้าหมาย**: ย้ายไป SQL โดยไม่กระทบ business logic ผ่าน Repository Pattern

ขั้นตอนแนะนำ (ทำได้แบบค่อยเป็นค่อยไป):
1. ~~เพิ่ม `photo_url` และ `evaluator_role` ใน `schema.sql`~~ (ทำแล้ว) + ตัดสินใจเรื่อง `clientTimestamp`
2. เพิ่ม 4 ตารางของแบบที่ ๓ ใน `schema.sql` แล้ว (`evaluation_forms`, `evaluation_development_plans`, `evaluation_documents`, `evaluation_work_images`) และ scaffold คอลเลกชันใน `jsonStore.js` + `database.json` แล้ว
3. สร้าง `backend/repositories/sql/` แยก module ต่อโดเมน mapper JSON<->row ให้ครบตามตาราง 6.3 และ 6.4
4. ทำให้ repository เป็น **async** และปรับ service ทั้งหมดให้ `await` (ปัจจุบัน sync)
5. เลือก driver ตาม `env.dbDriver` ใน `config/env.js` (ตอนนี้ค่าอื่นนอกจาก json ยังไม่เชื่อม)
6. เขียน migration ครั้งแรกด้วยโครงสร้างจาก `schema.sql` + seed topics จาก `DEFAULT_TOPICS`
7. ทดสอบ parity: ผลลัพธ์จาก JSON และ SQL ต้องเหมือนกันก่อนสลับ `DB_DRIVER`

---

## 8. Known Gaps & Recommendations (ข้อเสนอแนะ)

### 8.1 ปัญหาเชิงความถูกต้อง/ความปลอดภัย (ควรแก้ก่อนขยาย)
1. **`GET /api/data` คืน `audit_logs` ทั้งหมดให้ทุก role** — `getDashboardData` กรองเฉพาะ `topic_requests` ตาม role แต่ไม่กรอง audit log
   → แนะนำ: จำกัด audit log ให้ Admin เห็นทั้งหมด ส่วน User เห็นเฉพาะของตัวเอง (หรือค่าเริ่มต้นให้ Admin เท่านั้น) และให้ frontend กรองเพิ่ม
2. **`POST /api/evaluations` เชื่อ `topicLabel` จาก client** และสร้าง `topicId` เองถ้าไม่ส่งมา → เสี่ยงข้อมูลไม่ตรงกับหัวข้อจริง
   → แนะนำ: ให้ service resolve จาก `topicId` ที่มีใน `db.topics` แล้วดึง `label` จากฝั่งเซิร์ฟเวอร์
3. **`updateUserProfile` ลง audit ด้วย actor = เจ้าของโปรไฟล์** แม้ Admin เป็นคนแก้ → actor ใน log คลาดเคลื่อน
   → แนะนำ: ใช้ `actor` (ผู้ทำจริง) และใส่ `details.targetUid`

### 8.2 หนี้เทคนิคเชิงโครงสร้าง
4. **ไฟล์ service เดียวจบ (~838 บรรทัด)** → แยกเป็น module ต่อโดเมน (`auth`, `users`, `topics`, `topicRequests`, `evaluations`, `reports/services`)
5. **dead code**: `frontend/app.js` (รุ่นเก่า) ไม่ถูกอ้างอิง — ย้ายไป `legacy/` แล้ว (ดู [DIRECTORY_PLAN.md](DIRECTORY_PLAN.md))
6. **dependency ไม่ได้ใช้**: `cloudflare`, `tunnel` ใน `package.json` ไม่มีการเรียกในโค้ด (น่าจะเพื่อ tunnel dev server) → ตัดสินใจเก็บเป็น optional devDep หรือลบ
7. ~~**`meta.schemaVersion` ไม่ตรงกัน**: `database.json` = `2.0.0` แต่ seed + package.json = `2.3.0`~~ → แก้แล้ว: ปรับ `meta.schemaVersion` เป็น `3.0.0` ให้ตรงกันทั้ง `database.json` และ seed ใน `jsonStore.js`
8. **ไม่มี test / linter / CI** → แนะนำเพิ่ม test พื้นฐานของ invariants (hash, last-active-admin, reset confirmation) ก่อนเริ่ม rework ใหญ่

### 8.3 ข้อเสนอเชิงฟีเจอร์/กระบวนการ
9. เพิ่ม **pagination/filter ฝั่งเซิร์ฟเวอร์** สำหรับ audit log และ evaluations (ตอนนี้ส่งทั้งหมดใน `GET /api/data`)
10. เพิ่ม **`docs/CHANGELOG.md`** และ **`docs/DATABASE.md`** เมื่อเริ่มย้าย SQL
11. พิจารณา **rate limit + lockout** สำหรับ `/auth/login`
12. พิจารณาเก็บ **`evaluatorRole`** ให้ตรงกับ schema และใช้ในรายงาน

### 8.4 ข้อเสนอเพิ่มเติมสำหรับฟีเจอร์แบบที่ ๓ (สถานะหลัง implement)
13. ~~ต้องเพิ่ม dependency สำหรับ multipart~~ → เพิ่ม `multer ^2.5.0` ใน `package.json` แล้ว (ใช้ใน [../backend/middleware/uploadMiddleware.js](../backend/middleware/uploadMiddleware.js))
14. ~~ห้ามเสิร์ฟ `backend/uploads/` แบบเปิด~~ → เสิร์ฟผ่าน `GET /api/evaluation-forms/:id/files/:fileId` ที่ตรวจสิทธิ์ (owner/Admin) เท่านั้นแล้ว
15. ~~ต้องใส่ `backend/uploads/**` ใน `.gitignore`~~ → ใส่ `backend/uploads/` แล้ว
16. ~~ควรจำกัดขนาดไฟล์และจำนวนรูปต่อฟอร์ม~~ → บังคับผ่าน `system-rules.md`: `maxDocumentSizeBytes` (PDF 10MB), `maxImageSizeBytes` (รูป 5MB), `maxImagesPerForm` (10 ภาพ) — ตรวจทั้ง mimeType และขนาดฝั่งเซิร์ฟเวอร์
17. ~~แนะนำเพิ่ม test ครอบ invariants ใหม่~~ → **ยังคงค้าง**: ควรเพิ่ม test คำนวณ `totalScore`, map `performanceLevel`, และตรวจชนิดไฟล์ (ปัจจุบันยังไม่มี test runner)
18. **หมายเหตุ (ใหม่):** SSE เก็บ client ในหน่วยความจำโปรเซสเดียว — ถ้าขยายหลาย instance ต้องเปลี่ยน `notificationService.broadcast()` ไปใช้ pub/sub ภายนอก (Redis) โดยไม่เปลี่ยน interface

---

## 9. Roadmap (ลำดับที่แนะนำ)

| ลำดับ | งาน | หมายเหตุ |
|---|---|---|
| 1 | เสถียรภาพ/ความถูกต้องข้อ 8.1 | แก้ใน service โดยไม่แตะ invariants |
| 2 | แยก service เป็น module + เพิ่ม test พื้นฐาน | ก่อนแตะ SQL |
| 3 | ย้าย SQL ตามหัวข้อ 7 | ทำหลัง mapper ครบ |
| 4 | เพิ่มฟีเจอร์ใหม่ตาม roadmap ธุรกิจ | ยึดมาตรฐาน Routes->Controllers->Services->Repositories |
