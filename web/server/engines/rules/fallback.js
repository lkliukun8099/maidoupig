/**
 * 通用兜底（chat-web 未命中分支原样移植）：学科识别 + 数值扰动变式 + 通用订正流程。
 */

/** 从题干提取数字（用于无 Key 时的变式题参数扰动） */
export function extractNumbers(text) {
  const m = String(text).match(/-?\d+(?:\.\d+)?/g);
  return m ? m.map(Number).filter((n) => Number.isFinite(n)) : [];
}

/** 通用变式：同题换数字（观察项①修复：幂指数 x^2 的 2 不扰动，避免 x^2→x^3 改题意） */
export function numericVariants(question, count = 3) {
  const variants = [];
  const seeds = [1, 2, 3];
  const src = String(question);
  for (let i = 0; i < count; i++) {
    let k = 0;
    const q = src.replace(/-?\d+(?:\.\d+)?/g, (s, offset) => {
      // 紧跟 ^ 的数字是指数，扰动会改变题目结构，跳过
      if (src[offset - 1] === "^") return s;
      k += 1;
      const n = Number(s);
      if (!Number.isFinite(n) || k > 6) return s;
      const delta = seeds[i % seeds.length] + k;
      const v = Math.abs(n) >= 10 ? n + delta : n + (i + 1);
      return String(v);
    });
    variants.push({
      question: q,
      hint: "结构与原题完全一致，仅数值变化，用同一方法求解。",
      answer: "（把原题解法套用到新数值即可；如需详解可配置大模型 Key 后重试。）",
    });
  }
  return variants;
}

/** 学科识别 */
export function detectSubject(q) {
  const rules = [
    [/二次函数|抛物线|单调|判别式|定义域|值域|三角函数|诱导公式|数列|等差|等比|导数|切线|集合|不等式|函数|概率|向量|椭圆|双曲线/, "math"],
    [/受力|摩擦力|牛顿|加速度|匀变速|自由落体|动能|势能|电路|电压|电流|磁场|楞次|动量|机械能|传送带|斜面/, "physics"],
    [/化学方程式|配平|物质的量|摩尔|氧化还原|离子方程式|电解|水解|酸碱/, "chemistry"],
    [/时态|定语从句|非谓语|虚拟语气|完形|阅读|语法|单词|英语|过去式|现在完成/, "english"],
  ];
  for (const [re, s] of rules) if (re.test(q)) return s;
  return "general";
}

/** 未命中规则时的通用兜底归因 */
export function genericAttribution() {
  return {
    causeLabel: "本地规则库未命中精确错因",
    causeDetail:
      "请先自查：审题是否漏条件、公式/定理是否用错前提、计算过程是否有符号错误。通用订正流程：①把题干条件逐条翻译成数学/物理语言；②定位本题考查的核心知识点；③写出标准解法的每一步依据；④与你的作答逐行对比，第一个分岔点就是错误根源。（建议配置大模型 Key 获得深度归因）",
    confidence: 0.35,
  };
}

/** 未命中规则时的通用兜底变式 */
export function genericVariants(question, count = 3) {
  if (extractNumbers(question).length > 0) return numericVariants(question, count);
  return [
    { question: `【变式1】${question}（请将原题中的关键条件或数值自行替换后重做一遍）`, hint: "主动改条件是最好的巩固。", answer: "—" },
    { question: "【变式2】请用自己的话向同学讲清本题的完整解法，并指出最容易错的一步。", hint: "费曼学习法：讲不出来就是没真懂。", answer: "—" },
    { question: "【变式3】找一道教材/练习册中与本题同知识点的题目完成，并对比两题条件的异同。", hint: "同构异景是迁移能力的关键。", answer: "—" },
  ].slice(0, count);
}
