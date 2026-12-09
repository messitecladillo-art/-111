# EviX MCP 本地 IDE 接入指南（VS Code / Antigravity / Cursor）

EviX 提供符合标准 Model Context Protocol（JSON-RPC 2.0）的本地 `stdio` 工具服务 `evix-mcp` 以及同源鉴权 HTTP 桥接接口 `POST /api/mcp`，支持在 VS Code、Antigravity 与 Cursor 中直接调用全部 9 项确定性市场调查研究工程与 Harness v2 编排工具。

## 一、可用工具清单

1. `evix_workspace_pull`：将项目快照 `project_editor_backup.json` 解包为标准研究目录树（含文献、问卷、Markdown 报告、CTeX 源码、幻灯片与 SHA-256 指纹）。
2. `evix_workspace_push`：读取本地修改后的工作区文件，自动净化控制字符与非规范括号，回写标准快照 JSON 并返回逐文件差异统计。
3. `evix_survey_design_audit`：审查问卷的构念覆盖、跳题路由、双关/诱导措辞、李克特对称性与注意力陷阱题；传入课题名称时可生成 20 题 5 构念标准问卷蓝图。
4. `evix_data_clean_qc`：执行四阶确定性问卷清洗（速答过滤、直线作答剔除、注意力陷阱核验、中位数游程随机性检验），输出 `clean_dataset.csv` 与完整清洗台账。
5. `evix_stats_run_models`：运行描述统计、Cronbach 信度、OLS 稳健回归（含 HC3、VIF 与 Oster 比例选择边界）、IPA 四象限分析与确定性 K-Means 聚类（含轮廓系数），并生成矢量 SVG 森林图与 IPA 四象限图。
6. `evix_redteam_audit`：逐行扫描报告文稿，检出横截面强因果断言、双盲匿名泄露（院校/导师/学号/邮箱/手机号）、非规范括号、占位符及跨章节样本量矛盾，输出五维 0-100 竞赛就绪度评分。
7. `evix_compile_deliverables`：基于本地工作区生成通过安全校验的 CTeX `main.tex`、`06_双盲匿名核验与智能辅助工具规范披露台账.md` 与 `manifest.json`，配置 `EVIX_LATEX_COMPILER` 时可同步编译 PDF。
8. `evix_run_stat_program`：在单轮推理中对 CSV 数据集执行受抽象语法树白名单保护的多步统计检验条件编排程序（按信度或 VIF 诊断信号自动分支切换稳健回归），逐项签发结果快照并对超长结果启用无损归档。
9. `evix_read_spill_slice`：按行偏移（`row_offset` / `row_limit`）或点分字段路径（`field_path`）无损分页读取已归档至 `spill://sha256-...` 地址的超长统计检验表格与变量明细，无需重复执行统计检验。

## 二、客户端配置示例（`mcp_config.json`）

将以下配置添加到 VS Code（`.vscode/mcp.json`）、Cursor（`~/.cursor/mcp.json`）或 Antigravity（`mcp_config.json`）中，并将路径替换为本机仓库实际位置：

```json
{
  "mcpServers": {
    "evix-research": {
      "command": "uv",
      "args": [
        "--directory",
        "/path/to/evix-art-direction/apps/backend",
        "run",
        "python",
        "-m",
        "evix_mcp",
        "--workspace",
        "/path/to/your-research-workspace"
      ],
      "env": {
        "PYTHONUTF8": "1"
      }
    }
  }
}
```

如果已将后端以可编辑模式安装至虚拟环境，也可直接将启动命令简化为 `evix-mcp --workspace /path/to/your-research-workspace`。

> 说明：传入 `--workspace`（或设置环境变量 `EVIX_MCP_WORKSPACE`）后，所有文件读写操作均被严格限制在该研究目录内部，自动拦截任何越界路径访问。

## 三、快速连通性验证命令

在 `apps/backend` 目录下运行以下命令，验证 `initialize` 与 `tools/list` 协议握手是否正常返回 9 项工具：

### PowerShell（Windows）

```powershell
$payload = @(
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"cli-check","version":"1.0"}}}',
  '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
) -join "`n"
$payload | uv run python -m evix_mcp
```

### Bash（macOS / Linux）

```bash
printf '%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"cli-check","version":"1.0"}}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}' \
  | uv run python -m evix_mcp
```

当第二行 JSON 返回 `result.tools` 且包含上述 9 项 `evix_*` 工具定义时，即表明本地 IDE 已可无缝接入。
