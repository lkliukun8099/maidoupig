/**
 * 英语归因规则（chat-web 1 条，原样移植）。
 */
export const ENGLISH_RULES = [
  {
    id: "e-tense",
    subject: "english",
    match: (q) => /时态|过去式|现在完成|过去完成|since|for \+|already|yet/i.test(q),
    causeLabel: "时态选择错误（时间标志词识别与动作先后关系不清）",
    causeDetail:
      "先找时间标志词：since/for+时间段/already/yet → 现在完成时；by+过去时间/before+过去动作 → 过去完成时（过去的过去）；yesterday/last week → 一般过去时。易错：for+时间段误配一般过去时。",
    confidence: 0.72,
    variants: () => [
      {
        question: "I _____ (live) in Nanjing since 2015. 用适当形式填空。",
        hint: "since+过去时间点 → 现在完成时。",
        answer: "have lived（从过去持续到现在的状态）。",
      },
      {
        question: "By the end of last year, we _____ (learn) 2000 words.",
        hint: "by+过去时间 → 过去的过去。",
        answer: "had learned（过去完成时）。",
      },
      {
        question: "He _____ (go) to Beijing yesterday. A. has gone B. went C. goes",
        hint: "yesterday 是确定的过去时间，不用完成时。",
        answer: "B. went（一般过去时；has gone 与具体过去时间状语不连用）。",
      },
    ],
  },
];
