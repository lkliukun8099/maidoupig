/**
 * 引擎层单测（node:test 内置 runner，零依赖，规避本机 WDAC 对 rollup 原生模块的拦截；
 * 不加载 better-sqlite3，纯函数级验证）。
 * 复刻桌面版关键断言：规则命中/作答加权/置信度封顶/未命中/数值扰动/熔断状态机/判分/掩码/校验闸。
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ruleEngine } from "../server/engines/rules/index.js";
import { numericVariants, detectSubject, genericVariants } from "../server/engines/rules/fallback.js";
import { CircuitBreaker } from "../server/ai/breaker.js";
import { normalizeAnswer, judgeAnswer } from "../server/utils/judge.js";
import { maskKey, maskPii } from "../server/utils/pii.js";
import { parseJsonLoose, gateRule } from "../server/engines/validate.js";

describe("归因规则引擎", () => {
  it("规则总数 ≥49（桌面 40 + chat-web 9 合并）", () => {
    assert.ok(ruleEngine.ruleCount() >= 49, `实际 ${ruleEngine.ruleCount()}`);
  });

  it("场景 A：二次函数区间单调性命中", () => {
    const hit = ruleEngine.evaluate("已知 f(x)=x²-2ax+3 在 [1,2] 上单调递减，求 a 的取值范围", "a≥1");
    assert.ok(hit);
    assert.ok(hit.causeLabel.includes("对称轴"));
    assert.ok(hit.confidence > 0.7 && hit.confidence <= 0.9);
  });

  it("无关键词不命中", () => {
    assert.equal(ruleEngine.evaluate("今天天气晴朗适合郊游", "不知道"), null);
  });

  it("作答命中加权（判别式）", () => {
    const hit = ruleEngine.evaluate("请用判别式判断根数", "△=b^2-4ac");
    assert.ok(hit);
    assert.ok(hit.causeLabel.includes("判别式"));
  });

  it("置信度封顶 0.9", () => {
    const hit = ruleEngine.evaluate("单调递减与单调递增的单调性由对称轴决定", "a≥1 还是 a≤0");
    assert.ok(hit.confidence <= 0.9);
  });

  it("chat-web 规则自带变式生成器可用", () => {
    const hit = ruleEngine.evaluate("求函数 y=√(x+2)/(x-1) 的定义域");
    assert.ok(hit);
    const variants = ruleEngine.variantsFor(hit.ruleId, "求函数 y=√(x+2)/(x-1) 的定义域", 3);
    assert.ok(variants && variants.length >= 2);
    assert.ok(variants[0].question && variants[0].answer);
  });

  it("学科识别", () => {
    assert.equal(detectSubject("求二次函数的单调区间"), "math");
    assert.equal(detectSubject("分析斜面上物块的摩擦力"), "physics");
    assert.equal(detectSubject("配平化学方程式"), "chemistry");
    assert.equal(detectSubject("现在完成时 since 用法"), "english");
    assert.equal(detectSubject("随便什么"), "general");
  });
});

describe("数值扰动兜底", () => {
  it("换数字且结构不变", () => {
    const vs = numericVariants("计算 23 + 45 的和", 2);
    assert.equal(vs.length, 2);
    assert.notEqual(vs[0].question, "计算 23 + 45 的和");
    assert.ok(vs[0].question.includes("和"));
  });

  it("幂指数不扰动（x^2 的 2 保持不变）", () => {
    const vs = numericVariants("解方程 x^2 - 5x + 6 = 0", 1);
    assert.ok(vs[0].question.includes("x^2"), `幂指数被扰动：${vs[0].question}`);
    assert.notEqual(vs[0].question, "解方程 x^2 - 5x + 6 = 0"); // 系数仍被扰动
  });

  it("无数字题干走通用变式", () => {
    const vs = genericVariants("试论述文中作者的情感", 3);
    assert.equal(vs.length, 3);
  });
});

describe("熔断状态机", () => {
  it("连续 3 次失败 Open，30s 后半开单探测", () => {
    const b = new CircuitBreaker();
    assert.equal(b.allow(), true);
    b.onFailure();
    b.onFailure();
    assert.equal(b.allow(), true);
    b.onFailure();
    assert.equal(b.allow(), false); // open
    b.openedAt = Date.now() - 31_000; // 快进 31s
    assert.equal(b.allow(), true); // half_open 放行单探测
    assert.equal(b.allow(), false); // 探测进行中拒绝并发
    b.onSuccess();
    assert.equal(b.state, "closed");
  });
});

describe("判分归一化", () => {
  it("全半角/空白/大小写归一", () => {
    assert.equal(normalizeAnswer("Ａ≥１"), normalizeAnswer("a ≥ 1"));
  });
  it("参考答案判定", () => {
    assert.equal(judgeAnswer("a≥1", "a ≥ 1"), true);
    assert.equal(judgeAnswer("a≤1", "a≥1"), false);
  });
  it("无参考答案回退自评", () => {
    assert.equal(judgeAnswer("任意", null, true), true);
    assert.equal(judgeAnswer("任意", null), false);
  });
});

describe("Key 掩码与 PII", () => {
  it("掩码规则：前 3 + 后 4", () => {
    assert.equal(maskKey("sk-abcdefgh1234"), "sk-****1234");
    assert.equal(maskKey("short"), "****");
    assert.equal(maskKey(""), "");
  });
  it("日志中 Key/手机号打码", () => {
    const out = maskPii("key=sk-abcdefgh1234 电话 13812345678");
    assert.ok(!out.includes("sk-abcdefgh1234"));
    assert.ok(!out.includes("13812345678"));
  });
});

describe("校验管道（闸1 规则）", () => {
  it("JSON 容错解析：去围栏截取", () => {
    assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(parseJsonLoose('前缀 [{"x":2}] 后缀'), [{ x: 2 }]);
    assert.equal(parseJsonLoose("没有 JSON"), null);
  });
  it("闸1：答案空 / 与原题逐字重复 / 题干过短", () => {
    assert.equal(gateRule({ content: "短", answer: "1" }, "原题").pass, false);
    assert.equal(gateRule({ content: "这是一道完整题目内容", answer: "" }, "别的").pass, false);
    assert.equal(gateRule({ content: "这是一道完整题目内容", answer: "42" }, "这是一道完整题目内容").pass, false);
    assert.equal(gateRule({ content: "这是一道完整题目内容", answer: "42", difficulty: 3 }, "完全不同的原题题干").pass, true);
  });
});
