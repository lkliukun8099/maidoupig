/**
 * 化学归因规则（chat-web 1 条，原样移植）。
 */
export const CHEMISTRY_RULES = [
  {
    id: "c-balance",
    subject: "chemistry",
    match: (q) => /配平|化学方程式|离子方程式/.test(q),
    causeLabel: "方程式配平或电荷守恒应用错误",
    causeDetail:
      "配平顺序：先原子守恒（先配 H、O 以外的元素），再电荷守恒（离子方程式），最后检查。氧化还原用「升降价相等」定系数。易错：改变化学式下标（绝对禁止），只能改化学计量数。",
    confidence: 0.72,
    variants: () => [
      {
        question: "配平：__Fe + __O₂ → __Fe₃O₄",
        hint: "先配 Fe，再配 O。",
        answer: "3Fe + 2O₂ = Fe₃O₄。",
      },
      {
        question: "配平离子方程式：__Fe²⁺ + __H⁺ + __NO₃⁻ → __Fe³⁺ + __NO↑ + __H₂O",
        hint: "Fe 升 1 价，N 降 3 价，按 3:1 定 Fe²⁺ 与 NO₃⁻ 系数。",
        answer: "3Fe²⁺ + 4H⁺ + NO₃⁻ = 3Fe³⁺ + NO↑ + 2H₂O。",
      },
      {
        question: "下列写法正确吗？把 H₂O 的系数配成 2 后，为配平氢原子把 H₂ 改成 H₃。",
        hint: "下标是物质的组成，不能动。",
        answer: "错误。只能调整化学式前面的计量数，绝不能改动下标（H₂ 是氢气分子的固定组成）。",
      },
    ],
  },
];
