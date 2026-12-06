# DESIGN.md — 证见 EVI-X 设计与状态动效真值源

> 本文遵循可机读与人读并行的 `DESIGN.md` 规范，作为证见 EVI-X（实证调查研究工作台）跨会话、跨端、跨维护者（人类 / Gemini / Codex）的唯一界面与动效真相源。所有颜色、排版、间距、触控、交互简化原则与状态动效令牌以此为准，并直接映射至 `apps/frontend/app/globals.css`、`app/workbench.css` 与 `app/hosted.css`。

## 1. 品牌视觉方向（典藏金墨 × 光学棱镜）

- **气质定位**：学术典藏与高精度实证工作台。克制、清晰、权威、零模板堆砌。
- **表层系统**：浅色默认温润宣纸底（`#f3efe5` / `#fffdf8`）搭配深邃墨青框架（`#0a1f33`）；深色采用低眩光夜蓝底（`#07111c` / `#0d1c2c`）；界面以 `1px` 低对比发丝分隔线与轻微面色落差组织层级，拒绝卡片套卡片的边框牢笼。
- **语义用色**：仅以墨青绿（`#00796f` / 深色 `#4fd1c1`）承载交互与主操作，以证据金（`#8a5a0b` / 深色 `#f4c766`）标注关键决策锚点与当前选中态，以朱红（`#b83239` / 深色 `#ff8a8e`）仅用于不可逆风险或错误告警；**禁止**在工作台引入彩虹流光背景或装饰性漂浮图标。

## 2. 体验减负八条铁律（复杂留给系统，不要留给用户）

1. **系统能判断的，不留给用户**：表格上传自动嗅探编码（UTF-8 / GB18030）与分隔符（`,` / `Tab` / `;`），单入口自动路由 CSV / TSV / XLSX / SAV；验证码到达自动聚焦、自动清洗粘贴文本并满 6 位自动提交；单团队自动归属隐藏多余下拉。
2. **此刻没用的，就不出现**：空白会话不展示高危告警徽章；输入长段自然语言时自动淡出斜杠提示；按当前研究阶段渐进披露工具。
3. **能替人做的，就直接做**：量表一致性提供有界李克特题项一键智能勾选与自动上下限推算；问卷列映射自动预填唯一匹配列。
4. **同一件事，处处一样**：全站快捷键随系统平台统一显示 `Ctrl` / `⌘`；所有破坏性操作统一采用就地两步确认（`确认 / 取消`）或即时可撤回提示，彻底隔离页面内原生阻塞 `window.confirm()`。
5. **按下去有回应，再按能收回**：所有开关、抽屉、浮层与就地确认均支持二次点击或 `Escape` 干脆收回；面板拖拽分隔条支持双击平滑复位。
6. **不打断人手上的事**：无损操作（切换项目会话、替换分析表）零弹窗直达并留一键恢复入口；后台保存与推理通过轻量状态条反馈。
7. **常用的好做，会丢东西的难误碰**：高频操作一步直达；删除密钥、撤销成员、清空记录等不可逆动作隔离在次级位并配两步防误触确认。
8. **界面自己说明自己**：用户视角直白中文文案，清除内部工程黑话与非法括号，空态直接给出唯一明确的下一步。

## 3. 苹果级状态动效体系（按“状态变化”统一语法）

- **唯一动效词典**：全站仅使用 `:root` 定义的临界阻尼曲线与 5 档节奏，禁止 `transition: all` 与散落裸时长。
- **解释性优先**：浮层自触发角展开，导航与分段控件以液态滑块连接起止点，切换工作区面板使用纯 `opacity` 光学交接（绝不因 `transform` 困住内部 `position: fixed` 浮层）。
- **跟手与可打断**：面板拖拽通过 Pointer Capture + `requestAnimationFrame` 直接驱动 `--panel-w` CSS 变量（拖拽期间 `0` 次 React 重渲染，松手一次落库）；液态滑块与 CSS 过渡支持中途快速连点即时转向。
- **零抖动与无障碍**：所有计数、倒计时、字数与统计表格启用 `font-variant-numeric: tabular-nums`；全局及单文件双重尊重 `@media (prefers-reduced-motion: reduce)`；触控设备（`@media (pointer: coarse)`）确保紧凑图标按钮点击热区 `>= 44×44px`。

## 4. 机读设计令牌（Normative YAML Tokens）

```yaml
designSystem:
  name: EVI-X Editorial Ink & Optical Prism
  version: "2.0"
  palette:
    light:
      bg: "#f3efe5"
      surface: "#fffdf8"
      solid: "#fffefa"
      sidebar: "#0a1f33"
      text: "#0a1f33"
      muted: "#55687a"
      accent: "#00796f"
      accentText: "#ffffff"
      goldText: "#8a5a0b"
      risk: "#b83239"
      hairline: "rgba(10, 31, 51, 0.11)"
    dark:
      bg: "#07111c"
      surface: "#0d1c2c"
      solid: "#0f2033"
      sidebar: "#050d17"
      text: "#f1ece0"
      muted: "#a3b2bf"
      accent: "#4fd1c1"
      accentText: "#07111c"
      goldText: "#f4c766"
      risk: "#ff8a8e"
      hairline: "rgba(247, 244, 237, 0.10)"
  typography:
    sans: '"Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'
    serif: '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", serif'
    mono: '"IBM Plex Mono", ui-monospace, Consolas, monospace'
    numericVariant: "tabular-nums"
  spacing:
    gridUnit: "4px"
    radiusControl: "7px"
    radiusCard: "12px"
    touchTargetCoarseMin: "44px"
  motion:
    durations:
      instant: "95ms"
      fast: "150ms"
      base: "220ms"
      spatial: "280ms"
      slow: "300ms"
    easings:
      appleSpring: "cubic-bezier(0.22, 1, 0.36, 1)"
      fluidSheet: "cubic-bezier(0.32, 0.72, 0, 1)"
      arrive: "cubic-bezier(0.22, 1, 0.36, 1)"
      move: "cubic-bezier(0.32, 0.72, 0, 1)"
      exit: "cubic-bezier(0.4, 0, 1, 1)"
    rules:
      forbidTransitionAll: true
      reducedMotionCollapseMs: "0.01ms"
      directManipulationDragRerenders: 0
      targetFrameBudgetMs: 16.7
```

## 5. 证见括印动态几何与纸墨编排体系（Caliper-Seal Kinetic & Archival UI System）

在典藏金墨与苹果级状态动效的基础上，证见 EVI-X 以**证见括印（`⬡ → 〔 · 〕`）**作为品牌标志性动态几何语言与纸墨编排语法，使每一次信息展开都具有精密实证仪器的刻度感与克制美。

### 5.1 三项生成法则

1. **以证定宽（Evidence-Measured Aperture）**：静止闭合态下，左右两条对称三段折线于上下顶点精密咬合为正六边形印章（`⬡`）；进入激活或展开态时，依据文本、统计量或阶段标签的实测字符宽度（兼顾汉字全角与数字/拉丁半角宽度）水平旋开为精准卡尺括号（`〔 · 〕`）。开合进度 `u ∈ [0, 1]` 在尾段施加阻尼弹簧回弹：`sin(2π * 1.4 * tail) * exp(-3.5 * tail) * (1 - tail)^2`，使括印如游标卡尺落位般干脆收敛，绝不反复抖动。
2. **以序定位（Relational Topology）**：全部括印节点严格按四种空间拓扑组织视觉关系，避免无序漂浮：
   - **中轴流（`spine`）**：沿水平或垂直基准轴串联研究流程、阶段进程与章节目录；
   - **细线网格（`grid`）**：以 `1px` 宣纸发丝墨线与 `9px × 9px` 建筑微点阵底衬（`--evix-mat-dot`）承载数据卡片、指标矩阵与合规预检工作区；
   - **放射环轨（`orbit`）**：以中心六边形证印为圆心、等角环轨排布多维研究阶段、顾问席位与体检共识态势；
   - **流动曲带（`ribbon`）**：沿柔和波形基线排布实时推理、文献归纳与撰稿进度节点。
3. **以距定时（Distance-Ranked Wave Propagation）**：节点展开不采用杂乱随机延迟，而是依据序位索引或二维对角距离 `(row + col)`，以 `--evix-caliper-step: 28ms` 形成由锚点向外推进的阶梯波次；在 `@media (prefers-reduced-motion: reduce)` 下立即折叠为 `0.01ms`，并直接渲染静态完全展开态（`u = 1`）。

### 5.2 三角色字体分工

- **编辑衬线体（`--font-editorial-serif`）**：`"Noto Serif SC", "Songti SC", "STSong", Georgia, serif`，用于页面主标题、章节大题与核心实证论断，确立纸墨出版物般的权威层级。
- **清晰无衬线体（`--wb-sans` / 系统无衬线）**：用于导航入口、按钮操作、表单说明、状态标签与交互控件，保证高信息密度工作台中的瞬间可读性。
- **等宽对齐数字（`tabular-nums`）**：在等宽字族与 `font-variant-numeric: tabular-nums` 协同下，专用于章节序号（`01 / 06`）、有效样本量（`n = 628`）、显著性水平（`p < 0.001`）以及文件大小与计时读数，杜绝数值变化引起的横向跳动。

### 5.3 括印与纸墨扩展令牌

```yaml
caliperSealSystem:
  editorialSerif: '"Noto Serif SC", "Songti SC", "STSong", Georgia, serif'
  caliperGap: "6px"
  caliperStep: "28ms"
  caliperReducedMotionStep: "0.01ms"
  archivalMatGrid: "9px 9px"
  hairlineWidth: "1px"
  springTailFormula: "sin(2π * 1.4 * tail) * exp(-3.5 * tail) * (1 - tail)^2"
  topologies: ["spine", "grid", "orbit", "ribbon"]
  forcedColorsPolicy: "system-colors-only-zero-hex"
```
