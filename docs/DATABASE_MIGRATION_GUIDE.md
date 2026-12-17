# DATABASE_MIGRATION_GUIDE.md — คู่มือแปลงข้อมูลจาก Test Schema (JSON) สู่ SQL จริง

> เป้าหมาย: อธิบายอย่างละเอียดว่า **ถ้าเอาข้อมูลทั้งหมดจาก `backend/data/database.json` (Test Schema) ไปขึ้นฐานข้อมูล SQL จริง (MySQL / PostgreSQL)** ต้องสร้างตารางอะไร แต่ละตารางมีคอลัมน์, Data Type, Primary Key, Foreign Key และความสัมพันธ์อย่างไร
>
> อ้างอิง DDL จริงที่ [../backend/database/schema.sql](../backend/database/schema.sql) • บริบทระบบที่ [../AI_CONTEXT.md](../AI_CONTEXT.md) • สถาปัตยกรรมที่ [ARCHITECTURE.md](ARCHITECTURE.md)
>
> สถานะสคีมา: **schema_version 3.0.0** (เพิ่ม 4 ตารางของแบบประเมินผลการปฏิบัติราชการ แบบที่ ๓)

---

## 1. ภาพรวมการแปลง

- ปัจจุบันระบบเก็บข้อมูลใน **ไฟล์ JSON ก้อนเดียว** (`database.json`) โดยแยกเป็นคีย์ (collection) ต่อโดเมน
- หลักการแปลง: **1 collection JSON = 1 ตาราง SQL** (ยกเว้น `evaluations.items` ที่ฝังในเอกสาร JSON -> แตกเป็นตาราง `evaluation_items`)
- ความสัมพันธ์หลักเป็นแบบ **1-to-Many** โดยใช้ FK + `ON DELETE CASCADE` กับตารางลูกลูกของ "ฟอร์มประเมิน"
- **ไฟล์แนบ (PDF / .jpg) ไม่เก็บเป็น binary ใน DB** — DB เก็บเฉพาะ metadata + `relative_path` ชี้ไปยังไฟล์บน disk

### 1.1 สรุป Collection → Table

| # | JSON collection (database.json) | SQL table | PK | FK หลัก | สถานะ |
|---|---|---|---|---|---|
| 1 | `users` | `users` | `uid` | — | มีอยู่ (เพิ่ม `photo_url`) |
| 2 | `sessions` | `auth_sessions` | `token_hash` | `uid → users.uid` | มีอยู่ |
| 3 | `topics` | `evaluation_topics` | `id` | — | มีอยู่ |
| 4 | `topic_requests` | `topic_requests` | `id` | — (อ้าง uid แบบ soft) | มีอยู่ |
| 5 | `evaluations` | `evaluations` | `id` | `evaluator_uid → users.uid` | มีอยู่ (เพิ่ม `evaluator_role`) |
| 5.1 | `evaluations[].items[]` | `evaluation_items` | `id` | `evaluation_id → evaluations.id` | มีอยู่ (แตกตาราง) |
| 6 | `audit_logs` | `audit_logs` | `id` | — (เก็บ actor เป็น snapshot) | มีอยู่ |
| 7 | `evaluation_forms` | `evaluation_forms` | `id` | `evaluatee_uid → users.uid`, `created_by_uid → users.uid` | **ใหม่** |
| 8 | `evaluation_development_plans` | `evaluation_development_plans` | `id` | `evaluation_form_id → evaluation_forms.id` | **ใหม่** |
| 9 | `evaluation_documents` | `evaluation_documents` | `id` | `evaluation_form_id → evaluation_forms.id`, `uploaded_by_uid → users.uid` | **ใหม่** |
| 10 | `evaluation_work_images` | `evaluation_work_images` | `id` | `evaluation_form_id → evaluation_forms.id`, `uploaded_by_uid → users.uid` | **ใหม่** |

---

## 2. แผนภาพความสัมพันธ์ (Entity Relationships)

```
users (uid) ──1:N──> auth_sessions (token_hash)
users (uid) ──1:N──> evaluations (id) ──1:N──> evaluation_items (id)
users (evaluatee_uid) ──1:N──> evaluation_forms (id)
users (created_by_uid) ──1:N──> evaluation_forms (id)

evaluation_forms (id) ──1:N──> evaluation_development_plans (id)
evaluation_forms (id) ──1:N──> evaluation_documents (id)        [PDF]
evaluation_forms (id) ──1:N──> evaluation_work_images (id)      [.jpg]

evaluation_topics (id)      (อิสระ — ใช้ในแบบประเมินหัวข้อเดิม)
topic_requests (id)         (อิสระ)
audit_logs (id)             (อิสระ — เก็บ snapshot ของ actor)
```

**หมายเหตุ:** ทุกตาราง "ลูกลูก" ของ `evaluation_forms` (`..._plans`, `..._documents`, `..._work_images`) ใช้ `ON DELETE CASCADE` เพื่อให้ลบฟอร์มแล้วข้อมูลลูกหายตาม ส่วน `audit_logs` **ไม่ถูกลบ** ตาม invariant ของระบบ

---

## 3. รายละเอียดตาราง (DDL + Data Type + Key)

### 3.1 `users`
| Column | Type (MySQL) | Type (PostgreSQL) | Key/หมายเหตุ |
|---|---|---|---|
| `uid` | VARCHAR(64) | VARCHAR(64) | **PK** |
| `full_name` | VARCHAR(150) | VARCHAR(150) | NOT NULL |
| `department` | VARCHAR(150) | VARCHAR(150) | NOT NULL |
| `email` | VARCHAR(254) | VARCHAR(254) | NOT NULL, **UNIQUE** |
| `password_hash` | VARCHAR(255) | VARCHAR(255) | NOT NULL (รูปแบบ `scrypt$salt$hash`) |
| `role` | ENUM('user','admin') | VARCHAR(32) + CHECK | NOT NULL DEFAULT 'user' |
| `is_active` | TINYINT(1) | BOOLEAN | NOT NULL DEFAULT 1 |
| `photo_url` | VARCHAR(500) | VARCHAR(500) | NULL — **เพิ่มใหม่** (JSON: `photoURL`) |
| `last_active_at` | BIGINT | BIGINT | epoch ms |
| `created_at` | BIGINT | BIGINT | epoch ms |
| `updated_at` | BIGINT | BIGINT | epoch ms |

### 3.2 `auth_sessions`
| Column | Type | Key/หมายเหตุ |
|---|---|---|
| `token_hash` | CHAR(64) | **PK** (sha256 hex ของ token) |
| `uid` | VARCHAR(64) | **FK → users.uid** (ON DELETE CASCADE) |
| `created_at` | BIGINT | epoch ms |
| `expires_at` | BIGINT | epoch ms |

### 3.3 `evaluation_topics`
| Column | Type | Key/หมายเหตุ |
|---|---|---|
| `id` | VARCHAR(64) | **PK** |
| `label` | VARCHAR(200) | NOT NULL |
| `description` | VARCHAR(500) | DEFAULT '' (JSON: `desc`) |
| `default_selected` | TINYINT(1)/BOOL | DEFAULT 1 (JSON: `selected`) |
| `default_score` | TINYINT | DEFAULT 5 (JSON: `score`) |
| `sort_order` | INT | DEFAULT 0 |
| `is_active` | TINYINT(1)/BOOL | DEFAULT 1 (ยังไม่ใช้ใน service) |
| `created_at`, `updated_at` | BIGINT | epoch ms |

### 3.4 `topic_requests`
| Column | Type | Key/หมายเหตุ |
|---|---|---|
| `id` | VARCHAR(64) | **PK** |
| `label` | VARCHAR(200) | NOT NULL |
| `description` | VARCHAR(500) | DEFAULT '' (JSON: `desc`) |
| `default_selected` | TINYINT(1)/BOOL | DEFAULT 1 (JSON: `selected`) |
| `requested_by_uid` | VARCHAR(64) | ผู้อ proposer (soft ref) |
| `requested_by_name` | VARCHAR(150) | snapshot ชื่อ |
| `department` | VARCHAR(150) | snapshot สังกัด |
| `status` | ENUM('pending','approved','rejected') | DEFAULT 'pending' |
| `reviewed_by_uid` | VARCHAR(64) | NULL |
| `reviewed_by_name` | VARCHAR(150) | NULL |
| `review_note` | VARCHAR(500) | NULL |
| `reviewed_at` | BIGINT | NULL |
| `created_at` | BIGINT | epoch ms |

### 3.5 `evaluations` (แบบประเมินหัวข้อเดิม)
| Column | Type | Key/หมายเหตุ |
|---|---|---|
| `id` | VARCHAR(64) | **PK** |
| `evaluator_uid` | VARCHAR(64) | **FK → users.uid** |
| `evaluator_name` | VARCHAR(150) | snapshot |
| `department` | VARCHAR(150) | snapshot |
| `evaluator_role` | VARCHAR(32) | DEFAULT 'user' — **เพิ่มใหม่** (JSON: `evaluatorRole`) |
| `total_score` | INT | ผลรวมคะแนน |
| `average_score` | DECIMAL(4,2)/NUMERIC(4,2) | ค่าเฉลี่ย |
| `topic_count` | INT | จำนวนหัวข้อ |
| `comment` | TEXT | ความเห็น |
| `created_at` | BIGINT | epoch ms |

> หมายเหตุ: JSON มี `clientTimestamp` แต่ schema ปัจจุบันยังไม่มี — ต้องตัดสินใจ (แนะนำ: ตัดทิ้ง หรือเพิ่มคอลัมน์ `client_timestamp BIGINT`)

### 3.6 `evaluation_items` (ลูกลูกของ `evaluations`, 1-to-Many)
| Column | Type | Key/หมายเหตุ |
|---|---|---|
| `id` | VARCHAR(64) | **PK** |
| `evaluation_id` | VARCHAR(64) | **FK → evaluations.id** (ON DELETE CASCADE) |
| `topic_id` | VARCHAR(64) | อ้าง `evaluation_topics.id` |
| `topic_label` | VARCHAR(200) | snapshot ชื่อหัวข้อ |
| `score` | TINYINT | คะแนน |

### 3.7 `audit_logs`
| Column | Type | Key/หมายเหตุ |
|---|---|---|
| `id` | VARCHAR(64) | **PK** |
| `actor_uid` | VARCHAR(64) | NULL (JSON: `uid`) |
| `actor_name` | VARCHAR(150) | NOT NULL (JSON: `fullName`) |
| `department` | VARCHAR(150) | NOT NULL (JSON: `department`) |
| `actor_role` | VARCHAR(32) | NOT NULL DEFAULT 'user' (JSON: `role`) |
| `action_type` | VARCHAR(64) | NOT NULL (JSON: `actionType`) |
| `action_label` | VARCHAR(255) | NOT NULL (JSON: `actionLabel`) |
| `details_json` | JSON / JSONB | (JSON: `details`) |
| `ip_address` | VARCHAR(64) | NULL |
| `user_agent` | VARCHAR(255) | NULL |
| `created_at` | BIGINT | epoch ms |

> **Invariant:** ตารางนี้เป็น append-only — ห้ามอัปเดต/ลบย้อนหลัง แม้ลบ user หรือ reset evaluation

### 3.8 `evaluation_forms` — ตารางหลักของแบบที่ ๓ (**ใหม่**)
| Column | Type | Key/หมายเหตุ |
|---|---|---|
| `id` | VARCHAR(64) | **PK** |
| `evaluatee_uid` | VARCHAR(64) | **FK → users.uid** (ส่วนที่ 1: ผู้รับการประเมิน) |
| `evaluatee_name` | VARCHAR(150) | snapshot |
| `position` | VARCHAR(150) | ตำแหน่ง |
| `position_type` | VARCHAR(100) | ประเภทตำแหน่ง (เช่น วิชาชีพเฉพาะ) |
| `position_level` | VARCHAR(100) | ระดับตำแหน่ง (เช่น ชำนาญการ) |
| `department` | VARCHAR(150) | สังกัด (เช่น กองกลาง) |
| `evaluation_round` | TINYINT | 1 = 1 ต.ค.–31 มี.ค. / 2 = 1 เม.ย.–30 ก.ย. |
| `fiscal_year` | INT | ปีงบประมาณ |
| `evaluator_name` | VARCHAR(150) | ชื่อผู้ประเมิน |
| `evaluator_position` | VARCHAR(150) | ตำแหน่งผู้ประเมิน |
| `component1_score` | DECIMAL(5,2) | ส่วนที่ 2: คะแนน (ก) ผลสัมฤทธิ์ของงาน |
| `component1_weight` | DECIMAL(5,2) | น้ำหนัก (ข) — default 70 |
| `component2_score` | DECIMAL(5,2) | ส่วนที่ 2: คะแนน (ก) พฤติกรรมการปฏิบัติราชการ |
| `component2_weight` | DECIMAL(5,2) | น้ำหนัก (ข) — default 30 |
| `total_weight` | DECIMAL(5,2) | DEFAULT 100 |
| `total_score` | DECIMAL(5,2) | รวมคะแนนทั้งสิ้น (คำนวณ) |
| `performance_level` | VARCHAR(50) | ระดับผลการประเมิน (ดีเด่น/ดีมาก/ดี/พอใช้/ต้องปรับปรุง) |
| `acknowledgement_status` | ENUM('pending','acknowledged','refused') | ส่วนที่ 4 |
| `acknowledged_at` | BIGINT | วันที่รับทราบ |
| `refusal_reason` | VARCHAR(500) | กรณีไม่ลงนาม |
| `witness_name` | VARCHAR(150) | พยาน |
| `supervisor_opinion_status` | ENUM('pending','agree','disagree') | ส่วนที่ 5 |
| `supervisor_opinion_detail` | VARCHAR(1000) | รายละเอียดความเห็น |
| `supervisor_opinion_date` | BIGINT | วันที่ |
| `source_type` | ENUM('web','pdf_upload') | ช่องทางที่มา |
| `status` | ENUM('draft','submitted','admin_reviewed','acknowledged') | สถานะฟอร์ม |
| `created_by_uid` | VARCHAR(64) | **FK → users.uid** |
| `created_at`, `updated_at` | BIGINT | epoch ms |

### 3.9 `evaluation_development_plans` — แผนพัฒนา (ส่วนที่ 3, **ใหม่**, 1-to-Many)
| Column | Type | Key/หมายเหตุ |
|---|---|---|
| `id` | VARCHAR(64) | **PK** |
| `evaluation_form_id` | VARCHAR(64) | **FK → evaluation_forms.id** (ON DELETE CASCADE) |
| `knowledge` | VARCHAR(500) | ความรู้/ทักษะ/สมรรถนะที่ต้องพัฒนา |
| `development_method` | VARCHAR(500) | วิธีการพัฒนา |
| `timeframe` | VARCHAR(200) | ช่วงเวลาที่ต้องการการพัฒนา |
| `sort_order` | INT | DEFAULT 0 |
| `created_at` | BIGINT | epoch ms |

### 3.10 `evaluation_documents` — ไฟล์แนบ PDF (**ใหม่**, 1-to-Many)
| Column | Type | Key/หมายเหตุ |
|---|---|---|
| `id` | VARCHAR(64) | **PK** |
| `evaluation_form_id` | VARCHAR(64) | **FK → evaluation_forms.id** (ON DELETE CASCADE) |
| `original_name` | VARCHAR(255) | ชื่อไฟล์เดิมจากผู้ใช้ |
| `stored_name` | VARCHAR(255) | ชื่อไฟล์จริงบน disk (ตั้งใหม่ ห้ามใช้ชื่อเดิมตรงๆ) |
| `mime_type` | VARCHAR(100) | ต้องเป็น `application/pdf` |
| `size_bytes` | BIGINT | ขนาดไฟล์ |
| `relative_path` | VARCHAR(500) | เช่น `backend/uploads/documents/xxx.pdf` |
| `uploaded_by_uid` | VARCHAR(64) | **FK → users.uid** |
| `created_at` | BIGINT | epoch ms |

### 3.11 `evaluation_work_images` — ภาพผลงาน `.jpg` (**ใหม่**, 1-to-Many)
| Column | Type | Key/หมายเหตุ |
|---|---|---|
| `id` | VARCHAR(64) | **PK** |
| `evaluation_form_id` | VARCHAR(64) | **FK → evaluation_forms.id** (ON DELETE CASCADE) |
| `original_name` | VARCHAR(255) | ชื่อไฟล์เดิม |
| `stored_name` | VARCHAR(255) | ชื่อไฟล์จริงบน disk (`.jpg`) |
| `mime_type` | VARCHAR(100) | ต้องเป็น `image/jpeg` |
| `size_bytes` | BIGINT | ขนาดไฟล์ |
| `relative_path` | VARCHAR(500) | เช่น `backend/uploads/work-images/xxx.jpg` |
| `caption` | VARCHAR(255) | คำบรรยายภาพ (optional) |
| `uploaded_by_uid` | VARCHAR(64) | **FK → users.uid** |
| `created_at` | BIGINT | epoch ms |

---

## 4. ตาราง Mapping ฟิลด์ JSON → SQL (ภาพรวมที่มีความต่างชื่อ)

| JSON | SQL | หมายเหตุ |
|---|---|---|
| `user.photoURL` | `users.photo_url` | เพิ่มคอลัมน์ใหม่ |
| `evaluation.evaluatorRole` | `evaluations.evaluator_role` | เพิ่มคอลัมน์ใหม่ |
| `topic.desc` / `selected` / `score` | `description` / `default_selected` / `default_score` | เปลี่ยนชื่อ |
| `audit_log.uid/fullName/role/details` | `actor_uid/actor_name/actor_role/details_json` | เปลี่ยนชื่อ |
| `evaluation.items[]` | ตาราง `evaluation_items` | แตกเป็น 1-to-Many |
| `evaluation_forms.*` | `evaluation_forms.*` | camelCase → snake_case |
| `evaluation_documents.relativePath` | `evaluation_documents.relative_path` | ไฟล์จริงอยู่บน disk |

---

## 5. หมายเหตุ Data Type: MySQL vs PostgreSQL

| แนวคิด | MySQL | PostgreSQL |
|---|---|---|
| จำนวนเต็มเล็ก (boolean) | `TINYINT(1)` | `BOOLEAN` |
| enum | `ENUM('a','b')` | สร้าง `CREATE TYPE ... AS ENUM` หรือ `VARCHAR + CHECK` |
| ตัวเลขทศนิยม | `DECIMAL(5,2)` | `NUMERIC(5,2)` |
| JSON | `JSON` | `JSONB` (แนะนำสำหรับ query) |
| epoch ms | `BIGINT` | `BIGINT` |
| hash token | `CHAR(64)` | `CHAR(64)` |

> ค่าที่ปรากฏใน `schema.sql` เขียนไว้แบบ MySQL เป็นหลัก — ถ้าใช้ PostgreSQL ให้แปลงตามตารางนี้

---

## 6. ลำดับการสร้างตาราง (ตาม FK dependency)

1. `users`
2. `auth_sessions` (FK → users)
3. `evaluation_topics`
4. `topic_requests`
5. `evaluations` (FK → users)
6. `evaluation_items` (FK → evaluations)
7. `evaluation_forms` (FK → users ×2)
8. `evaluation_development_plans` (FK → evaluation_forms)
9. `evaluation_documents` (FK → evaluation_forms, users)
10. `evaluation_work_images` (FK → evaluation_forms, users)
11. `audit_logs`

> ตอนย้ายข้อมูลจริง ให้ insert ตามลำดับ FK นี้ (parent ก่อน child) หรือปิด FK ชั่วคราวแล้วค่อยเปิด

---

## 7. ดัชนี (Index) ที่แนะนำ

- `users(email)` — UNIQUE (มีอยู่แล้ว)
- `auth_sessions(uid)`, `auth_sessions(expires_at)`
- `evaluations(evaluator_uid)`, `evaluations(created_at)`
- `evaluation_items(evaluation_id)`
- `evaluation_forms(evaluatee_uid)`, `evaluation_forms(status)`, `evaluation_forms(evaluation_round, fiscal_year)`
- `evaluation_development_plans(evaluation_form_id)`
- `evaluation_documents(evaluation_form_id)`
- `evaluation_work_images(evaluation_form_id)`
- `audit_logs(action_type)`, `audit_logs(created_at)`, `audit_logs(actor_uid)`

---

## 8. การเก็บไฟล์แนบ (File Storage)

- ไฟล์จริงเก็บบน disk: `backend/uploads/documents/` (PDF) และ `backend/uploads/work-images/` (`.jpg`)
- DB เก็บเฉพาะ `original_name`, `stored_name`, `mime_type`, `size_bytes`, `relative_path`
- **ห้ามเก็บ binary ใน DB**
- ต้องลบไฟล์บน disk ให้สอดคล้องเมื่อลบ record — แต่ **audit log ของการลบต้องคงอยู่**
- ต้องเพิ่ม `backend/uploads/**` ใน `.gitignore`

---

## 9. ขั้นตอนการย้าย (Migration Runbook)

1. **เตรียมสคีมา:** รัน `schema.sql` กับ DB เปล่า (เรียงตามหัวข้อ 6)
2. **ดึงข้อมูลจาก JSON:** อ่าน `database.json` แต่ละ collection
3. **แปลงและ insert:**
   - `users` → `users` (map `photoURL` → `photo_url`)
   - `sessions` → `auth_sessions`
   - `topics` → `evaluation_topics` (map ชื่อฟิลด์)
   - `topic_requests` → `topic_requests`
   - `evaluations` → `evaluations` + แตก `items` → `evaluation_items`
   - `evaluation_forms` → `evaluation_forms`
   - `evaluation_development_plans` / `evaluation_documents` / `evaluation_work_images` → ตารางเดียวกัน
   - `audit_logs` → `audit_logs` (map ชื่อ + `details` → `details_json`)
4. **ย้ายไฟล์แนบ:** คัดลอกโฟลเดอร์ `backend/uploads/**` ไปที่เก็บจริง และตรวจสอบ `relative_path` ให้ตรง
5. **ตัดสินใจเรื่อง `clientTimestamp`** ใน `evaluations`/`audit_logs` (ตัด หรือเพิ่มคอลัมน์)
6. **สลับ driver:** ตั้ง `DB_DRIVER` + `DB_HOST/DB_NAME/DB_USER/DB_PASSWORD` ใน `.env` ตาม `config/env.js`
7. **ตรวจ parity:** เทียบจำนวนแถวและค่า field สำคัญระหว่าง JSON เดิมกับ SQL (ดูหัวข้อ 10)

---

## 10. Checklist ตรวจสอบความถูกต้องหลังย้าย (Parity Check)

- [ ] จำนวนแถวทุกตารางตรงกับจำนวน object ใน JSON collection
- [ ] `users.email` ไม่ซ้ำ และ `role` เป็น user/admin เท่านั้น
- [ ] `evaluation_items` ทุกแถวมี `evaluation_id` ที่มีอยู่จริง (FK ผ่าน)
- [ ] `evaluation_forms.evaluatee_uid` และ `created_by_uid` มีใน `users` ทุกแถว
- [ ] `total_score` ของฟอร์ม = `component1_score*(component1_weight/100) + component2_score*(component2_weight/100)`
- [ ] `performance_level` สอดคล้องกับช่วงคะแนนใน `system-rules.md` (`performanceLevels`)
- [ ] `evaluation_documents.mime_type = 'application/pdf'` และ `evaluation_work_images.mime_type = 'image/jpeg'` ทุกแถว
- [ ] ทุก `relative_path` ชี้ไปยังไฟล์ที่มีอยู่จริงบน disk
- [ ] `audit_logs` ยังครบ (ห้ามหาย) รวมถึงของ user ที่ถูกลบ
- [ ] ไม่มีแถวในตารางลูกที่ FK ไปยัง parent ที่ถูกลบ (เว้นแต่ตั้งใจ cascade)
