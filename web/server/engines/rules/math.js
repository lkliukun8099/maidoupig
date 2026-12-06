/**
 * 数学归因规则库：chat-web 5 条（含变式生成器）+ 桌面版 rules.rs 40 条合并。
 * 数据驱动：{id, stemKeywords?, answerPatterns?, match?, causeLabel, causeDetail, kgCode?, confidence, variants?}
 * - match(q)：chat-web 风格布尔匹配（命中按 3 分计）
 * - stemKeywords/answerPatterns：桌面版加权匹配（题干 ×1，作答 ×2）
 */

/** chat-web 规则（带 variants 生成器，供无 Key 变式兜底，原样移植） */
export const CHAT_MATH_RULES = [
  {
    id: "chat-quadratic-monotonic",
    subject: "math",
    match: (q) => /二次函数|f\(x\)\s*=\s*x\s*[²2]/.test(q) && /单调|递增|递减|对称轴/.test(q),
    causeLabel: "二次函数对称轴与区间位置关系理解偏差",
    causeDetail:
      "f(x)=x²-2ax+3 开口向上，对称轴 x=a。在区间上单调递减 ⟺ 区间整体位于对称轴左侧，即 a ≥ 区间右端点；单调递增 ⟺ a ≤ 区间左端点。易错点：把端点等号漏掉（端点处单调性仍成立，取闭区间比较），或把「递减⇒a≥2」误记成「a≤2」。",
    kgCode: "MATH.SX.FUNC.FUNC.QUAD.T03",
    confidence: 0.8,
    variants: (q) => {
      const vs = [];
      if (/递减/.test(q)) {
        vs.push({
          question: q.replace(/递减/g, "递增"),
          hint: "把条件从递减改为递增，比较方向随之翻转。",
          answer: "单调递增 ⟺ 对称轴 x=a ≤ 区间左端点 1，即 a ≤ 1，取值范围 (-∞, 1]。",
        });
      } else {
        vs.push({
          question: q.replace(/递增/g, "递减"),
          hint: "把条件从递增改为递减，比较方向随之翻转。",
          answer: "单调递减 ⟺ 对称轴 x=a ≥ 区间右端点 2，即 a ≥ 2，取值范围 [2, +∞)。",
        });
      }
      vs.push({
        question: "已知函数 f(x)=x²-2ax+3，若 f(x) 在区间 [1,2] 上不单调，求 a 的取值范围。",
        hint: "不单调 ⟺ 对称轴落在区间内部。",
        answer: "对称轴 x=a ∈ (1,2)，即 1 < a < 2（端点取不到，否则在端点处仍单调）。",
      });
      vs.push({
        question: "已知函数 f(x)=x²-2ax+3 在区间 [a-1, a+1] 上有最小值 2，求 a 的值。",
        hint: "对称轴必在该区间内部，最小值在顶点处取得。",
        answer: "最小值 f(a)=3-a²=2，解得 a=±1。",
      });
      return vs;
    },
  },
  {
    id: "chat-discriminant",
    subject: "math",
    match: (q) => /判别式|Δ|△|根的个数|两个不相等|有两个实数根|无实数根/.test(q),
    causeLabel: "判别式 Δ 与根的个数关系记忆/应用错误",
    causeDetail:
      "Δ=b²-4ac：Δ>0 两个不相等实根；Δ=0 两个相等实根（重根）；Δ<0 无实根。高频错误：①题目含「有实根」时漏写 Δ≥0 的等号；②二次项系数含参数时忘记讨论系数为 0（退化为一次方程）的情形。",
    kgCode: "MATH.SX.NUM.NUM.EQ.T08",
    confidence: 0.78,
    variants: () => [
      {
        question: "关于 x 的方程 x²-2x+m=0 有两个不相等的实数根，求 m 的取值范围。",
        hint: "Δ>0，注意严格不等号。",
        answer: "Δ=4-4m>0 ⟹ m<1，即 m∈(-∞,1)。",
      },
      {
        question: "关于 x 的方程 (m-1)x²+2x+1=0 有实数根，求 m 的取值范围。",
        hint: "陷阱：m-1=0 时退化为一次方程，也有实根，必须单独讨论。",
        answer: "① m=1 时 2x+1=0 有实根；② m≠1 时 Δ=4-4(m-1)≥0 ⟹ m≤2。综上 m≤2。",
      },
      {
        question: "若方程 x²+2(m-1)x+m²=0 无实数根，求 m 的取值范围。",
        hint: "Δ<0。",
        answer: "Δ=4(m-1)²-4m²=-8m+4<0 ⟹ m>1/2。",
      },
    ],
  },
  {
    id: "chat-domain",
    subject: "math",
    match: (q) => /定义域/.test(q),
    causeLabel: "定义域限制条件遗漏（分母/偶次根号/对数真数）",
    causeDetail:
      "求定义域要同时检查三类限制：分母≠0、偶次根号内≥0、对数真数>0，最后取交集。易错：多个条件只取其一，或根号内写成 >0（应为 ≥0）。",
    confidence: 0.75,
    variants: () => [
      {
        question: "求函数 y=√(x+2)/(x-1) 的定义域。",
        hint: "根号内 ≥0 且分母 ≠0，取交集。",
        answer: "x+2≥0 且 x-1≠0 ⟹ x≥-2 且 x≠1，定义域 [-2,1)∪(1,+∞)。",
      },
      {
        question: "求函数 y=lg(3-x)+√x 的定义域。",
        hint: "对数真数 >0，根号内 ≥0。",
        answer: "3-x>0 且 x≥0 ⟹ 0≤x<3，定义域 [0,3)。",
      },
      {
        question: "求函数 y=√(x²-3x+2) 的定义域。",
        hint: "解一元二次不等式，注意取两边还是中间。",
        answer: "x²-3x+2≥0 ⟹ (x-1)(x-2)≥0 ⟹ x≤1 或 x≥2，定义域 (-∞,1]∪[2,+∞)。",
      },
    ],
  },
  {
    id: "chat-sequence",
    subject: "math",
    match: (q) => /等差数列|等比数列|前n项和|Sn|S_n/.test(q),
    causeLabel: "数列通项与求和公式应用错误（公差/公比符号、项数错位）",
    causeDetail:
      "等差：an=a₁+(n-1)d，Sn=n(a₁+an)/2=na₁+n(n-1)d/2；等比：an=a₁qⁿ⁻¹，q≠1 时 Sn=a₁(1-qⁿ)/(1-q)。易错：①n 从 0 还是 1 开始错位；②等比 q=1 忘记单独讨论；③Sn-Sn₋₁=an 在 n=1 时不成立。",
    kgCode: "MATH.SX.CALC.CALC.SEQ.T02",
    confidence: 0.75,
    variants: () => [
      {
        question: "等差数列 {an} 中 a₁=2，d=3，求 a₁₀ 与 S₁₀。",
        hint: "直接套通项与求和公式。",
        answer: "a₁₀=2+9×3=29；S₁₀=10×2+10×9×3/2=155。",
      },
      {
        question: "等比数列 {an} 中 a₁=1，q=2，求 S₅。",
        hint: "q≠1，用 Sn=a₁(1-qⁿ)/(1-q)。",
        answer: "S₅=(1-2⁵)/(1-2)=31。",
      },
      {
        question: "已知数列前 n 项和 Sn=n²+2n，求通项 an。",
        hint: "an=Sn-Sn₋₁（n≥2），a₁ 单独验证。",
        answer: "n≥2 时 an=2n+1；a₁=S₁=3 也满足，故 an=2n+1。",
      },
    ],
  },
  {
    id: "chat-derivative",
    subject: "math",
    match: (q) => /导数|切线|极值|单调区间|f'/.test(q),
    causeLabel: "导数几何意义或求导法则应用错误",
    causeDetail:
      "切线斜率 k=f'(x₀)，切线方程 y-f(x₀)=f'(x₀)(x-x₀)。高频错误：①「在点处」与「过点」混淆——过点 P 的切线，P 不一定是切点，需设切点 (t,f(t)) 列方程；②乘积/复合函数求导法则用错。",
    kgCode: "MATH.SX.CALC.CALC.DERIV.T04",
    confidence: 0.75,
    variants: () => [
      {
        question: "求曲线 y=x³-3x 在点 (1,-2) 处的切线方程。",
        hint: "先验证该点在曲线上，再求 k=f'(1)。",
        answer: "y'=3x²-3，k=0，切线 y=-2。",
      },
      {
        question: "求曲线 y=x² 过点 (0,-1) 的切线方程。",
        hint: "陷阱：(0,-1) 不在曲线上！设切点 (t,t²)。",
        answer: "切线 y-t²=2t(x-t) 过 (0,-1) ⟹ -t²=-1 ⟹ t=±1，切线为 y=2x-1 或 y=-2x-1。",
      },
      {
        question: "求 f(x)=x³-3x²+1 的单调递减区间。",
        hint: "解 f'(x)<0。",
        answer: "f'(x)=3x²-6x=3x(x-2)<0 ⟹ 0<x<2，减区间 (0,2)。",
      },
    ],
  },
];

/** 桌面版 40 条（rules.rs 原样移植为数据驱动） */
export const DESKTOP_MATH_RULES = [
  { id: "m-quad-monotonic", subject: "math", stemKeywords: ["单调递减", "单调递增", "单调性", "对称轴"], answerPatterns: ["a\\s*[≥>]\\s*1", "a\\s*[≤<]"], causeLabel: "对称轴与区间位置关系理解偏差", causeDetail: "二次函数在区间上的单调性取决于对称轴与区间的相对位置，需将对称轴 x=a 与区间端点比较，而非直接代入端点值。", kgCode: "MATH.SX.FUNC.FUNC.QUAD.T03", confidence: 0.78 },
  { id: "m-quad-extreme", subject: "math", stemKeywords: ["顶点", "最值", "最大值", "最小值"], answerPatterns: [], causeLabel: "二次函数最值求解方法错误", causeDetail: "求二次函数最值应化为顶点式或利用对称轴，需注意开口方向与定义域限制。", kgCode: "MATH.SX.FUNC.FUNC.QUAD.T04", confidence: 0.6 },
  { id: "m-discriminant", subject: "math", stemKeywords: ["判别式", "根的情况", "两个不相等", "实数根", "Δ", "△"], answerPatterns: ["[△Δδ]\\s*=\\s*b\\^?2", "delta"], causeLabel: "判别式使用条件记忆不清", causeDetail: "判别式 Δ=b²-4ac 与根的个数对应关系混淆：Δ>0 两不等实根，Δ=0 两相等实根，Δ<0 无实根。", kgCode: "MATH.SX.NUM.NUM.EQ.T08", confidence: 0.62 },
  { id: "m-vieta", subject: "math", stemKeywords: ["韦达", "根与系数", "x1", "x2"], answerPatterns: [], causeLabel: "根与系数关系应用错误", causeDetail: "韦达定理：x1+x2=-b/a，x1·x2=c/a，常见错误为符号遗漏或分母 a 缺失。", kgCode: "MATH.SX.NUM.NUM.EQ.T09", confidence: 0.6 },
  { id: "m-factor", subject: "math", stemKeywords: ["因式分解", "十字相乘"], answerPatterns: [], causeLabel: "因式分解符号处理错误", causeDetail: "十字相乘或公式法分解时符号搭配错误，建议展开回代检验。", kgCode: "MATH.SX.NUM.NUM.POLY.T06", confidence: 0.55 },
  { id: "m-fraction-eq", subject: "math", stemKeywords: ["分式方程", "增根"], answerPatterns: [], causeLabel: "分式方程忽略增根检验", causeDetail: "分式方程去分母后必须检验：使最简公分母为零的解是增根，应舍去。", kgCode: "MATH.SX.NUM.NUM.EQ.T12", confidence: 0.65 },
  { id: "m-inequality", subject: "math", stemKeywords: ["不等式", "解集", "整数解"], answerPatterns: ["[≥>]\\s*\\d+\\s*$"], causeLabel: "不等式变号规则遗漏", causeDetail: "不等式两边同乘（除）负数时不等号方向必须改变；端点取舍需结合数轴判断。", kgCode: "MATH.SX.NUM.NUM.EQ.T10", confidence: 0.6 },
  { id: "m-abs", subject: "math", stemKeywords: ["绝对值"], answerPatterns: [], causeLabel: "绝对值分类讨论不完整", causeDetail: "含绝对值的式子应按零点分段讨论，常见错误为只讨论一种情形。", kgCode: "MATH.SX.NUM.NUM.RAT.T02", confidence: 0.55 },
  { id: "m-sci-notation", subject: "math", stemKeywords: ["科学记数法"], answerPatterns: ["\\d+\\s*[×x]\\s*10\\^?\\-?\\d+"], causeLabel: "科学记数法指数确定错误", causeDetail: "科学记数法 a×10^n 中 1≤|a|<10，n 由小数点移动位数与方向决定。", kgCode: "MATH.SX.NUM.NUM.RAT.T05", confidence: 0.6 },
  { id: "m-sqrt", subject: "math", stemKeywords: ["平方根", "算术平方根"], answerPatterns: ["[±+\\-]?\\s*√"], causeLabel: "平方根与算术平方根概念混淆", causeDetail: "正数的平方根有两个（互为相反数），算术平方根只取非负值。", kgCode: "MATH.SX.NUM.NUM.REAL.T01", confidence: 0.6 },
  { id: "m-radical", subject: "math", stemKeywords: ["二次根式"], answerPatterns: [], causeLabel: "二次根式化简不彻底或出错", causeDetail: "二次根式化简需提取完全平方因数；√a²=|a|，需注意字母取值范围。", kgCode: "MATH.SX.NUM.NUM.REAL.T03", confidence: 0.55 },
  { id: "m-linear", subject: "math", stemKeywords: ["一次函数", "待定系数"], answerPatterns: [], causeLabel: "待定系数法列方程错误", causeDetail: "将点坐标代入 y=kx+b 列方程组时，注意横纵坐标对应关系与符号。", kgCode: "MATH.SX.FUNC.FUNC.LINEAR.T04", confidence: 0.55 },
  { id: "m-inverse-prop", subject: "math", stemKeywords: ["反比例"], answerPatterns: [], causeLabel: "反比例函数 k 的几何意义应用错误", causeDetail: "反比例函数 y=k/x 中 |k| 等于图象上点与坐标轴围成矩形面积，注意象限符号。", kgCode: "MATH.SX.FUNC.FUNC.INV.T02", confidence: 0.6 },
  { id: "m-log", subject: "math", stemKeywords: ["指数函数", "对数函数", "对数"], answerPatterns: ["log"], causeLabel: "指对数运算法则混用", causeDetail: "对数运算法则 log(MN)=logM+logN 与指数法则易混淆，注意定义域限制。", kgCode: "MATH.SX.FUNC.FUNC.HIGH.T02", confidence: 0.55 },
  { id: "m-parity", subject: "math", stemKeywords: ["奇偶性", "奇函数", "偶函数"], answerPatterns: [], causeLabel: "函数奇偶性判定忽略定义域", causeDetail: "判定奇偶性前必须确认定义域关于原点对称，再用 f(-x) 与 f(x) 关系判断。", kgCode: "MATH.SX.FUNC.FUNC.HIGH.T05", confidence: 0.6 },
  { id: "m-zero", subject: "math", stemKeywords: ["零点", "二分法"], answerPatterns: [], causeLabel: "函数零点存在性理解偏差", causeDetail: "零点存在性定理要求函数在区间上连续且端点函数值异号；零点不是点而是横坐标值。", kgCode: "MATH.SX.FUNC.FUNC.HIGH.T06", confidence: 0.55 },
  { id: "m-trig-def", subject: "math", stemKeywords: ["正弦", "余弦", "正切", "三角函数"], answerPatterns: ["sin", "cos", "tan"], causeLabel: "锐角三角函数定义记忆错误", causeDetail: "sin=对边/斜边，cos=邻边/斜边，tan=对边/邻边，常见邻边对边颠倒。", kgCode: "MATH.SX.TRIG.TRIG.ACUTE.T01", confidence: 0.6 },
  { id: "m-right-tri", subject: "math", stemKeywords: ["解直角三角形", "仰角", "俯角"], answerPatterns: [], causeLabel: "解直角三角形边角关系选择错误", causeDetail: "根据已知元素选择恰当的三角函数关系式，注意仰角俯角与水平线的关系。", kgCode: "MATH.SX.TRIG.TRIG.ACUTE.T03", confidence: 0.55 },
  { id: "m-induction-formula", subject: "math", stemKeywords: ["诱导公式"], answerPatterns: [], causeLabel: "诱导公式符号判断错误", causeDetail: "诱导公式口诀\"奇变偶不变，符号看象限\"，符号判断需把 α 视为锐角。", kgCode: "MATH.SX.TRIG.TRIG.FUNC.T03", confidence: 0.6 },
  { id: "m-sine-cosine-rule", subject: "math", stemKeywords: ["正弦定理", "余弦定理"], answerPatterns: [], causeLabel: "正余弦定理适用条件混淆", causeDetail: "已知两边一对角用正弦定理（注意多解讨论），已知两边夹角或三边用余弦定理。", kgCode: "MATH.SX.TRIG.TRIG.FUNC.T06", confidence: 0.6 },
  { id: "m-vector", subject: "math", stemKeywords: ["向量", "数量积"], answerPatterns: [], causeLabel: "向量数量积公式应用错误", causeDetail: "a·b=|a||b|cosθ，注意夹角是两向量共起点时的夹角，坐标运算对应分量相乘求和。", kgCode: "MATH.SX.TRIG.TRIG.VEC.T03", confidence: 0.55 },
  { id: "m-congruent", subject: "math", stemKeywords: ["全等", "sss", "sas", "asa", "aas"], answerPatterns: [], causeLabel: "全等三角形判定条件误用", causeDetail: "SSA 不能判定全等；注意对应顶点顺序与隐含公共边/公共角条件。", kgCode: "MATH.SX.GEO.GEO.TRI.T02", confidence: 0.6 },
  { id: "m-similar", subject: "math", stemKeywords: ["相似"], answerPatterns: [], causeLabel: "相似三角形对应关系找错", causeDetail: "相似三角形对应边成比例，需先确定对应顶点；常见错误为对应边配对错误。", kgCode: "MATH.SX.GEO.GEO.TRI.T09", confidence: 0.55 },
  { id: "m-pythagorean", subject: "math", stemKeywords: ["勾股"], answerPatterns: [], causeLabel: "勾股定理使用前提遗漏", causeDetail: "勾股定理仅适用于直角三角形，需先确认直角；斜边为最长边。", kgCode: "MATH.SX.GEO.GEO.TRI.T05", confidence: 0.6 },
  { id: "m-parallelogram", subject: "math", stemKeywords: ["平行四边形"], answerPatterns: [], causeLabel: "平行四边形判定条件混淆", causeDetail: "一组对边相等另一组对边平行不能判定平行四边形，需\"一组对边平行且相等\"。", kgCode: "MATH.SX.GEO.GEO.QUAD.T01", confidence: 0.55 },
  { id: "m-perp-diameter", subject: "math", stemKeywords: ["垂径定理"], answerPatterns: [], causeLabel: "垂径定理条件理解不全", causeDetail: "垂直于弦的直径平分弦且平分弦所对的弧，注意\"直径\"条件不可缺。", kgCode: "MATH.SX.GEO.GEO.CIRCLE.T01", confidence: 0.6 },
  { id: "m-circle-angle", subject: "math", stemKeywords: ["圆周角", "圆心角"], answerPatterns: [], causeLabel: "圆周角与圆心角倍数关系用错", causeDetail: "同弧所对圆周角等于圆心角的一半，注意区分弧的优弧劣弧。", kgCode: "MATH.SX.GEO.GEO.CIRCLE.T03", confidence: 0.6 },
  { id: "m-tangent", subject: "math", stemKeywords: ["切线"], answerPatterns: [], causeLabel: "切线判定与性质混用", causeDetail: "判定切线需\"过半径外端且垂直于半径\"；切线长定理注意从圆外一点引两条切线。", kgCode: "MATH.SX.GEO.GEO.CIRCLE.T05", confidence: 0.55 },
  { id: "m-arc-sector", subject: "math", stemKeywords: ["弧长", "扇形"], answerPatterns: [], causeLabel: "弧长扇形面积公式记忆错误", causeDetail: "弧长 l=nπr/180，扇形面积 S=nπr²/360=lr/2，注意角度制与弧度制区别。", kgCode: "MATH.SX.GEO.GEO.CIRCLE.T07", confidence: 0.6 },
  { id: "m-three-views", subject: "math", stemKeywords: ["三视图"], answerPatterns: [], causeLabel: "三视图对应关系判断错误", causeDetail: "主视图反映长与高，俯视图反映长与宽，左视图反映宽与高，注意虚实线。", kgCode: "MATH.SX.GEO.GEO.SOLID.T01", confidence: 0.55 },
  { id: "m-conic", subject: "math", stemKeywords: ["椭圆", "双曲线", "抛物线", "焦点"], answerPatterns: [], causeLabel: "圆锥曲线定义中参数关系混淆", causeDetail: "椭圆 a²=b²+c² 而双曲线 c²=a²+b²，抛物线 p 的几何意义是焦点到准线距离。", kgCode: "MATH.SX.GEO.GEO.ANALYTIC.T07", confidence: 0.6 },
  { id: "m-slope", subject: "math", stemKeywords: ["斜率", "直线方程"], answerPatterns: [], causeLabel: "直线斜率不存在情形遗漏", causeDetail: "垂直于 x 轴的直线斜率不存在，设直线方程时需分类讨论或设 x=my+n 形式。", kgCode: "MATH.SX.GEO.GEO.ANALYTIC.T01", confidence: 0.55 },
  { id: "m-statistics", subject: "math", stemKeywords: ["平均数", "中位数", "众数"], answerPatterns: [], causeLabel: "统计量概念混淆", causeDetail: "中位数需先排序取中间值（偶数个取平均），众数是出现次数最多的值。", kgCode: "MATH.SX.STAT.STAT.STAT.T01", confidence: 0.6 },
  { id: "m-variance", subject: "math", stemKeywords: ["方差", "标准差"], answerPatterns: [], causeLabel: "方差公式应用错误", causeDetail: "方差是各数据与平均数差的平方的平均数，标准差是方差的算术平方根。", kgCode: "MATH.SX.STAT.STAT.STAT.T02", confidence: 0.55 },
  { id: "m-probability", subject: "math", stemKeywords: ["概率", "随机"], answerPatterns: ["\\d+\\s*/\\s*\\d+"], causeLabel: "古典概型基本事件计数遗漏", causeDetail: "古典概型 P(A)=A 包含的基本事件数/基本事件总数，列举时需不重不漏。", kgCode: "MATH.SX.STAT.STAT.PROB.T03", confidence: 0.55 },
  { id: "m-cond-prob", subject: "math", stemKeywords: ["条件概率"], answerPatterns: [], causeLabel: "条件概率公式理解偏差", causeDetail: "P(B|A)=P(AB)/P(A)，注意样本空间已缩减为事件 A。", kgCode: "MATH.SX.STAT.STAT.PROB.T05", confidence: 0.6 },
  { id: "m-arith-seq", subject: "math", stemKeywords: ["等差数列"], answerPatterns: [], causeLabel: "等差数列通项与求和公式混淆", causeDetail: "an=a1+(n-1)d，Sn=n(a1+an)/2=na1+n(n-1)d/2，注意首项与项数对应。", kgCode: "MATH.SX.CALC.CALC.SEQ.T02", confidence: 0.6 },
  { id: "m-geo-seq", subject: "math", stemKeywords: ["等比数列"], answerPatterns: [], causeLabel: "等比数列公比讨论不完整", causeDetail: "等比数列求和需讨论 q=1 与 q≠1；等比中项有正负两解需注意。", kgCode: "MATH.SX.CALC.CALC.SEQ.T03", confidence: 0.6 },
  { id: "m-offset-subtract", subject: "math", stemKeywords: ["错位相减"], answerPatterns: [], causeLabel: "错位相减法运算出错", causeDetail: "错位相减注意对齐幂次，相减后中间项构成等比数列，首末项符号易错。", kgCode: "MATH.SX.CALC.CALC.SEQ.T04", confidence: 0.6 },
  { id: "m-derivative-geo", subject: "math", stemKeywords: ["导数", "切线"], answerPatterns: [], causeLabel: "导数几何意义理解偏差", causeDetail: "导数 f'(x0) 是切线斜率，切点既在曲线上也在切线上，\"在点\"与\"过点\"切线有别。", kgCode: "MATH.SX.CALC.CALC.DERIV.T04", confidence: 0.6 },
  { id: "m-extremum", subject: "math", stemKeywords: ["极值", "单调区间"], answerPatterns: [], causeLabel: "导数求极值忽略定义域与检验", causeDetail: "f'(x)=0 的点不一定是极值点，需检验两侧导数符号；注意函数定义域端点。", kgCode: "MATH.SX.CALC.CALC.DERIV.T06", confidence: 0.6 },
  { id: "m-math-induction", subject: "math", stemKeywords: ["数学归纳法"], answerPatterns: [], causeLabel: "数学归纳法递推步骤不完整", causeDetail: "归纳法需验证 n=n0 成立，并由 n=k 假设推 n=k+1，两步缺一不可。", kgCode: "MATH.SX.CALC.CALC.PROOF.T02", confidence: 0.6 },
  { id: "m-complex", subject: "math", stemKeywords: ["复数", "虚部", "实部"], answerPatterns: ["\\bi\\b"], causeLabel: "复数运算符号错误", causeDetail: "i²=-1，复数除法需乘以共轭复数；实部虚部均为实数（虚部不含 i）。", kgCode: "MATH.SX.CALC.CALC.PROOF.T05", confidence: 0.55 },
];

export const MATH_RULES = [...CHAT_MATH_RULES, ...DESKTOP_MATH_RULES];
