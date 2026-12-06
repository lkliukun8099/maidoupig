/**
 * 艾宾浩斯复习排程（架构 §5，逻辑原样移植；唯一差异：today() 即懒计算，无定时器 D-4）。
 * intervals 默认 [1,3,7,15,30]（review_config 可配）；答对 stage+1 / 答错重置 0。
 */
import { AppError } from "../errors.js";
import { plusDaysUtc } from "../db/index.js";
import {
  getIntervals, upsertPlan, getPlan, dueToday, markDone, targetTitle, completedToday,
} from "../db/dao/review.js";

/** 排入复习队列（stage 0 起，due = 今天 + intervals[0] 天；去重 pending） */
export function schedule(dbWrapper, profileId, targetType, targetId) {
  const db = dbWrapper.raw();
  const intervals = getIntervals(db, profileId);
  const due = plusDaysUtc(intervals[0] ?? 1);
  return upsertPlan(db, profileId, targetType, targetId, 0, due);
}

/** 完成一次复习：答对推进下一段，答错重置回第一段 */
export function complete(dbWrapper, planId, isCorrect) {
  const db = dbWrapper.raw();
  const plan = getPlan(db, planId);
  if (!plan) throw AppError.notFound(`复习计划 #${planId} 不存在`);
  if (plan.status !== "pending") {
    throw AppError.invalidParam(`复习计划 #${planId} 状态为 ${plan.status}，无法完成`);
  }
  const intervals = getIntervals(db, plan.profileId);
  const nextStage = isCorrect ? plan.stage + 1 : 0;

  return dbWrapper.transaction(() => {
    markDone(db, planId);
    if (nextStage >= intervals.length) {
      return { hasNext: false, nextPlan: null, stage: plan.stage };
    }
    const due = plusDaysUtc(intervals[nextStage]);
    const nextId = upsertPlan(db, plan.profileId, plan.targetType, plan.targetId, nextStage, due);
    return { hasNext: true, nextPlan: getPlan(db, nextId), stage: nextStage };
  });
}

/** 今日到期队列（懒计算：next_due_at <= now） */
export function today(dbWrapper, profileId) {
  const db = dbWrapper.raw();
  const plans = dueToday(db, profileId);
  const now = Date.now();
  const items = plans.map((plan) => ({
    planId: plan.id,
    targetType: plan.targetType,
    targetId: plan.targetId,
    title: targetTitle(db, plan.targetType, plan.targetId),
    stage: plan.stage,
    nextDueAt: plan.nextDueAt,
    overdueDays: Math.max(
      0,
      Math.floor((now - new Date(plan.nextDueAt.replace(" ", "T") + "Z").getTime()) / 86_400_000)
    ),
  }));
  return { items, dueCount: items.length, completedToday: completedToday(db, profileId) };
}
