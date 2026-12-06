-- 麦兜错题本 Web 版 schema v1（架构 §3.2，DDL 冻结）
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS profile (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  avatar TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS subject (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kg_node (
  id INTEGER PRIMARY KEY,
  subject_id INTEGER NOT NULL REFERENCES subject(id),
  parent_id INTEGER REFERENCES kg_node(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  level INTEGER NOT NULL CHECK(level BETWEEN 1 AND 3),
  textbook TEXT NOT NULL DEFAULT 'sujiao',
  extra TEXT,
  UNIQUE(subject_id, code)
);
CREATE TABLE IF NOT EXISTS kg_edge (
  id INTEGER PRIMARY KEY,
  subject_id INTEGER NOT NULL,
  from_node INTEGER NOT NULL REFERENCES kg_node(id),
  to_node INTEGER NOT NULL REFERENCES kg_node(id),
  relation TEXT NOT NULL DEFAULT 'prerequisite'
);
CREATE INDEX IF NOT EXISTS idx_kg_node_parent ON kg_node(parent_id);

CREATE TABLE IF NOT EXISTS mistake (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profile(id),
  subject_id INTEGER REFERENCES subject(id),
  source_image TEXT,
  processed_image TEXT,
  ocr_text TEXT,
  ocr_latex TEXT,
  ocr_engine TEXT,
  ocr_confidence REAL,
  student_answer TEXT,
  correct_answer TEXT,
  chapter TEXT,
  question_type TEXT,
  difficulty INTEGER DEFAULT 3 CHECK(difficulty BETWEEN 1 AND 5),
  source TEXT,
  status TEXT NOT NULL DEFAULT 'pending_analysis'
         CHECK(status IN ('pending_analysis','analyzing','analyzed','archived')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  deleted INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_mistake_status ON mistake(profile_id, status, deleted);
CREATE INDEX IF NOT EXISTS idx_mistake_subject ON mistake(profile_id, subject_id, created_at DESC);
CREATE VIRTUAL TABLE IF NOT EXISTS mistake_fts USING fts5(ocr_text, content='mistake', content_rowid='id');
CREATE TRIGGER IF NOT EXISTS mistake_ai AFTER INSERT ON mistake BEGIN
  INSERT INTO mistake_fts(rowid, ocr_text) VALUES (new.id, coalesce(new.ocr_text,'')); END;
CREATE TRIGGER IF NOT EXISTS mistake_ad AFTER DELETE ON mistake BEGIN
  INSERT INTO mistake_fts(mistake_fts, rowid, ocr_text) VALUES('delete', old.id, coalesce(old.ocr_text,'')); END;
CREATE TRIGGER IF NOT EXISTS mistake_au AFTER UPDATE ON mistake BEGIN
  INSERT INTO mistake_fts(mistake_fts, rowid, ocr_text) VALUES('delete', old.id, coalesce(old.ocr_text,''));
  INSERT INTO mistake_fts(rowid, ocr_text) VALUES (new.id, coalesce(new.ocr_text,'')); END;

CREATE TABLE IF NOT EXISTS tag (id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL,
                  name TEXT NOT NULL, color TEXT, UNIQUE(profile_id, name));
CREATE TABLE IF NOT EXISTS mistake_tag_rel (
  mistake_id INTEGER NOT NULL REFERENCES mistake(id),
  tag_id INTEGER NOT NULL REFERENCES tag(id),
  PRIMARY KEY(mistake_id, tag_id));

CREATE TABLE IF NOT EXISTS attribution (
  id INTEGER PRIMARY KEY,
  mistake_id INTEGER NOT NULL REFERENCES mistake(id),
  origin TEXT NOT NULL CHECK(origin IN ('rule','llm','user')),
  engine TEXT NOT NULL,
  cause_label TEXT NOT NULL,
  cause_detail TEXT,
  kg_node_id INTEGER REFERENCES kg_node(id),
  confidence REAL NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  superseded_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_attr_mistake ON attribution(mistake_id, is_active);

CREATE TABLE IF NOT EXISTS variant_question (
  id INTEGER PRIMARY KEY,
  mistake_id INTEGER NOT NULL REFERENCES mistake(id),
  kg_node_id INTEGER REFERENCES kg_node(id),
  content TEXT NOT NULL,
  content_latex TEXT,
  answer TEXT NOT NULL,
  solution TEXT,
  difficulty INTEGER NOT NULL DEFAULT 3,
  variant_type TEXT NOT NULL DEFAULT 'isomorphic',
  generator_model TEXT,
  validate_status TEXT NOT NULL DEFAULT 'pending'
         CHECK(validate_status IN ('pending','passed','failed','manual_review')),
  validate_detail TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_variant_mistake ON variant_question(mistake_id, validate_status);

CREATE TABLE IF NOT EXISTS attempt (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL,
  target_type TEXT NOT NULL CHECK(target_type IN ('mistake','variant')),
  target_id INTEGER NOT NULL,
  answer TEXT,
  is_correct INTEGER NOT NULL,
  duration_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_attempt_target ON attempt(target_type, target_id);

CREATE TABLE IF NOT EXISTS mastery (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL,
  kg_node_id INTEGER NOT NULL REFERENCES kg_node(id),
  score REAL NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  last_assessed_at TEXT,
  UNIQUE(profile_id, kg_node_id)
);
CREATE TABLE IF NOT EXISTS mastery_history (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL,
  kg_node_id INTEGER NOT NULL,
  score REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mastery_hist ON mastery_history(profile_id, kg_node_id, created_at);

CREATE TABLE IF NOT EXISTS review_config (
  profile_id INTEGER PRIMARY KEY,
  intervals TEXT NOT NULL DEFAULT '[1,3,7,15,30]'
);
CREATE TABLE IF NOT EXISTS review_plan (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL,
  target_type TEXT NOT NULL CHECK(target_type IN ('mistake','variant')),
  target_id INTEGER NOT NULL,
  stage INTEGER NOT NULL DEFAULT 0,
  next_due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','done','skipped','expired')),
  completed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_review_due ON review_plan(profile_id, status, next_due_at);

CREATE TABLE IF NOT EXISTS ocr_job (
  id INTEGER PRIMARY KEY,
  mistake_id INTEGER REFERENCES mistake(id),
  engine TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  result_text TEXT, result_latex TEXT, confidence REAL,
  latency_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS call_log (
  id INTEGER PRIMARY KEY,
  provider TEXT NOT NULL, model TEXT NOT NULL,
  task_type TEXT NOT NULL,
  tokens_in INTEGER DEFAULT 0, tokens_out INTEGER DEFAULT 0,
  cost_cny REAL DEFAULT 0,
  latency_ms INTEGER, status TEXT NOT NULL,
  error_code TEXT, request_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_calllog_time ON call_log(created_at);
