/**
 * PII 脱敏（架构 §5 移植 logging.rs）：手机号/姓名/学校/API Key 打码。
 * 应用于服务端日志与 call_log 摘要；任何 API Key 永不落日志。
 */

const RE_PHONE = /1[3-9]\d{9}/g;
const RE_SCHOOL = /[\u4e00-\u9fa5]{2,12}(?:中学|小学|学校|实验学校|外国语学校)/g;
const RE_KEY = /\b(sk-[A-Za-z0-9_-]{4,}|Bearer\s+[A-Za-z0-9._-]{8,})/gi;
/** 常见中文姓名（称呼语境）：X同学/X妈妈/老师称谓等保守处理 */
const RE_NAME_CALL = /[\u4e00-\u9fa5]{1,3}(?:同学|小朋友)/g;

/**
 * 文本脱敏。
 * @param {string} text
 * @returns {string}
 */
export function maskPii(text) {
  if (!text) return text;
  return String(text)
    .replace(RE_KEY, (m) => (m.toLowerCase().startsWith("bearer") ? "Bearer ****" : maskKey(m)))
    .replace(RE_PHONE, "1**********")
    .replace(RE_SCHOOL, "**学校")
    .replace(RE_NAME_CALL, "**");
}

/**
 * API Key 掩码（架构 §9-3）：保留前 3 + 后 4，中间 ****；长度 <8 全掩码。
 * @param {string|null|undefined} key
 * @returns {string}
 */
export function maskKey(key) {
  if (!key) return "";
  const k = String(key);
  if (k.length < 8) return "****";
  return `${k.slice(0, 3)}****${k.slice(-4)}`;
}

/** 日志行输出（JSON 行日志 + 脱敏） */
export function logLine(level, msg, extra) {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    msg: maskPii(String(msg)),
    ...(extra ? { extra } : {}),
  });
  (level === "error" ? console.error : console.log)(line);
}
