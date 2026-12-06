/**
 * EMA 掌握度（架构 §5，公式原样移植）：
 * score += 0.3×(target−score)，先验 0.5，clamp [0,1]；每次作答写 mastery_history 快照。
 */
import { getMastery, upsertScore, recordHistory } from "../db/dao/mastery.js";

const ALPHA = 0.3;
const PRIOR = 0.5;

/**
 * 作答后更新掌握度，返回分数变化量（新 − 旧）。
 * @param {import('../db/index.js').Db} dbWrapper
 */
export function updateAfterAttempt(dbWrapper, profileId, kgNodeId, isCorrect) {
  if (!kgNodeId) return null;
  const db = dbWrapper.raw();
  const old = getMastery(db, profileId, kgNodeId);
  const oldScore = old?.score ?? PRIOR;
  const target = isCorrect ? 1 : 0;
  const newScore = Math.min(1, Math.max(0, oldScore + ALPHA * (target - oldScore)));
  upsertScore(db, profileId, kgNodeId, newScore, isCorrect);
  recordHistory(db, profileId, kgNodeId, newScore);
  return newScore - oldScore;
}
