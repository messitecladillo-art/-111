# Qwen2.5-14B 多适配器蒸馏、训练与 vLLM 热挂载指南

本文档说明如何基于 **205 篇国赛获奖报告语料规则库（18,148 页）** 与确定性程序化统计核验引擎（Harness v2 PTC），一键生成无泄密、100% 绑定统计快照回执的 SFT/DPO 训练集，并通过 **LLaMA-Factory** 或 **Unsloth** 微调 6 个 `Qwen/Qwen2.5-14B-Instruct` 专精 LoRA 适配器，最终通过 `vLLM --enable-lora` 接入后端托管算力路由（`managed_compute.py`）。

---

## 1. 六大专精 LoRA 适配器与职责映射

后端 `apps/backend/src/application/services/managed_compute.py` 已内置带潮汐熔断（`/v1/models` 1.2s 探测 + 60s 自动降级云端）的专精动作路由器，对应以下 6 个 vLLM `--lora-modules` 名称：

| vLLM 服务模型名 | 绑定动作 / 阶段 | 训练数据分片 | 核心能力与国奖语料对齐重点 |
| :--- | :--- | :--- | :--- |
| `evix-core-14b` | `questionnaire_proposal`、`full_report_section`（标准档）、`topicFraming` | `evix_core_unified_sft.jsonl` | 统一五能力底座：课题破题、问卷跳题工程、多步统计规划与整稿统筹 |
| `evix-writer-v3-14b` | `section_draft`（标准档）、`full_report_section`（旗舰档）、`award_skeleton_rewrite` | `by_lora/lora_academic_writing.jsonl` | 融合 205 篇国奖六大结构母型、单页 900–1,020 字五步摘要锁页（避开 1,051–1,450 字跨页死区）、表文高爆发度织造与四要素对策矩阵 |
| `evix-humanizer-14b` | `section_draft`（旗舰档）、`award_skeleton_rewrite`（旗舰档） | `writing_style_dpo_pairs.jsonl`（叠训于 `evix-writer-v3-14b` 之上） | 去模板句长爆发度调律（冷峻短锚点句 + 高密统计反差复句，句长标准差 ≥ 20）、公文套话清零、横截面条件关联克制文法与 100% 数值锁死 |
| `evix-critic-v2-14b` | `neural_audit`、`redTeamReviewer` | `by_lora/lora_redteam_reviewer.jsonl` + `redteam_needle_dpo_pairs.jsonl` | 覆盖 11 大方法论致命陷阱（伪因果僭越、便利样本套随机公式、二元分离失察、微样本因子分析、拟合超标洗地、聚类分类循环自证、词云孤岛、均值硬填量表、表饼重复与裸字段、空心商科打分、分母漂移）+ 洁净对照组零误报（`FP = 0`） |
| `evix-stat-ptc-14b` | `ide_harness_ptc`、`dataCleaningQc`、`statPtcModeling` | `evix_stat_ptc_combined_sft.jsonl` | 四阶样本质控、负向题总相关自动纯化、高共线性自动切换岭回归、二元分离惩罚估计与子群辛普森反转扫描 |
| `evix-silicon-14b` | `silicon_run` | `evix_silicon_and_framing_sft.jsonl` | 抑制五级李克特量表“中庸 4 分坍缩”的合成参考基准预测试探针 |

---

## 2. 一键执行 24 课题多行业语料骨架轨迹蒸馏

在仓库根目录执行：

```powershell
. .\scripts\p0-env.ps1
uv run --project apps/backend python scripts/distill_harness_lora_trajectories.py --count 24 --output-dir .local/lora_distillation
```

执行完成后，`.local/lora_distillation/` 下将自动生成并校验 SHA-256 指纹：
- `distillation_manifest.json`：全量回执对账单、语料爆发度指标与文件指纹清单；
- `by_lora/*.jsonl`：5 个按角色路由的 ShareGPT SFT 数据集（其中 `lora_academic_writing.jsonl` 含 96 条轨迹，`lora_redteam_reviewer.jsonl` 含 60 条含零缺陷对照轨迹）；
- `writing_style_dpo_pairs.jsonl`（24 对去模板节奏 DPO）与 `redteam_needle_dpo_pairs.jsonl`（24 对大海捞针零误报审稿 DPO）；
- `evix_core_unified_sft.jsonl`、`evix_stat_ptc_combined_sft.jsonl`、`evix_silicon_and_framing_sft.jsonl`；
- `training_pack/`：开箱即用的 LLaMA-Factory 配置集、Unsloth 训练脚本与 vLLM 启动脚本。

---

## 3. 训练方式一：LLaMA-Factory（单卡 A100/H100 80GB 或多卡 DDP）

`training_pack/dataset_info.json` 已注册全部 9 份 SFT/DPO 数据集及对应 `sha256`。从仓库根目录按依赖顺序依次启动：

```bash
# 1. 训练统一底座 evix-core-14b 与统计编排专家 evix-stat-ptc-14b、硅基探针 evix-silicon-14b
llamafactory-cli train .local/lora_distillation/training_pack/llamafactory/sft_evix_core_14b.yaml
llamafactory-cli train .local/lora_distillation/training_pack/llamafactory/sft_evix_stat_ptc_14b.yaml
llamafactory-cli train .local/lora_distillation/training_pack/llamafactory/sft_evix_silicon_14b.yaml

# 2. 先训国奖骨架写作 SFT (evix-writer-v3-14b)，再在其权重之上叠训去模板节奏 DPO (evix-humanizer-14b)
llamafactory-cli train .local/lora_distillation/training_pack/llamafactory/sft_evix_writer_v3_14b.yaml
llamafactory-cli train .local/lora_distillation/training_pack/llamafactory/dpo_evix_humanizer_14b.yaml

# 3. 先训大海捞针审稿 SFT，再叠训零误报红队 DPO (evix-critic-v2-14b)
llamafactory-cli train .local/lora_distillation/training_pack/llamafactory/sft_evix_critic_v2_14b.yaml
llamafactory-cli train .local/lora_distillation/training_pack/llamafactory/dpo_evix_critic_v2_14b.yaml
```

所有微调产物默认输出至 `.local/lora_checkpoints/<adapter-name>`（`lora_rank=64`、`lora_alpha=128`、`lora_target=all`、`bf16=true`、`cutoff_len=8192`）。

---

## 4. 训练方式二：Unsloth + TRL（支持 24GB 显存 4-bit QLoRA 或 BF16 LoRA）

先执行无 GPU 干跑校验全部分片完整性：

```bash
python .local/lora_distillation/training_pack/unsloth_train_multi_lora.py --dry-run
```

在 GPU 节点上一键顺序训练全部 6 个适配器（24GB 显卡可追加 `--load-in-4bit`）：

```bash
python .local/lora_distillation/training_pack/unsloth_train_multi_lora.py \
  --adapter all \
  --dataset-root .local/lora_distillation \
  --output-root .local/lora_checkpoints \
  --max-seq-length 8192
```

---

## 5. vLLM 多适配器单实例热挂载与后端网关对接

单个 `Qwen/Qwen2.5-14B-Instruct` 基座进程可同时热挂载全部 6 个 `r=64` LoRA 适配器并共享前缀 KV 缓存（`--enable-prefix-caching`）：

- **Linux / WSL / 容器节点**：
  ```bash
  bash .local/lora_distillation/training_pack/serve_vllm_multi_lora.sh
  ```
- **Windows PowerShell 节点**：
  ```powershell
  .\.local\lora_distillation\training_pack\serve_vllm_multi_lora.ps1
  ```

将该 vLLM 实例通过内部 TLS 反向代理暴露为 `https://<vllm-gateway-host>/v1` 后，在 FastAPI 后端（`:8180`）注入以下环境变量即可无缝激活双活混合路由：

```bash
EVIX_MANAGED_VLLM_BASE_URL="https://<vllm-gateway-host>/v1"
EVIX_MANAGED_VLLM_API_KEY="evix-local-multi-lora-key"
EVIX_COMPATIBLE_BASES='["https://<vllm-gateway-host>/v1"]'
EVIX_MANAGED_VLLM_PROBE_ENABLED="true"
```

启动后，`managed_compute.py` 会自动探测 `/v1/models` 目录中的 6 个适配器名称，将章节写作、去模板重铸、红队大海捞针审稿、程序化统计编排与问卷预测试精准路由至对应本地 14B LoRA；当 GPU 节点潮汐关机休眠时，1.2 秒内自动熔断并零中断回退至云端备用模型。
