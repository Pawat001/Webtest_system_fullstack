-- Schema Foundation for Evaluation & Audit Log System (RBAC + Approval Workflow + Reset + Document Report)
-- The current server uses JSON storage; this schema is a blueprint for the future SQL repository.
-- Existing SQL installations need a migration for users.password_hash and the sessions table below.

CREATE TABLE IF NOT EXISTS users (
  uid VARCHAR(64) PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  department VARCHAR(150) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('user', 'admin') NOT NULL DEFAULT 'user',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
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
