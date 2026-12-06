/**
 * 统一错误类型与错误中间件（架构 §9-1：错误码 1xxx-6xxx）。
 * 响应体：{ code, message, detail? }；成功为 { code: 0, data }。
 */

/** 错误码 → 默认 HTTP 状态 */
export const ERROR_HTTP = {
  1001: 400, // 参数非法
  1002: 404, // 不存在
  1003: 500, // 内部错误
  1004: 403, // 管理口令未授权
  1005: 428, // 待完成初始化向导
  2001: 500, // 数据库错误
  2002: 500, // 迁移失败
  2003: 500, // 备份/恢复失败
  2004: 409, // 乐观锁冲突
  3001: 502, // OCR 调用失败
  4001: 503, // 全链路熔断不可用
  4002: 429, // 预算超限
  4003: 400, // 未配置视觉 Key
  4004: 504, // 模型超时已降级
  5001: 500, // 归因失败
  5002: 500, // 校验管道失败
};

export class AppError extends Error {
  /**
   * @param {number} code 业务错误码
   * @param {string} message 用户可读信息
   * @param {{detail?: string, httpStatus?: number}} [opts]
   */
  constructor(code, message, opts = {}) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.detail = opts.detail;
    this.httpStatus = opts.httpStatus ?? ERROR_HTTP[code] ?? 500;
  }

  static invalidParam(msg, detail) {
    return new AppError(1001, msg, { detail });
  }
  static notFound(msg = "资源不存在", detail) {
    return new AppError(1002, msg, { detail });
  }
  static internal(msg = "内部错误", detail) {
    return new AppError(1003, msg, { detail });
  }
  static adminRequired() {
    return new AppError(1004, "需要管理口令解锁后才能执行该操作");
  }
  static onboardingRequired() {
    return new AppError(1005, "请先完成初始化向导");
  }
  static db(msg, detail) {
    return new AppError(2001, msg, { detail });
  }
  static migrate(msg, detail) {
    return new AppError(2002, msg, { detail });
  }
  static backup(msg, detail) {
    return new AppError(2003, msg, { detail });
  }
  static versionConflict(msg = "数据已被他人修改，请刷新后重试") {
    return new AppError(2004, msg);
  }
  static circuitOpen() {
    return new AppError(4001, "全链路熔断不可用，请稍后重试或检查模型配置");
  }
  static noVisionKey() {
    return new AppError(4003, "未配置视觉模型 Key，请手动录入或在设置中配置 GLM-4V / Qwen-VL");
  }
}

/** async 路由包装器：异常统一进入错误中间件 */
export function wrap(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/** 成功响应 */
export function ok(res, data) {
  res.json({ code: 0, data });
}

/** 错误中间件（挂在所有路由之后） */
export function errorMiddleware() {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, _next) => {
    if (res.headersSent) return;
    if (err instanceof AppError) {
      res.status(err.httpStatus).json({
        code: err.code,
        message: err.message,
        ...(err.detail ? { detail: err.detail } : {}),
      });
      return;
    }
    // multer 文件大小超限等框架错误
    if (err && err.code === "LIMIT_FILE_SIZE") {
      res.status(400).json({ code: 1001, message: "图片大小超过 10MB 限制" });
      return;
    }
    console.error("[maiduo-web] unhandled error:", err?.message);
    res.status(500).json({ code: 1003, message: "内部错误", detail: String(err?.message ?? err) });
  };
}
