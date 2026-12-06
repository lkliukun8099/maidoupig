-- FTS5 全文检索扩展（架构 §3.2 DDL 原样，拆分为独立文件以支持探测降级）
-- 仅当 sqlite_compileoption_used('ENABLE_FTS5') 为真时由迁移器执行；
-- 不可用时跳过，mistake DAO 检索自动全量走 LIKE 回退（searchFts 的 catch 路径）。
CREATE VIRTUAL TABLE IF NOT EXISTS mistake_fts USING fts5(ocr_text, content='mistake', content_rowid='id');
CREATE TRIGGER IF NOT EXISTS mistake_ai AFTER INSERT ON mistake BEGIN
  INSERT INTO mistake_fts(rowid, ocr_text) VALUES (new.id, coalesce(new.ocr_text,'')); END;
CREATE TRIGGER IF NOT EXISTS mistake_ad AFTER DELETE ON mistake BEGIN
  INSERT INTO mistake_fts(mistake_fts, rowid, ocr_text) VALUES('delete', old.id, coalesce(old.ocr_text,'')); END;
CREATE TRIGGER IF NOT EXISTS mistake_au AFTER UPDATE ON mistake BEGIN
  INSERT INTO mistake_fts(mistake_fts, rowid, ocr_text) VALUES('delete', old.id, coalesce(old.ocr_text,''));
  INSERT INTO mistake_fts(rowid, ocr_text) VALUES (new.id, coalesce(new.ocr_text,'')); END;
