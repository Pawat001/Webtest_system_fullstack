-- Schema Foundation for Evaluation & Audit Log System (RBAC + Approval Workflow + Reset + Document Report)
-- Extended for the official Performance Evaluation Form 3 (แบบประเมินผลการปฏิบัติราชการ แบบที่ ๓).
-- The current server uses JSON storage; this schema is a blueprint for the future SQL repository.
-- schema_version: 3.0.0
-- Existing SQL installations need a migration for users.password_hash and the sessions table below.

CREATE TABLE IF NOT EXISTS users (
  uid VARCHAR(64) PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  department VARCHAR(150) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  photo_url VARCHAR(500) DEFAULT NULL,
  last_active_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  uid VARCHAR(64) NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  CONSTRAINT fk_session_user FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS evaluation_topics (
  id VARCHAR(64) PRIMARY KEY,
  label VARCHAR(200) NOT NULL,
  description VARCHAR(500) DEFAULT '',
  default_selected TINYINT(1) NOT NULL DEFAULT 1,
  default_score TINYINT NOT NULL DEFAULT 5,
  sort_order INT NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS topic_requests (
  id VARCHAR(64) PRIMARY KEY,
  label VARCHAR(200) NOT NULL,
  description VARCHAR(500) DEFAULT '',
  default_selected TINYINT(1) NOT NULL DEFAULT 1,
  requested_by_uid VARCHAR(64) NOT NULL,
  requested_by_name VARCHAR(150) NOT NULL,
  department VARCHAR(150) NOT NULL,
  status ENUM('pending', 'approved', 'rejected') NOT NULL DEFAULT 'pending',
  reviewed_by_uid VARCHAR(64) DEFAULT NULL,
  reviewed_by_name VARCHAR(150) DEFAULT NULL,
  review_note VARCHAR(500) DEFAULT NULL,
  reviewed_at BIGINT DEFAULT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS evaluations (
  id VARCHAR(64) PRIMARY KEY,
  evaluator_uid VARCHAR(64) NOT NULL,
  evaluator_name VARCHAR(150) NOT NULL,
  department VARCHAR(150) NOT NULL,
  evaluator_role VARCHAR(32) NOT NULL DEFAULT 'user',
  total_score INT NOT NULL,
  average_score DECIMAL(4,2) NOT NULL,
  topic_count INT NOT NULL,
  comment TEXT,
  created_at BIGINT NOT NULL,
  CONSTRAINT fk_eval_user FOREIGN KEY (evaluator_uid) REFERENCES users(uid)
);

CREATE TABLE IF NOT EXISTS evaluation_items (
  id VARCHAR(64) PRIMARY KEY,
  evaluation_id VARCHAR(64) NOT NULL,
  topic_id VARCHAR(64) NOT NULL,
  topic_label VARCHAR(200) NOT NULL,
  score TINYINT NOT NULL,
  CONSTRAINT fk_item_eval FOREIGN KEY (evaluation_id) REFERENCES evaluations(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(64) PRIMARY KEY,
  actor_uid VARCHAR(64) DEFAULT NULL,
  actor_name VARCHAR(150) NOT NULL,
  department VARCHAR(150) NOT NULL,
  actor_role VARCHAR(32) NOT NULL DEFAULT 'user',
  action_type VARCHAR(64) NOT NULL,
  action_label VARCHAR(255) NOT NULL,
  details_json JSON,
  ip_address VARCHAR(64) DEFAULT NULL,
  user_agent VARCHAR(255) DEFAULT NULL,
  created_at BIGINT NOT NULL
);

-- ===========================================================================
-- Performance Evaluation Form 3 (แบบประเมินผลการปฏิบัติราชการ แบบที่ ๓)
-- Each evaluation_form has 1-to-many development plans, 1-to-many work images,
-- and 1-to-many uploaded PDF documents.
-- ===========================================================================

CREATE TABLE IF NOT EXISTS evaluation_forms (
  id VARCHAR(64) PRIMARY KEY,
  evaluatee_uid VARCHAR(64) NOT NULL,          -- ส่วนที่ 1: ผู้รับการประเมิน (FK -> users.uid)
  evaluatee_name VARCHAR(150) NOT NULL,
  position VARCHAR(150) NOT NULL,
  position_type VARCHAR(100) NOT NULL,         -- ประเภทตำแหน่ง
  position_level VARCHAR(100) NOT NULL,        -- ระดับตำแหน่ง
  department VARCHAR(150) NOT NULL,            -- สังกัด
  evaluation_round TINYINT NOT NULL,           -- 1 = 1 ต.ค.-31 มี.ค., 2 = 1 เม.ย.-30 ก.ย.
  fiscal_year INT NOT NULL,                    -- ปีงบประมาณ
  evaluator_name VARCHAR(150) NOT NULL,
  evaluator_position VARCHAR(150) NOT NULL,
  component1_score DECIMAL(5,2) DEFAULT NULL,  -- ส่วนที่ 2: คะแนน (ก) ผลสัมฤทธิ์ของงาน
  component1_weight DECIMAL(5,2) NOT NULL DEFAULT 70,
  component2_score DECIMAL(5,2) DEFAULT NULL,  -- ส่วนที่ 2: คะแนน (ก) พฤติกรรมการปฏิบัติราชการ
  component2_weight DECIMAL(5,2) NOT NULL DEFAULT 30,
  total_weight DECIMAL(5,2) NOT NULL DEFAULT 100,
  total_score DECIMAL(5,2) DEFAULT NULL,       -- รวมคะแนนทั้งสิ้น
  performance_level VARCHAR(50) DEFAULT NULL,  -- ระดับผลการประเมิน
  acknowledgement_status ENUM('pending','acknowledged','refused') NOT NULL DEFAULT 'pending',
  acknowledged_at BIGINT DEFAULT NULL,
  refusal_reason VARCHAR(500) DEFAULT NULL,
  witness_name VARCHAR(150) DEFAULT NULL,
  supervisor_opinion_status ENUM('pending','agree','disagree') NOT NULL DEFAULT 'pending',
  supervisor_opinion_detail VARCHAR(1000) DEFAULT NULL,
  supervisor_opinion_date BIGINT DEFAULT NULL,
  source_type ENUM('web','pdf_upload') NOT NULL DEFAULT 'web',
  status ENUM('draft','submitted','admin_reviewed','acknowledged') NOT NULL DEFAULT 'draft',
  created_by_uid VARCHAR(64) NOT NULL,         -- FK -> users.uid
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  CONSTRAINT fk_form_evaluatee FOREIGN KEY (evaluatee_uid) REFERENCES users(uid),
  CONSTRAINT fk_form_creator FOREIGN KEY (created_by_uid) REFERENCES users(uid)
);

CREATE TABLE IF NOT EXISTS evaluation_development_plans (
  id VARCHAR(64) PRIMARY KEY,
  evaluation_form_id VARCHAR(64) NOT NULL,     -- FK -> evaluation_forms.id (1-to-many)
  knowledge VARCHAR(500) NOT NULL,             -- ความรู้/ทักษะ/สมรรถนะที่ต้องพัฒนา
  development_method VARCHAR(500) NOT NULL,    -- วิธีการพัฒนา
  timeframe VARCHAR(200) NOT NULL,             -- ช่วงเวลาที่ต้องการการพัฒนา
  sort_order INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  CONSTRAINT fk_plan_form FOREIGN KEY (evaluation_form_id) REFERENCES evaluation_forms(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS evaluation_documents (
  id VARCHAR(64) PRIMARY KEY,
  evaluation_form_id VARCHAR(64) NOT NULL,     -- FK -> evaluation_forms.id
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,           -- ชื่อไฟล์จริงบน disk (PDF)
  mime_type VARCHAR(100) NOT NULL DEFAULT 'application/pdf',
  size_bytes BIGINT NOT NULL,
  relative_path VARCHAR(500) NOT NULL,         -- เช่น backend/uploads/documents/xxx.pdf
  uploaded_by_uid VARCHAR(64) NOT NULL,        -- FK -> users.uid
  created_at BIGINT NOT NULL,
  CONSTRAINT fk_document_form FOREIGN KEY (evaluation_form_id) REFERENCES evaluation_forms(id) ON DELETE CASCADE,
  CONSTRAINT fk_document_uploader FOREIGN KEY (uploaded_by_uid) REFERENCES users(uid)
);

CREATE TABLE IF NOT EXISTS evaluation_work_images (
  id VARCHAR(64) PRIMARY KEY,
  evaluation_form_id VARCHAR(64) NOT NULL,     -- FK -> evaluation_forms.id (1-to-many, .jpg)
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NOT NULL,           -- ชื่อไฟล์จริงบน disk (.jpg)
  mime_type VARCHAR(100) NOT NULL DEFAULT 'image/jpeg',
  size_bytes BIGINT NOT NULL,
  relative_path VARCHAR(500) NOT NULL,         -- เช่น backend/uploads/work-images/xxx.jpg
  caption VARCHAR(255) DEFAULT NULL,
  uploaded_by_uid VARCHAR(64) NOT NULL,        -- FK -> users.uid
  created_at BIGINT NOT NULL,
  CONSTRAINT fk_image_form FOREIGN KEY (evaluation_form_id) REFERENCES evaluation_forms(id) ON DELETE CASCADE,
  CONSTRAINT fk_image_uploader FOREIGN KEY (uploaded_by_uid) REFERENCES users(uid)
);
