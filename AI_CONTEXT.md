# AI_CONTEXT.md — กฎเหล็กและบริบทสำหรับ AI (อ่านก่อนแก้โค้ดทุกครั้ง)

> ไฟล์นี้คือ "สมอง" ของโปรเจกต์ **Evaluation & Audit Log System (RBAC + Approval Workflow + Reset + Document Report)**
> ชื่อแพ็กเกจ: `evaluation-audit-fullstack-rbac` (ปัจจุบัน v2.3.0)
> ทุกอย่างในไฟล์นี้อ้างอิงจาก **ไฟล์/ตัวแปร/กฎจริงในโปรเจกต์** ห้ามสมมติชื่อขึ้นเอง
> เอกสารเชิงลึกเพิ่มเติม: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) • [docs/DIRECTORY_PLAN.md](docs/DIRECTORY_PLAN.md) • [docs/user-guide.md](docs/user-guide.md)

---

## 1. ระบบนี้คืออะไร

ระบบประเมินผลความพึงพอใจ + บันทึก Audit Log แบบแยกชั้น (Frontend + Node.js Express Backend)

- สิทธิ์ 2 ระดับ: `user` และ `admin`
- User เสนอขอเพิ่มหัวข้อประเมิน -> Admin อนุมัติ/ปฏิเสธ (`Approval Workflow`)
- Admin ล้างผลการประเมินทั้งหมดได้ (`Reset Evaluations`) แต่ Audit Log ต้องคงอยู่
- ออกรายงานเอกสาร (พิมพ์/PDF และ Word `.doc`) ทั้งแบบภาพรวมและรายครั้ง + บันทึก Audit Log

---

## 2. Current State (สถานะจริง ~10% MVP)

สิ่งที่ทำเสร็จและใช้งานได้จริงตอนนี้:

| ด้าน | สถานะ | ไฟล์หลัก |
|---|---|---|
| REST API 20 endpoint | เสร็จ | [backend/routes/api.js](backend/routes/api.js) |
| Login/Session (email + password) | เสร็จ | [backend/services/systemService.js](backend/services/systemService.js) |
| RBAC (`user`/`admin`) + Middleware | เสร็จ | [backend/middleware/authMiddleware.js](backend/middleware/authMiddleware.js) |
| จัดการบัญชี (สร้าง/แก้/ลบ/ปิดใช้) | เสร็จ | `systemService.js` (`createUserAccount`, `updateUserAccount`, `deleteUserAccount`) |
| จัดการหัวข้อประเมิน + Approval Workflow | เสร็จ | `systemService.js` (`createTopic`, `requestNewTopic`, `reviewTopicRequest`) |
| ส่งผลประเมิน + สรุปผล/กราฟ | เสร็จ | `systemService.js` (`submitEvaluation`, `getDashboardData`) |
| Reset Evaluations (ยืนยันคำ) | เสร็จ | `systemService.js` (`resetAllEvaluations`) |
| Document Report Export (PDF/Word) | เสร็จ | [frontend/js/reportGenerator.js](frontend/js/reportGenerator.js) |
| Audit Log (ทุก action) | เสร็จ | `systemService.js` (`buildAuditLog`) |
| Bootstrap Admin ตอนเริ่มระบบ | เสร็จ | `systemService.js` (`ensureBootstrapAdminAccount`) |
| แบบประเมินผลการปฏิบัติราชการ (แบบที่ ๓) + ไฟล์แนบ PDF/.jpg | **เสร็จ (Backend + Frontend)** | [evaluationFormService.js](backend/services/evaluationFormService.js), [evaluationForm.js](frontend/js/evaluationForm.js) |
| แจ้งเตือน Admin แบบเรียลไทม์ (SSE) | เสร็จ | [notificationService.js](backend/services/notificationService.js), `evaluationForm.js` (`startForm3Notifications`) |
| ที่จัดเก็บข้อมูล | JSON ชั่วคราว | [backend/repositories/jsonStore.js](backend/repositories/jsonStore.js) + `backend/data/database.json` |
| ฐานข้อมูล SQL จริง | ยังไม่เชื่อม | [backend/database/schema.sql](backend/database/schema.sql) เป็นเพียงพิมพ์เขียว |

**ยังไม่มี:** ชุดทดสอบ (test), linter, CI, ระบบ migration จริง, การแยก service ต่อ module, ระบบฟีเจอร์ที่วางแผนในอนาคต 90%

---

## 3. Core Business Logic & Constraints (ห้ามทำพังเด็ดขาด)

### 3.1 กฎ Runtime โหลดจาก `backend/config/system-rules.md`
- [backend/config/rules.js](backend/config/rules.js) อ่านไฟล์ md แล้วสกัด **JSON block** ด้วย regex (```` ```json ... ``` ````) ตอน startup
- ถ้าไม่พบ block / parse ไม่ได้ / ค่าไม่ผ่านเงื่อนไข -> **throw แล้วหยุดเริ่มเซิร์ฟเวอร์** (ห้าม fallback เงียบ)
- ต้องมี 3 section: `authentication`, `accounts`, `evaluation`
- เงื่อนไขบังคับ (validate ตรงใน `rules.js`):
  - `authentication.passwordMinLength` 8–128, `passwordMaxLength >= passwordMinLength`, `sessionHours` 1–720
  - `accounts.roles` ต้องเป็น `["user","admin"]` เท่านั้น
  - `accounts.requireUniqueEmail === true` และ `accounts.protectLastActiveAdmin === true`
  - `evaluation.minTopics` 1–100, `minScore` 1–5, `maxScore > minScore`, `resetConfirmation` ยาว 1–32
- ค่าที่คืนออกมาถูก `Object.freeze()` (ห้ามแก้ runtime)
- ค่าปัจจุบัน: session 12 ชม., minTopics 1, คะแนน 1–5, คำยืนยัน `RESET`

### 3.2 การยืนยันตัวตนและ Session
- Hash รหัสผ่านด้วย `crypto.scryptSync(password, salt, 64)` -> รูปแบบเก็บ `scrypt$<salt 32 hex>$<hash 128 hex>`
  - ฟังก์ชัน: `hashPassword`, `isSupportedPasswordHash`, `verifyPassword` (ใช้ `crypto.timingSafeEqual`)
- Session token = `crypto.randomBytes(32).toString('hex')` (64 hex) แต่ **เก็บในที่จัดเก็บเป็น sha256 hash** (`tokenHash`) เท่านั้น
- Client ส่ง `Authorization: Bearer <token>` -> [authMiddleware.js](backend/middleware/authMiddleware.js) hash แล้วเทียบกับ session ที่ยังไม่หมดอายุ
- อายุ session = `rules.authentication.sessionHours`
- Login ต้องเลือก role ให้ตรงกับ role ของบัญชี ไม่งั้นเข้าไม่ได้

### 3.3 กฎความปลอดภัย (Security Invariants) — บังคับใน `systemService.js`
- **ห้ามลบ / ปิดใช้งาน / ลดสิทธิ์ Admin คนสุดท้ายที่ยัง Active** (`protectLastActiveAdmin` ใน `updateUserAccount`, `deleteUserAccount`)
- **Admin ห้ามลดสิทธิ์หรือปิดใช้งานบัญชีตัวเอง** (`uid === actor.uid`)
- **ห้ามลบบัญชีที่กำลังใช้งาน** (`deleteUserAccount`)
- **ยกเลิก session ตามเงื่อนไข:** เมื่อเปลี่ยนรหัสผ่าน/เปลี่ยน role/เปลี่ยน isActive ของบัญชีนั้น (คง session ของ actor เองถ้ายังใช้ token เดิม), และลบบัญชี = ลบ session ทั้งหมดของบัญชีนั้น
- **Audit Log ต้องถูกเก็บไว้เสมอ** แม้ลบบัญชีผู้ใช้ หรือล้างผลการประเมิน
- **อีเมลไม่ซ้ำ** (`requireUniqueEmail`) — เช็คทั้งตอนสร้างและแก้บัญชี
- Bootstrap: ถ้าไม่มี Admin ที่ Active และไม่ได้ตั้ง `BOOTSTRAP_ADMIN_EMAIL`/`BOOTSTRAP_ADMIN_PASSWORD` -> throw และไม่เริ่มเซิร์ฟเวอร์

### 3.4 Audit Log (actionType ที่ใช้จริง)
`LOGIN`, `LOGOUT`, `UPDATE_PROFILE`, `SUBMIT_EVALUATION`, `USER_REQUEST_TOPIC`,
`ADMIN_CREATE_USER`, `ADMIN_UPDATE_USER`, `ADMIN_DELETE_USER`,
`ADMIN_ADD_TOPIC`, `ADMIN_EDIT_TOPIC`, `ADMIN_DELETE_TOPIC`,
`ADMIN_APPROVE_TOPIC`, `ADMIN_REJECT_TOPIC`, `ADMIN_RESET_EVALUATIONS`, `EXPORT_DOCUMENT_REPORT`
- สร้างด้วย `buildAuditLog({ actor, actionType, actionLabel, details, reqMeta })` และ `db.audit_logs.unshift(log)` เสมอ
- ห้ามลบ/แก้ audit log ที่มีอยู่เดิม

---

### 3.5 แบบประเมินผลการปฏิบัติราชการ (แบบที่ ๓) — ฟีเจอร์ใหม่
รองรับ 2 ช่องทาง: กรอกผ่านเว็บ (`sourceType = "web"`) และอัปโหลดไฟล์ PDF (`sourceType = "pdf_upload"`)

**การแบ่งสิทธิ์ (ต้องบังคับฝั่งเซิร์ฟเวอร์เสมอ):**
- **User (ผู้รับการประเมิน):** กรอก/แก้ **ส่วนที่ 1** (ข้อมูลตัวเอง + รอบ/ปีงบประมาณ ดึงจากโปรไฟล์), แนบไฟล์ PDF, อัปโหลด/ลบภาพผลงาน `.jpg`, ยืนยัน **ส่วนที่ 4** (เฉพาะการรับทราบผลของตัวเอง), ส่งฟอร์ม
- **Admin (ผู้ประเมิน/ผู้ตรวจ):** ตรวจ/คำนวณ/กรอก **ส่วนที่ 2** (คะแนน (ก), น้ำหนัก (ข), รวมคะแนน, ระดับผลการประเมิน), จัดการ **ส่วนที่ 3** แผนพัฒนา (เพิ่ม/แก้/ลบ), บันทึก **ส่วนที่ 4** (กรณีไม่ลงนาม + พยาน), บันทึก **ส่วนที่ 5** (ความเห็นผู้บังคับบัญชา)

**การคำนวณ (Admin เป็นผู้ยืนยัน):**
- `totalScore = component1Score × component1Weight/100 + component2Score × component2Weight/100`
- `total_weight` ของทั้งสององค์ประกอบต้องรวมเป็น 100
- `performanceLevel` มาจาก `rules.evaluation.performanceLevels` โดยเทียบกับ `totalScore`

**กฎไฟล์แนบ (บังคับ):**
- เอกสาร: รับเฉพาะ `rules.evaluation.allowedDocumentTypes` (`["application/pdf"]`) → เก็บที่ `backend/uploads/documents/`
- ภาพผลงาน: รับเฉพาะ `rules.evaluation.allowedImageTypes` (`["image/jpeg"]`) → บังคับนามสกุล `.jpg` เก็บที่ `backend/uploads/work-images/`
- **ตรวจ mimeType/นามสกุล/ขนาดฝั่งเซิร์ฟเวอร์** ห้ามเชื่อ client; ตั้งชื่อไฟล์ใหม่ (ห้ามใช้ชื่อเดิมจากผู้ใช้ตรงๆ)
- **เก็บ binary บน disk, เก็บเฉพาะ path/metadata ใน DB** — ห้ามฝัง binary ใน JSON/SQL
- ต้องลบไฟล์บน disk ให้สอดคล้องเมื่อลบ record (และ**ยังคงเก็บ audit log** ไว้)

**actionType ใหม่ที่ต้องบันทึกทุกครั้ง:** `CREATE_EVALUATION_FORM`, `UPDATE_EVALUATION_FORM`, `ADMIN_REVIEW_EVALUATION_FORM`, `UPLOAD_EVALUATION_DOCUMENT`, `UPLOAD_WORK_IMAGE`, `DELETE_WORK_IMAGE`, `ACKNOWLEDGE_EVALUATION_FORM`, `SUBMIT_SUPERVISOR_OPINION`

**แจ้งเตือน Admin แบบเรียลไทม์ (SSE) — [notificationService.js](backend/services/notificationService.js):**
- Endpoint: `GET /api/notifications/stream` (รับ token ผ่าน `?token=` ได้เฉพาะเส้นนี้ ผ่าน `attachCurrentUserFromQuery`) — Admin เท่านั้น
- ทุกครั้งที่ส่งฟอร์ม/อัปโหลดไฟล์/ขอเพิ่มหัวข้อ ระบบ `broadcast({ type, message, pendingEvaluationForms, pendingTopicRequests })`
- ฝั่ง client (`evaluationForm.js`): เปิด `EventSource` → อัปเดต badge + toast และ**รีเฟรชเฉพาะตารางรายการรอตรวจ** โดยไม่รีโหลดทั้งหน้า/ไม่ล้างฟอร์มที่กำลังกรอก
- `type` ที่ใช้จริง: `snapshot` (ส่งครั้งแรกตอนเชื่อมต่อ), `evaluation_form.submitted`, `evaluation_document.uploaded`, `evaluation_work_image.uploaded`, `topic_request.submitted`
- **ข้อจำกัด:** เก็บ client ในหน่วยความจำโปรเซสเดียว; ถ้าขยายหลาย instance ให้เปลี่ยน `broadcast()` ไปใช้ pub/sub ภายนอก (Redis) โดยไม่เปลี่ยน interface

---

## 4. มาตรฐานสถาปัตยกรรม (บังคับทิศทางโค้ดใหม่)

ลําดับชั้น: **Routes -> Controllers -> Services -> Repositories**

- **Routes** ([backend/routes/api.js](backend/routes/api.js)): ผูก path + middleware (`requireAuth`/`requireAdmin`) เท่านั้น ไม่มี business logic
- **Controllers** ([backend/controllers/systemController.js](backend/controllers/systemController.js)): รับ req, ดึง `req.currentUser`/`req.authSessionTokenHash`, เรียก service, `res.json` — try/catch ส่งต่อ `next(err)`
- **Services** ([backend/services/systemService.js](backend/services/systemService.js)): business logic + validation ทั้งหมด, throw error ที่มี `statusCode`
- **Repositories** ([backend/repositories/jsonStore.js](backend/repositories/jsonStore.js)): เข้าถึงข้อมูลเท่านั้น (`readStore`/`writeStore`) — **ห้ามเขียน business logic ที่นี่**
- **Middleware**: auth ([authMiddleware.js](backend/middleware/authMiddleware.js)) และ error ([errorHandler.js](backend/middleware/errorHandler.js)) — error ตอบกลับรูป `{ error: '...' }`
- Error ที่ service throw ต้องมี `err.statusCode`; `errorHandler` จะ log เฉพาะ >= 500

> กฎอนาคต: เมื่อไฟล์ service โตขึ้น ให้ **แยกเป็น module ต่อโดเมน** (เช่น `auth`, `users`, `topics`, `evaluations`, `reports`) อย่ายัดทุกอย่างลงไฟล์เดียว

---

## 5. Scalability & Extension Placeholders (หาที่ว่างสำหรับอีก 90%)

### 5.1 จุดย้าย JSON -> SQL
- ตอนนี้ทุก service เรียก `store.readStore()` / `store.writeStore()` แบบ synchronous จาก [jsonStore.js](backend/repositories/jsonStore.js)
- **จุดต่อ SQL ในอนาคต:**
  1. สร้าง `backend/repositories/sql/*.js` (เช่น `userRepository.js`, `sessionRepository.js`, `evaluationRepository.js`, `auditLogRepository.js`)
  2. อ่านค่าการเชื่อมต่อจาก [backend/config/env.js](backend/config/env.js) -> `env.sql.{host,port,database,user,password}` และสลับตาม `env.dbDriver`
  3. ปรับ service ให้เรียก repository แบบ **async/await** (ปัจจุบัน sync)
  4. ใช้ [backend/database/schema.sql](backend/database/schema.sql) เป็นโครงสร้างตั้งต้น + เขียน migration
- ดูตาราง mapping JSON <-> SQL ใน [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (มี field ที่ยังไม่ตรงกัน ต้องแก้ตอนย้าย)

### 5.2 จุดเผื่อฟีเจอร์ใหม่
- โฟลเดอร์ `backend/database/migrations/` และ `backend/database/seeds/` เตรียมไว้สำหรับ migration/seed จริง
- โฟลเดอร์เก็บไฟล์แนบ (แบบที่ ๓): `backend/uploads/documents/` (PDF) และ `backend/uploads/work-images/` (`.jpg`) — ต้อง `gitignore` ไม่ให้คอมมิตไฟล์ผู้ใช้
- `frontend/js/` เตรียมแยกเป็น `frontend/js/modules/<feature>.js` เมื่อ UI โตขึ้น
- เมื่อเพิ่ม endpoint ใหม่: เพิ่มใน `routes/api.js` -> controller -> service -> repository ตามลําดับ

---

## 6. AI Working Protocol (โปรโตคอลการทำงานของ AI)

1. **อ่านก่อนแก้**: อ่านไฟล์ที่เกี่ยวข้องจริงทั้งหมดก่อนเสนอหรือแก้โค้ด ห้ามเดา
2. **สรุปแผนก่อนแก้ไฟล์ใหญ่**: ก่อนแก้ไฟล์ >100 บรรทัด หรือแตะ business logic ต้องสรุปแผนสั้นๆ ให้ผู้ใช้เห็นก่อน
3. **แยกไฟล์ตาม module**: อย่ายัดทุกอย่างลงไฟล์เดียว ทำตามลําดับชั้น Routes/Controllers/Services/Repositories
4. **ห้ามแตะ Core Invariants** ในหัวข้อ 3 โดยไม่แจ้งและขออนุมัติ (โดยเฉพาะ auth, last-active-admin, audit log)
5. **อัปเดตเอกสารเมื่อ flow เปลี่ยน**: ถ้าเปลี่ยน API/flow/โครงสร้าง ต้องอัปเดต `AI_CONTEXT.md`, `docs/ARCHITECTURE.md`, `README.md`, `docs/user-guide.md` ให้ตรง
6. **การเปลี่ยนค่าใน `system-rules.md`**: แก้เฉพาะค่าภายใน JSON block และต้อง restart เซิร์ฟเวอร์; ห้ามลบ key บังคับ
7. **การย้าย/ลบไฟล์**: ระบุเหตุผล และตรวจว่าไม่มีที่อื่นอ้างอิงก่อน (grep) แล้วรัน smoke test หลังย้าย
8. **ข้อความ/คอมเมนต์**: ระบบเป็นภาษาไทย เก็บข้อความตอบผู้ใช้และ error message เป็นภาษาไทยให้สอดคล้องของเดิม

---

## 7. แผนที่ไฟล์สำคัญ (File Map)

```
backend/
  server.js                     # express + static frontend + mount /api + bootstrap
  config/env.js                 # โหลด .env -> env.* (รวม env.sql.*)
  config/rules.js               # อ่าน+validate JSON block จาก system-rules.md
  config/system-rules.md        # แหล่งกฎ runtime (authentication/accounts/evaluation)
  routes/api.js                 # ผูก path + middleware
  routes/evaluationFormRoutes.js    # REST + SSE ของแบบที่ ๓
  controllers/systemController.js
  controllers/evaluationFormController.js
  services/systemService.js     # business logic หลัก
  services/evaluationFormService.js # business logic แบบที่ ๓ (validate/คำนวณ/ไฟล์แนบ)
  services/notificationService.js   # SSE hub (broadcast ให้ Admin)
  repositories/jsonStore.js     # readStore/writeStore + ensureDatabaseFile + DEFAULT_TOPICS
  repositories/evaluationFormRepository.js # CRUD + path ของไฟล์แนบ
  middleware/authMiddleware.js  # attachCurrentUser, attachCurrentUserFromQuery, requireAuth, requireAdmin
  middleware/uploadMiddleware.js    # multer (PDF + .jpg, บังคับ mime/size)
  middleware/errorHandler.js    # notFoundHandler, errorHandler
  database/schema.sql           # พิมพ์เขียว SQL (14 ตาราง; รวม 4 ตารางแบบที่ ๓)
  database/migrations/          # (placeholder) migration จริงในอนาคต
  database/seeds/               # (placeholder) seed data จริงในอนาคต
  data/database.json            # ที่เก็บจริงตอนนี้ (gitignored)
  uploads/documents/            # ไฟล์แนบ PDF ของแบบที่ ๓ — gitignore
  uploads/work-images/          # ภาพผลงาน .jpg ของแบบที่ ๓ — gitignore
frontend/
  index.html                    # โหลด js/app.js แบบ module
  js/apiClient.js               # fetch wrapper + Bearer token + apiUpload/apiFetchBlobUrl + จัดการ 401
  js/app.js                     # UI logic หลัก (ผูก evaluationForm.js + SSE)
  js/evaluationForm.js          # UI แบบที่ ๓ (6 ส่วน + ไฟล์แนบ + SSE client)
  js/reportGenerator.js         # สร้าง HTML รายงาน + print + word
  css/custom.css
  images/rmutp-logo.png
docs/
  user-guide.md                 # คู่มือใช้งาน
  ARCHITECTURE.md               # สถาปัตยกรรมเชิงลึก
  DIRECTORY_PLAN.md             # ผังโฟลเดอร์เป้าหมาย
  DATABASE_MIGRATION_GUIDE.md   # คู่มือแปลง JSON -> SQL ละเอียด
legacy/
  frontend/app.legacy.js        # โค้ดรุ่นเก่าที่ไม่ใช้แล้ว
```

---

## 8. คำสั่งที่ใช้บ่อย

```powershell
copy .env.example .env     # ตั้งค่า BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD
npm install
npm start                  # node backend/server.js
npm run dev                # node --watch backend/server.js
```

- เปิด `http://localhost:3000`
- ไฟล์ `.env` และ `backend/data/database.json` ถูก ignore ใน [.gitignore](.gitignore) — ห้ามคอมมิตความลับ/รหัสผ่าน

---

## 9. ข้อควรระวัง / หนี้เทคนิคที่ต้องแก้ (Known Gaps)

ดูรายละเอียด + ข้อเสนอแนะครบใน [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) หัวข้อ "Known Gaps & Recommendations" สรุปสั้น:
- `frontend/app.js` (ที่ root ของ `frontend/`) เป็น **โค้ดรุ่นเก่าที่ไม่ถูกใช้งาน** (index.html โหลดแค่ `js/app.js`) — ถูกย้ายไปเก็บที่ `legacy/`
- `GET /api/data` คืน `audit_logs` ทั้งหมดให้ผู้ใช้ที่ล็อกอินทุกคน (ควรพิจารณากรองตาม role)
- `POST /api/evaluations` เชื่อ `topicLabel` จาก client (ควรอ้างอิงจากหัวข้อใน DB)
- ฟิลด์ JSON กับ `schema.sql` ยัง mapping ไม่ตรงกัน (ดู mapping table) — ตอนนี้เพิ่มคอลัมน์ `users.photo_url`, `evaluations.evaluator_role` ให้ตรงแล้ว
- `meta.schemaVersion` ถูกปรับเป็น `3.0.0` ให้ตรงกันทั้ง `database.json` และ seed ใน `jsonStore.js` แล้ว
- ฟีเจอร์แบบที่ ๓: **เสร็จแล้วทั้ง Backend (API/Service/Repository/Middleware อัปโหลดไฟล์) และ Frontend (`frontend/js/evaluationForm.js`) พร้อม SSE แจ้งเตือน Admin** — เหลือการย้ายจาก JSON ไป SQL จริงตามคู่มือใน `docs/`
