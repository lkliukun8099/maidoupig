/**
 * 答案判分工具：归一化比对（去空白/全半角/大小写），无法自动判定时回退自评。
 */

/** 归一化：去空白、全角转半角、小写、统一标点 */
export function normalizeAnswer(s) {
  return String(s ?? "")
    .replace(/[！-～]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, "")
    .replace(/，/g, ",")
    .replace(/。/g, ".")
    .replace(/；/g, ";")
    .toLowerCase();
}

/**
 * 判定作答是否正确。
 * @param {string} answer 学生作答
 * @param {string|null} reference 参考答案
 * @param {boolean|undefined} selfReport 客户端自评（无参考答案时使用）
 */
export function judgeAnswer(answer, reference, selfReport) {
  const a = normalizeAnswer(answer);
  const r = normalizeAnswer(reference);
  if (r && r !== "—") {
    if (a === r) return true;
    // 长文本参考答案（规则引擎变式常带解析）：学生答案作为关键结果包含其中即判对
    if (a.length >= 2 && r.length > 12 && r.includes(a)) return true;
    return false;
  }
  if (typeof selfReport === "boolean") return selfReport;
  // 无参考答案且未自评：无法判分，记为错误并提示（保守）
  return false;
}
