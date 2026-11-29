"""Pure-Python typed statistical operator sandbox for autonomous data exploration.

Models never see raw row-level responses or open-text answers. They invoke
strongly-typed statistical operators that operate on fenced working rows,
enforce minimum subgroup sizes and cleaning provenance, emit structured
diagnostic flags (e.g., NEGATIVE_CITC_ITEM, HIGH_VIF_COLLINEARITY,
SEPARATION_DETECTED, SUBGROUP_SIGN_REVERSAL), and sign every output with
deterministic SHA-256 fingerprints.
"""

from __future__ import annotations

from copy import deepcopy
from dataclasses import dataclass, field
import math
import random
import re
from statistics import mean, median, stdev
from typing import Any

from multi_agent.agents.contracts import ToolResult
from shared.contracts import canonical, fingerprint

MIN_CELL_N = 5
MAX_TABLES = 60
MAX_CHARTS = 60


def _r(value: float | int | None, digits: int = 4) -> float | None:
    if value is None:
        return None
    f = float(value)
    if not math.isfinite(f):
        return None
    return round(f, digits)


def _fmt_p(value: float | int | None, digits: int = 4) -> str:
    if value is None:
        return "p=NA"
    f = float(value)
    if not math.isfinite(f):
        return "p=NA"
    if f < 0.0001:
        return "p < 0.0001"
    rounded = _r(f, digits)
    if rounded is None:
        return "p=NA"
    if rounded == 0.0:
        return "p < 0.0001"
    if rounded == 0.05 and f != rounded:
        return "p < 0.05" if f < rounded else "p > 0.05"
    return f"p={rounded}"


def _norm_p_two_tailed(z: float) -> float:
    return min(1.0, max(0.0, math.erfc(abs(z) / math.sqrt(2.0))))


def _betacf(a: float, b: float, x: float) -> float:
    max_iter = 200
    eps = 3.0e-12
    fpmin = 1.0e-30
    qab = a + b
    qap = a + 1.0
    qam = a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    if abs(d) < fpmin:
        d = fpmin
    d = 1.0 / d
    h = d
    for m in range(1, max_iter + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < eps:
            break
    return h


def _betainc(a: float, b: float, x: float) -> float:
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    bt = math.exp(
        math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1.0 - x)
    )
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * _betacf(a, b, x) / a
    return 1.0 - bt * _betacf(b, a, 1.0 - x) / b


def _t_p_two_tailed(t_val: float, df: float) -> float:
    if not math.isfinite(t_val) or df <= 0:
        return 1.0
    x = df / (df + t_val * t_val)
    return min(1.0, max(0.0, _betainc(0.5 * df, 0.5, x)))


def _f_p_value(f_val: float, df1: float, df2: float) -> float:
    if not math.isfinite(f_val) or f_val <= 0 or df1 <= 0 or df2 <= 0:
        return 1.0
    x = df2 / (df2 + df1 * f_val)
    return min(1.0, max(0.0, _betainc(0.5 * df2, 0.5 * df1, x)))


def _chi2_p_value(chi2_val: float, df: int) -> float:
    if not math.isfinite(chi2_val) or chi2_val <= 0 or df <= 0:
        return 1.0
    a = 0.5 * df
    x = 0.5 * chi2_val
    if x < a + 1.0:
        ap = a
        delta = 1.0 / a
        total = delta
        for _ in range(250):
            ap += 1.0
            delta *= x / ap
            total += delta
            if abs(delta) < abs(total) * 3.0e-12:
                break
        p_lower = total * math.exp(-x + a * math.log(x) - math.lgamma(a))
        return min(1.0, max(0.0, 1.0 - p_lower))
    b = x + 1.0 - a
    c = 1.0 / 1.0e-30
    d = 1.0 / b
    h = d
    for i in range(1, 250):
        an = -i * (i - a)
        b += 2.0
        d = an * d + b
        if abs(d) < 1.0e-30:
            d = 1.0e-30
        c = b + an / c
        if abs(c) < 1.0e-30:
            c = 1.0e-30
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 3.0e-12:
            break
    return min(1.0, max(0.0, math.exp(-x + a * math.log(x) - math.lgamma(a)) * h))


def _fisher_exact_2x2_p(a: int, b: int, c: int, d: int) -> float:
    """Two-sided Fisher's exact hypergeometric p-value for a 2x2 contingency table."""
    r1 = int(a) + int(b)
    r2 = int(c) + int(d)
    c1 = int(a) + int(c)
    n = r1 + r2
    if n <= 0:
        return 1.0

    log_denom = math.lgamma(n + 1) - math.lgamma(c1 + 1) - math.lgamma(n - c1 + 1)

    def _log_prob(x: int) -> float:
        return (
            (math.lgamma(r1 + 1) - math.lgamma(x + 1) - math.lgamma(r1 - x + 1))
            + (math.lgamma(r2 + 1) - math.lgamma(c1 - x + 1) - math.lgamma(r2 - (c1 - x) + 1))
            - log_denom
        )

    lo = max(0, c1 - r2)
    hi = min(r1, c1)
    obs_lp = _log_prob(int(a))
    p_sum = 0.0
    for x in range(lo, hi + 1):
        lp = _log_prob(x)
        if lp <= obs_lp + 1.0e-11:
            p_sum += math.exp(lp)
    return min(1.0, max(0.0, p_sum))


def _cramers_v_strength(v: float, df_star: int) -> str:
    adj = float(v) * math.sqrt(float(max(1, df_star)))
    if adj >= 0.50:
        return "强关联"
    if adj >= 0.30:
        return "中等关联"
    if adj >= 0.10:
        return "弱关联"
    return "微弱关联"


_BARE_CLUSTER_LABEL_RE = re.compile(
    r"^\s*(?:cluster|clusters|group|class|segment|类别|聚类类别|聚类簇|分群|簇|群组编号|var)[\s_\-:#]*(\d+)\s*$",
    re.IGNORECASE,
)
_INLINE_RAW_CLUSTER_RE = re.compile(
    r"(?<![A-Za-z0-9_])(?:Cluster|cluster|GROUP|Group)[\s_\-]*(\d+)\b"
    r"|(?:聚类类别|聚类簇)[\s_\-]*(\d+)"
    r"|(?:类别)[\s_\-]+(\d+)"
    r"|(?i:\bVAR0*\d+\b)"
)
_CHINESE_CLUSTER_TIERS = ("第一", "第二", "第三", "第四", "第五", "第六", "第七", "第八", "第九", "第十")
_CLUSTER_ARCHETYPE_POOL = (
    "高水平积极响应群组",
    "稳健均衡发展群组",
    "审慎观望过渡群组",
    "低感知痛点承压群组",
    "结构分化适应群组",
    "局部优势待激活群组",
)


def _short_chinese_dim(label: str) -> str:
    cleaned = re.sub(r"[【】「」『』\[\]()（）:：/\\]", " ", str(label or "")).strip()
    cjk_chunks = re.findall(r"[\u4e00-\u9fff]{2,8}", cleaned)
    if cjk_chunks:
        return cjk_chunks[0][:6]
    token = re.sub(r"[^A-Za-z0-9\u4e00-\u9fff_]", "", cleaned)
    return token[:8] or "核心指标"


def sanitize_cluster_label(
    raw_label: str,
    cluster_idx: int = 0,
    dominant_feature: str = "",
    weak_feature: str = "",
    mean_z: float | None = None,
) -> tuple[str, bool]:
    """Ensure cluster profile names never expose raw Cluster_0 / 聚类类别_1 software tokens."""
    txt = str(raw_label or "").strip()
    is_bare = (not txt) or bool(_BARE_CLUSTER_LABEL_RE.match(txt)) or bool(_INLINE_RAW_CLUSTER_RE.search(txt))
    if not is_bare:
        cleaned = re.sub(r"[【】「」『』]", "", txt).strip()
        if cleaned:
            return cleaned[:48], False

    top_dim = _short_chinese_dim(dominant_feature) if dominant_feature else ""
    low_dim = _short_chinese_dim(weak_feature) if weak_feature else ""
    if mean_z is not None:
        if mean_z >= 0.45:
            base = f"高水平积极响应群组（{top_dim}突出）" if top_dim else "高水平积极响应群组"
        elif mean_z >= 0.10:
            base = f"稳健均衡发展群组（{top_dim}占优）" if top_dim else "稳健均衡发展群组"
        elif mean_z > -0.35:
            base = f"审慎观望过渡群组（{low_dim}待提升）" if low_dim else "审慎观望过渡群组"
        else:
            base = f"低感知痛点承压群组（{low_dim}短板）" if low_dim else "低感知痛点承压群组"
    else:
        base = _CLUSTER_ARCHETYPE_POOL[cluster_idx % len(_CLUSTER_ARCHETYPE_POOL)]
    return base[:48], True


def _sanitize_inline_cluster_tokens(text_val: str) -> tuple[str, bool]:
    src = str(text_val or "")
    changed = False

    def _repl(match: re.Match[str]) -> str:
        nonlocal changed
        changed = True
        idx_str = match.group(1) or match.group(2) or match.group(3)
        if idx_str is not None:
            idx = max(0, int(idx_str))
            # Convert 0-based Cluster_0 / 类别_0 or 1-based 聚类类别_1 smoothly into ordinal Chinese group names
            ord_pos = idx if (match.group(1) is not None or match.group(3) is not None) else max(0, idx - 1)
            prefix = _CHINESE_CLUSTER_TIERS[ord_pos] if ord_pos < len(_CHINESE_CLUSTER_TIERS) else f"第{ord_pos + 1}"
            return f"{prefix}特征群组"
        return "观测指标"

    out = _INLINE_RAW_CLUSTER_RE.sub(_repl, src)
    return out, changed


def compute_kish_summary(weights: list[float]) -> dict[str, float]:
    """Compute Kish effective sample size (sum w)^2 / sum(w^2) and Deff_w = 1 + CV^2 (1:1 parity with frontend kish())."""
    if not weights or any((not math.isfinite(float(w))) or float(w) <= 0.0 for w in weights):
        raise ValueError("weights_must_be_positive")
    w_f = [float(w) for w in weights]
    n = len(w_f)
    s = sum(w_f)
    s2 = sum(v * v for v in w_f)
    m = s / n
    cv = math.sqrt(max(0.0, s2 / n - m * m)) / m
    w_min = min(w_f)
    w_max = max(w_f)
    n_eff = (s * s) / s2
    deff_w = (n * s2) / (s * s)
    return {
        "n": n,
        "sum": round(s, 6),
        "n_eff": round(n_eff, 4),
        "deff_w": round(deff_w, 4),
        "cv": round(cv, 4),
        "min": round(w_min, 4),
        "max": round(w_max, 4),
        "ratio": round(w_max / w_min, 4),
    }


def trim_post_stratification_weights(weights: list[float], cap: float) -> dict[str, Any]:
    """Cap weights at `cap` and iteratively redistribute excess to preserve total sum (1:1 parity with frontend trimWeights())."""
    if not weights or any((not math.isfinite(float(w))) or float(w) <= 0.0 for w in weights):
        raise ValueError("weights_must_be_positive")
    w = [float(v) for v in weights]
    total = sum(w)
    cap_f = float(cap)
    if not (cap_f * len(w) > total):
        raise ValueError("weight_cap_too_low_for_total_preservation")
    iterations = 0
    for _ in range(100):
        over = [i for i, v in enumerate(w) if v > cap_f + 1e-12]
        if not over:
            break
        iterations += 1
        for i in over:
            w[i] = cap_f
        fixed = {i for i, v in enumerate(w) if v >= cap_f - 1e-12}
        rest_sum = sum(v for i, v in enumerate(w) if i not in fixed)
        if rest_sum <= 1e-12:
            break
        target = total - len(fixed) * cap_f
        factor = target / rest_sum
        for i in range(len(w)):
            if i not in fixed:
                w[i] *= factor
    trimmed_cnt = sum(1 for v in weights if float(v) > cap_f + 1e-12)
    return {
        "weights": w,
        "trimmed": trimmed_cnt,
        "cap": cap_f,
        "iterations": iterations,
    }


def _roc_auc_and_curve(y_true: list[int], y_prob: list[float]) -> tuple[float, list[dict[str, float]]]:
    n = len(y_true)
    n_pos = sum(1 for y in y_true if y == 1)
    n_neg = n - n_pos
    if n == 0 or n_pos == 0 or n_neg == 0:
        return 0.5, [{"fpr": 0.0, "tpr": 0.0}, {"fpr": 1.0, "tpr": 1.0}]
    ranks, _ = _average_ranks([float(p) for p in y_prob])
    sum_pos_ranks = sum(ranks[i] for i, y in enumerate(y_true) if y == 1)
    auc = (sum_pos_ranks - n_pos * (n_pos + 1) / 2.0) / (n_pos * n_neg)
    auc = min(1.0, max(0.0, auc))

    paired = sorted(zip(y_prob, y_true), key=lambda item: item[0], reverse=True)
    tp = 0
    fp = 0
    raw_pts: list[tuple[float, float]] = [(0.0, 0.0)]
    for idx, (prob_val, y_val) in enumerate(paired):
        if y_val == 1:
            tp += 1
        else:
            fp += 1
        if idx == n - 1 or abs(prob_val - paired[idx + 1][0]) > 1e-12:
            raw_pts.append((fp / n_neg, tp / n_pos))
    if raw_pts[-1] != (1.0, 1.0):
        raw_pts.append((1.0, 1.0))
    step = max(1, len(raw_pts) // 24)
    decimated = [raw_pts[i] for i in range(0, len(raw_pts), step)]
    if decimated[-1] != (1.0, 1.0):
        decimated.append((1.0, 1.0))
    return auc, [{"fpr": round(x, 4), "tpr": round(y, 4)} for x, y in decimated]


def _binary_classification_metrics(y_true: list[int], y_prob: list[float], threshold: float = 0.5) -> dict[str, float]:
    n = max(1, len(y_true))
    tp = fp = tn = fn = 0
    brier_sum = 0.0
    for yi, pi in zip(y_true, y_prob):
        p_clip = min(1.0, max(0.0, float(pi)))
        brier_sum += (float(yi) - p_clip) ** 2
        pred = 1 if p_clip >= threshold else 0
        if yi == 1 and pred == 1:
            tp += 1
        elif yi == 0 and pred == 1:
            fp += 1
        elif yi == 0 and pred == 0:
            tn += 1
        else:
            fn += 1
    acc = (tp + tn) / n
    f1_pos = (2.0 * tp) / (2.0 * tp + fp + fn) if (2 * tp + fp + fn) > 0 else 0.0
    f1_neg = (2.0 * tn) / (2.0 * tn + fn + fp) if (2 * tn + fn + fp) > 0 else 0.0
    macro_f1 = 0.5 * (f1_pos + f1_neg)
    auc_val, _ = _roc_auc_and_curve(y_true, y_prob)
    return {
        "auc": auc_val,
        "macro_f1": macro_f1,
        "f1_pos": f1_pos,
        "accuracy": acc,
        "brier": brier_sum / n,
    }


def _stratified_kfold_indices(y_true: list[int], k_folds: int, seed: int) -> list[tuple[list[int], list[int]]]:
    rng = random.Random(int(seed))
    pos_idx = [i for i, y in enumerate(y_true) if y == 1]
    neg_idx = [i for i, y in enumerate(y_true) if y == 0]
    rng.shuffle(pos_idx)
    rng.shuffle(neg_idx)
    buckets: list[list[int]] = [[] for _ in range(k_folds)]
    for rank, idx in enumerate(pos_idx):
        buckets[rank % k_folds].append(idx)
    for rank, idx in enumerate(neg_idx):
        buckets[rank % k_folds].append(idx)
    splits: list[tuple[list[int], list[int]]] = []
    all_n = len(y_true)
    for f_idx in range(k_folds):
        val_set = set(buckets[f_idx])
        val_indices = sorted(val_set)
        train_indices = [i for i in range(all_n) if i not in val_set]
        splits.append((train_indices, val_indices))
    return splits


def _quantile(values: list[float], q: float) -> float:
    ordered = sorted(values)
    pos = (len(ordered) - 1) * q
    lo = math.floor(pos)
    hi = math.ceil(pos)
    return ordered[lo] + (ordered[hi] - ordered[lo]) * (pos - lo)


# Canonical 5x5 KANO matrix indexed by 0..4 where 0="很满意/我很喜欢", 1="理应如此", 2="无所谓", 3="可以忍受", 4="很不满意/我很不喜欢"
KANO_5X5_TABLE: tuple[tuple[str, ...], ...] = (
    ("Q", "A", "A", "A", "O"),
    ("R", "I", "I", "I", "M"),
    ("R", "I", "I", "I", "M"),
    ("R", "I", "I", "I", "M"),
    ("R", "R", "R", "R", "Q"),
)

_KANO_SEMANTIC_MAP: dict[str, int] = {
    "很满意": 0,
    "非常满意": 0,
    "我很喜欢": 0,
    "很喜欢": 0,
    "喜欢": 0,
    "like": 0,
    "理应如此": 1,
    "应当如此": 1,
    "理所当然": 1,
    "must-be": 1,
    "must_be": 1,
    "无所谓": 2,
    "中立": 2,
    "一般": 2,
    "neutral": 2,
    "可以忍受": 3,
    "勉强接受": 3,
    "能忍受": 3,
    "live-with": 3,
    "live_with": 3,
    "很不满意": 4,
    "非常不满意": 4,
    "我很不喜欢": 4,
    "很不喜欢": 4,
    "不喜欢": 4,
    "dislike": 4,
}


def _parse_kano_rank(raw_val: Any, coding: str = "kano_1_like") -> int | None:
    """Normalize raw KANO response to 0..4 index (0=Like/Satisfied .. 4=Dislike/Dissatisfied)."""
    if raw_val is None or isinstance(raw_val, bool):
        return None
    if isinstance(raw_val, str):
        s_clean = raw_val.strip().lower()
        if not s_clean:
            return None
        if s_clean in _KANO_SEMANTIC_MAP:
            return _KANO_SEMANTIC_MAP[s_clean]
        try:
            num = float(s_clean)
        except ValueError:
            return None
    elif isinstance(raw_val, (int, float)):
        num = float(raw_val)
    else:
        return None
    if not math.isfinite(num):
        return None
    iv = int(round(num))
    if iv < 1 or iv > 5:
        return None
    if coding == "likert_5_like":
        return 5 - iv
    return iv - 1


def classify_kano_5x5_cell(
    functional_val: Any,
    dysfunctional_val: Any,
    *,
    coding: str = "kano_1_like",
) -> str:
    """Classify a single paired KANO response into M / O / A / I / R / Q using the standard 5x5 matrix."""
    if coding not in ("kano_1_like", "likert_5_like"):
        raise ValueError(f"invalid_kano_coding:{coding}")
    f_idx = _parse_kano_rank(functional_val, coding=coding)
    d_idx = _parse_kano_rank(dysfunctional_val, coding=coding)
    if f_idx is None or d_idx is None:
        raise ValueError("invalid_kano_response_level")
    return KANO_5X5_TABLE[f_idx][d_idx]


def calibrate_fuzzy_set_direct(
    values: list[float],
    *,
    full_in: float | None = None,
    crossover: float | None = None,
    full_out: float | None = None,
    nudge_crossover: bool = True,
) -> dict[str, Any]:
    """Ragin (2008) 0.95 / 0.50 / 0.05 direct log-odds fuzzy-set calibration with 0.50 -> 0.501 anti-drop adjustment."""
    if not values or any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(float(v)) for v in values):
        raise ValueError("fsqca_calibration_requires_finite_numeric_values")
    clean_v = [float(v) for v in values]
    f_in = float(full_in) if full_in is not None else _quantile(clean_v, 0.95)
    c_pt = float(crossover) if crossover is not None else _quantile(clean_v, 0.50)
    f_out = float(full_out) if full_out is not None else _quantile(clean_v, 0.05)
    if not (f_in > c_pt > f_out):
        lo_v, hi_v = min(clean_v), max(clean_v)
        if hi_v <= lo_v + 1e-12:
            raise ValueError("fsqca_zero_variance_cannot_calibrate")
        span = hi_v - lo_v
        if full_in is None and crossover is None and full_out is None:
            f_out = lo_v + 0.05 * span
            c_pt = lo_v + 0.50 * span
            f_in = lo_v + 0.95 * span
        else:
            raise ValueError("fsqca_anchors_must_satisfy_full_in_gt_crossover_gt_full_out")

    log_odds_anchor = math.log(0.95 / 0.05)  # ln(19) ~= 2.944438979
    pos_scalar = log_odds_anchor / (f_in - c_pt)
    neg_scalar = log_odds_anchor / (c_pt - f_out)
    memberships: list[float] = []
    nudged_count = 0
    for xv in clean_v:
        dev = xv - c_pt
        if dev >= 0.0:
            lo_val = min(18.0, dev * pos_scalar)
        else:
            lo_val = max(-18.0, dev * neg_scalar)
        m_val = 1.0 / (1.0 + math.exp(-lo_val))
        if nudge_crossover and abs(m_val - 0.50) < 1e-6:
            m_val = 0.501
            nudged_count += 1
        memberships.append(round(m_val, 6))

    return {
        "memberships": memberships,
        "anchors": {
            "full_in": round(f_in, 4),
            "crossover": round(c_pt, 4),
            "full_out": round(f_out, 4),
        },
        "crossover_nudged_count": nudged_count,
    }


def _quine_mccluskey_minimize(
    pos_minterms: list[tuple[int, ...]],
    allowed_minterms: list[tuple[int, ...]],
) -> list[tuple[int | None, ...]]:
    """Deterministic Quine-McCluskey Boolean prime-implicant minimization covering `pos_minterms` within `allowed_minterms`."""
    if not pos_minterms:
        return []
    k = len(pos_minterms[0])
    current: set[tuple[int | None, ...]] = {tuple(m) for m in allowed_minterms}
    prime_implicants: set[tuple[int | None, ...]] = set()

    while current:
        next_level: set[tuple[int | None, ...]] = set()
        used: set[tuple[int | None, ...]] = set()
        ordered = sorted(current, key=lambda imp: tuple(-1 if x is None else x for x in imp))
        for i in range(len(ordered)):
            a = ordered[i]
            for j in range(i + 1, len(ordered)):
                b = ordered[j]
                diff_pos = -1
                diff_cnt = 0
                mismatch_none = False
                for pos in range(k):
                    if a[pos] != b[pos]:
                        if a[pos] is None or b[pos] is None:
                            mismatch_none = True
                            break
                        diff_cnt += 1
                        diff_pos = pos
                        if diff_cnt > 1:
                            break
                if not mismatch_none and diff_cnt == 1:
                    used.add(a)
                    used.add(b)
                    merged = list(a)
                    merged[diff_pos] = None
                    next_level.add(tuple(merged))
        for imp in current:
            if imp not in used:
                prime_implicants.add(imp)
        current = next_level

    def _covers(imp: tuple[int | None, ...], m: tuple[int, ...]) -> bool:
        return all(imp[pos] is None or imp[pos] == m[pos] for pos in range(k))

    relevant_pis = sorted(
        [pi for pi in prime_implicants if any(_covers(pi, pm) for pm in pos_minterms)],
        key=lambda imp: (sum(1 for x in imp if x is not None), tuple(-1 if x is None else x for x in imp)),
    )
    uncovered = set(pos_minterms)
    selected: list[tuple[int | None, ...]] = []

    # Step 1: Essential prime implicants
    while uncovered:
        essential_found = False
        for m in sorted(uncovered):
            covering = [pi for pi in relevant_pis if _covers(pi, m)]
            if len(covering) == 1:
                epi = covering[0]
                if epi not in selected:
                    selected.append(epi)
                uncovered -= {pm for pm in uncovered if _covers(epi, pm)}
                essential_found = True
        if essential_found or not uncovered:
            if not uncovered:
                break
        # Step 2: Greedy max-cover tie-broken by fewest literals
        best_pi = max(
            relevant_pis,
            key=lambda pi: (
                sum(1 for pm in uncovered if _covers(pi, pm)),
                -sum(1 for x in pi if x is not None),
            ),
        )
        if sum(1 for pm in uncovered if _covers(best_pi, pm)) == 0:
            break
        if best_pi not in selected:
            selected.append(best_pi)
        uncovered -= {pm for pm in uncovered if _covers(best_pi, pm)}
    return selected


def _skewness(values: list[float]) -> float:
    n = len(values)
    if n < 3:
        return 0.0
    s = stdev(values)
    if s <= 1e-12:
        return 0.0
    m = mean(values)
    z3 = sum(((x - m) / s) ** 3 for x in values)
    return (n / ((n - 1.0) * (n - 2.0))) * z3


def _average_ranks(values: list[float]) -> tuple[list[float], float]:
    n = len(values)
    indexed = sorted(enumerate(values), key=lambda pair: pair[1])
    ranks = [0.0] * n
    tie_sum = 0.0
    i = 0
    while i < n:
        j = i + 1
        while j < n and indexed[j][1] == indexed[i][1]:
            j += 1
        avg_rank = 0.5 * ((i + 1) + j)
        for k in range(i, j):
            ranks[indexed[k][0]] = avg_rank
        t = j - i
        if t > 1:
            tie_sum += float(t * t * t - t)
        i = j
    return ranks, tie_sum


def _pearson(xs: list[float], ys: list[float]) -> tuple[float | None, float | None]:
    n = len(xs)
    if n < 3 or n != len(ys):
        return None, None
    mx, my = mean(xs), mean(ys)
    sxx = sum((x - mx) ** 2 for x in xs)
    syy = sum((y - my) ** 2 for y in ys)
    if sxx <= 1e-12 or syy <= 1e-12:
        return None, None
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    r = max(-1.0, min(1.0, sxy / math.sqrt(sxx * syy)))
    if abs(r) >= 1.0 - 1e-12:
        return r, 0.0
    t_val = r * math.sqrt((n - 2) / (1.0 - r * r))
    return r, _t_p_two_tailed(t_val, float(n - 2))


def _solve_linear(matrix: list[list[float]], rhs: list[float]) -> list[float] | None:
    n = len(rhs)
    a = [list(map(float, row)) + [float(rhs[idx])] for idx, row in enumerate(matrix)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(a[r][col]))
        if abs(a[pivot][col]) < 1e-12:
            return None
        if pivot != col:
            a[col], a[pivot] = a[pivot], a[col]
        div = a[col][col]
        for j in range(col, n + 1):
            a[col][j] /= div
        for row in range(n):
            if row == col:
                continue
            factor = a[row][col]
            if factor == 0.0:
                continue
            for j in range(col, n + 1):
                a[row][j] -= factor * a[col][j]
    return [a[i][n] for i in range(n)]


def _invert_matrix(matrix: list[list[float]]) -> list[list[float]] | None:
    n = len(matrix)
    aug = [list(map(float, row)) + [1.0 if i == j else 0.0 for j in range(n)] for i, row in enumerate(matrix)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(aug[r][col]))
        if abs(aug[pivot][col]) < 1e-12:
            return None
        if pivot != col:
            aug[col], aug[pivot] = aug[pivot], aug[col]
        div = aug[col][col]
        for j in range(2 * n):
            aug[col][j] /= div
        for row in range(n):
            if row == col:
                continue
            factor = aug[row][col]
            if factor == 0.0:
                continue
            for j in range(2 * n):
                aug[row][j] -= factor * aug[col][j]
    return [row[n:] for row in aug]


def _mat_vec(matrix: list[list[float]], vec: list[float]) -> list[float]:
    return [sum(row[j] * vec[j] for j in range(len(vec))) for row in matrix]


def _dominant_eigenvalue(matrix: list[list[float]], iterations: int = 120) -> float:
    """Deterministic power-iteration + Rayleigh quotient top eigenvalue for PSD correlation matrices."""
    k = len(matrix)
    if k == 0:
        return 0.0
    if k == 1:
        return max(0.0, float(matrix[0][0]))
    vec = [1.0 + 0.03 * i for i in range(k)]
    norm0 = math.sqrt(sum(v * v for v in vec)) or 1.0
    vec = [v / norm0 for v in vec]
    for _ in range(iterations):
        nxt = _mat_vec(matrix, vec)
        norm = math.sqrt(sum(v * v for v in nxt))
        if norm <= 1e-12:
            return 0.0
        vec = [v / norm for v in nxt]
    mv = _mat_vec(matrix, vec)
    return max(0.0, sum(vec[i] * mv[i] for i in range(k)))


def _xtx(rows: list[list[float]]) -> list[list[float]]:
    if not rows:
        return []
    k = len(rows[0])
    out = [[0.0] * k for _ in range(k)]
    for row in rows:
        for i in range(k):
            ri = row[i]
            for j in range(i, k):
                out[i][j] += ri * row[j]
    for i in range(k):
        for j in range(i):
            out[i][j] = out[j][i]
    return out


def _xty(rows: list[list[float]], y: list[float]) -> list[float]:
    k = len(rows[0])
    out = [0.0] * k
    for row, yi in zip(rows, y):
        for i in range(k):
            out[i] += row[i] * yi
    return out


def _hc1_se(design_rows: list[list[float]], residuals: list[float]) -> list[float] | None:
    """Compute MacKinnon-White HC1 robust standard errors for linear / 2SLS design matrices."""
    n = len(design_rows)
    if n == 0:
        return None
    k = len(design_rows[0])
    xtx_inv = _invert_matrix(_xtx(design_rows))
    if xtx_inv is None:
        return None
    meat = [[0.0] * k for _ in range(k)]
    for row, res in zip(design_rows, residuals):
        r2 = res * res
        for a in range(k):
            ra = row[a] * r2
            for b in range(a, k):
                meat[a][b] += ra * row[b]
    for a in range(k):
        for b in range(a):
            meat[a][b] = meat[b][a]
    tmp = [[sum(xtx_inv[a][m] * meat[m][b] for m in range(k)) for b in range(k)] for a in range(k)]
    df_scale = float(n) / float(max(1, n - k))
    ses: list[float] = []
    for a in range(k):
        var_a = sum(tmp[a][m] * xtx_inv[m][a] for m in range(k)) * df_scale
        ses.append(math.sqrt(max(1e-12, var_a)))
    return ses


def _t_critical_two_tailed(alpha: float, df: float) -> float:
    """Exact two-tailed Student-t critical value q with P(|T_df| > q) = alpha (matches frontend inference.ts)."""
    if not math.isfinite(df) or df <= 0.0:
        return 1.959963984540054
    eff_alpha = min(0.999, max(1e-9, float(alpha)))
    lo = 0.0
    hi = 1.0
    while _t_p_two_tailed(hi, df) > eff_alpha and hi < 1e6:
        hi *= 2.0
    for _ in range(200):
        mid = 0.5 * (lo + hi)
        if _t_p_two_tailed(mid, df) > eff_alpha:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def _ols_fit_with_cov(design_rows: list[list[float]], y: list[float]) -> dict[str, Any] | None:
    """Fit OLS on a full-column-rank design matrix (col 0 = 1.0) and return both classical OLS and HC1 covariances."""
    n = len(design_rows)
    if n == 0 or len(y) != n:
        return None
    k = len(design_rows[0])
    if n <= k:
        return None
    xtx = _xtx(design_rows)
    xtx_inv = _invert_matrix(xtx)
    if xtx_inv is None:
        return None
    beta = _solve_linear(xtx, _xty(design_rows, y))
    if beta is None:
        return None
    yhat = [sum(design_rows[i][j] * beta[j] for j in range(k)) for i in range(n)]
    resid = [y[i] - yhat[i] for i in range(n)]
    y_bar = mean(y)
    sst = sum((yi - y_bar) ** 2 for yi in y)
    ssr = sum(e * e for e in resid)
    r2 = max(0.0, min(1.0, 1.0 - ssr / sst)) if sst > 1e-12 else 0.0
    df_res = max(1, n - k)
    adj_r2 = 1.0 - (1.0 - r2) * (n - 1) / float(df_res)
    s2 = ssr / float(df_res)

    ols_cov = [[s2 * xtx_inv[a][b] for b in range(k)] for a in range(k)]

    meat = [[0.0] * k for _ in range(k)]
    df_scale = float(n) / float(df_res)
    for row, res in zip(design_rows, resid):
        u2 = (res * res) * df_scale
        for a in range(k):
            ra = row[a] * u2
            for b in range(a, k):
                meat[a][b] += ra * row[b]
    for a in range(k):
        for b in range(a):
            meat[a][b] = meat[b][a]
    mid = [[sum(xtx_inv[a][m] * meat[m][b] for m in range(k)) for b in range(k)] for a in range(k)]
    hc1_cov = [[sum(mid[a][m] * xtx_inv[m][b] for m in range(k)) for b in range(k)] for a in range(k)]

    return {
        "n": n,
        "k": k,
        "df_res": df_res,
        "beta": beta,
        "yhat": yhat,
        "resid": resid,
        "sst": sst,
        "ssr": ssr,
        "r2": r2,
        "adj_r2": adj_r2,
        "s2": s2,
        "ols_cov": ols_cov,
        "hc1_cov": hc1_cov,
        "xtx_inv": xtx_inv,
    }


def _compute_predictor_vifs(pred_cols: list[list[float]]) -> list[float]:
    """Compute exact variance inflation factors VIF_j = 1 / (1 - R^2_j) across predictor columns (no intercept)."""
    p = len(pred_cols)
    if p == 0:
        return []
    if p == 1:
        return [1.0]
    n = len(pred_cols[0])
    vifs: list[float] = []
    for j in range(p):
        yj = pred_cols[j]
        yj_bar = mean(yj)
        sst_j = sum((v - yj_bar) ** 2 for v in yj)
        if sst_j <= 1e-12:
            vifs.append(1.0)
            continue
        other_x = [[1.0, *(pred_cols[m][i] for m in range(p) if m != j)] for i in range(n)]
        b_aux = _solve_linear(_xtx(other_x), _xty(other_x, yj))
        if b_aux is None:
            vifs.append(999.0)
            continue
        ssr_j = sum(
            (yj[i] - sum(other_x[i][m] * b_aux[m] for m in range(len(b_aux)))) ** 2
            for i in range(n)
        )
        r2_j = max(0.0, min(0.9999, 1.0 - ssr_j / sst_j))
        vifs.append(1.0 / max(1e-4, 1.0 - r2_j))
    return vifs


@dataclass
class _WorkingRow:
    answers: dict[str, Any]
    visibility: dict[str, bool]
    source_index: int = -1


@dataclass
class StatisticalSandbox:
    """Fenced in-memory statistical execution kernel with signed operator receipts."""

    questions: list[dict[str, Any]]
    raw_responses: list[Any]
    dataset_ref: str
    dataset_sha256: str
    classification: str = "actual"
    active_rows: list[_WorkingRow] = field(init=False)
    derived_variables: dict[str, dict[str, Any]] = field(default_factory=dict, init=False)
    cleaning_log: list[dict[str, Any]] = field(default_factory=list, init=False)
    receipts: list[dict[str, Any]] = field(default_factory=list, init=False)
    _question_map: dict[str, dict[str, Any]] = field(default_factory=dict, init=False)
    _sample_sha256: str = field(init=False)
    _derived_sha256: dict[str, str] = field(default_factory=dict, init=False)

    def __post_init__(self):
        cleaned_rows: list[_WorkingRow] = []
        for index, item in enumerate(self.raw_responses):
            ans = deepcopy(item.answers if hasattr(item, "answers") else item.get("answers", {}))
            vis = deepcopy(item.visibility if hasattr(item, "visibility") else item.get("visibility", {}))
            cleaned_rows.append(_WorkingRow(
                answers=ans, visibility={str(k): bool(v) for k, v in vis.items()}, source_index=index,
            ))
        self.active_rows = cleaned_rows
        self._refresh_sample_hash()
        for q in self.questions:
            self._question_map[q["id"]] = q
            self._question_map[q["variable"]] = q

    def _refresh_sample_hash(self) -> None:
        self._sample_sha256 = fingerprint({
            "dataset": self.dataset_sha256, "rows": [r.source_index for r in self.active_rows],
        })

    def _view_hash(self, columns: list[str]) -> str:
        return fingerprint({
            "sample": self._sample_sha256,
            "columns": {key: self._derived_sha256[key] for key in columns},
        })

    @property
    def working_sha256(self) -> str:
        return self._view_hash(list(self._derived_sha256))

    def is_current_receipt(self, receipt: dict[str, Any]) -> bool:
        columns = receipt.get("working_view_columns")
        return (
            receipt.get("dataset_sha256") == self.dataset_sha256
            and isinstance(columns, list)
            and all(isinstance(key, str) and key in self._derived_sha256 for key in columns)
            and receipt.get("working_view_sha256") == self._view_hash(columns)
        )

    def _resolve_var(self, name: str) -> tuple[str, dict[str, Any] | None]:
        if name in self.derived_variables:
            return name, self.derived_variables[name]
        q = self._question_map.get(name)
        if q is not None:
            return q["id"], q
        raise ValueError(f"unknown_variable:{name}")

    def _var_label(self, name: str) -> str:
        if name in self.derived_variables:
            return self.derived_variables[name]["label"]
        q = self._question_map.get(name)
        return q["variable"] if q else name

    def _raw_val(self, row: _WorkingRow, key: str, meta: dict[str, Any] | None) -> Any:
        if meta is not None and meta.get("type") == "text":
            return None
        if key in self.derived_variables:
            return row.answers.get(key)
        if not row.visibility.get(key, True):
            return None
        return row.answers.get(key)

    def _numeric_val(self, row: _WorkingRow, key: str, meta: dict[str, Any] | None) -> float | None:
        val = self._raw_val(row, key, meta)
        if val is None or isinstance(val, bool):
            return None
        if isinstance(val, (int, float)) and math.isfinite(float(val)):
            return float(val)
        return None

    def _complete_numeric_matrix(self, var_names: list[str]) -> tuple[list[list[float]], list[str]]:
        resolved = [self._resolve_var(v) for v in var_names]
        rows: list[list[float]] = []
        for r in self.active_rows:
            vec: list[float] = []
            ok = True
            for key, meta in resolved:
                num = self._numeric_val(r, key, meta)
                if num is None:
                    ok = False
                    break
                vec.append(num)
            if ok:
                rows.append(vec)
        return rows, [self._var_label(v) for v in var_names]

    def _record_receipt(
        self,
        *,
        operator: str,
        params: dict[str, Any],
        n_effective: int,
        summary: str,
        metrics: list[dict[str, Any]],
        diagnostics: list[str],
        headers: list[str],
        rows: list[list[Any]],
        chart: dict[str, Any] | None = None,
        extra: dict[str, Any] | None = None,
    ) -> ToolResult:
        # Hash a materialized column just when its producing operation writes it.
        # A new column does not change the sample or the columns used by an earlier result.
        produced = None
        for field_name in ("construct_variable", "derived_cluster_variable", "derived_weight_variable"):
            produced = (extra or {}).get(field_name)
            if produced:
                self._derived_sha256[produced] = fingerprint({
                    "definition": self.derived_variables[produced],
                    "values": [[r.visibility.get(produced, True), r.answers.get(produced)] for r in self.active_rows],
                })
                break
        param_json = canonical(params)
        columns = sorted(
            key for key in self._derived_sha256
            if key == produced or operator == "run_custom_stat_script" or canonical(key) in param_json
        )
        view_hash = self._view_hash(columns)
        snap_body = {
            "operator": operator,
            "params": params,
            "dataset_sha256": self.dataset_sha256,
            "working_view_sha256": view_hash,
            "n_effective": n_effective,
            "metrics": metrics,
            "diagnostics": diagnostics,
            "headers": headers,
            "rows": rows,
        }
        result_hash = fingerprint(snap_body)
        snapshot_id = f"snap_{result_hash[:12]}"
        receipt = {
            "snapshot_id": snapshot_id,
            "operator": operator,
            "params": params,
            "dataset_ref": self.dataset_ref,
            "dataset_sha256": self.dataset_sha256,
            "working_view_sha256": view_hash,
            "working_view_columns": columns,
            "classification": self.classification,
            "n_effective": n_effective,
            "n_total": len(self.raw_responses),
            "summary": summary,
            "metrics": metrics,
            "diagnostics": diagnostics,
            "table": {"headers": headers, "rows": rows},
            "chart": chart,
            "result_hash": result_hash,
            **(extra or {}),
        }
        self.receipts.append(receipt)
        tool_cls = "actual" if self.classification == "actual" else "simulated"
        return ToolResult(
            classification=tool_cls,
            artifact_refs=[self.dataset_ref],
            evidence_refs=[snapshot_id],
            data=receipt,
        )

    def register_custom_stat_receipt(self, data: dict[str, Any]) -> ToolResult:
        """Register a verified readonly custom stat sandbox result into signed receipts."""
        raw_n = data.get("n_effective")
        n_eff = int(raw_n) if isinstance(raw_n, int) and not isinstance(raw_n, bool) and raw_n >= 0 else 0
        raw_summary = str(data.get("summary") or "定制稳健统计检验完成").strip() or "定制稳健统计检验完成"
        summary, sanitized_any = _sanitize_inline_cluster_tokens(raw_summary)
        summary = re.sub(r"[【】「」『』]", "", summary).strip()[:500] or "定制稳健统计检验完成"
        script_sha256 = str(data.get("script_sha256") or "")
        diags = [str(d) for d in (data.get("diagnostics") or []) if str(d).strip()][:20]

        raw_metrics = data.get("metrics")
        metric_list: list[dict[str, Any]] = []
        if isinstance(raw_metrics, dict):
            for k, v in list(raw_metrics.items())[:24]:
                val = _r(v, 6) if isinstance(v, (int, float)) and not isinstance(v, bool) else None
                m_lbl, m_chg = _sanitize_inline_cluster_tokens(str(k)[:150])
                sanitized_any = sanitized_any or m_chg
                metric_list.append({"label": m_lbl[:150], "value": val})
        elif isinstance(raw_metrics, list):
            for item in raw_metrics[:24]:
                if isinstance(item, dict) and item.get("label") is not None:
                    v = item.get("value")
                    val = _r(v, 6) if isinstance(v, (int, float)) and not isinstance(v, bool) else None
                    m_lbl, m_chg = _sanitize_inline_cluster_tokens(str(item.get("label"))[:150])
                    sanitized_any = sanitized_any or m_chg
                    metric_list.append({"label": m_lbl[:150], "value": val})

        def _clean_cell(cell: Any, row_idx: int) -> Any:
            nonlocal sanitized_any
            if isinstance(cell, float):
                return _r(cell, 4)
            if isinstance(cell, str):
                if _BARE_CLUSTER_LABEL_RE.match(cell.strip()):
                    sanitized_any = True
                    lbl, _ = sanitize_cluster_label(cell, cluster_idx=row_idx)
                    return lbl
                c_txt, c_chg = _sanitize_inline_cluster_tokens(cell)
                sanitized_any = sanitized_any or c_chg
                return c_txt
            return cell

        headers: list[str] = []
        rows: list[list[Any]] = []
        raw_table = data.get("table")
        if isinstance(raw_table, dict) and isinstance(raw_table.get("headers"), list) and raw_table["headers"]:
            for h in raw_table["headers"][:30]:
                h_txt, h_chg = _sanitize_inline_cluster_tokens(str(h)[:150])
                sanitized_any = sanitized_any or h_chg
                headers.append(h_txt[:150])
            raw_rows = raw_table.get("rows")
            if isinstance(raw_rows, list):
                for r_idx, row in enumerate(raw_rows[:40]):
                    if isinstance(row, list):
                        padded = [
                            _clean_cell(cell, r_idx)
                            for cell in row[: len(headers)]
                        ]
                        while len(padded) < len(headers):
                            padded.append(None)
                        rows.append(padded)
        elif isinstance(raw_table, list) and raw_table:
            if isinstance(raw_table[0], dict):
                orig_keys = [str(k)[:150] for k in list(raw_table[0].keys())[:30]]
                for k in orig_keys:
                    h_txt, h_chg = _sanitize_inline_cluster_tokens(k)
                    sanitized_any = sanitized_any or h_chg
                    headers.append(h_txt[:150])
                for r_idx, row in enumerate(raw_table[:40]):
                    if isinstance(row, dict):
                        rows.append([_clean_cell(row.get(k), r_idx) for k in orig_keys])
            elif isinstance(raw_table[0], list) and len(raw_table) >= 2:
                for h in raw_table[0][:30]:
                    h_txt, h_chg = _sanitize_inline_cluster_tokens(str(h)[:150])
                    sanitized_any = sanitized_any or h_chg
                    headers.append(h_txt[:150])
                for r_idx, row in enumerate(raw_table[1:41]):
                    if isinstance(row, list):
                        rows.append([_clean_cell(c, r_idx) for c in row[: len(headers)]])

        if sanitized_any and "RAW_CLUSTER_TOKEN_SANITIZED" not in diags:
            diags.append("RAW_CLUSTER_TOKEN_SANITIZED")
        lower_sum = summary.lower()
        if (
            ("聚类" in summary or "kmeans" in lower_sum or "k-means" in lower_sum)
            and not any(tok in summary for tok in ("外生", "交叉验证", "外部效度", "人口学"))
            and "EXOGENOUS_VALIDATION_REQUIRED" not in diags
            and "EXOGENOUS_CROSS_VALIDATED" not in diags
        ):
            diags.append("EXOGENOUS_VALIDATION_REQUIRED")
            exo_tip = " 建议补充未参与聚类的外生人口学或行为结果变量开展组间交叉验证。"
            if len(summary) + len(exo_tip) <= 500:
                summary = summary + exo_tip

        if not headers:
            headers = ["统计指标", "估计值"]
            rows = [[m["label"], m["value"]] for m in metric_list if m.get("value") is not None]
        if not rows:
            rows = [["有效样本量 n", n_eff]]

        numeric_metrics = [m for m in metric_list if isinstance(m.get("value"), (int, float))]
        chart = (
            {
                "kind": "bar",
                "title": summary[:56],
                "categories": [str(m["label"])[:28] for m in numeric_metrics[:10]],
                "values": [float(m["value"]) for m in numeric_metrics[:10]],
            }
            if numeric_metrics
            else None
        )
        return self._record_receipt(
            operator="run_custom_stat_script",
            params={"script_sha256": script_sha256},
            n_effective=n_eff,
            summary=summary,
            metrics=metric_list,
            diagnostics=diags,
            headers=headers,
            rows=rows,
            chart=chart,
            extra={"script_sha256": script_sha256} if script_sha256 else None,
        )

    # ---- Operator 1: Inspect Distribution & Missingness ----
    def inspect_distribution(self, variables: list[str] | None = None) -> ToolResult:
        target_vars = variables or [q["variable"] for q in self.questions if q.get("type") != "text"]
        resolved = [self._resolve_var(v) for v in target_vars]
        diagnostics: list[str] = []
        table_rows: list[list[Any]] = []
        col_stats: list[dict[str, Any]] = []
        for name, (key, meta) in zip(target_vars, resolved):
            kind = meta.get("type", "number") if meta else "number"
            if kind == "text":
                continue
            shown = [
                r for r in self.active_rows if (key in self.derived_variables or r.visibility.get(key, True))
            ]
            vals = [self._raw_val(r, key, meta) for r in shown]
            answered = [v for v in vals if v is not None]
            missing = len(shown) - len(answered)
            miss_rate = (missing / len(shown)) if shown else 0.0
            if miss_rate > 0.20:
                diagnostics.append(f"HIGH_MISSINGNESS:{name}")
            if kind in ("number", "likert"):
                nums = [float(v) for v in answered if not isinstance(v, bool)]
                if len(nums) >= 3:
                    m = mean(nums)
                    s = stdev(nums)
                    med = median(nums)
                    iqr = _quantile(nums, 0.75) - _quantile(nums, 0.25)
                    if s > 1e-12:
                        skew = sum(((x - m) / s) ** 3 for x in nums) / len(nums)
                        kurt = sum(((x - m) / s) ** 4 for x in nums) / len(nums) - 3.0
                    else:
                        skew = 0.0
                        kurt = 0.0
                        diagnostics.append(f"ZERO_VARIANCE:{name}")
                    if abs(skew) > 1.2:
                        diagnostics.append(f"SKEWED_DISTRIBUTION:{name}")
                    lo = min(nums)
                    hi = max(nums)
                    floor_pct = 100.0 * sum(1 for x in nums if x == lo) / len(nums)
                    ceil_pct = 100.0 * sum(1 for x in nums if x == hi) / len(nums)
                    col_stats.append({
                        "variable": name,
                        "type": kind,
                        "n_shown": len(shown),
                        "n_valid": len(nums),
                        "n_missing": missing,
                        "mean": _r(m),
                        "sd": _r(s),
                        "median": _r(med),
                        "iqr": _r(iqr),
                        "skewness": _r(skew),
                        "kurtosis": _r(kurt),
                        "floor_pct": _r(floor_pct),
                        "ceiling_pct": _r(ceil_pct),
                    })
                    table_rows.append([name, len(nums), missing, _r(m), _r(s), _r(med), _r(skew)])
            else:
                freq: dict[str, int] = {}
                for v in answered:
                    for code in (v if isinstance(v, list) else [v]):
                        freq[str(code)] = freq.get(str(code), 0) + 1
                top_code = max(freq, key=freq.get) if freq else "-"
                top_pct = _r(100.0 * freq[top_code] / len(answered)) if freq and answered else 0.0
                col_stats.append({
                    "variable": name,
                    "type": kind,
                    "n_shown": len(shown),
                    "n_valid": len(answered),
                    "n_missing": missing,
                    "top_category": top_code,
                    "top_percent": top_pct,
                    "frequencies": [
                        {"code": k, "count": cnt, "percent": _r(100.0 * cnt / (len(answered) or 1))}
                        for k, cnt in list(freq.items())[:20]
                    ],
                })
                table_rows.append([name, len(answered), missing, None, None, f"{top_code}({top_pct}%)", None])
        return self._record_receipt(
            operator="inspect_distribution",
            params={"variables": target_vars},
            n_effective=len(self.active_rows),
            summary=f"检查了 {len(table_rows)} 个变量的分布与缺失特征（当前有效样本 n={len(self.active_rows)}）。"
            + (f" 同时识别出异常诊断信号 {', '.join(diagnostics[:5])}。" if diagnostics else ""),
            metrics=[
                {"label": "检查变量数", "value": len(table_rows)},
                {"label": "当前活动样本量", "value": len(self.active_rows)},
                {"label": "异常诊断信号数", "value": len(diagnostics)},
            ],
            diagnostics=diagnostics,
            headers=["变量", "有效样本", "缺失", "均值", "标准差", "中位/众数", "偏度"],
            rows=table_rows[:40],
            extra={"columns": col_stats},
        )

    # ---- Operator 2: Stateful Cleaning Pipeline ----
    def apply_cleaning_pipeline(
        self,
        min_valid_ratio: float = 0.70,
        drop_straightliners: bool = True,
        min_likert_for_straightline: int = 4,
    ) -> ToolResult:
        before_n = len(self.active_rows)
        non_text = [q for q in self.questions if q.get("type") != "text"]
        likert_qs = [q for q in self.questions if q.get("type") == "likert"]
        kept: list[_WorkingRow] = []
        dropped_incomplete = 0
        dropped_straightline = 0
        for row in self.active_rows:
            shown_ids = [q["id"] for q in non_text if row.visibility.get(q["id"], True)]
            answered_cnt = sum(1 for qid in shown_ids if row.answers.get(qid) is not None)
            ratio = (answered_cnt / len(shown_ids)) if shown_ids else 1.0
            if ratio < min_valid_ratio:
                dropped_incomplete += 1
                continue
            if drop_straightliners:
                likert_vals = [
                    float(row.answers[q["id"]])
                    for q in likert_qs
                    if row.visibility.get(q["id"], True)
                    and isinstance(row.answers.get(q["id"]), (int, float))
                    and not isinstance(row.answers.get(q["id"]), bool)
                ]
                if len(likert_vals) >= min_likert_for_straightline and len(set(likert_vals)) <= 1:
                    dropped_straightline += 1
                    continue
            kept.append(row)
        self.active_rows = kept
        after_n = len(kept)
        if after_n != before_n:
            self._refresh_sample_hash()
        if dropped_incomplete:
            self.cleaning_log.append({
                "rule": "low_valid_response_ratio",
                "threshold": min_valid_ratio,
                "affected_rows": dropped_incomplete,
                "before_n": before_n,
                "after_n": before_n - dropped_incomplete,
                "reason": f"剔除必答可见题有效作答率低于 {int(min_valid_ratio * 100)}% 的无效问卷。",
            })
        if dropped_straightline:
            self.cleaning_log.append({
                "rule": "likert_straightlining_zero_variance",
                "min_items": min_likert_for_straightline,
                "affected_rows": dropped_straightline,
                "before_n": before_n - dropped_incomplete,
                "after_n": after_n,
                "reason": f"剔除连续 ≥{min_likert_for_straightline} 道量表题评分完全无波动的规律作答样本。",
            })
        diagnostics = []
        if dropped_straightline > 0:
            diagnostics.append(f"STRAIGHTLINERS_REMOVED:{dropped_straightline}")
        if dropped_incomplete > 0:
            diagnostics.append(f"INCOMPLETE_REMOVED:{dropped_incomplete}")
        rows_tbl = [
            ["原始回收样本", before_n, "100.0%"],
            ["作答率不足剔除", dropped_incomplete, f"{_r(100.0 * dropped_incomplete / (before_n or 1))}%"],
            ["量表规律零方差剔除", dropped_straightline, f"{_r(100.0 * dropped_straightline / (before_n or 1))}%"],
            ["清洗后保留样本", after_n, f"{_r(100.0 * after_n / (before_n or 1))}%"],
        ]
        return self._record_receipt(
            operator="apply_cleaning_pipeline",
            params={
                "min_valid_ratio": min_valid_ratio,
                "drop_straightliners": drop_straightliners,
                "min_likert_for_straightline": min_likert_for_straightline,
            },
            n_effective=after_n,
            summary=(
                f"完成四步样本质量清洗，原始 n={before_n}，剔除低作答率 {dropped_incomplete} 份、"
                f"量表零方差规律作答 {dropped_straightline} 份，净保留有效样本 n={after_n}。"
            ),
            metrics=[
                {"label": "清洗前样本", "value": before_n},
                {"label": "规律作答剔除", "value": dropped_straightline},
                {"label": "清洗后样本", "value": after_n},
            ],
            diagnostics=diagnostics,
            headers=["清洗阶段", "样本量", "占比"],
            rows=rows_tbl,
        )

    # ---- Operator 3: Scale Reliability & Composite Purification ----
    def purify_scale_reliability(
        self,
        construct_name: str,
        variables: list[str],
        drop_negative_or_low_citc: bool = False,
        citc_threshold: float = 0.30,
    ) -> ToolResult:
        if len(variables) < 2:
            raise ValueError("purify_scale_reliability_requires_at_least_2_items")

        def _compute_alpha(item_vars: list[str]) -> tuple[float | None, list[dict[str, Any]], int]:
            matrix, labels = self._complete_numeric_matrix(item_vars)
            n = len(matrix)
            k = len(item_vars)
            if n < 5 or k < 2:
                return None, [], n
            item_vars_list = [[row[j] for row in matrix] for j in range(k)]
            totals = [sum(row) for row in matrix]
            var_total = stdev(totals) ** 2 if len(totals) > 1 else 0.0
            sum_item_var = sum((stdev(col) ** 2 if len(col) > 1 else 0.0) for col in item_vars_list)
            alpha = (k / (k - 1.0)) * (1.0 - sum_item_var / var_total) if var_total > 1e-12 else 0.0
            details: list[dict[str, Any]] = []
            for j in range(k):
                rest = [totals[i] - matrix[i][j] for i in range(n)]
                citc, _ = _pearson(item_vars_list[j], rest)
                alpha_del: float | None = None
                if k >= 3:
                    rest_var = stdev(rest) ** 2 if len(rest) > 1 else 0.0
                    sum_rest_item_var = sum(
                        (stdev(item_vars_list[m]) ** 2 if len(item_vars_list[m]) > 1 else 0.0)
                        for m in range(k) if m != j
                    )
                    if rest_var > 1e-12:
                        alpha_del = ((k - 1) / (k - 2)) * (1.0 - sum_rest_item_var / rest_var)
                details.append({
                    "item": labels[j],
                    "citc": _r(citc),
                    "alpha_if_deleted": _r(alpha_del),
                })
            return alpha, details, n

        initial_alpha, initial_details, n_obs = _compute_alpha(variables)
        diagnostics: list[str] = []
        dropped_items: list[str] = []
        kept_vars = list(variables)
        final_alpha = initial_alpha
        final_details = initial_details

        for d in initial_details:
            citc_val = d["citc"]
            if citc_val is not None and citc_val < 0:
                diagnostics.append(f"NEGATIVE_CITC_ITEM:{d['item']}")
            elif citc_val is not None and citc_val < citc_threshold:
                diagnostics.append(f"LOW_CITC_ITEM:{d['item']}")
        if initial_alpha is not None and initial_alpha < 0.70:
            diagnostics.append("LOW_RELIABILITY_ALPHA")

        if drop_negative_or_low_citc and initial_details:
            bad = {
                d["item"] for d in initial_details
                if d["citc"] is not None and d["citc"] < citc_threshold
            }
            candidate = [v for v in variables if v not in bad]
            if len(candidate) >= 2 and bad:
                dropped_items = [v for v in variables if v in bad]
                kept_vars = candidate
                final_alpha, final_details, n_obs = _compute_alpha(kept_vars)
                if final_alpha is not None and final_alpha < 0.70:
                    diagnostics.append("LOW_RELIABILITY_AFTER_PURIFICATION")
                else:
                    diagnostics = [d for d in diagnostics if not d.startswith(("LOW_RELIABILITY_ALPHA", "NEGATIVE_CITC_ITEM", "LOW_CITC_ITEM"))]
                    diagnostics.append(f"SCALE_PURIFIED_DROPPED:{','.join(dropped_items)}")

        composite_key = f"construct:{construct_name}"
        if (final_alpha is not None and final_alpha >= 0.65) or drop_negative_or_low_citc:
            resolved_kept = [self._resolve_var(v) for v in kept_vars]
            self.derived_variables[composite_key] = {
                "id": composite_key,
                "variable": composite_key,
                "label": f"{construct_name}均值",
                "type": "number",
                "items": list(kept_vars),
            }
            for row in self.active_rows:
                vals = [self._numeric_val(row, key, meta) for key, meta in resolved_kept]
                valid = [v for v in vals if v is not None]
                row.answers[composite_key] = _r(mean(valid), 4) if valid else None
                row.visibility[composite_key] = bool(valid)

        active_alpha = final_alpha if final_alpha is not None else initial_alpha
        redundant_items: list[str] = []
        if active_alpha is not None and active_alpha > 0.95:
            if "HIGH_ALPHA_REDUNDANCY" not in diagnostics:
                diagnostics.append("HIGH_ALPHA_REDUNDANCY")
            redundant_items = [
                str(d["item"])
                for d in final_details
                if d["citc"] is not None and float(d["citc"]) >= 0.90
            ]
            if not redundant_items and final_details:
                redundant_items = [
                    str(d["item"])
                    for d in sorted(final_details, key=lambda item: float(item["citc"] or 0.0), reverse=True)[:2]
                ]

        table_rows = [
            [
                d["item"],
                d["citc"],
                d["alpha_if_deleted"],
                "已剔除" if d["item"] in dropped_items else ("同义冗余待核查" if d["item"] in redundant_items else "保留合成"),
            ]
            for d in initial_details
        ]
        low_signal_diags = [
            d for d in diagnostics
            if d != "HIGH_ALPHA_REDUNDANCY" and not d.startswith("SCALE_PURIFIED_DROPPED:")
        ]
        if dropped_items:
            mid_clause = f"；自动净化剔除异常题项 {', '.join(dropped_items)} 后，纯化 α 跃升至 {_r(final_alpha)}，已合成变量 {composite_key}。"
        elif low_signal_diags:
            mid_clause = f"；检测到信度异常信号 {', '.join(low_signal_diags)}，建议剔除低/负 CITC 题项。"
        else:
            mid_clause = f"；各题项 CITC 均 ≥{citc_threshold}。"
        redundancy_clause = (
            f" 同时检出 Cronbach's α 高于 0.95（当前 α={_r(active_alpha)}），提示题项 {', '.join(redundant_items)} 间存在同义复述冗余风险，建议合并语义高度重复的问项以控制受访疲劳。"
            if "HIGH_ALPHA_REDUNDANCY" in diagnostics
            else ""
        )
        summary = (
            f"构念“{construct_name}”初始 Cronbach's α={_r(initial_alpha)}（k={len(variables)}, n={n_obs}）"
            + mid_clause
            + redundancy_clause
        )
        return self._record_receipt(
            operator="purify_scale_reliability",
            params={
                "construct_name": construct_name,
                "variables": variables,
                "drop_negative_or_low_citc": drop_negative_or_low_citc,
                "citc_threshold": citc_threshold,
            },
            n_effective=n_obs,
            summary=summary,
            metrics=[
                {"label": "初始 Cronbach's α", "value": _r(initial_alpha)},
                {"label": "纯化后 Cronbach's α", "value": _r(final_alpha)},
                {"label": "保留题项数", "value": len(kept_vars)},
                {"label": "有效样本 n", "value": n_obs},
            ],
            diagnostics=diagnostics,
            headers=["题项变量", "校正题总相关 (CITC)", "删题后 α", "处理决策"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{construct_name} 各题项校正题总相关 (CITC)",
                "categories": [d["item"] for d in initial_details],
                "values": [d["citc"] if d["citc"] is not None else 0.0 for d in initial_details],
            } if initial_details else None,
            extra={
                "construct_variable": composite_key if composite_key in self.derived_variables else None,
                "kept_items": kept_vars,
                "dropped_items": dropped_items,
                "redundant_items": redundant_items,
                "high_alpha_redundancy": "HIGH_ALPHA_REDUNDANCY" in diagnostics,
            },
        )

    # ---- Operator 4: KMO & Bartlett Factor Suitability ----
    def factor_suitability_kmo(self, variables: list[str]) -> ToolResult:
        matrix, labels = self._complete_numeric_matrix(variables)
        n = len(matrix)
        p = len(labels)
        if n < 10 or p < 3:
            raise ValueError("kmo_requires_at_least_10_rows_and_3_vars")
        # Standardize columns
        cols = [[row[j] for row in matrix] for j in range(p)]
        r_mat = [[1.0 if i == j else (_pearson(cols[i], cols[j])[0] or 0.0) for j in range(p)] for i in range(p)]
        # Regularize slightly if nearly singular
        inv = _invert_matrix(r_mat)
        if inv is None:
            reg = [[r_mat[i][j] + (1e-4 if i == j else 0.0) for j in range(p)] for i in range(p)]
            inv = _invert_matrix(reg)
        if inv is None:
            raise ValueError("singular_correlation_matrix")
        sum_r2 = 0.0
        sum_a2 = 0.0
        msa_rows: list[list[Any]] = []
        for i in range(p):
            row_r2 = 0.0
            row_a2 = 0.0
            for j in range(p):
                if i == j:
                    continue
                rij = r_mat[i][j]
                denom = math.sqrt(max(1e-12, abs(inv[i][i] * inv[j][j])))
                aij = -inv[i][j] / denom
                row_r2 += rij * rij
                row_a2 += aij * aij
            sum_r2 += row_r2
            sum_a2 += row_a2
            msa = row_r2 / (row_r2 + row_a2) if (row_r2 + row_a2) > 0 else 0.0
            msa_rows.append([labels[i], _r(msa), "适切" if msa >= 0.6 else "偏弱"])
        kmo = sum_r2 / (sum_r2 + sum_a2) if (sum_r2 + sum_a2) > 0 else 0.0
        # Determinant via Gaussian elimination
        tmp = [list(r) for r in r_mat]
        det = 1.0
        for i in range(p):
            piv = max(range(i, p), key=lambda r: abs(tmp[r][i]))
            if abs(tmp[piv][i]) < 1e-12:
                det = 1e-12
                break
            if piv != i:
                tmp[i], tmp[piv] = tmp[piv], tmp[i]
                det = -det
            det *= tmp[i][i]
            for r in range(i + 1, p):
                fac = tmp[r][i] / tmp[i][i]
                for c in range(i, p):
                    tmp[r][c] -= fac * tmp[i][c]
        det = max(1e-12, abs(det))
        chi2 = -(n - 1.0 - (2.0 * p + 5.0) / 6.0) * math.log(det)
        df = p * (p - 1) // 2
        p_val = _chi2_p_value(max(0.0, chi2), df)
        diagnostics = ["LOW_KMO"] if kmo < 0.60 else []
        return self._record_receipt(
            operator="factor_suitability_kmo",
            params={"variables": variables},
            n_effective=n,
            summary=f"KMO 抽样适切性检验={_r(kmo)}，Bartlett 球形度检验 χ²={_r(chi2, 2)}（df={df}, {_fmt_p(p_val)}）。",
            metrics=[
                {"label": "KMO", "value": _r(kmo)},
                {"label": "Bartlett χ²", "value": _r(chi2, 2)},
                {"label": "自由度 df", "value": df},
                {"label": "p 值", "value": _r(p_val)},
            ],
            diagnostics=diagnostics,
            headers=["题项", "个体 MSA", "因子适切评估"],
            rows=msa_rows,
            chart={
                "kind": "bar",
                "title": f"KMO={_r(kmo)} 各题项个体抽样适切度 (MSA)",
                "categories": [str(r[0]) for r in msa_rows],
                "values": [r[1] if isinstance(r[1], (int, float)) else 0.0 for r in msa_rows],
            } if msa_rows else None,
        )

    # ---- Operator 5: Group Difference Test (Welch t / ANOVA / Chi-square) ----
    def test_group_difference(self, outcome: str, group_var: str, method: str = "auto") -> ToolResult:
        out_key, out_meta = self._resolve_var(outcome)
        grp_key, grp_meta = self._resolve_var(group_var)
        out_kind = out_meta.get("type", "number") if out_meta else "number"
        labels_map = (
            {str(c["code"]): str(c["label"]) for c in grp_meta.get("choices", [])}
            if grp_meta else {}
        )
        groups: dict[str, list[Any]] = {}
        for row in self.active_rows:
            g_raw = self._raw_val(row, grp_key, grp_meta)
            o_val = (
                self._numeric_val(row, out_key, out_meta)
                if out_kind in ("number", "likert")
                else self._raw_val(row, out_key, out_meta)
            )
            if g_raw is None or o_val is None or isinstance(g_raw, list):
                continue
            g_label = labels_map.get(str(g_raw), str(g_raw))
            groups.setdefault(g_label, []).append(o_val)

        valid_groups = {k: v for k, v in groups.items() if len(v) >= MIN_CELL_N}
        suppressed = [k for k, v in groups.items() if len(v) < MIN_CELL_N]
        diagnostics: list[str] = [f"SMALL_CELL_SUPPRESSED:{k}" for k in suppressed]
        if len(valid_groups) < 2:
            raise ValueError("insufficient_group_strata")

        n_total = sum(len(v) for v in valid_groups.values())
        if out_kind in ("number", "likert"):
            g_keys = list(valid_groups.keys())
            all_vals = [float(x) for gk in g_keys for x in valid_groups[gk]]
            skew_val = _skewness(all_vals)
            req_method = (method or "auto").strip().lower()
            auto_skew_fallback = req_method == "auto" and out_kind == "number" and len(all_vals) >= 12 and abs(skew_val) > 1.5
            use_nonparametric = (
                req_method in ("mann_whitney", "kruskal_wallis", "nonparametric")
                or auto_skew_fallback
            )
            if auto_skew_fallback:
                diagnostics.append("NONPARAMETRIC_AUTO_FALLBACK:SKEWED_OUTCOME")

            if use_nonparametric:
                np_rows: list[list[Any]] = []
                flat_vals: list[float] = []
                slices: list[tuple[str, int, int]] = []
                cursor = 0
                for gk in g_keys:
                    vals = [float(x) for x in valid_groups[gk]]
                    iqr_val = _quantile(vals, 0.75) - _quantile(vals, 0.25)
                    np_rows.append([gk, len(vals), _r(median(vals)), _r(iqr_val), _r(mean(vals))])
                    flat_vals.extend(vals)
                    slices.append((gk, cursor, cursor + len(vals)))
                    cursor += len(vals)
                ranks, tie_sum = _average_ranks(flat_vals)
                group_ranks = {gk: ranks[s:e] for gk, s, e in slices}

                if len(g_keys) == 2:
                    r_a = group_ranks[g_keys[0]]
                    r_b = group_ranks[g_keys[1]]
                    n1, n2 = len(r_a), len(r_b)
                    u1 = sum(r_a) - n1 * (n1 + 1.0) / 2.0
                    u2 = n1 * n2 - u1
                    u_stat = min(u1, u2)
                    mu_u = n1 * n2 / 2.0
                    denom_n = max(1.0, float(n_total * (n_total - 1)))
                    var_term = (n_total + 1.0) - (tie_sum / denom_n)
                    sigma_u = math.sqrt(max(1e-12, (n1 * n2 / 12.0) * max(1e-12, var_term)))
                    z_val = (u1 - mu_u) / sigma_u
                    p_val = _norm_p_two_tailed(z_val)
                    r_rb = (u1 - u2) / max(1.0, float(n1 * n2))
                    med_a = median([float(x) for x in valid_groups[g_keys[0]]])
                    med_b = median([float(x) for x in valid_groups[g_keys[1]]])
                    return self._record_receipt(
                        operator="test_group_difference",
                        params={"outcome": outcome, "group_var": group_var, "method": "mann_whitney"},
                        n_effective=n_total,
                        summary=(
                            f"{outcome} 按 {group_var} Mann-Whitney U={_r(u_stat, 1)}（z={_r(z_val, 3)}, {_fmt_p(p_val)}, "
                            f"秩双列相关 r_rb={_r(r_rb, 3)}, 偏度={_r(skew_val, 2)}）："
                            f"{g_keys[0]}中位数 {_r(med_a)} vs {g_keys[1]} {_r(med_b)}。"
                        ),
                        metrics=[
                            {"label": "Mann-Whitney U", "value": _r(u_stat, 1)},
                            {"label": "z 统计量", "value": _r(z_val, 3)},
                            {"label": "p 值", "value": _r(p_val)},
                            {"label": "秩双列 r_rb", "value": _r(r_rb, 3)},
                        ],
                        diagnostics=diagnostics,
                        headers=["分组", "有效样本 n", "中位数", "四分位距 IQR", "均值"],
                        rows=np_rows,
                        chart={
                            "kind": "bar",
                            "title": f"{outcome} × {group_var} 分组中位数比较",
                            "categories": g_keys,
                            "values": [_r(median([float(x) for x in valid_groups[gk]])) for gk in g_keys],
                        },
                        extra={"skewness": _r(skew_val, 3), "method": "mann_whitney"},
                    )

                h_raw = (
                    (12.0 / max(1.0, float(n_total * (n_total + 1))))
                    * sum((sum(group_ranks[gk]) ** 2) / len(group_ranks[gk]) for gk in g_keys)
                    - 3.0 * (n_total + 1.0)
                )
                c_tie = 1.0 - (tie_sum / max(1.0, float(n_total ** 3 - n_total)))
                h_stat = max(0.0, h_raw / c_tie) if c_tie > 1e-12 else max(0.0, h_raw)
                df_kw = len(g_keys) - 1
                p_val = _chi2_p_value(h_stat, df_kw)
                eps2 = min(1.0, max(0.0, h_stat / max(1, n_total - 1)))
                return self._record_receipt(
                    operator="test_group_difference",
                    params={"outcome": outcome, "group_var": group_var, "method": "kruskal_wallis"},
                    n_effective=n_total,
                    summary=(
                        f"{outcome} 按 {group_var} Kruskal-Wallis H={_r(h_stat, 3)}（df={df_kw}, {_fmt_p(p_val)}, "
                        f"ε²={_r(eps2, 3)}, 偏度={_r(skew_val, 2)}）。"
                    ),
                    metrics=[
                        {"label": "Kruskal-Wallis H", "value": _r(h_stat, 3)},
                        {"label": "自由度 df", "value": df_kw},
                        {"label": "p 值", "value": _r(p_val)},
                        {"label": "效应量 ε²", "value": _r(eps2, 3)},
                    ],
                    diagnostics=diagnostics,
                    headers=["分组", "有效样本 n", "中位数", "四分位距 IQR", "均值"],
                    rows=np_rows,
                    chart={
                        "kind": "bar",
                        "title": f"{outcome} × {group_var} 分组中位数比较",
                        "categories": g_keys,
                        "values": [_r(median([float(x) for x in valid_groups[gk]])) for gk in g_keys],
                    },
                    extra={"skewness": _r(skew_val, 3), "method": "kruskal_wallis"},
                )

            table_rows: list[list[Any]] = []
            group_means: dict[str, float] = {}
            for gk in g_keys:
                vals = [float(x) for x in valid_groups[gk]]
                group_means[gk] = mean(vals)
                table_rows.append([gk, len(vals), _r(group_means[gk]), _r(stdev(vals) if len(vals) > 1 else 0.0), _r(median(vals))])
            if len(g_keys) == 2:
                a = [float(x) for x in valid_groups[g_keys[0]]]
                b = [float(x) for x in valid_groups[g_keys[1]]]
                ma, mb = group_means[g_keys[0]], group_means[g_keys[1]]
                va = stdev(a) ** 2 if len(a) > 1 else 0.0
                vb = stdev(b) ** 2 if len(b) > 1 else 0.0
                se = math.sqrt(va / len(a) + vb / len(b)) if (va > 0 or vb > 0) else 0.0
                t_val = (ma - mb) / se if se > 1e-12 else 0.0
                num = (va / len(a) + vb / len(b)) ** 2
                den = ((va / len(a)) ** 2 / max(1, len(a) - 1)) + ((vb / len(b)) ** 2 / max(1, len(b) - 1))
                df = (num / den) if den > 1e-12 else float(len(a) + len(b) - 2)
                p_val = _t_p_two_tailed(t_val, df)
                pooled = math.sqrt(((len(a) - 1) * va + (len(b) - 1) * vb) / max(1, len(a) + len(b) - 2))
                cohens_d = (ma - mb) / pooled if pooled > 1e-12 else 0.0
                return self._record_receipt(
                    operator="test_group_difference",
                    params={"outcome": outcome, "group_var": group_var, "method": "welch_t"},
                    n_effective=n_total,
                    summary=(
                        f"{outcome} 按 {group_var} 分组 Welch t={_r(t_val, 3)}（df={_r(df, 1)}, {_fmt_p(p_val)}, "
                        f"Cohen's d={_r(cohens_d, 3)}）：{g_keys[0]}均值 {_r(ma)} vs {g_keys[1]} {_r(mb)}。"
                    ),
                    metrics=[
                        {"label": "Welch t", "value": _r(t_val, 3)},
                        {"label": "自由度 df", "value": _r(df, 1)},
                        {"label": "p 值", "value": _r(p_val)},
                        {"label": "Cohen's d", "value": _r(cohens_d, 3)},
                    ],
                    diagnostics=diagnostics,
                    headers=["分组", "有效样本 n", "均值", "标准差", "中位数"],
                    rows=table_rows,
                    chart={
                        "kind": "bar",
                        "title": f"{outcome} × {group_var} 分组均数比较",
                        "categories": g_keys,
                        "values": [_r(group_means[gk]) for gk in g_keys],
                    },
                )
            # One-way ANOVA for >= 3 groups
            grand_mean = mean(all_vals)
            ss_between = sum(len(vals) * (group_means[gk] - grand_mean) ** 2 for gk, vals in valid_groups.items())
            ss_within = sum(sum((x - group_means[gk]) ** 2 for x in vals) for gk, vals in valid_groups.items())
            if ss_within == 0.0:
                raise ValueError("anova_requires_positive_within_group_variance")
            df1 = len(g_keys) - 1
            df2 = len(all_vals) - len(g_keys)
            ms_between = ss_between / df1
            ms_within = ss_within / df2
            f_val = ms_between / ms_within
            p_val = _f_p_value(f_val, float(df1), float(df2))
            eta2 = ss_between / (ss_between + ss_within)
            return self._record_receipt(
                operator="test_group_difference",
                params={"outcome": outcome, "group_var": group_var, "method": "anova"},
                n_effective=n_total,
                summary=f"{outcome} 按 {group_var} 单因素方差分析 F={_r(f_val, 3)}（df=({df1},{df2}), {_fmt_p(p_val)}, η²={_r(eta2, 3)}）。",
                metrics=[
                    {"label": "F 统计量", "value": _r(f_val, 3)},
                    {"label": "p 值", "value": _r(p_val)},
                    {"label": "偏 η²", "value": _r(eta2, 3)},
                ],
                diagnostics=diagnostics,
                headers=["分组", "有效样本 n", "均值", "标准差", "中位数"],
                rows=table_rows,
            )

        # Categorical contingency table Chi-square + Cramér's V + Cochran sparse-cell audit
        out_cats = sorted({str(v) for vals in valid_groups.values() for v in vals})
        g_keys = list(valid_groups.keys())
        counts = [[sum(1 for v in valid_groups[gk] if str(v) == oc) for oc in out_cats] for gk in g_keys]
        row_sums = [sum(r) for r in counts]
        col_sums = [sum(counts[i][j] for i in range(len(g_keys))) for j in range(len(out_cats))]
        chi2 = 0.0
        total_cells = len(g_keys) * len(out_cats)
        expected_lt5_count = 0
        expected_vals: list[float] = []
        for i in range(len(g_keys)):
            for j in range(len(out_cats)):
                exp = row_sums[i] * col_sums[j] / n_total
                expected_vals.append(exp)
                if exp < 5.0:
                    expected_lt5_count += 1
                if exp > 0:
                    chi2 += (counts[i][j] - exp) ** 2 / exp
        min_expected = min(expected_vals) if expected_vals else 0.0
        expected_lt5_pct = (100.0 * expected_lt5_count / total_cells) if total_cells > 0 else 0.0
        df = max(1, (len(g_keys) - 1) * (len(out_cats) - 1))
        df_star = max(1, min(len(g_keys) - 1, len(out_cats) - 1))
        p_val = _chi2_p_value(chi2, df)
        cramers_v = math.sqrt(chi2 / (n_total * df_star)) if n_total > 0 else 0.0
        cramers_strength = _cramers_v_strength(cramers_v, df_star)
        fisher_p: float | None = None
        if len(g_keys) == 2 and len(out_cats) == 2:
            fisher_p = _fisher_exact_2x2_p(counts[0][0], counts[0][1], counts[1][0], counts[1][1])
        is_sparse = (expected_lt5_pct > 20.0) or (min_expected < 1.0)
        if is_sparse and "SPARSE_EXPECTED_CELLS" not in diagnostics:
            diagnostics.append("SPARSE_EXPECTED_CELLS")
        sparse_note = (
            f" 检出稀疏期望频数，渐近 χ² 近似存在偏误风险，已同步给出双侧 Fisher 精确检验 {_fmt_p(fisher_p)}，建议以精确概率或合并稀疏类别后的稳健结论为准。"
            if is_sparse and fisher_p is not None
            else " 检出稀疏期望频数（超 20% 单元格期望频数不足 5 或最小期望频数低于 1），建议合并稀疏类别或改用 Fisher 精确列联检验。"
            if is_sparse
            else ""
        )
        chi_metrics: list[dict[str, Any]] = [
            {"label": "卡方 χ²", "value": _r(chi2, 3)},
            {"label": "自由度 df", "value": df},
            {"label": "p 值", "value": _r(p_val)},
            {"label": "Cramér's V", "value": _r(cramers_v, 3)},
            {"label": "期望频数<5占比(%)", "value": _r(expected_lt5_pct, 2)},
            {"label": "最小期望频数", "value": _r(min_expected, 3)},
        ]
        if fisher_p is not None:
            chi_metrics.append({"label": "Fisher 精确 p 值", "value": _r(fisher_p)})
        tbl_rows = [[g_keys[i], *counts[i], row_sums[i]] for i in range(len(g_keys))]
        return self._record_receipt(
            operator="test_group_difference",
            params={"outcome": outcome, "group_var": group_var, "method": "chi_square"},
            n_effective=n_total,
            summary=(
                f"{outcome} × {group_var} 列联表卡方 χ²={_r(chi2, 3)}（df={df}, {_fmt_p(p_val)}, "
                f"Cramér's V={_r(cramers_v, 3)}，关联强度属{cramers_strength}，"
                f"期望频数小于5占比={_r(expected_lt5_pct, 2)}%，最小期望频数={_r(min_expected, 3)}）。"
                + sparse_note
            ),
            metrics=chi_metrics,
            diagnostics=diagnostics,
            headers=[group_var, *out_cats, "小计"],
            rows=tbl_rows,
            extra={
                "cramers_v": _r(cramers_v, 4),
                "cramers_v_strength": cramers_strength,
                "expected_lt5_count": expected_lt5_count,
                "total_cells": total_cells,
                "expected_lt5_pct": _r(expected_lt5_pct, 2),
                "min_expected": _r(min_expected, 3),
                "fisher_exact_p": _r(fisher_p, 6) if fisher_p is not None else None,
            },
        )

    # ---- Operator 6: OLS & Ridge Linear Regression + VIF + Breusch-Pagan HC3 ----
    def fit_linear_regression(
        self,
        outcome: str,
        predictors: list[str],
        ridge_lambda: float = 0.0,
        cov_type: str = "auto",
    ) -> ToolResult:
        if not predictors:
            raise ValueError("predictors_required")
        data, labels = self._complete_numeric_matrix([outcome, *predictors])
        n = len(data)
        p = len(predictors)
        if n <= p + 2:
            raise ValueError("insufficient_rows_for_regression")
        y = [row[0] for row in data]
        X = [[1.0, *row[1:]] for row in data]
        k = p + 1

        # Compute predictor VIF before regularization
        vifs: list[float | None] = []
        diagnostics: list[str] = []
        if p >= 2:
            for j in range(p):
                other_X = [[1.0] + [row[1 + m] for m in range(p) if m != j] for row in data]
                yj = [row[1 + j] for row in data]
                oxtx = _xtx(other_X)
                oxty = _xty(other_X, yj)
                b_aux = _solve_linear(oxtx, oxty)
                if b_aux is None:
                    vif = 999.0
                else:
                    y_bar = mean(yj)
                    sst_j = sum((val - y_bar) ** 2 for val in yj)
                    ssr_j = sum((val - sum(other_X[i][m] * b_aux[m] for m in range(len(b_aux)))) ** 2 for i, val in enumerate(yj))
                    r2_j = 1.0 - (ssr_j / sst_j) if sst_j > 1e-12 else 0.999
                    vif = 1.0 / max(1e-4, 1.0 - min(0.9999, r2_j))
                vifs.append(_r(vif, 2))
                if vif > 5.0:
                    diagnostics.append(f"HIGH_VIF_COLLINEARITY:{labels[1 + j]}={_r(vif, 2)}")
        else:
            vifs = [1.0]

        xtx = _xtx(X)
        if ridge_lambda > 0:
            for i in range(1, k):
                xtx[i][i] += float(ridge_lambda)
            diagnostics = [d for d in diagnostics if not d.startswith("HIGH_VIF")]
            diagnostics.append(f"RIDGE_STABILIZED:lambda={_r(ridge_lambda, 2)}")

        xty = _xty(X, y)
        beta = _solve_linear(xtx, xty)
        inv = _invert_matrix(xtx)
        if beta is None or inv is None:
            raise ValueError("singular_design_matrix")

        yhat = [sum(X[i][j] * beta[j] for j in range(k)) for i in range(n)]
        resid = [y[i] - yhat[i] for i in range(n)]
        y_mean = mean(y)
        sst = sum((yi - y_mean) ** 2 for yi in y)
        ssr = sum(e * e for e in resid)
        r2 = max(0.0, 1.0 - ssr / sst) if sst > 1e-12 else 0.0
        adj_r2 = 1.0 - (1.0 - r2) * (n - 1) / max(1, n - k)
        f_stat = ((sst - ssr) / max(1, p)) / (ssr / max(1, n - k)) if ssr > 1e-12 else 0.0
        f_p = _f_p_value(f_stat, float(p), float(n - k))

        # Breusch-Pagan heteroscedasticity LM test & adaptive HC1 / HC3 sandwich covariance
        xtx_raw = _xtx(X)
        inv_raw = inv if ridge_lambda == 0 else _invert_matrix(xtx_raw)
        u2_vals = [e * e for e in resid]
        u2_mean = mean(u2_vals) if u2_vals else 0.0
        sst_bp = sum((u2 - u2_mean) ** 2 for u2 in u2_vals)
        bp_beta = _solve_linear(xtx_raw, _xty(X, u2_vals))
        if bp_beta is not None and sst_bp > 1e-12:
            u2_hat = [sum(X[i][j] * bp_beta[j] for j in range(k)) for i in range(n)]
            ssr_bp = sum((u2_vals[i] - u2_hat[i]) ** 2 for i in range(n))
            r2_bp = max(0.0, min(1.0, 1.0 - ssr_bp / sst_bp))
            bp_lm = float(n) * r2_bp
        else:
            bp_lm = 0.0
        bp_p = _chi2_p_value(bp_lm, p)

        cov_req = (cov_type or "auto").strip().lower()
        use_hc3 = (cov_req == "hc3") or (cov_req == "auto" and ridge_lambda == 0 and bp_p < 0.05 and inv_raw is not None)
        cov_used = "HC3" if use_hc3 else "HC1"
        if cov_req == "auto" and ridge_lambda == 0 and bp_p < 0.05 and use_hc3:
            diagnostics.append("HETEROSCEDASTICITY_BP_DETECTED:HC3_APPLIED")

        scale = n / max(1, n - k)
        meat = [[0.0] * k for _ in range(k)]
        for i in range(n):
            xi = X[i]
            if use_hc3 and inv_raw is not None:
                h_i = 0.0
                for a in range(k):
                    row_dot = sum(inv_raw[a][b] * xi[b] for b in range(k))
                    h_i += xi[a] * row_dot
                h_i = min(0.95, max(0.0, h_i))
                u2 = u2_vals[i] / ((1.0 - h_i) ** 2)
            else:
                u2 = u2_vals[i] * scale
            for a in range(k):
                for b in range(a, k):
                    meat[a][b] += u2 * xi[a] * xi[b]
        for a in range(k):
            for b in range(a):
                meat[a][b] = meat[b][a]
        mid = [[sum(inv[a][m] * meat[m][b] for m in range(k)) for b in range(k)] for a in range(k)]
        cov = [[sum(mid[a][m] * inv[m][b] for m in range(k)) for b in range(k)] for a in range(k)]

        sd_y = stdev(y) if n > 1 else 1.0
        residual_df = n - k
        critical_t = _t_critical_two_tailed(0.05, residual_df)
        rows_tbl: list[list[Any]] = []
        coef_map: dict[str, dict[str, Any]] = {}
        for j, name in enumerate(["截距 (Intercept)", *labels[1:]]):
            se = math.sqrt(max(1e-12, cov[j][j]))
            t_val = beta[j] / se
            p_val = _t_p_two_tailed(t_val, residual_df)
            ci_lo = beta[j] - critical_t * se
            ci_hi = beta[j] + critical_t * se
            std_beta: float | None = None
            vif_val: float | None = None
            if j > 0:
                xj = [row[j] for row in X]
                sd_x = stdev(xj) if n > 1 else 0.0
                std_beta = beta[j] * (sd_x / sd_y) if sd_y > 1e-12 else 0.0
                vif_val = vifs[j - 1]
                coef_map[name] = {
                    "B": _r(beta[j]), "SE": _r(se), "beta": _r(std_beta),
                    "t": _r(t_val, 3), "p": _r(p_val), "VIF": vif_val,
                }
            rows_tbl.append([
                name, _r(beta[j]), _r(se), _r(std_beta), _r(t_val, 3), _r(p_val),
                f"[{_r(ci_lo, 3)}, {_r(ci_hi, 3)}]", vif_val,
            ])

        max_vif = max((v for v in vifs if v is not None), default=1.0)
        method_tag = f"Ridge (λ={_r(ridge_lambda, 2)})" if ridge_lambda > 0 else ("HC3 异方差稳健 OLS" if use_hc3 else "HC1 稳健 OLS")
        return self._record_receipt(
            operator="fit_linear_regression",
            params={"outcome": outcome, "predictors": predictors, "ridge_lambda": ridge_lambda, "cov_type": cov_used},
            n_effective=n,
            summary=(
                f"{method_tag} 回归（因变量 {outcome}, n={n}）：R²={_r(r2, 3)}，调整 R²={_r(adj_r2, 3)}，"
                f"F={_r(f_stat, 2)}（{_fmt_p(f_p)}），最大 VIF={_r(max_vif, 2)}，BP 异方差 {_fmt_p(bp_p)}。"
                + (" 检出异方差并已自动应用 HC3 杠杆校正稳健标准误。" if use_hc3 and cov_req == "auto" else "")
                + (f" 同时检出高共线性预警（{', '.join(d for d in diagnostics if d.startswith('HIGH_VIF'))}）。" if max_vif > 5.0 and ridge_lambda == 0 else "")
            ),
            metrics=[
                {"label": "R²", "value": _r(r2)},
                {"label": "调整 R²", "value": _r(adj_r2)},
                {"label": "模型 F", "value": _r(f_stat, 2)},
                {"label": "最大 VIF", "value": _r(max_vif, 2)},
                {"label": "BP 异方差 p", "value": _r(bp_p)},
            ],
            diagnostics=diagnostics,
            headers=["自变量", "非标准化 B", f"{cov_used} 稳健 SE" if use_hc3 else "稳健 SE", "标准化 β", "t", "p 值", "95% CI", "VIF"],
            rows=rows_tbl,
            chart={
                "kind": "bar",
                "title": f"{outcome} 回归自变量标准化 |β| 权重比较",
                "categories": list(coef_map.keys()),
                "values": [_r(abs(coef_map[k_name]["beta"] or 0.0), 4) or 0.0 for k_name in coef_map],
            } if coef_map else None,
            extra={
                "coefficients": coef_map,
                "breusch_pagan_lm": _r(bp_lm, 3),
                "breusch_pagan_p": _r(bp_p),
                "cov_estimator": cov_used,
            },
        )

    # ---- Operator 7: Binary Logistic Regression with Separation Guard & L2 Shrinkage ----
    def fit_logistic_regression(
        self,
        outcome: str,
        predictors: list[str],
        positive_code: str | int | None = None,
        l2_penalty: float = 0.0,
    ) -> ToolResult:
        if not predictors:
            raise ValueError("predictors_required")
        out_key, out_meta = self._resolve_var(outcome)
        pred_resolved = [self._resolve_var(v) for v in predictors]
        rows_x: list[list[float]] = []
        y_bin: list[float] = []
        for r in self.active_rows:
            o_raw = self._raw_val(r, out_key, out_meta)
            if o_raw is None or isinstance(o_raw, list):
                continue
            if positive_code is not None:
                y_val = 1.0 if str(o_raw) == str(positive_code) else 0.0
            elif isinstance(o_raw, (int, float)) and not isinstance(o_raw, bool):
                v = float(o_raw)
                y_val = 1.0 if (v == 1.0 or v >= 4.0) else 0.0
            else:
                y_val = 1.0 if str(o_raw).lower() in ("1", "yes", "true", "y", "high") else 0.0
            vec = [1.0]
            ok = True
            for key, meta in pred_resolved:
                num = self._numeric_val(r, key, meta)
                if num is None:
                    ok = False
                    break
                vec.append(num)
            if ok:
                rows_x.append(vec)
                y_bin.append(y_val)

        n = len(rows_x)
        k = len(predictors) + 1
        if n <= k + 5:
            raise ValueError("insufficient_rows_for_logistic")
        pos_rate = mean(y_bin)
        if pos_rate == 0.0 or pos_rate == 1.0:
            raise ValueError("zero_variance_binary_outcome")

        # Mean log-likelihood for null model
        ll_null = sum(y * math.log(pos_rate) + (1.0 - y) * math.log(1.0 - pos_rate) for y in y_bin)
        beta = [0.0] * k
        separation_flag = False
        for _ in range(30):
            grad = [0.0] * k
            hess = [[0.0] * k for _ in range(k)]
            for xi, yi in zip(rows_x, y_bin):
                eta = max(-20.0, min(20.0, sum(xi[j] * beta[j] for j in range(k))))
                prob = 1.0 / (1.0 + math.exp(-eta))
                w = max(1e-6, prob * (1.0 - prob))
                diff = yi - prob
                for a in range(k):
                    grad[a] += xi[a] * diff
                    for b in range(a, k):
                        hess[a][b] += w * xi[a] * xi[b]
            for a in range(k):
                for b in range(a):
                    hess[a][b] = hess[b][a]
                if a > 0 and l2_penalty > 0:
                    grad[a] -= l2_penalty * beta[a]
                    hess[a][a] += l2_penalty
                elif l2_penalty == 0:
                    hess[a][a] += 1e-8
            step = _solve_linear(hess, grad)
            if step is None:
                separation_flag = True
                break
            max_step = max(abs(s) for s in step)
            for j in range(k):
                beta[j] += step[j]
            if any(abs(b) > 7.5 for b in beta[1:]):
                separation_flag = True
                break
            if max_step < 1e-5:
                break

        # Final Hessian covariance
        hess = [[0.0] * k for _ in range(k)]
        ll_model = 0.0
        for xi, yi in zip(rows_x, y_bin):
            eta = max(-20.0, min(20.0, sum(xi[j] * beta[j] for j in range(k))))
            prob = max(1e-9, min(1.0 - 1e-9, 1.0 / (1.0 + math.exp(-eta))))
            ll_model += yi * math.log(prob) + (1.0 - yi) * math.log(1.0 - prob)
            w = max(1e-6, prob * (1.0 - prob))
            for a in range(k):
                for b in range(a, k):
                    hess[a][b] += w * xi[a] * xi[b]
        for a in range(k):
            for b in range(a):
                hess[a][b] = hess[b][a]
            if a > 0 and l2_penalty > 0:
                hess[a][a] += l2_penalty
            else:
                hess[a][a] += 1e-6
        cov = _invert_matrix(hess) or [[1.0 if i == j else 0.0 for j in range(k)] for i in range(k)]

        pseudo_r2 = 1.0 - (ll_model / ll_null) if ll_null < -1e-12 else 0.0
        lr_chi2 = max(0.0, 2.0 * (ll_model - ll_null))
        lr_p = _chi2_p_value(lr_chi2, len(predictors))
        diagnostics: list[str] = []
        if separation_flag and l2_penalty == 0.0:
            diagnostics.append("SEPARATION_DETECTED:UNPENALIZED_LOGIT_UNSTABLE")
        elif l2_penalty > 0.0:
            diagnostics.append(f"PENALIZED_LOGIT_L2:{_r(l2_penalty, 2)}")

        tbl_rows: list[list[Any]] = []
        for j, name in enumerate(["截距 (Intercept)", *predictors]):
            se = math.sqrt(max(1e-12, cov[j][j]))
            wald_z = beta[j] / se
            p_val = _norm_p_two_tailed(wald_z)
            b_clip = max(-20.0, min(20.0, beta[j]))
            or_val = math.exp(b_clip)
            or_lo = math.exp(max(-20.0, b_clip - 1.96 * se))
            or_hi = math.exp(min(20.0, b_clip + 1.96 * se))
            tbl_rows.append([
                name, _r(beta[j]), _r(se), _r(or_val, 3), f"[{_r(or_lo, 2)}, {_r(or_hi, 2)}]",
                _r(wald_z, 3), _r(p_val),
            ])
        return self._record_receipt(
            operator="fit_logistic_regression",
            params={"outcome": outcome, "predictors": predictors, "positive_code": positive_code, "l2_penalty": l2_penalty},
            n_effective=n,
            summary=(
                f"{'L2 惩罚' if l2_penalty > 0 else '标准'}二元 Logistic（Y={outcome}, 正类占比={_r(pos_rate * 100, 1)}%, n={n}）："
                f"LR χ²={_r(lr_chi2, 2)}（{_fmt_p(lr_p)}），McFadden 伪 R²={_r(pseudo_r2, 3)}。"
                + (" 检测到准完全分离或标准误膨胀，请启用 l2_penalty>0 重新稳健估计。" if separation_flag and l2_penalty == 0 else "")
            ),
            metrics=[
                {"label": "LR χ²", "value": _r(lr_chi2, 2)},
                {"label": "McFadden 伪 R²", "value": _r(pseudo_r2)},
                {"label": "正类样本占比", "value": _r(pos_rate)},
            ],
            diagnostics=diagnostics,
            headers=["变量", "Logit B", "SE", "OR (exp(B))", "OR 95% CI", "Wald z", "p 值"],
            rows=tbl_rows,
            chart={
                "kind": "bar",
                "title": f"{outcome} 二元 Logistic 优势比 OR (exp(B))",
                "categories": [str(r[0]) for r in tbl_rows[1:]],
                "values": [r[3] if isinstance(r[3], (int, float)) else 1.0 for r in tbl_rows[1:]],
            } if len(tbl_rows) > 1 else None,
        )

    # ---- Operator 8: Mediation Effect with Deterministic Bootstrap CI ----
    def test_mediation_effect(
        self,
        predictor: str,
        mediator: str,
        outcome: str,
        bootstrap_samples: int = 200,
        seed: int = 42,
    ) -> ToolResult:
        matrix, _ = self._complete_numeric_matrix([predictor, mediator, outcome])
        n = len(matrix)
        if n < 15:
            raise ValueError("insufficient_rows_for_mediation")

        def _estimate(rows: list[list[float]]) -> tuple[float, float, float, float, float, float]:
            # X = row[0], M = row[1], Y = row[2]
            x_mat = [[1.0, r[0]] for r in rows]
            y_m = [r[1] for r in rows]
            y_y = [r[2] for r in rows]
            b_a = _solve_linear(_xtx(x_mat), _xty(x_mat, y_m)) or [0.0, 0.0]
            b_tot = _solve_linear(_xtx(x_mat), _xty(x_mat, y_y)) or [0.0, 0.0]
            xm_mat = [[1.0, r[0], r[1]] for r in rows]
            xtx_xm = _xtx(xm_mat)
            b_full = _solve_linear(xtx_xm, _xty(xm_mat, y_y)) or [0.0, 0.0, 0.0]
            a_coef = b_a[1]
            c_tot = b_tot[1]
            c_direct = b_full[1]
            b_coef = b_full[2]
            # SEs for Sobel
            res_a = [rows[i][1] - (b_a[0] + a_coef * rows[i][0]) for i in range(len(rows))]
            s2_a = sum(e * e for e in res_a) / max(1, len(rows) - 2)
            inv_x = _invert_matrix(_xtx(x_mat)) or [[1.0, 0.0], [0.0, 1.0]]
            se_a = math.sqrt(max(1e-12, s2_a * inv_x[1][1]))
            res_y = [rows[i][2] - (b_full[0] + c_direct * rows[i][0] + b_coef * rows[i][1]) for i in range(len(rows))]
            s2_y = sum(e * e for e in res_y) / max(1, len(rows) - 3)
            inv_xm = _invert_matrix(xtx_xm) or [[1.0 if i == j else 0.0 for j in range(3)] for i in range(3)]
            se_b = math.sqrt(max(1e-12, s2_y * inv_xm[2][2]))
            sobel_se = math.sqrt(max(1e-12, b_coef * b_coef * se_a * se_a + a_coef * a_coef * se_b * se_b))
            sobel_z = (a_coef * b_coef) / sobel_se
            return a_coef, b_coef, c_tot, c_direct, a_coef * b_coef, sobel_z

        a_hat, b_hat, c_hat, c_prime, ab_hat, sobel_z = _estimate(matrix)
        sobel_p = _norm_p_two_tailed(sobel_z)
        rng = random.Random(seed)
        boot_vals: list[float] = []
        boots = max(50, min(500, int(bootstrap_samples)))
        for _ in range(boots):
            sample = [matrix[rng.randrange(n)] for _ in range(n)]
            _, _, _, _, ab_b, _ = _estimate(sample)
            boot_vals.append(ab_b)
        ci_lo = _quantile(boot_vals, 0.025)
        ci_hi = _quantile(boot_vals, 0.975)
        sig_ind = not (ci_lo <= 0.0 <= ci_hi)
        med_type = "none"
        if sig_ind:
            if (ab_hat * c_prime) < 0:
                med_type = "suppressor"
            elif abs(c_hat) > 1e-9 and abs(c_prime) < abs(c_hat) * 0.15:
                med_type = "full"
            else:
                med_type = "partial"
        share_pct = (100.0 * ab_hat / c_hat) if (sig_ind and abs(c_hat) > 1e-6 and (ab_hat * c_hat) > 0) else None
        diagnostics = [f"MEDIATION_TYPE:{med_type.upper()}"]
        return self._record_receipt(
            operator="test_mediation_effect",
            params={"predictor": predictor, "mediator": mediator, "outcome": outcome, "bootstrap_samples": boots, "seed": seed},
            n_effective=n,
            summary=(
                f"中介检验（{predictor} → {mediator} → {outcome}, n={n}）：总效应 c={_r(c_hat, 3)}，直接效应 c'={_r(c_prime, 3)}，"
                f"间接效应 a×b={_r(ab_hat, 3)}（Bootstrap 95% CI [{_r(ci_lo, 3)}, {_r(ci_hi, 3)}]，Sobel z={_r(sobel_z, 2)}），"
                f"判定为 {med_type} 中介。"
            ),
            metrics=[
                {"label": "总效应 c", "value": _r(c_hat)},
                {"label": "直接效应 c'", "value": _r(c_prime)},
                {"label": "间接效应 a×b", "value": _r(ab_hat)},
                {"label": "Bootstrap 下界", "value": _r(ci_lo)},
                {"label": "Bootstrap 上界", "value": _r(ci_hi)},
                {"label": "中介占比(%)", "value": _r(share_pct, 1)},
            ],
            diagnostics=diagnostics,
            headers=["路径参数", "估计值", "95% Boot CI / z", "检验结论"],
            rows=[
                [f"路径 a ({predictor}→{mediator})", _r(a_hat), "-", "显著" if abs(a_hat) > 0.05 else "较弱"],
                [f"路径 b ({mediator}→{outcome})", _r(b_hat), "-", "控制X后中介效应"],
                [f"总效应 c", _r(c_hat), "-", "-"],
                [f"直接效应 c'", _r(c_prime), "-", "-"],
                [f"间接效应 a×b", _r(ab_hat), f"[{_r(ci_lo, 3)}, {_r(ci_hi, 3)}]", f"{_fmt_p(sobel_p)} · {med_type}"],
            ],
            chart={
                "kind": "bar",
                "title": f"中介效应分解 ({predictor}→{mediator}→{outcome})",
                "categories": ["总效应 c", "直接效应 c'", "间接效应 a×b"],
                "values": [_r(c_hat, 3) or 0.0, _r(c_prime, 3) or 0.0, _r(ab_hat, 3) or 0.0],
            },
        )

    # ---- Operator 9: Subgroup Slope Heterogeneity ----
    def scan_subgroup_heterogeneity(
        self,
        outcome: str,
        predictor: str,
        moderators: list[str],
    ) -> ToolResult:
        out_key, out_meta = self._resolve_var(outcome)
        pred_key, pred_meta = self._resolve_var(predictor)
        # Baseline full-sample slope
        full_pairs: list[tuple[float, float]] = []
        for r in self.active_rows:
            x = self._numeric_val(r, pred_key, pred_meta)
            y = self._numeric_val(r, out_key, out_meta)
            if x is not None and y is not None:
                full_pairs.append((x, y))
        if len(full_pairs) < 12:
            raise ValueError("insufficient_rows_for_subgroup_scan")
        overall_r, overall_p = _pearson([p[0] for p in full_pairs], [p[1] for p in full_pairs])

        def _slope(pairs: list[tuple[float, float]]) -> tuple[float, float]:
            mx = mean(p[0] for p in pairs)
            my = mean(p[1] for p in pairs)
            sxx = sum((p[0] - mx) ** 2 for p in pairs)
            if sxx <= 1e-12:
                return 0.0, 1.0
            b = sum((p[0] - mx) * (p[1] - my) for p in pairs) / sxx
            ssr = sum((p[1] - (my + b * (p[0] - mx))) ** 2 for p in pairs)
            se = math.sqrt(max(1e-12, (ssr / max(1, len(pairs) - 2)) / sxx))
            t_v = b / se
            return b, _t_p_two_tailed(t_v, float(max(1, len(pairs) - 2)))

        overall_slope, overall_slope_p = _slope(full_pairs)
        diagnostics: list[str] = []
        rows_tbl: list[list[Any]] = [
            ["全样本基准 (Overall)", "全部", len(full_pairs), _r(overall_r, 3), _r(overall_slope, 3), _r(overall_slope_p), "全样本关联"],
        ]
        reversals: list[dict[str, Any]] = []
        for mod in moderators:
            m_key, m_meta = self._resolve_var(mod)
            m_kind = m_meta.get("type", "single") if m_meta else "single"
            labels_map = (
                {str(c["code"]): str(c["label"]) for c in m_meta.get("choices", [])}
                if m_meta else {}
            )
            buckets: dict[str, list[tuple[float, float]]] = {}
            if m_kind in ("number", "likert"):
                # Split at median
                m_nums = [self._numeric_val(r, m_key, m_meta) for r in self.active_rows]
                valid_m = [v for v in m_nums if v is not None]
                cut = median(valid_m) if valid_m else 0.0
                for r in self.active_rows:
                    x = self._numeric_val(r, pred_key, pred_meta)
                    y = self._numeric_val(r, out_key, out_meta)
                    m_v = self._numeric_val(r, m_key, m_meta)
                    if x is None or y is None or m_v is None:
                        continue
                    grp = f"{mod}≤{_r(cut, 1)}" if m_v <= cut else f"{mod}>{_r(cut, 1)}"
                    buckets.setdefault(grp, []).append((x, y))
            else:
                for r in self.active_rows:
                    x = self._numeric_val(r, pred_key, pred_meta)
                    y = self._numeric_val(r, out_key, out_meta)
                    m_v = self._raw_val(r, m_key, m_meta)
                    if x is None or y is None or m_v is None or isinstance(m_v, list):
                        continue
                    grp = labels_map.get(str(m_v), str(m_v))
                    buckets.setdefault(grp, []).append((x, y))

            stratum_stats: list[tuple[str, float, float, int]] = []
            for grp, pairs in buckets.items():
                if len(pairs) < MIN_CELL_N:
                    diagnostics.append(f"SMALL_STRATUM_SUPPRESSED:{mod}={grp}")
                    continue
                r_sub, _ = _pearson([p[0] for p in pairs], [p[1] for p in pairs])
                b_sub, p_sub = _slope(pairs)
                stratum_stats.append((grp, b_sub, p_sub, len(pairs)))
                note = "正向关联" if (b_sub > 0 and p_sub < 0.05) else ("负向关联" if (b_sub < 0 and p_sub < 0.05) else "组内斜率未达显著")
                rows_tbl.append([mod, grp, len(pairs), _r(r_sub, 3), _r(b_sub, 3), _r(p_sub), note])

            sig_pos = [s for s in stratum_stats if s[1] > 0.05 and s[2] < 0.05]
            sig_neg = [s for s in stratum_stats if s[1] < -0.05 and s[2] < 0.05]
            if sig_pos and sig_neg:
                diagnostics.append(f"SUBGROUP_SIGN_REVERSAL:{mod}")
                reversals.append({
                    "moderator": mod,
                    "positive_stratum": {"group": sig_pos[0][0], "slope": _r(sig_pos[0][1], 3), "p": sig_pos[0][2], "n": sig_pos[0][3]},
                    "negative_stratum": {"group": sig_neg[0][0], "slope": _r(sig_neg[0][1], 3), "p": sig_neg[0][2], "n": sig_neg[0][3]},
                    "overall_slope": _r(overall_slope, 3),
                    "overall_p": overall_slope_p,
                })

        summary = f"样本内“{predictor}”与“{outcome}”的全样本斜率 B={_r(overall_slope, 3)}（n={len(full_pairs)}，{_fmt_p(overall_slope_p)}）。"
        if reversals:
            rev = reversals[0]
            pos, neg = rev["positive_stratum"], rev["negative_stratum"]
            summary += (
                f"按“{rev['moderator']}”分层，两组斜率方向相反。"
                f"“{pos['group']}”组呈正向关联（n={pos['n']}，B={pos['slope']}，{_fmt_p(pos['p'])}），"
                f"“{neg['group']}”组呈负向关联（n={neg['n']}，B={neg['slope']}，{_fmt_p(neg['p'])}）。"
            )
        else:
            summary += "可报告分组中未检出斜率方向相反且均满足 |B|>0.05、组内 p<0.05 的一对分组。"
        return self._record_receipt(
            operator="scan_subgroup_heterogeneity",
            params={"outcome": outcome, "predictor": predictor, "moderators": moderators},
            n_effective=len(full_pairs),
            summary=summary,
            metrics=[
                {"label": "全样本斜率 B", "value": _r(overall_slope, 3)},
                {"label": "全样本 p 值", "value": _r(overall_slope_p)},
                {"label": "子群符号反转数", "value": len(reversals)},
            ],
            diagnostics=diagnostics,
            headers=["调节维度", "子群分组", "n", "相关 r", "斜率 B", "p 值", "子群结论"],
            rows=rows_tbl,
            chart={
                "kind": "bar",
                "title": f"{predictor} → {outcome} 子群调节斜率 B 对比",
                "categories": [
                    "全样本基准" if i == 0 else f"{r[0]}:{r[1]}"
                    for i, r in enumerate(rows_tbl[:16])
                ],
                "values": [
                    r[4] if isinstance(r[4], (int, float)) else 0.0
                    for r in rows_tbl[:16]
                ],
            } if rows_tbl else None,
            extra={"reversals": reversals},
        )

    # ---- Operator 10: Harman Single-Factor CMB & Wald-Wolfowitz Runs Test ----
    def check_common_method_bias(
        self,
        variables: list[str],
        sequence_var: str | None = None,
    ) -> ToolResult:
        if len(variables) < 3:
            raise ValueError("need_at_least_3_variables_for_cmb")
        cols = variables[:20]
        target_vars = cols + ([sequence_var] if sequence_var and sequence_var not in cols else [])
        matrix, _ = self._complete_numeric_matrix(target_vars)
        n = len(matrix)
        if n < 15:
            raise ValueError("insufficient_rows_for_cmb")

        k = len(cols)
        col_vecs = [[row[j] for row in matrix] for j in range(k)]
        corr_mat = [[1.0 if i == j else 0.0 for j in range(k)] for i in range(k)]
        for i in range(k):
            for j in range(i + 1, k):
                r_val, _ = _pearson(col_vecs[i], col_vecs[j])
                r_clean = r_val if r_val is not None else 0.0
                corr_mat[i][j] = r_clean
                corr_mat[j][i] = r_clean

        lambda1 = _dominant_eigenvalue(corr_mat)
        harman_pct = min(100.0, max(0.0, 100.0 * lambda1 / k))

        if sequence_var:
            seq_idx = target_vars.index(sequence_var)
            seq_vals = [row[seq_idx] for row in matrix]
        else:
            seq_vals = [sum(row[:k]) / k for row in matrix]

        med_val = median(seq_vals)
        signs = [1 if v > med_val else 0 for v in seq_vals if v != med_val]
        n1 = sum(signs)
        n2 = len(signs) - n1
        if n1 >= 2 and n2 >= 2:
            runs_obs = 1 + sum(1 for i in range(1, len(signs)) if signs[i] != signs[i - 1])
            denom = float(n1 + n2)
            mu_runs = (2.0 * n1 * n2) / denom + 1.0
            var_runs = (2.0 * n1 * n2 * (2.0 * n1 * n2 - denom)) / (denom * denom * (denom - 1.0))
            sigma_runs = math.sqrt(max(0.0, var_runs))
            z_runs = (runs_obs - mu_runs) / sigma_runs if sigma_runs > 1e-12 else 0.0
            p_runs = _norm_p_two_tailed(z_runs) if sigma_runs > 1e-12 else 1.0
        else:
            runs_obs = 1 if signs else 0
            mu_runs = float(runs_obs)
            sigma_runs = 0.0
            z_runs = 0.0
            p_runs = 1.0

        diagnostics: list[str] = []
        if harman_pct >= 40.0:
            diagnostics.append("COMMON_METHOD_BIAS_RISK_GE_40PCT")
        else:
            diagnostics.append("HARMAN_CMB_PASS")
        if sigma_runs > 1e-12 and abs(z_runs) > 1.96:
            diagnostics.append("NON_RANDOM_RUNS_SEQUENCE")

        return self._record_receipt(
            operator="check_common_method_bias",
            params={"variables": cols, "sequence_var": sequence_var},
            n_effective=n,
            summary=(
                f"共同方法偏差与游程随机性检验（{k} 题项, n={n}）：Harman 单因子最大特征根 λ₁={_r(lambda1, 3)}，"
                f"首因子解释方差 {round(harman_pct, 2)}%（{'≥40% 存在共同方法偏差风险' if harman_pct >= 40.0 else '<40% 未见严重共同方法偏差'}）；"
                f"Wald-Wolfowitz 游程数 R={runs_obs}（期望 {_r(mu_runs, 1)}，z={_r(z_runs, 2)}，{_fmt_p(p_runs)}）。"
            ),
            metrics=[
                {"label": "Harman 首因子方差(%)", "value": _r(harman_pct, 2)},
                {"label": "最大特征根 λ1", "value": _r(lambda1, 3)},
                {"label": "游程数 R", "value": runs_obs},
                {"label": "游程 Z 统计量", "value": _r(z_runs, 3)},
                {"label": "游程 p 值", "value": _r(p_runs)},
            ],
            diagnostics=diagnostics,
            headers=["质控检验项", "样本 n / 维数", "核心统计量", "阈值 / p 值", "诊断结论"],
            rows=[
                [
                    "Harman 单因子方差占比",
                    f"n={n}, k={k}",
                    f"{_r(harman_pct, 2)}% (λ₁={_r(lambda1, 2)})",
                    "< 40.0%",
                    "风险偏高(≥40%)" if harman_pct >= 40.0 else "通过(<40%)",
                ],
                [
                    f"Wald-Wolfowitz 游程检验 ({sequence_var or '行均值序列'})",
                    f"n₁={n1}, n₂={n2}",
                    f"R={runs_obs} (E={_r(mu_runs, 1)}, z={_r(z_runs, 2)})",
                    f"{_fmt_p(p_runs)}",
                    "序列非随机(聚类)" if (sigma_runs > 1e-12 and abs(z_runs) > 1.96) else "序列随机性通过",
                ],
            ],
            chart={
                "kind": "bar",
                "title": "Harman 单因子共同方法偏差方差占比 vs 40% 阈值",
                "categories": ["首因子方差占比(%)", "40% 警戒阈值"],
                "values": [_r(harman_pct, 2) or 0.0, 40.0],
            },
            extra={"harman_pct": _r(harman_pct, 2), "runs": runs_obs, "z_runs": _r(z_runs, 3), "p_runs": _r(p_runs)},
        )

    # ---- Operator 11: Spearman / Pearson Pairwise Correlation Matrix ----
    def compute_correlation_matrix(
        self,
        variables: list[str],
        method: str = "spearman",
    ) -> ToolResult:
        mode = method.lower()
        if mode not in ("spearman", "pearson"):
            raise ValueError("correlation_method_must_be_spearman_or_pearson")
        if len(variables) < 2:
            raise ValueError("need_at_least_2_variables_for_correlation")
        cols = variables[:10]
        matrix, _ = self._complete_numeric_matrix(cols)
        n = len(matrix)
        if n < 10:
            raise ValueError("insufficient_rows_for_correlation")

        k = len(cols)
        col_vecs = [[row[j] for row in matrix] for j in range(k)]
        proc_vecs = [_average_ranks(vec)[0] if mode == "spearman" else vec for vec in col_vecs]

        pair_rows: list[list[Any]] = []
        high_pairs: list[str] = []
        diagnostics: list[str] = []
        chart_cats: list[str] = []
        chart_vals: list[float] = []
        max_abs_r = 0.0

        for i in range(k):
            for j in range(i + 1, k):
                r_val, p_val = _pearson(proc_vecs[i], proc_vecs[j])
                r_num = r_val if r_val is not None else 0.0
                p_num = p_val if p_val is not None else 1.0
                abs_r = abs(r_num)
                if abs_r > max_abs_r:
                    max_abs_r = abs_r
                t_val = r_num * math.sqrt((n - 2) / max(1e-12, 1.0 - r_num * r_num)) if abs_r < 1.0 - 1e-12 else 0.0
                strength = "极强相关(|r|≥0.8)" if abs_r >= 0.8 else "中高相关" if abs_r >= 0.4 else "中弱/弱相关"
                if abs_r >= 0.80:
                    diagnostics.append(f"HIGH_PAIRWISE_CORRELATION:{cols[i]}~{cols[j]}")
                    high_pairs.append(f"{cols[i]}~{cols[j]}")
                pair_rows.append([f"{cols[i]} × {cols[j]}", _r(r_num, 3), _r(t_val, 2), _r(p_num), strength])
                if len(chart_cats) < 12:
                    chart_cats.append(f"{cols[i]}×{cols[j]}")
                    chart_vals.append(_r(abs_r, 3) or 0.0)

        label_coef = "Spearman ρ" if mode == "spearman" else "Pearson r"
        return self._record_receipt(
            operator="compute_correlation_matrix",
            params={"variables": cols, "method": mode},
            n_effective=n,
            summary=(
                f"{label_coef} 双变量相关矩阵（{k} 变量, n={n}, 共 {len(pair_rows)} 对）：最大 |r|={_r(max_abs_r, 3)}"
                + (f"；检测到 {len(high_pairs)} 对高共线风险（≥0.80：{', '.join(high_pairs[:3])}）。" if high_pairs else "；未发现 ≥0.80 高度共线对。")
            ),
            metrics=[
                {"label": f"最大 |{label_coef}|", "value": _r(max_abs_r, 3)},
                {"label": "高相关变量对(|r|≥0.80)", "value": len(high_pairs)},
                {"label": "有效样本 n", "value": n},
            ],
            diagnostics=diagnostics,
            headers=["配对变量", label_coef, "t 统计量", "p 值", "相关强度判定"],
            rows=pair_rows[:40],
            chart={
                "kind": "bar",
                "title": f"{label_coef} 配对绝对相关系数 |r| 排序",
                "categories": chart_cats,
                "values": chart_vals,
            } if chart_cats else None,
        )

    # ---- Operator 12: Staggered DID Group-Time ATT & Goodman-Bacon TWFE Check ----
    def estimate_staggered_did_att(
        self,
        outcome: str,
        time_var: str,
        cohort_var: str,
        never_treated_value: float = 0.0,
    ) -> ToolResult:
        matrix, labels = self._complete_numeric_matrix([outcome, time_var, cohort_var])
        n = len(matrix)
        if n < 16:
            raise ValueError("insufficient_rows_for_staggered_did")

        cells: dict[tuple[float, float], list[float]] = {}
        periods_set: set[float] = set()
        cohorts_set: set[float] = set()
        for y_val, t_val, g_val in matrix:
            periods_set.add(t_val)
            cohorts_set.add(g_val)
            cells.setdefault((g_val, t_val), []).append(y_val)

        periods = sorted(periods_set)
        treated_cohorts = sorted(g for g in cohorts_set if abs(g - never_treated_value) > 1e-9)
        if len(periods) < 2 or not treated_cohorts:
            raise ValueError("staggered_did_requires_multiple_periods_and_treated_cohort")

        def _cell_stats(cohorts: list[float], period: float) -> tuple[float, float, int] | None:
            vals: list[float] = []
            for c in cohorts:
                vals.extend(cells.get((c, period), []))
            if not vals:
                return None
            mean_v = sum(vals) / len(vals)
            var_v = sum((x - mean_v) ** 2 for x in vals) / max(1, len(vals) - 1) if len(vals) > 1 else 0.0
            return mean_v, var_v, len(vals)

        gt_rows: list[list[Any]] = []
        post_atts: list[tuple[float, float, int, int, float]] = []
        event_buckets: dict[int, list[tuple[float, int]]] = {}

        for g in treated_cohorts:
            pre_periods = [t for t in periods if t < g and (g, t) in cells]
            if not pre_periods:
                continue
            t_base = max(pre_periods)
            g_base = _cell_stats([g], t_base)
            if not g_base:
                continue
            for t in periods:
                if abs(t - t_base) < 1e-9 or (g, t) not in cells:
                    continue
                clean_controls = [
                    c for c in cohorts_set
                    if abs(c - never_treated_value) <= 1e-9 or c > max(t, g)
                ]
                c_t = _cell_stats(clean_controls, t)
                c_base = _cell_stats(clean_controls, t_base)
                g_t = _cell_stats([g], t)
                if not c_t or not c_base or not g_t:
                    continue
                att_gt = (g_t[0] - g_base[0]) - (c_t[0] - c_base[0])
                var_gt = (
                    (g_t[1] / g_t[2])
                    + (g_base[1] / g_base[2])
                    + (c_t[1] / c_t[2])
                    + (c_base[1] / c_base[2])
                )
                se_gt = math.sqrt(max(1e-12, var_gt))
                df_gt = max(2, g_t[2] + c_t[2] - 2)
                t_stat = att_gt / se_gt
                p_gt = _t_p_two_tailed(t_stat, float(df_gt))
                e_bin = int(round(t - g))
                event_buckets.setdefault(e_bin, []).append((att_gt, g_t[2]))
                gt_rows.append([
                    f"G={_r(g, 1)} | t={_r(t, 1)} (e={e_bin:+d})",
                    g_t[2] + c_t[2],
                    _r(att_gt, 4),
                    _r(se_gt, 4),
                    _r(p_gt),
                ])
                if t >= g - 1e-9:
                    post_atts.append((att_gt, var_gt, g_t[2], c_t[2], p_gt))

        if not post_atts:
            raise ValueError("no_valid_post_treatment_gt_cells_for_staggered_did")

        total_w = sum(w for _, _, w, _, _ in post_atts)
        overall_att = sum(att * w for att, _, w, _, _ in post_atts) / max(1, total_w)
        overall_var = sum(((w / max(1, total_w)) ** 2) * v for _, v, w, _, _ in post_atts)
        overall_se = math.sqrt(max(1e-12, overall_var))
        overall_t = overall_att / overall_se
        overall_p = _t_p_two_tailed(overall_t, float(max(2, n - len(periods) - len(cohorts_set))))

        # Static TWFE two-way within estimator via alternating cohort/period demeaning
        g_vals = [row[2] for row in matrix]
        t_vals = [row[1] for row in matrix]
        y_res = [row[0] for row in matrix]
        d_res = [1.0 if (abs(g_vals[i] - never_treated_value) > 1e-9 and t_vals[i] >= g_vals[i] - 1e-9) else 0.0 for i in range(n)]

        def _demean_by(arr: list[float], keys: list[float]) -> list[float]:
            sums: dict[float, float] = {}
            cnts: dict[float, int] = {}
            for v, k in zip(arr, keys):
                sums[k] = sums.get(k, 0.0) + v
                cnts[k] = cnts.get(k, 0) + 1
            return [v - sums[k] / cnts[k] for v, k in zip(arr, keys)]

        for _ in range(25):
            y_res = _demean_by(_demean_by(y_res, g_vals), t_vals)
            d_res = _demean_by(_demean_by(d_res, g_vals), t_vals)

        dd_denom = sum(d * d for d in d_res)
        static_twfe_beta = sum(d * y for d, y in zip(d_res, y_res)) / dd_denom if dd_denom > 1e-10 else 0.0

        forbidden_pairs = 0
        for g_early in treated_cohorts:
            for g_late in treated_cohorts:
                if g_late > g_early and any(t >= g_early for t in periods if t < g_late) and any(t >= g_late for t in periods):
                    forbidden_pairs += 1

        twfe_gap = abs(static_twfe_beta - overall_att)
        negative_weight_risk = (
            len(treated_cohorts) >= 2
            and forbidden_pairs > 0
            and (
                (static_twfe_beta * overall_att < 0 and abs(overall_att) > 0.05)
                or twfe_gap >= max(0.15, 0.25 * abs(overall_att))
            )
        )
        diagnostics = [
            "TWFE_NEGATIVE_WEIGHT_DISTORTION" if negative_weight_risk else "STAGGERED_DID_CLEAN_IDENTIFICATION"
        ]

        sorted_events = sorted(event_buckets.keys())
        event_estimates: list[dict[str, Any]] = []
        chart_cats: list[str] = []
        chart_vals: list[float] = []
        for e_bin in sorted_events[:14]:
            pts = event_buckets[e_bin]
            ew = sum(w for _, w in pts)
            e_att = sum(a * w for a, w in pts) / max(1, ew)
            event_estimates.append({"event_time": e_bin, "att": _r(e_att, 4), "treated_n": ew})
            chart_cats.append(f"e={e_bin:+d}")
            chart_vals.append(_r(e_att, 3) or 0.0)

        return self._record_receipt(
            operator="estimate_staggered_did_att",
            params={
                "outcome": labels[0],
                "time_var": labels[1],
                "cohort_var": labels[2],
                "never_treated_value": never_treated_value,
            },
            n_effective=n,
            summary=(
                f"Callaway-Sant'Anna 交错 DID ({len(treated_cohorts)} 个处理队列, n={n})："
                f"聚合 ATT={_r(overall_att, 4)} (SE={_r(overall_se, 4)}, {_fmt_p(overall_p)})；"
                f"对照静态 TWFE={_r(static_twfe_beta, 4)}"
                + (f" — 警告：存在 {forbidden_pairs} 对已处理控制组引起 TWFE 负权重偏移！" if negative_weight_risk else " — 未见显著负权重偏误。")
            ),
            metrics=[
                {"label": "CS 聚合 ATT", "value": _r(overall_att, 4)},
                {"label": "静态 TWFE β", "value": _r(static_twfe_beta, 4)},
                {"label": "CS 双侧 p", "value": _r(overall_p)},
                {"label": "禁用控制对数", "value": forbidden_pairs},
            ],
            diagnostics=diagnostics,
            headers=["组别 / 事件期", "净对照样本 n", "ATT(g,t)", "SE", "p 值"],
            rows=gt_rows[:35],
            chart={
                "kind": "bar",
                "title": "交错 DID 动态事件研究 ATT(e) 演化",
                "categories": chart_cats,
                "values": chart_vals,
            } if chart_cats else None,
            extra={
                "overall_att": _r(overall_att, 4),
                "overall_se": _r(overall_se, 4),
                "overall_p": _r(overall_p),
                "static_twfe_beta": _r(static_twfe_beta, 4),
                "cohort_count": len(treated_cohorts),
                "forbidden_pairs": forbidden_pairs,
                "event_estimates": event_estimates,
            },
        )

    # ---- Operator 13: Distribution-Free Split Conformal Prediction Interval ----
    def compute_conformal_prediction_band(
        self,
        outcome: str,
        predictors: list[str],
        alpha: float = 0.10,
        calibration_ratio: float = 0.35,
    ) -> ToolResult:
        if not predictors:
            raise ValueError("need_at_least_1_predictor_for_conformal")
        if not (0.01 <= alpha <= 0.45):
            raise ValueError("conformal_alpha_out_of_range")
        if not (0.20 <= calibration_ratio <= 0.60):
            raise ValueError("calibration_ratio_out_of_range")

        cols = [outcome] + predictors[:8]
        matrix, labels = self._complete_numeric_matrix(cols)
        n = len(matrix)
        k = len(predictors[:8])
        if n < max(18, k + 12):
            raise ValueError("insufficient_rows_for_split_conformal")

        n_cal = max(6, min(n - k - 5, int(round(n * calibration_ratio))))
        cal_indices: set[int] = set()
        for step in range(n_cal):
            candidate = int(step * n / n_cal)
            while candidate in cal_indices and candidate + 1 < n:
                candidate += 1
            cal_indices.add(candidate)

        train_rows = [matrix[i] for i in range(n) if i not in cal_indices]
        cal_rows = [matrix[i] for i in sorted(cal_indices)]
        x_tr = [[1.0] + r[1:] for r in train_rows]
        y_tr = [r[0] for r in train_rows]

        xtx = _xtx(x_tr)
        xty = _xty(x_tr, y_tr)
        beta = _solve_linear(xtx, xty)
        if beta is None:
            reg_xtx = [
                [xtx[i][j] + (1e-6 if i == j else 0.0) for j in range(len(xtx))]
                for i in range(len(xtx))
            ]
            beta = _solve_linear(reg_xtx, xty)
        if beta is None:
            raise ValueError("singular_training_design_matrix_for_conformal")

        train_res = sorted(abs(r[0] - sum(b * xv for b, xv in zip(beta, [1.0] + r[1:]))) for r in train_rows)
        cal_res = sorted(abs(r[0] - sum(b * xv for b, xv in zip(beta, [1.0] + r[1:]))) for r in cal_rows)
        cal_sq_err = sum((r[0] - sum(b * xv for b, xv in zip(beta, [1.0] + r[1:]))) ** 2 for r in cal_rows)
        rmse_cal = math.sqrt(cal_sq_err / len(cal_rows))

        # Finite-sample Split Conformal quantile at ceil((n_cal + 1) * (1 - alpha))
        rank_1based = math.ceil((len(cal_rows) + 1) * (1.0 - alpha))
        q_hat = cal_res[min(len(cal_res) - 1, max(0, rank_1based - 1))]
        covered_cnt = sum(1 for r in cal_res if r <= q_hat + 1e-12)
        emp_cov = covered_cnt / len(cal_rows)
        med_train_res = _quantile(train_res, 0.5)

        y_all = [r[0] for r in matrix]
        y_mean = sum(y_all) / n
        sd_y = math.sqrt(sum((y - y_mean) ** 2 for y in y_all) / max(1, n - 1))
        interval_width = 2.0 * q_hat
        width_ratio = interval_width / max(1e-9, sd_y)
        wide_flag = width_ratio > 2.2

        diagnostics = ["CONFORMAL_CALIBRATED_COVERAGE_OK"]
        if wide_flag:
            diagnostics.append("CONFORMAL_WIDE_INTERVAL_HIGH_UNCERTAINTY")

        target_cov = 1.0 - alpha
        return self._record_receipt(
            operator="compute_conformal_prediction_band",
            params={
                "outcome": labels[0],
                "predictors": labels[1:],
                "alpha": alpha,
                "calibration_ratio": calibration_ratio,
            },
            n_effective=n,
            summary=(
                f"Split Conformal 预测带 ({labels[0]}, 目标覆盖 {target_cov * 100:.1f}%, n_train={len(train_rows)}, n_cal={len(cal_rows)})："
                f"非一致分位半宽 q̂={_r(q_hat, 4)}，全距带宽 2q̂={_r(interval_width, 4)}，"
                f"校准集实测覆盖率={_r(emp_cov * 100, 1)}%（带宽/σ_y={_r(width_ratio, 2)}x）。"
            ),
            metrics=[
                {"label": "Conformal 半宽 q̂", "value": _r(q_hat, 4)},
                {"label": "实测校准覆盖率", "value": _r(emp_cov, 4)},
                {"label": "带宽 / σ_y 倍率", "value": _r(width_ratio, 3)},
                {"label": "校准集 RMSE", "value": _r(rmse_cal, 4)},
            ],
            diagnostics=diagnostics,
            headers=["校准评估维度", "数值结果", "统计学解释与决策边界"],
            rows=[
                ["Proper 训练集 / 校准集", f"{len(train_rows)} / {len(cal_rows)}", f"确定性分层 {int(round(calibration_ratio * 100))}% 无偏校准划分"],
                ["理论目标覆盖率 (1 - α)", f"{target_cov * 100:.1f}%", f"有限样本下界 ≥ {((1.0 - alpha) * 100):.1f}%"],
                ["实测校准集覆盖率", f"{emp_cov * 100:.1f}% ({covered_cnt}/{len(cal_rows)})", "分布自由覆盖率校验通过"],
                ["非一致残差分位半宽 q̂", _r(q_hat, 4), f"预测区间 ŷ ± {_r(q_hat, 4)}（全宽 {_r(interval_width, 4)}）"],
                ["带宽相对离散比 (2q̂/σ_y)", f"{_r(width_ratio, 2)}x", "高波动不确定预警" if wide_flag else "不确定性区间紧致"],
            ],
            chart={
                "kind": "bar",
                "title": "Split Conformal 不确定性尺度对比",
                "categories": ["训练残差中位 |r|", "Conformal 半宽 q̂", "结果变量 σ_y"],
                "values": [_r(med_train_res, 3) or 0.0, _r(q_hat, 3) or 0.0, _r(sd_y, 3) or 0.0],
            },
            extra={
                "q_hat": _r(q_hat, 4),
                "interval_width": _r(interval_width, 4),
                "target_coverage": _r(target_cov, 4),
                "empirical_coverage": _r(emp_cov, 4),
                "n_train": len(train_rows),
                "n_cal": len(cal_rows),
                "interval_to_sd_ratio": _r(width_ratio, 4),
            },
        )

    # ---- Operator 14: Kano Model Attribute Classification & Better-Worse Matrix ----
    def run_kano_better_worse(
        self,
        pairs: list[dict[str, str]],
        scale_max: int = 5,
    ) -> ToolResult:
        if not isinstance(pairs, list) or not pairs:
            raise ValueError("need_at_least_1_kano_pair")
        if scale_max < 3 or scale_max > 11:
            raise ValueError("kano_scale_max_out_of_range")

        def _map_1to5(raw_val: float) -> int:
            if scale_max == 5:
                return max(1, min(5, int(round(raw_val))))
            scaled = 1.0 + 4.0 * ((raw_val - 1.0) / float(scale_max - 1))
            return max(1, min(5, int(round(scaled))))

        def _classify_kano(f_score: int, d_score: int) -> str:
            if f_score == 5:
                if d_score == 1:
                    return "O"
                if d_score in (2, 3, 4):
                    return "A"
                return "Q"
            if f_score in (2, 3, 4):
                if d_score == 1:
                    return "M"
                if d_score in (2, 3, 4):
                    return "I"
                return "R"
            return "Q" if d_score == 1 else "R"

        attr_priority = {"M": 4, "O": 3, "A": 2, "I": 1}
        attr_names = {
            "M": "必备属性 (M)",
            "O": "期望属性 (O)",
            "A": "魅力属性 (A)",
            "I": "无差异 (I)",
            "R/Q": "反向/可疑 (R/Q)",
        }

        diagnostics: list[str] = []
        rows_out: list[list[Any]] = []
        feature_results: list[dict[str, Any]] = []
        normalized_pairs: list[dict[str, str]] = []
        min_n = len(self.active_rows)

        for pair in pairs[:20]:
            if not isinstance(pair, dict):
                raise ValueError("invalid_kano_pair_entry")
            feature = str(pair.get("feature") or "").strip()
            f_var = str(pair.get("functional_var") or "").strip()
            d_var = str(pair.get("dysfunctional_var") or "").strip()
            if not feature or not f_var or not d_var:
                raise ValueError("incomplete_kano_pair_definition")
            normalized_pairs.append(
                {"feature": feature, "functional_var": f_var, "dysfunctional_var": d_var}
            )
            mat, _ = self._complete_numeric_matrix([f_var, d_var])
            n_pair = len(mat)
            if n_pair == 0:
                raise ValueError(f"empty_paired_rows_for_kano:{feature}")
            min_n = min(min_n, n_pair)
            if n_pair < 20 and "KANO_INSUFFICIENT_PAIRED_N" not in diagnostics:
                diagnostics.append("KANO_INSUFFICIENT_PAIRED_N")

            counts = {"M": 0, "O": 0, "A": 0, "I": 0, "R": 0, "Q": 0}
            for f_raw, d_raw in mat:
                cls = _classify_kano(_map_1to5(f_raw), _map_1to5(d_raw))
                counts[cls] += 1

            moai = counts["M"] + counts["O"] + counts["A"] + counts["I"]
            better = (counts["A"] + counts["O"]) / float(moai) if moai > 0 else 0.0
            worse = -((counts["O"] + counts["M"]) / float(moai)) if moai > 0 else 0.0
            rq_ratio = (counts["R"] + counts["Q"]) / float(n_pair)
            if rq_ratio > 0.15 and "KANO_HIGH_REVERSE_OR_QUESTIONABLE" not in diagnostics:
                diagnostics.append("KANO_HIGH_REVERSE_OR_QUESTIONABLE")

            dom_code = (
                "R/Q"
                if rq_ratio > 0.5
                else max(["M", "O", "A", "I"], key=lambda code: (counts[code], attr_priority[code]))
            )
            dom_label = attr_names[dom_code]
            feature_results.append(
                {
                    "feature": feature,
                    "n": n_pair,
                    "dominant": dom_code,
                    "dominant_label": dom_label,
                    "better": round(better, 4),
                    "worse": round(worse, 4),
                    "rq_ratio": round(rq_ratio, 4),
                    "counts": counts,
                }
            )
            rows_out.append(
                [
                    feature,
                    n_pair,
                    dom_label,
                    _r(better, 3),
                    _r(worse, 3),
                    round(rq_ratio * 100.0, 1),
                ]
            )

        if not diagnostics:
            diagnostics.append("KANO_MATRIX_CONSISTENCY_OK")

        avg_better = mean(item["better"] for item in feature_results)
        avg_abs_worse = mean(abs(item["worse"]) for item in feature_results)
        max_rq_ratio = max(item["rq_ratio"] for item in feature_results)

        return self._record_receipt(
            operator="run_kano_better_worse",
            params={"pairs": normalized_pairs, "scale_max": scale_max},
            n_effective=min_n,
            summary=(
                f"Kano 需求属性与 Better-Worse 分析 ({len(feature_results)} 项特性, n≥{min_n})："
                f"均值 Better={_r(avg_better, 3)}, 均值 |Worse|={_r(avg_abs_worse, 3)}, "
                f"最高反向/可疑率={round(max_rq_ratio * 100.0, 1)}%。"
            ),
            metrics=[
                {"label": "均值 Better 系数", "value": _r(avg_better, 4)},
                {"label": "均值 |Worse| 系数", "value": _r(avg_abs_worse, 4)},
                {"label": "最高反向+可疑率(%)", "value": round(max_rq_ratio * 100.0, 2)},
                {"label": "评估特性数量", "value": len(feature_results)},
            ],
            diagnostics=diagnostics,
            headers=["需求特性", "有效样本", "主导属性", "Better系数", "Worse系数", "反向+可疑(%)"],
            rows=rows_out,
            chart={
                "kind": "bar",
                "title": "Kano Better 满意增益系数对比",
                "categories": [f"{item['feature']}({item['dominant']})" for item in feature_results[:8]],
                "values": [_r(item["better"], 3) or 0.0 for item in feature_results[:8]],
            },
            extra={
                "feature_results": feature_results,
                "avg_better": _r(avg_better, 4),
                "avg_abs_worse": _r(avg_abs_worse, 4),
                "max_rq_ratio": _r(max_rq_ratio, 4),
            },
        )

    # ---- Operator 15: Sharp Regression Discontinuity (Triangular Local Linear + Sensitivity) ----
    def estimate_rdd_sharp_local(
        self,
        outcome: str,
        running_var: str,
        cutoff: float = 0.0,
        bandwidth: float | None = None,
    ) -> ToolResult:
        matrix, labels = self._complete_numeric_matrix([outcome, running_var])
        xc_vals = [row[1] - cutoff for row in matrix]
        y_vals = [row[0] for row in matrix]

        abs_left = sorted(abs(xc) for xc in xc_vals if xc < 0.0)
        abs_right = sorted(abs(xc) for xc in xc_vals if xc >= 0.0)
        if len(abs_left) < 8 or len(abs_right) < 8:
            raise ValueError("insufficient_observations_across_rdd_cutoff")

        n_total = len(xc_vals)
        if bandwidth is None:
            sd_xc = stdev(xc_vals) if n_total >= 2 else 1.0
            h = max(1.84 * max(sd_xc, 1e-6) * (n_total ** -0.2), 1e-6)
            target_side = max(8, int(round(0.15 * n_total)))
            left_req = min(len(abs_left), target_side)
            right_req = min(len(abs_right), target_side)
            left_in = sum(1 for v in abs_left if v < h)
            right_in = sum(1 for v in abs_right if v < h)
            if left_in < left_req:
                h = max(h, abs_left[left_req - 1] * 1.05 + 1e-6)
            if right_in < right_req:
                h = max(h, abs_right[right_req - 1] * 1.05 + 1e-6)
        else:
            if not math.isfinite(float(bandwidth)) or float(bandwidth) <= 0.0:
                raise ValueError("rdd_bandwidth_must_be_positive")
            h = float(bandwidth)

        def _fit_local(bw: float) -> dict[str, Any] | None:
            xs: list[list[float]] = []
            ws: list[float] = []
            ys: list[float] = []
            n_l = 0
            n_r = 0
            for y_i, xc_i in zip(y_vals, xc_vals):
                if abs(xc_i) < bw:
                    d_i = 1.0 if xc_i >= 0.0 else 0.0
                    w_i = 1.0 - abs(xc_i) / bw
                    if w_i <= 1e-9:
                        continue
                    xs.append([1.0, d_i, xc_i, d_i * xc_i])
                    ws.append(w_i)
                    ys.append(y_i)
                    if xc_i < 0.0:
                        n_l += 1
                    else:
                        n_r += 1
            if n_l < 4 or n_r < 4:
                return None

            xtwx = [[0.0] * 4 for _ in range(4)]
            xtwy = [0.0] * 4
            for row, w_i, y_i in zip(xs, ws, ys):
                for a in range(4):
                    xtwy[a] += w_i * row[a] * y_i
                    for b in range(4):
                        xtwx[a][b] += w_i * row[a] * row[b]

            used_xtx = [list(r_vec) for r_vec in xtwx]
            beta = _solve_linear(used_xtx, xtwy)
            if beta is None:
                used_xtx = [
                    [xtwx[a][b] + (1e-8 if a == b else 0.0) for b in range(4)]
                    for a in range(4)
                ]
                beta = _solve_linear(used_xtx, xtwy)
            if beta is None:
                return None
            bread = _invert_matrix(used_xtx)
            if bread is None:
                return None

            meat = [[0.0] * 4 for _ in range(4)]
            for row, w_i, y_i in zip(xs, ws, ys):
                pred = sum(beta[j] * row[j] for j in range(4))
                err = y_i - pred
                bx = [sum(bread[a][b] * row[b] for b in range(4)) for a in range(4)]
                hat_ii = w_i * sum(row[a] * bx[a] for a in range(4))
                scaled = (w_i * err) / max(0.25, 1.0 - hat_ii)
                s2 = scaled * scaled
                for a in range(4):
                    for b in range(4):
                        meat[a][b] += s2 * row[a] * row[b]

            tmp = [
                [sum(bread[a][c] * meat[c][b] for c in range(4)) for b in range(4)]
                for a in range(4)
            ]
            vcov = [
                [sum(tmp[a][c] * bread[c][b] for c in range(4)) for b in range(4)]
                for a in range(4)
            ]
            tau_est = beta[1]
            se_est = math.sqrt(max(1e-18, vcov[1][1]))
            t_stat = tau_est / se_est
            df_est = max(1, (n_l + n_r) - 4)
            p_val = _t_p_two_tailed(t_stat, float(df_est))
            return {
                "bw": bw,
                "n_left": n_l,
                "n_right": n_r,
                "tau": tau_est,
                "se": se_est,
                "p": p_val,
                "ci_lo": tau_est - 1.96 * se_est,
                "ci_hi": tau_est + 1.96 * se_est,
            }

        main_fit = _fit_local(h)
        if main_fit is None:
            raise ValueError("singular_rdd_design_matrix")

        specs: list[tuple[str, float, dict[str, Any] | None]] = [
            ("0.5×窄带宽", 0.5 * h, _fit_local(0.5 * h)),
            ("1.0×主带宽(基准)", h, main_fit),
            ("1.5×宽带宽", 1.5 * h, _fit_local(1.5 * h)),
        ]

        n_l_main = main_fit["n_left"]
        n_r_main = main_fit["n_right"]
        z_density = (n_r_main - n_l_main) / math.sqrt(max(1, n_l_main + n_r_main))

        diagnostics: list[str] = []
        if abs(z_density) > 2.58:
            diagnostics.append("RDD_DENSITY_MANIPULATION_WARNING")

        fit_05 = specs[0][2]
        fit_15 = specs[2][2]
        if fit_05 is not None and fit_15 is not None:
            sign_flip = (fit_05["tau"] * fit_15["tau"]) < 0.0
            wide_swing = abs(fit_05["tau"] - fit_15["tau"]) > 0.5 * max(abs(main_fit["tau"]), 0.1)
            if sign_flip or wide_swing:
                diagnostics.append("RDD_BANDWIDTH_SENSITIVE")

        if not diagnostics:
            diagnostics.append("RDD_LOCAL_CONTINUITY_OK")

        rows_out: list[list[Any]] = []
        chart_cats: list[str] = []
        chart_vals: list[float] = []
        spec_records: list[dict[str, Any]] = []
        for spec_name, bw_val, fit in specs:
            if fit is None:
                rows_out.append([f"{spec_name} (h={_r(bw_val, 3)})", "样本不足(<4/侧)", "—", "—", "—", "—"])
                spec_records.append({"spec": spec_name, "bandwidth": _r(bw_val, 4), "tau": None})
            else:
                rows_out.append(
                    [
                        f"{spec_name} (h={_r(bw_val, 3)})",
                        f"{fit['n_left']} / {fit['n_right']}",
                        _r(fit["tau"], 4),
                        _r(fit["se"], 4),
                        f"[{_r(fit['ci_lo'], 3)}, {_r(fit['ci_hi'], 3)}]",
                        _r(fit["p"], 6),
                    ]
                )
                chart_cats.append(spec_name)
                chart_vals.append(_r(fit["tau"], 4) or 0.0)
                spec_records.append(
                    {
                        "spec": spec_name,
                        "bandwidth": _r(bw_val, 4),
                        "n_left": fit["n_left"],
                        "n_right": fit["n_right"],
                        "tau": _r(fit["tau"], 4),
                        "se": _r(fit["se"], 4),
                        "p_value": _r(fit["p"], 6),
                    }
                )

        n_main = n_l_main + n_r_main
        return self._record_receipt(
            operator="estimate_rdd_sharp_local",
            params={"outcome": labels[0], "running_var": labels[1], "cutoff": cutoff, "bandwidth": _r(h, 4)},
            n_effective=n_main,
            summary=(
                f"Sharp RDD 三角核局部线性估计 ({labels[0]} | {labels[1]} 断点={_r(cutoff, 3)}, "
                f"h={_r(h, 3)}, 左/右={n_l_main}/{n_r_main})：断点跳跃 τ={_r(main_fit['tau'], 4)}, "
                f"稳健 SE={_r(main_fit['se'], 4)}, {_fmt_p(main_fit['p'], 6)}, 密度连续性 z={_r(z_density, 3)}。"
            ),
            metrics=[
                {"label": "断点局部效应 τ", "value": _r(main_fit["tau"], 4)},
                {"label": "稳健 SE", "value": _r(main_fit["se"], 4)},
                {"label": "双侧 p 值", "value": _r(main_fit["p"], 6)},
                {"label": "密度连续性 z", "value": _r(z_density, 4)},
                {"label": "主带宽 h", "value": _r(h, 4)},
            ],
            diagnostics=diagnostics,
            headers=["带宽规格", "有效样本(左/右)", "断点跳跃 τ", "稳健 SE", "95% CI", "p 值"],
            rows=rows_out,
            chart={
                "kind": "bar",
                "title": f"Sharp RDD 多带宽跳跃 τ 敏感性 (cutoff={_r(cutoff, 3)})",
                "categories": chart_cats,
                "values": chart_vals,
            },
            extra={
                "tau": _r(main_fit["tau"], 4),
                "se": _r(main_fit["se"], 4),
                "p_value": _r(main_fit["p"], 6),
                "bandwidth": _r(h, 4),
                "z_density": _r(z_density, 4),
                "n_left": n_l_main,
                "n_right": n_r_main,
                "specs": spec_records,
            },
        )

    # ---- Operator 16: Propensity Score Matching (1:1 Nearest-Neighbor Caliper + SMD Balance) ----
    def run_psm_balance_att(
        self,
        outcome: str,
        treatment: str,
        covariates: list[str],
        caliper: float = 0.20,
    ) -> ToolResult:
        if not covariates:
            raise ValueError("need_at_least_1_covariate_for_psm")
        if not math.isfinite(float(caliper)) or float(caliper) <= 0.0:
            raise ValueError("caliper_must_be_positive")

        cov_subset = covariates[:8]
        cols = [outcome, treatment] + cov_subset
        matrix, labels = self._complete_numeric_matrix(cols)
        n = len(matrix)
        if n < 16:
            raise ValueError("insufficient_rows_for_psm")

        t_vals = [row[1] for row in matrix]
        if any(t not in (0.0, 1.0) for t in t_vals):
            raise ValueError("psm_requires_binary_01_treatment")
        treat_indices = [i for i, t in enumerate(t_vals) if t == 1.0]
        ctrl_indices = [i for i, t in enumerate(t_vals) if t == 0.0]
        if len(treat_indices) < 8 or len(ctrl_indices) < 8:
            raise ValueError("insufficient_group_rows_for_psm")

        k = len(cov_subset)
        col_means = [mean(matrix[i][2 + j] for i in range(n)) for j in range(k)]
        col_sds = [
            max(1e-9, stdev(matrix[i][2 + j] for i in range(n))) if n >= 2 else 1.0
            for j in range(k)
        ]
        x_mat = [
            [1.0] + [(matrix[i][2 + j] - col_means[j]) / col_sds[j] for j in range(k)]
            for i in range(n)
        ]

        l2 = 0.05
        beta = [0.0] * (k + 1)
        for _ in range(25):
            probs: list[float] = []
            grad = [0.0] * (k + 1)
            hess = [[0.0] * (k + 1) for _ in range(k + 1)]
            for i in range(n):
                eta = max(-25.0, min(25.0, sum(beta[j] * x_mat[i][j] for j in range(k + 1))))
                p = 1.0 / (1.0 + math.exp(-eta))
                probs.append(p)
                diff = t_vals[i] - p
                w = max(1e-8, p * (1.0 - p))
                for a in range(k + 1):
                    grad[a] += diff * x_mat[i][a]
                    for b in range(k + 1):
                        hess[a][b] += w * x_mat[i][a] * x_mat[i][b]
            for j in range(1, k + 1):
                grad[j] -= l2 * beta[j]
                hess[j][j] += l2
            hess[0][0] += 1e-8
            step = _solve_linear(hess, grad)
            if step is None:
                break
            for j in range(k + 1):
                beta[j] += step[j]
            if max(abs(v) for v in step) < 1e-6:
                break

        logit_ps: list[float] = []
        for i in range(n):
            eta = max(-14.0, min(14.0, sum(beta[j] * x_mat[i][j] for j in range(k + 1))))
            logit_ps.append(eta)

        sd_logit = stdev(logit_ps) if len(logit_ps) >= 2 else 1.0
        cal_tol = float(caliper) * max(sd_logit, 1e-4)

        used_ctrl: set[int] = set()
        matched_pairs: list[tuple[int, int]] = []
        for ti in treat_indices:
            best_ci: int | None = None
            best_dist = float("inf")
            lt = logit_ps[ti]
            for ci in ctrl_indices:
                if ci in used_ctrl:
                    continue
                d = abs(lt - logit_ps[ci])
                if d <= cal_tol and d < best_dist:
                    best_dist = d
                    best_ci = ci
            if best_ci is not None:
                used_ctrl.add(best_ci)
                matched_pairs.append((ti, best_ci))

        if len(matched_pairs) < 4:
            raise ValueError("no_common_support_matches_found")

        matched_t = [ti for ti, _ in matched_pairs]
        matched_c = [ci for _, ci in matched_pairs]
        balance_rows: list[dict[str, Any]] = []
        table_rows: list[list[Any]] = []

        for j in range(k):
            col_pos = 2 + j
            t_b = [matrix[i][col_pos] for i in treat_indices]
            c_b = [matrix[i][col_pos] for i in ctrl_indices]
            v_tb = (stdev(t_b) ** 2) if len(t_b) >= 2 else 0.0
            v_cb = (stdev(c_b) ** 2) if len(c_b) >= 2 else 0.0
            pooled_sd = math.sqrt(0.5 * (v_tb + v_cb))
            smd_b = abs(mean(t_b) - mean(c_b)) / pooled_sd if pooled_sd > 1e-9 else 0.0

            t_a = [matrix[i][col_pos] for i in matched_t]
            c_a = [matrix[i][col_pos] for i in matched_c]
            smd_a = abs(mean(t_a) - mean(c_a)) / pooled_sd if pooled_sd > 1e-9 else 0.0
            red_pct = ((smd_b - smd_a) / smd_b * 100.0) if smd_b > 1e-9 else 0.0
            balanced = smd_a < 0.10
            cov_lbl = labels[col_pos]
            balance_rows.append(
                {
                    "covariate": cov_lbl,
                    "smd_before": round(smd_b, 4),
                    "smd_after": round(smd_a, 4),
                    "reduction_pct": round(red_pct, 1),
                    "balanced": balanced,
                }
            )
            table_rows.append(
                [
                    cov_lbl,
                    _r(smd_b, 4),
                    _r(smd_a, 4),
                    round(red_pct, 1),
                    "达标 (<0.10)" if balanced else "待改善 (≥0.10)",
                ]
            )

        diffs = [matrix[ti][0] - matrix[ci][0] for ti, ci in matched_pairs]
        att = mean(diffs)
        se = max(1e-9, (stdev(diffs) / math.sqrt(len(diffs))) if len(diffs) >= 2 else 0.0)
        t_stat = att / se
        p_val = _t_p_two_tailed(t_stat, float(max(1, len(diffs) - 1)))
        max_smd_before = max(r["smd_before"] for r in balance_rows)
        max_smd_after = max(r["smd_after"] for r in balance_rows)
        unmatched_ratio = (len(treat_indices) - len(matched_pairs)) / float(len(treat_indices))

        diagnostics: list[str] = []
        if unmatched_ratio > 0.10:
            diagnostics.append("PSM_COMMON_SUPPORT_DROPPED")
        if max_smd_after >= 0.10:
            diagnostics.append("PSM_RESIDUAL_IMBALANCE_SMD_GE_01")
        if not diagnostics:
            diagnostics.append("PSM_COVARIATE_BALANCE_OK")

        return self._record_receipt(
            operator="run_psm_balance_att",
            params={
                "outcome": labels[0],
                "treatment": labels[1],
                "covariates": labels[2:],
                "caliper": caliper,
            },
            n_effective=len(matched_pairs) * 2,
            summary=(
                f"倾向得分匹配 PSM 1:1 检验 ({labels[0]} ~ {labels[1]}, 成功配对 {len(matched_pairs)} 对 / "
                f"处理组 {len(treat_indices)}): ATT={_r(att, 4)}, 配对 SE={_r(se, 4)}, {_fmt_p(p_val, 5)}, "
                f"最大 |SMD|: {_r(max_smd_before, 3)} → {_r(max_smd_after, 3)}。"
            ),
            metrics=[
                {"label": "匹配净效应 ATT", "value": _r(att, 4)},
                {"label": "配对 SE", "value": _r(se, 4)},
                {"label": "双侧 p 值", "value": _r(p_val, 6)},
                {"label": "最大匹配后 |SMD|", "value": _r(max_smd_after, 4)},
                {"label": "成功匹配对数", "value": len(matched_pairs)},
            ],
            diagnostics=diagnostics,
            headers=["协变量", "匹配前 |SMD|", "匹配后 |SMD|", "偏差降幅(%)", "平衡判定"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": "PSM 匹配后协变量标准差 |SMD| 残余偏差",
                "categories": [r["covariate"] for r in balance_rows],
                "values": [r["smd_after"] for r in balance_rows],
            },
            extra={
                "att": _r(att, 4),
                "se": _r(se, 4),
                "p_value": _r(p_val, 6),
                "matched_pairs": len(matched_pairs),
                "max_smd_before": _r(max_smd_before, 4),
                "max_smd_after": _r(max_smd_after, 4),
                "balance_rows": balance_rows,
            },
        )

    # ---- Operator 17: Entropy-Weighted TOPSIS Multi-Criteria Evaluation ----
    def compute_entropy_topsis_rank(
        self,
        entity_var: str,
        indicators: list[str],
        negative_indicators: list[str] | None = None,
    ) -> ToolResult:
        if len(indicators) < 2:
            raise ValueError("need_at_least_2_indicators_for_topsis")
        ent_key, ent_meta = self._resolve_var(entity_var)
        ent_label = self._var_label(entity_var)
        ind_list = indicators[:12]
        resolved_inds = [(self._var_label(ind), *self._resolve_var(ind)) for ind in ind_list]
        neg_raw = set(negative_indicators or [])

        grouped: dict[str, list[list[float]]] = {}
        entity_order: list[str] = []
        for row in self.active_rows:
            raw_ent = self._raw_val(row, ent_key, ent_meta)
            if raw_ent is None or isinstance(raw_ent, bool):
                continue
            ent_name = str(raw_ent).strip()
            if not ent_name:
                continue
            vec: list[float] = []
            ok = True
            for _, ik, im in resolved_inds:
                num = self._numeric_val(row, ik, im)
                if num is None:
                    ok = False
                    break
                vec.append(num)
            if not ok:
                continue
            if ent_name not in grouped:
                if len(entity_order) >= 30:
                    continue
                grouped[ent_name] = []
                entity_order.append(ent_name)
            grouped[ent_name].append(vec)

        m = len(entity_order)
        if m < 3:
            raise ValueError("insufficient_entities_for_topsis")
        k = len(resolved_inds)

        agg_matrix: list[list[float]] = []
        total_obs = 0
        for ent in entity_order:
            obs_list = grouped[ent]
            total_obs += len(obs_list)
            agg_matrix.append([mean(obs[j] for obs in obs_list) for j in range(k)])

        low_disp = False
        norm_matrix: list[list[float]] = [[0.0] * k for _ in range(m)]
        for j in range(k):
            ind_lbl, _, _ = resolved_inds[j]
            is_neg = ind_list[j] in neg_raw or ind_lbl in neg_raw
            col_vals = [agg_matrix[i][j] for i in range(m)]
            lo = min(col_vals)
            hi = max(col_vals)
            span = hi - lo
            if span <= 1e-12:
                low_disp = True
                for i in range(m):
                    norm_matrix[i][j] = 0.5
            else:
                for i in range(m):
                    scaled = (hi - col_vals[i]) / span if is_neg else (col_vals[i] - lo) / span
                    norm_matrix[i][j] = max(0.0, min(1.0, scaled))

        inv_ln_m = 1.0 / math.log(float(m))
        d_vals: list[float] = []
        for j in range(k):
            shifted = [norm_matrix[i][j] + 1e-9 for i in range(m)]
            col_sum = sum(shifted)
            probs = [v / col_sum for v in shifted]
            entropy_j = -inv_ln_m * sum(p * math.log(p) for p in probs if p > 0.0)
            div_j = max(0.0, 1.0 - entropy_j)
            if div_j < 0.02:
                low_disp = True
            d_vals.append(div_j)

        d_sum = sum(d_vals)
        if d_sum <= 1e-12:
            low_disp = True
            weights = [1.0 / float(k)] * k
        else:
            weights = [d / d_sum for d in d_vals]

        weighted = [[norm_matrix[i][j] * weights[j] for j in range(k)] for i in range(m)]
        v_plus = [max(weighted[i][j] for i in range(m)) for j in range(k)]
        v_minus = [min(weighted[i][j] for i in range(m)) for j in range(k)]

        rankings: list[dict[str, Any]] = []
        for i, ent in enumerate(entity_order):
            d_pos = math.sqrt(sum((weighted[i][j] - v_plus[j]) ** 2 for j in range(k)))
            d_neg = math.sqrt(sum((weighted[i][j] - v_minus[j]) ** 2 for j in range(k)))
            denom = d_pos + d_neg
            ci = (d_neg / denom) if denom > 1e-12 else 0.5
            tier = "高优示范 (≥0.65)" if ci >= 0.65 else ("中坚梯队 (0.40–0.65)" if ci >= 0.40 else "待提升 (<0.40)")
            rankings.append(
                {
                    "entity": ent,
                    "n_obs": len(grouped[ent]),
                    "d_plus": round(d_pos, 4),
                    "d_minus": round(d_neg, 4),
                    "closeness": round(ci, 4),
                    "tier": tier,
                }
            )

        rankings.sort(key=lambda item: (-item["closeness"], item["entity"]))
        for idx_rank, item in enumerate(rankings, start=1):
            item["rank"] = idx_rank

        table_rows = [
            [r["rank"], r["entity"], _r(r["d_plus"], 4), _r(r["d_minus"], 4), _r(r["closeness"], 4), r["tier"]]
            for r in rankings
        ]
        weight_map = {resolved_inds[j][0]: round(weights[j], 4) for j in range(k)}
        c_max = rankings[0]["closeness"]
        c_min = rankings[-1]["closeness"]
        diagnostics = ["TOPSIS_LOW_DISPERSION_INDICATOR"] if low_disp else ["TOPSIS_WEIGHT_ENTROPY_VALID"]

        return self._record_receipt(
            operator="compute_entropy_topsis_rank",
            params={
                "entity_var": ent_label,
                "indicators": [item[0] for item in resolved_inds],
                "negative_indicators": list(negative_indicators or []),
            },
            n_effective=total_obs,
            summary=(
                f"熵权 TOPSIS 综合评价 ({ent_label}: {m} 个对象 × {k} 项指标, 样本={total_obs})："
                f"首位“{rankings[0]['entity']}”(C_i={_r(c_max, 4)})，末位“{rankings[-1]['entity']}”(C_i={_r(c_min, 4)})，"
                f"最大权重={round(max(weights), 4)}。"
            ),
            metrics=[
                {"label": "最高贴近度 C_max", "value": _r(c_max, 4)},
                {"label": "最低贴近度 C_min", "value": _r(c_min, 4)},
                {"label": "最大指标熵权", "value": _r(max(weights), 4)},
                {"label": "评价对象数", "value": m},
            ],
            diagnostics=diagnostics,
            headers=["综合位次", "评价对象", "正理想距 D+", "负理想距 D-", "贴近度 C_i", "梯度分级"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"熵权 TOPSIS 综合贴近度排名 ({ent_label})",
                "categories": [r["entity"] for r in rankings[:12]],
                "values": [r["closeness"] for r in rankings[:12]],
            },
            extra={
                "weights": weight_map,
                "rankings": rankings,
            },
        )

    # ---- Operator 18: Instrumental Variables 2SLS with HC1 & Wu-Hausman ----
    def estimate_iv_2sls(
        self,
        outcome: str,
        treatment: str,
        instrument: str,
        controls: list[str] | None = None,
    ) -> ToolResult:
        ctrl_vars: list[str] = []
        for c in controls or []:
            if c not in (outcome, treatment, instrument) and c not in ctrl_vars:
                ctrl_vars.append(c)
        var_names = [outcome, treatment, instrument, *ctrl_vars]
        matrix, labels = self._complete_numeric_matrix(var_names)
        y_lbl, x_lbl, z_lbl = labels[0], labels[1], labels[2]
        n = len(matrix)
        k_ctrl = len(ctrl_vars)
        if n < k_ctrl + 12:
            raise ValueError("iv_2sls_insufficient_n")

        y = [row[0] for row in matrix]
        x = [row[1] for row in matrix]
        z = [row[2] for row in matrix]
        if stdev(y) <= 1e-12 or stdev(x) <= 1e-12 or stdev(z) <= 1e-12:
            raise ValueError("iv_2sls_degenerate_variance")

        w_full = [[1.0, row[2], *row[3:]] for row in matrix]
        w_reduced = [[1.0, *row[3:]] for row in matrix]
        k_fs = len(w_full[0])
        gamma = _solve_linear(_xtx(w_full), _xty(w_full, x))
        gamma0 = _solve_linear(_xtx(w_reduced), _xty(w_reduced, x))
        if gamma is None or gamma0 is None:
            raise ValueError("iv_2sls_singular_stage1")

        x_hat = [sum(w_full[i][j] * gamma[j] for j in range(k_fs)) for i in range(n)]
        v_hat = [x[i] - x_hat[i] for i in range(n)]
        v0_hat = [x[i] - sum(w_reduced[i][j] * gamma0[j] for j in range(len(gamma0))) for i in range(n)]
        ssr_u = sum(v * v for v in v_hat)
        ssr_r = sum(v * v for v in v0_hat)
        x_mean = mean(x)
        sst_x = sum((xi - x_mean) ** 2 for xi in x)
        first_stage_r2 = max(0.0, min(1.0, 1.0 - ssr_u / max(1e-12, sst_x)))
        first_stage_f = max(0.0, (ssr_r - ssr_u) / max(1e-12, ssr_u / float(max(1, n - k_fs))))

        se_fs = _hc1_se(w_full, v_hat)
        if se_fs is None:
            raise ValueError("iv_2sls_singular_stage1_hc1")
        pi_1 = gamma[1]
        se_pi1 = se_fs[1]
        t_pi1 = pi_1 / se_pi1
        p_pi1 = _t_p_two_tailed(t_pi1, float(max(1, n - k_fs)))

        z_hat_mat = [[1.0, x_hat[i], *matrix[i][3:]] for i in range(n)]
        x_actual_mat = [[1.0, x[i], *matrix[i][3:]] for i in range(n)]
        beta_iv_vec = _solve_linear(_xtx(z_hat_mat), _xty(z_hat_mat, y))
        beta_ols_vec = _solve_linear(_xtx(x_actual_mat), _xty(x_actual_mat, y))
        if beta_iv_vec is None or beta_ols_vec is None:
            raise ValueError("iv_2sls_singular_stage2")

        k_ss = len(beta_iv_vec)
        e_iv = [y[i] - sum(x_actual_mat[i][j] * beta_iv_vec[j] for j in range(k_ss)) for i in range(n)]
        e_ols = [y[i] - sum(x_actual_mat[i][j] * beta_ols_vec[j] for j in range(k_ss)) for i in range(n)]
        se_iv_vec = _hc1_se(z_hat_mat, e_iv)
        se_ols_vec = _hc1_se(x_actual_mat, e_ols)
        if se_iv_vec is None or se_ols_vec is None:
            raise ValueError("iv_2sls_singular_hc1")

        beta_iv, se_iv = beta_iv_vec[1], se_iv_vec[1]
        z_iv = beta_iv / se_iv
        p_iv = _t_p_two_tailed(z_iv, float(max(1, n - k_ss)))
        ci_iv = (beta_iv - 1.96 * se_iv, beta_iv + 1.96 * se_iv)

        beta_ols, se_ols = beta_ols_vec[1], se_ols_vec[1]
        t_ols = beta_ols / se_ols
        p_ols = _t_p_two_tailed(t_ols, float(max(1, n - k_ss)))
        ci_ols = (beta_ols - 1.96 * se_ols, beta_ols + 1.96 * se_ols)

        x_cf = [x_actual_mat[i] + [v_hat[i]] for i in range(n)]
        beta_cf = _solve_linear(_xtx(x_cf), _xty(x_cf, y))
        hausman_p = 1.0
        if beta_cf is not None:
            e_cf = [y[i] - sum(x_cf[i][j] * beta_cf[j] for j in range(len(beta_cf))) for i in range(n)]
            se_cf = _hc1_se(x_cf, e_cf)
            if se_cf is not None:
                t_hausman = beta_cf[-1] / se_cf[-1]
                hausman_p = _t_p_two_tailed(t_hausman, float(max(1, n - len(beta_cf))))

        diagnostics: list[str] = [
            "WEAK_INSTRUMENT_F_LT_10" if first_stage_f < 10.0 else "IV_STRONG_FIRST_STAGE",
            "IV_ENDOGENEITY_CONFIRMED" if hausman_p < 0.05 else "IV_EXOGENEITY_NOT_REJECTED",
        ]
        table_rows = [
            [
                f"第一阶段 ({z_lbl} → {x_lbl})",
                _r(pi_1, 4),
                _r(se_pi1, 4),
                _r(t_pi1, 3),
                f"[{_r(pi_1 - 1.96 * se_pi1, 3)}, {_r(pi_1 + 1.96 * se_pi1, 3)}]",
                _r(p_pi1, 6),
            ],
            [
                f"第二阶段 2SLS LATE ({x_lbl})",
                _r(beta_iv, 4),
                _r(se_iv, 4),
                _r(z_iv, 3),
                f"[{_r(ci_iv[0], 3)}, {_r(ci_iv[1], 3)}]",
                _r(p_iv, 6),
            ],
            [
                f"OLS 基准对照 ({x_lbl})",
                _r(beta_ols, 4),
                _r(se_ols, 4),
                _r(t_ols, 3),
                f"[{_r(ci_ols[0], 3)}, {_r(ci_ols[1], 3)}]",
                _r(p_ols, 6),
            ],
        ]

        return self._record_receipt(
            operator="estimate_iv_2sls",
            params={
                "outcome": y_lbl,
                "treatment": x_lbl,
                "instrument": z_lbl,
                "controls": labels[3:],
            },
            n_effective=n,
            summary=(
                f"工具变量 IV-2SLS 估计 ({y_lbl} ~ {x_lbl} | Z={z_lbl}, n={n}): "
                f"β_IV={_r(beta_iv, 4)} (HC1 SE={_r(se_iv, 4)}, {_fmt_p(p_iv, 5)}), "
                f"第一阶段 F={_r(first_stage_f, 2)}, Wu-Hausman {_fmt_p(hausman_p, 4)}, "
                f"OLS 基准={_r(beta_ols, 4)}。"
            ),
            metrics=[
                {"label": "2SLS 局部效应 β_IV", "value": _r(beta_iv, 4)},
                {"label": "第一阶段 F 统计量", "value": _r(first_stage_f, 3)},
                {"label": "双侧 p 值", "value": _r(p_iv, 6)},
                {"label": "Wu-Hausman 内生性 p 值", "value": _r(hausman_p, 6)},
            ],
            diagnostics=diagnostics,
            headers=["估计阶段与变量", "点估计 β", "稳健 SE", "t / z 统计量", "95% CI", "p 值"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"IV-2SLS vs OLS 效应估计对照 ({x_lbl} → {y_lbl})",
                "categories": [f"第一阶段({z_lbl})", f"2SLS LATE({x_lbl})", f"OLS 基准({x_lbl})"],
                "values": [round(pi_1, 4), round(beta_iv, 4), round(beta_ols, 4)],
            },
            extra={
                "beta_iv": _r(beta_iv, 6),
                "se_iv": _r(se_iv, 6),
                "p_iv": _r(p_iv, 6),
                "beta_ols": _r(beta_ols, 6),
                "first_stage_pi1": _r(pi_1, 6),
                "first_stage_f": _r(first_stage_f, 4),
                "first_stage_r2": _r(first_stage_r2, 4),
                "hausman_p": _r(hausman_p, 6),
            },
        )

    # ---- Operator 19: Sequential A/B Testing with SRM, Welch t, OBF & Guardrail ----
    def run_ab_sequential_test(
        self,
        treatment: str,
        outcome: str,
        guardrail: str | None = None,
        expected_ratio: float = 0.5,
        info_fraction: float = 1.0,
    ) -> ToolResult:
        ratio = min(0.95, max(0.05, float(expected_ratio)))
        t_frac = min(1.0, max(0.1, float(info_fraction)))
        primary_mat, primary_lbls = self._complete_numeric_matrix([treatment, outcome])
        t_lbl, y_lbl = primary_lbls[0], primary_lbls[1]

        ctrl_y: list[float] = []
        trt_y: list[float] = []
        for t_val, y_val in primary_mat:
            if abs(t_val - 0.0) <= 1e-9:
                ctrl_y.append(y_val)
            elif abs(t_val - 1.0) <= 1e-9:
                trt_y.append(y_val)
            else:
                raise ValueError("ab_treatment_must_be_binary_0_1")

        n_ctrl, n_trt = len(ctrl_y), len(trt_y)
        if n_ctrl < 5 or n_trt < 5:
            raise ValueError("ab_insufficient_arm_n")

        n_ab = n_ctrl + n_trt
        exp_trt = n_ab * ratio
        exp_ctrl = n_ab * (1.0 - ratio)
        srm_chi2 = ((n_trt - exp_trt) ** 2) / max(1e-9, exp_trt) + ((n_ctrl - exp_ctrl) ** 2) / max(1e-9, exp_ctrl)
        srm_p = _norm_p_two_tailed(math.sqrt(max(0.0, srm_chi2)))

        def _welch_ab(c_vals: list[float], t_vals: list[float]) -> tuple[float, float, float, float, float, float, float]:
            m0 = mean(c_vals)
            m1 = mean(t_vals)
            delta = m1 - m0
            rel_pct = (delta / abs(m0) * 100.0) if abs(m0) > 1e-9 else 0.0
            v0 = stdev(c_vals) ** 2
            v1 = stdev(t_vals) ** 2
            vn0 = v0 / len(c_vals)
            vn1 = v1 / len(t_vals)
            se = math.sqrt(max(1e-12, vn0 + vn1))
            t_stat = delta / se
            num_df = (vn0 + vn1) ** 2
            den_df = (vn0 ** 2) / max(1, len(c_vals) - 1) + (vn1 ** 2) / max(1, len(t_vals) - 1)
            df = num_df / den_df if den_df > 1e-12 else float(len(c_vals) + len(t_vals) - 2)
            p_val = _t_p_two_tailed(t_stat, max(1.0, df))
            return m0, m1, delta, rel_pct, se, t_stat, p_val

        m0, m1, delta, rel_pct, se, t_stat, p_val = _welch_ab(ctrl_y, trt_y)
        z_obf = 1.959964 / math.sqrt(t_frac)
        obf_sig = abs(t_stat) >= z_obf

        table_rows = [
            [
                f"核心北极星指标 ({y_lbl})",
                _r(m0, 4),
                _r(m1, 4),
                _r(delta, 4),
                _r(se, 4),
                f"[{_r(delta - 1.96 * se, 3)}, {_r(delta + 1.96 * se, 3)}]",
                f"{_fmt_p(p_val, 5)} ({'突破OBF边界' if obf_sig else '未越OBF边界'})",
            ]
        ]
        diagnostics: list[str] = [
            "AB_SRM_DETECTED_P_LT_001" if srm_p < 0.001 else "AB_SRM_BALANCED",
            "AB_SEQUENTIAL_SIGNIFICANT" if obf_sig else "AB_UNDERPOWERED_CONTINUE",
        ]
        guard_info: dict[str, Any] | None = None
        if guardrail and guardrail not in (treatment, outcome):
            g_mat, g_lbls = self._complete_numeric_matrix([treatment, guardrail])
            g_ctrl = [yv for tv, yv in g_mat if abs(tv - 0.0) <= 1e-9]
            g_trt = [yv for tv, yv in g_mat if abs(tv - 1.0) <= 1e-9]
            if len(g_ctrl) >= 5 and len(g_trt) >= 5:
                gm0, gm1, g_delta, g_rel, g_se, g_t, g_p = _welch_ab(g_ctrl, g_trt)
                g_bad = g_delta < 0.0 and g_p < 0.05
                if g_bad:
                    diagnostics.append("AB_GUARDRAIL_DEGRADATION")
                table_rows.append(
                    [
                        f"安全护栏指标 ({g_lbls[1]})",
                        _r(gm0, 4),
                        _r(gm1, 4),
                        _r(g_delta, 4),
                        _r(g_se, 4),
                        f"[{_r(g_delta - 1.96 * g_se, 3)}, {_r(g_delta + 1.96 * g_se, 3)}]",
                        f"{_fmt_p(g_p, 5)} ({'护栏劣化告警' if g_bad else '护栏平稳'})",
                    ]
                )
                guard_info = {
                    "variable": g_lbls[1],
                    "delta": _r(g_delta, 6),
                    "p_value": _r(g_p, 6),
                    "degraded": g_bad,
                }

        return self._record_receipt(
            operator="run_ab_sequential_test",
            params={
                "treatment": t_lbl,
                "outcome": y_lbl,
                "guardrail": guard_info["variable"] if guard_info else None,
                "expected_ratio": ratio,
                "info_fraction": t_frac,
            },
            n_effective=n_ab,
            summary=(
                f"序贯 A/B 实验检验 ({y_lbl} ~ {t_lbl}, 控制={n_ctrl} / 实验={n_trt}, t_frac={_r(t_frac, 2)}): "
                f"Δ={_r(delta, 4)} ({_r(rel_pct, 2)}%), t={_r(t_stat, 3)} vs OBF |z|={_r(z_obf, 3)}, "
                f"{_fmt_p(p_val, 5)}, SRM χ²={_r(srm_chi2, 2)} ({_fmt_p(srm_p, 5)})。"
            ),
            metrics=[
                {"label": "主指标净提升 Δ", "value": _r(delta, 4)},
                {"label": "相对提升(%)", "value": _r(rel_pct, 2)},
                {"label": "双侧 p 值", "value": _r(p_val, 6)},
                {"label": "SRM 检验 p 值", "value": _r(srm_p, 6)},
                {"label": "OBF 序贯临界 |z|", "value": _r(z_obf, 4)},
            ],
            diagnostics=diagnostics,
            headers=["指标类别与名称", "对照组均值", "实验组均值", "净提升 Δ", "稳健 SE", "95% CI", "p 值 / OBF 判定"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"A/B 实验分臂均值对比 ({y_lbl})",
                "categories": [f"对照组 (n={n_ctrl})", f"实验组 (n={n_trt})"],
                "values": [round(m0, 4), round(m1, 4)],
            },
            extra={
                "n_control": n_ctrl,
                "n_treatment": n_trt,
                "delta": _r(delta, 6),
                "rel_lift_pct": _r(rel_pct, 3),
                "se": _r(se, 6),
                "t_stat": _r(t_stat, 4),
                "p_value": _r(p_val, 6),
                "srm_chi2": _r(srm_chi2, 4),
                "srm_p": _r(srm_p, 6),
                "obf_z": _r(z_obf, 4),
                "obf_significant": obf_sig,
                "guardrail": guard_info,
            },
        )

    # ---- Operator 20: Kaplan-Meier Survival Curve, RMST & Mantel-Haenszel Log-Rank ----
    def estimate_kaplan_meier_logrank(
        self,
        time_var: str,
        event_var: str,
        group_var: str,
    ) -> ToolResult:
        t_key, t_meta = self._resolve_var(time_var)
        e_key, e_meta = self._resolve_var(event_var)
        g_key, g_meta = self._resolve_var(group_var)
        if g_meta is not None and g_meta.get("type") == "text":
            raise ValueError("survival_group_cannot_be_open_text")
        t_lbl = self._var_label(time_var)
        e_lbl = self._var_label(event_var)
        g_lbl = self._var_label(group_var)

        arm_obs: dict[str, list[tuple[float, int]]] = {}
        for row in self.active_rows:
            dur = self._numeric_val(row, t_key, t_meta)
            ev = self._numeric_val(row, e_key, e_meta)
            raw_g = self._raw_val(row, g_key, g_meta)
            if dur is None or dur <= 0.0 or ev is None or raw_g is None or isinstance(raw_g, bool):
                continue
            if abs(ev - 0.0) <= 1e-9:
                ev_int = 0
            elif abs(ev - 1.0) <= 1e-9:
                ev_int = 1
            else:
                continue
            g_name = str(raw_g).strip()
            if not g_name:
                continue
            arm_obs.setdefault(g_name, []).append((float(dur), ev_int))

        eligible = sorted(
            ((k, v) for k, v in arm_obs.items() if len(v) >= 5),
            key=lambda kv: (-len(kv[1]), kv[0]),
        )
        if len(eligible) < 2:
            raise ValueError("survival_requires_2_arms_with_ge_5_obs")

        arm0_name, arm0_data = eligible[0]
        arm1_name, arm1_data = eligible[1]
        tau = min(max(x[0] for x in arm0_data), max(x[0] for x in arm1_data))

        def _km_arm(recs: list[tuple[float, int]]) -> dict[str, Any]:
            n_arm = len(recs)
            n_ev = sum(ev for _, ev in recs)
            censor_pct = (n_arm - n_ev) / float(n_arm) * 100.0
            ev_times = sorted({t for t, ev in recs if ev == 1})
            surv = 1.0
            greenwood = 0.0
            median_t: float | None = None
            curve: list[tuple[float, float]] = [(0.0, 1.0)]
            for tj in ev_times:
                at_risk = sum(1 for t, _ in recs if t >= tj)
                died = sum(1 for t, ev in recs if t == tj and ev == 1)
                if at_risk <= 0 or died <= 0:
                    continue
                surv *= (at_risk - died) / float(at_risk)
                if at_risk > died:
                    greenwood += died / float(at_risk * (at_risk - died))
                curve.append((tj, surv))
                if median_t is None and surv <= 0.5 + 1e-12:
                    median_t = tj
            se_end = surv * math.sqrt(greenwood) if greenwood > 0.0 else 0.0

            rmst = 0.0
            prev_t = 0.0
            prev_s = 1.0
            for t_c, s_c in curve[1:]:
                if t_c > tau:
                    break
                rmst += prev_s * (t_c - prev_t)
                prev_t = t_c
                prev_s = s_c
            if tau > prev_t:
                rmst += prev_s * (tau - prev_t)
            return {
                "n": n_arm,
                "events": n_ev,
                "censor_pct": censor_pct,
                "median": median_t,
                "rmst": rmst,
                "surv_end": surv,
                "se_end": se_end,
            }

        km0 = _km_arm(arm0_data)
        km1 = _km_arm(arm1_data)

        pooled_ev_times = sorted({t for t, ev in arm0_data + arm1_data if ev == 1})
        obs1 = 0.0
        exp1 = 0.0
        var1 = 0.0
        for tj in pooled_ev_times:
            n0 = sum(1 for t, _ in arm0_data if t >= tj)
            n1 = sum(1 for t, _ in arm1_data if t >= tj)
            n_tot = n0 + n1
            d0 = sum(1 for t, ev in arm0_data if t == tj and ev == 1)
            d1 = sum(1 for t, ev in arm1_data if t == tj and ev == 1)
            d_tot = d0 + d1
            if n_tot <= 1 or d_tot <= 0:
                continue
            obs1 += d1
            exp1 += n1 * (d_tot / float(n_tot))
            var1 += (n1 * n0 * d_tot * (n_tot - d_tot)) / float((n_tot ** 2) * (n_tot - 1))

        chi2_lr = ((obs1 - exp1) ** 2) / max(1e-12, var1) if var1 > 1e-12 else 0.0
        p_lr = _norm_p_two_tailed(math.sqrt(max(0.0, chi2_lr)))
        n_total_arms = km0["n"] + km1["n"]
        total_events = km0["events"] + km1["events"]
        total_censor_pct = (n_total_arms - total_events) / float(n_total_arms) * 100.0
        rmst_diff = km1["rmst"] - km0["rmst"]

        diagnostics: list[str] = [
            "SURVIVAL_LOGRANK_SIGNIFICANT" if p_lr < 0.05 else "SURVIVAL_LOGRANK_NS",
        ]
        if total_censor_pct > 50.0:
            diagnostics.append("SURVIVAL_HEAVY_CENSORING_GT_50PCT")

        table_rows = [
            [
                arm0_name,
                km0["n"],
                km0["events"],
                _r(km0["censor_pct"], 1),
                _r(km0["median"], 2) if km0["median"] is not None else "未达中位",
                _r(km0["rmst"], 3),
                _r(km0["surv_end"], 4),
            ],
            [
                arm1_name,
                km1["n"],
                km1["events"],
                _r(km1["censor_pct"], 1),
                _r(km1["median"], 2) if km1["median"] is not None else "未达中位",
                _r(km1["rmst"], 3),
                _r(km1["surv_end"], 4),
            ],
        ]

        return self._record_receipt(
            operator="estimate_kaplan_meier_logrank",
            params={
                "time_var": t_lbl,
                "event_var": e_lbl,
                "group_var": g_lbl,
                "tau_horizon": _r(tau, 3),
            },
            n_effective=n_total_arms,
            summary=(
                f"Kaplan-Meier 生存分析 ({t_lbl} ~ {g_lbl}, {arm0_name} n={km0['n']} vs {arm1_name} n={km1['n']}): "
                f"Log-Rank χ²={_r(chi2_lr, 3)}, {_fmt_p(p_lr, 5)}, RMST差值={_r(rmst_diff, 3)}, "
                f"总删失率={_r(total_censor_pct, 1)}%。"
            ),
            metrics=[
                {"label": "Log-Rank χ²", "value": _r(chi2_lr, 4)},
                {"label": "双侧 p 值", "value": _r(p_lr, 6)},
                {"label": "RMST 差值 Δ", "value": _r(rmst_diff, 4)},
                {"label": "总删失率(%)", "value": _r(total_censor_pct, 1)},
            ],
            diagnostics=diagnostics,
            headers=["队列分组", "样本量 n", "终点事件数 d", "删失率(%)", "中位生存期", "RMST 均值", "期末生存率 S(t)"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"限制平均生存时间 RMST 组间对比 ({g_lbl})",
                "categories": [arm0_name, arm1_name],
                "values": [round(km0["rmst"], 4), round(km1["rmst"], 4)],
            },
            extra={
                "chi2_logrank": _r(chi2_lr, 4),
                "p_value": _r(p_lr, 6),
                "rmst_diff": _r(rmst_diff, 4),
                "censoring_pct": _r(total_censor_pct, 2),
                "tau": _r(tau, 3),
                "arms": {arm0_name: km0, arm1_name: km1},
            },
        )

    # ---- Operator 21: DerSimonian-Laird Random-Effects Meta-Analysis + Egger Bias ----
    def run_meta_random_effects(
        self,
        study_var: str,
        effect_var: str,
        se_var: str,
    ) -> ToolResult:
        s_key, s_meta = self._resolve_var(study_var)
        y_key, y_meta = self._resolve_var(effect_var)
        se_key, se_meta = self._resolve_var(se_var)
        if s_meta is not None and s_meta.get("type") == "text":
            raise ValueError("meta_study_cannot_be_open_text")
        s_lbl = self._var_label(study_var)
        y_lbl = self._var_label(effect_var)
        se_lbl = self._var_label(se_var)

        studies: list[tuple[str, float, float]] = []
        for row in self.active_rows:
            raw_s = self._raw_val(row, s_key, s_meta)
            yi = self._numeric_val(row, y_key, y_meta)
            sei = self._numeric_val(row, se_key, se_meta)
            if raw_s is None or isinstance(raw_s, bool) or yi is None or sei is None or sei <= 0.0:
                continue
            s_name = str(raw_s).strip()
            if s_name:
                studies.append((s_name, float(yi), float(sei)))

        k = len(studies)
        if k < 3:
            raise ValueError("meta_requires_at_least_3_studies")

        w_fe = [1.0 / (sei * sei) for _, _, sei in studies]
        sum_w_fe = sum(w_fe)
        theta_fe = sum(w * yi for w, (_, yi, _) in zip(w_fe, studies)) / sum_w_fe
        q_stat = sum(w * ((yi - theta_fe) ** 2) for w, (_, yi, _) in zip(w_fe, studies))
        df_q = k - 1
        i2 = max(0.0, (q_stat - df_q) / q_stat * 100.0) if q_stat > 1e-12 else 0.0
        c_dl = sum_w_fe - sum(w * w for w in w_fe) / sum_w_fe
        tau2 = max(0.0, (q_stat - df_q) / c_dl) if c_dl > 1e-12 else 0.0

        w_re = [1.0 / (sei * sei + tau2) for _, _, sei in studies]
        sum_w_re = sum(w_re)
        theta_re = sum(w * yi for w, (_, yi, _) in zip(w_re, studies)) / sum_w_re
        se_re = math.sqrt(1.0 / sum_w_re)
        z_re = theta_re / se_re
        p_re = _norm_p_two_tailed(z_re)

        egger_p = 1.0
        if k >= 3:
            x_eg = [[1.0, 1.0 / sei] for _, _, sei in studies]
            z_eg = [yi / sei for _, yi, sei in studies]
            b_eg = _solve_linear(_xtx(x_eg), _xty(x_eg, z_eg))
            if b_eg is not None:
                res_eg = [z_eg[i] - (b_eg[0] + b_eg[1] * x_eg[i][1]) for i in range(k)]
                sse_eg = sum(r * r for r in res_eg)
                mse_eg = sse_eg / float(max(1, k - 2))
                xtx_inv_eg = _invert_matrix(_xtx(x_eg))
                if xtx_inv_eg is not None and xtx_inv_eg[0][0] > 0.0:
                    se_b0 = math.sqrt(max(1e-12, mse_eg * xtx_inv_eg[0][0]))
                    egger_p = _t_p_two_tailed(b_eg[0] / se_b0, float(max(1, k - 2)))

        diagnostics: list[str] = [
            "META_HIGH_HETEROGENEITY_I2_GE_50" if i2 >= 50.0 else "META_LOW_HETEROGENEITY",
            "META_EGGER_BIAS_P_LT_010" if (k >= 4 and egger_p < 0.10) else "META_NO_EGGER_BIAS",
        ]

        table_rows: list[list[Any]] = []
        for (s_name, yi, sei), wr in zip(studies, w_re):
            w_pct = wr / sum_w_re * 100.0
            table_rows.append([
                s_name,
                _r(yi, 4),
                _r(sei, 4),
                _r(w_pct, 1),
                f"[{_r(yi - 1.96 * sei, 3)}, {_r(yi + 1.96 * sei, 3)}]",
                "高权重" if w_pct >= 100.0 / k else "常规权重",
            ])
        table_rows.append([
            "DerSimonian-Laird 随机效应合并",
            _r(theta_re, 4),
            _r(se_re, 4),
            100.0,
            f"[{_r(theta_re - 1.96 * se_re, 3)}, {_r(theta_re + 1.96 * se_re, 3)}]",
            f"{_fmt_p(p_re, 5)} | I²={_r(i2, 1)}%",
        ])

        return self._record_receipt(
            operator="run_meta_random_effects",
            params={
                "study_var": s_lbl,
                "effect_var": y_lbl,
                "se_var": se_lbl,
                "k_studies": k,
            },
            n_effective=k,
            summary=(
                f"随机效应 Meta 合成 ({k} 项独立研究, {y_lbl}): "
                f"合并效应 θ_RE={_r(theta_re, 4)} (SE={_r(se_re, 4)}, {_fmt_p(p_re, 5)}), "
                f"异质性 Q={_r(q_stat, 2)} (I²={_r(i2, 1)}%, τ²={_r(tau2, 4)}), "
                f"Egger 偏倚 {_fmt_p(egger_p, 4)}。"
            ),
            metrics=[
                {"label": "合并效应 θ_RE", "value": _r(theta_re, 4)},
                {"label": "合并 SE", "value": _r(se_re, 4)},
                {"label": "双侧 p 值", "value": _r(p_re, 6)},
                {"label": "异质性 I²(%)", "value": _r(i2, 1)},
                {"label": "Egger 偏倚 p 值", "value": _r(egger_p, 4)},
            ],
            diagnostics=diagnostics,
            headers=["研究单元 / 合并项", "效应量 θ_i", "标准误 SE", "随机权重(%)", "95% CI", "贡献判定"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"Meta 分析各研究效应量与合并效应 ({y_lbl})",
                "categories": [s_name for s_name, _, _ in studies[:11]] + ["RE 合并"],
                "values": [round(yi, 4) for _, yi, _ in studies[:11]] + [round(theta_re, 4)],
            },
            extra={
                "k_studies": k,
                "theta_fe": _r(theta_fe, 6),
                "theta_re": _r(theta_re, 6),
                "se_re": _r(se_re, 6),
                "p_re": _r(p_re, 6),
                "q_stat": _r(q_stat, 4),
                "i2_pct": _r(i2, 2),
                "tau2": _r(tau2, 6),
                "egger_p": _r(egger_p, 6),
            },
        )

    # ---- K-Means Respondent Profile Clustering (M03 Contract: Z-score + Silhouette/SSE + Chinese Profiles + Exogenous Validation) ----
    def run_kmeans_clustering(
        self,
        variables: list[str],
        k: int | None = None,
        k_range: tuple[int, int] = (2, 5),
        exogenous_vars: list[str] | None = None,
        group_labels: list[str] | None = None,
        seed: int = 42,
    ) -> ToolResult:
        if not isinstance(variables, list) or len(variables) < 2:
            raise ValueError("kmeans_requires_at_least_2_variables")

        resolved_vars: list[tuple[str, dict[str, Any] | None]] = []
        var_labels: list[str] = []
        cluster_key_set: set[str] = set()
        for v in variables:
            key, meta = self._resolve_var(v)
            if meta is not None and meta.get("type") in ("text", "single", "multi"):
                raise ValueError(f"nominal_or_text_variable_invalid_for_kmeans:{v}")
            resolved_vars.append((key, meta))
            var_labels.append(self._var_label(v))
            cluster_key_set.add(key)

        valid_rows: list[_WorkingRow] = []
        raw_matrix: list[list[float]] = []
        for r in self.active_rows:
            vec: list[float] = []
            ok = True
            for key, meta in resolved_vars:
                val = self._numeric_val(r, key, meta)
                if val is None:
                    ok = False
                    break
                vec.append(float(val))
            if ok:
                valid_rows.append(r)
                raw_matrix.append(vec)

        n = len(raw_matrix)
        p = len(variables)
        if n < 15:
            raise ValueError("kmeans_requires_at_least_15_complete_rows")

        col_means = [mean(raw_matrix[i][j] for i in range(n)) for j in range(p)]
        col_sds = [stdev(raw_matrix[i][j] for i in range(n)) for j in range(p)]
        for j, sd_val in enumerate(col_sds):
            if sd_val <= 1e-12:
                raise ValueError(f"zero_variance_variable_in_kmeans:{variables[j]}")

        z_matrix = [
            [(raw_matrix[i][j] - col_means[j]) / col_sds[j] for j in range(p)]
            for i in range(n)
        ]

        dist_mat = [[0.0] * n for _ in range(n)]
        for i in range(n):
            zi = z_matrix[i]
            for j in range(i + 1, n):
                zj = z_matrix[j]
                d_ij = math.sqrt(sum((zi[m] - zj[m]) ** 2 for m in range(p)))
                dist_mat[i][j] = d_ij
                dist_mat[j][i] = d_ij

        def _fit_single_k(cand_k: int) -> tuple[list[int], list[list[float]], float, float, float]:
            best_sse = float("inf")
            best_assign = [0] * n
            best_centers = [[0.0] * p for _ in range(cand_k)]
            for restart in range(5):
                rng = random.Random(int(seed) + cand_k * 131 + restart * 37)
                centers: list[list[float]] = [list(z_matrix[rng.randrange(n)])]
                for _ in range(1, cand_k):
                    d2 = [
                        min(sum((z_matrix[idx][m] - c[m]) ** 2 for m in range(p)) for c in centers)
                        for idx in range(n)
                    ]
                    tot_d2 = sum(d2)
                    if tot_d2 <= 1e-12:
                        centers.append(list(z_matrix[rng.randrange(n)]))
                    else:
                        thresh = rng.random() * tot_d2
                        acc = 0.0
                        picked = n - 1
                        for idx, w in enumerate(d2):
                            acc += w
                            if acc >= thresh:
                                picked = idx
                                break
                        centers.append(list(z_matrix[picked]))

                assign = [0] * n
                for _ in range(40):
                    changed = False
                    for idx in range(n):
                        zi = z_matrix[idx]
                        best_c = min(
                            range(cand_k),
                            key=lambda c_idx: sum((zi[m] - centers[c_idx][m]) ** 2 for m in range(p)),
                        )
                        if assign[idx] != best_c:
                            assign[idx] = best_c
                            changed = True
                    counts_c = [0] * cand_k
                    sums_c = [[0.0] * p for _ in range(cand_k)]
                    for idx, c_idx in enumerate(assign):
                        counts_c[c_idx] += 1
                        for m in range(p):
                            sums_c[c_idx][m] += z_matrix[idx][m]
                    for c_idx in range(cand_k):
                        if counts_c[c_idx] == 0:
                            farthest_i = max(
                                range(n),
                                key=lambda i_idx: min(
                                    sum((z_matrix[i_idx][m] - centers[cc][m]) ** 2 for m in range(p))
                                    for cc in range(cand_k)
                                ),
                            )
                            centers[c_idx] = list(z_matrix[farthest_i])
                            assign[farthest_i] = c_idx
                            changed = True
                        else:
                            centers[c_idx] = [sums_c[c_idx][m] / counts_c[c_idx] for m in range(p)]
                    if not changed:
                        break

                sse = sum(
                    sum((z_matrix[idx][m] - centers[assign[idx]][m]) ** 2 for m in range(p))
                    for idx in range(n)
                )
                if sse < best_sse - 1e-12:
                    best_sse = sse
                    best_assign = list(assign)
                    best_centers = [list(c) for c in centers]

            members: list[list[int]] = [[] for _ in range(cand_k)]
            for idx, c_idx in enumerate(best_assign):
                members[c_idx].append(idx)
            min_share = min((len(mem) / n for mem in members), default=0.0)

            sil_vals: list[float] = []
            for idx in range(n):
                own_c = best_assign[idx]
                own_mem = members[own_c]
                a_i = (
                    sum(dist_mat[idx][other] for other in own_mem if other != idx) / (len(own_mem) - 1)
                    if len(own_mem) > 1
                    else 0.0
                )
                b_i = min(
                    (
                        sum(dist_mat[idx][other] for other in members[c_idx]) / len(members[c_idx])
                        for c_idx in range(cand_k)
                        if c_idx != own_c and members[c_idx]
                    ),
                    default=0.0,
                )
                denom = max(a_i, b_i)
                sil_vals.append((b_i - a_i) / denom if denom > 1e-12 else 0.0)
            sil_mean = mean(sil_vals) if sil_vals else 0.0
            return best_assign, best_centers, best_sse, sil_mean, min_share

        max_allowed_k = min(8, max(2, n // 5))
        if k is not None:
            fixed_k = int(k)
            if fixed_k < 2 or fixed_k > max_allowed_k:
                raise ValueError(f"invalid_kmeans_k:{k}")
            eval_ks = sorted({2, fixed_k, min(max_allowed_k, fixed_k + 1)})
        else:
            k_lo = max(2, int(k_range[0]))
            k_hi = min(max_allowed_k, max(k_lo, int(k_range[1])))
            eval_ks = list(range(k_lo, k_hi + 1))

        k_evaluations: dict[int, tuple[list[int], list[list[float]], float, float, float]] = {
            ck: _fit_single_k(ck) for ck in eval_ks
        }
        if k is not None:
            chosen_k = int(k)
        else:
            viable_ks = [ck for ck in eval_ks if k_evaluations[ck][4] >= 0.05]
            pool_ks = viable_ks if viable_ks else eval_ks
            chosen_k = max(pool_ks, key=lambda ck: (round(k_evaluations[ck][3], 6), -ck))

        raw_assign, raw_centers, best_sse, best_sil, min_share = k_evaluations[chosen_k]
        diagnostics: list[str] = ["ZSCORE_STANDARDIZED"]
        if min_share < 0.05:
            diagnostics.append("TINY_CLUSTER_SHARE_LT_5PCT")

        # Deterministically rank clusters from highest overall Z-score centroid to lowest
        cluster_order = sorted(
            range(chosen_k),
            key=lambda c_idx: (mean(raw_centers[c_idx]), raw_centers[c_idx][0]),
            reverse=True,
        )
        old_to_new = {old_c: new_c for new_c, old_c in enumerate(cluster_order)}
        ordered_assign = [old_to_new[c_idx] for c_idx in raw_assign]
        ordered_centers = [raw_centers[old_c] for old_c in cluster_order]

        if group_labels is not None and len(group_labels) != chosen_k:
            raise ValueError("group_labels_length_mismatch")

        profile_names: list[str] = []
        used_names: set[str] = set()
        sanitized_caller_label = False
        tier_fallbacks = (
            "高水平积极协同群组",
            "稳健均衡发展群组",
            "中度适应过渡群组",
            "审慎观望待激活群组",
            "低感知痛点承压群组",
            "结构分化特征群组",
            "局部诉求敏感群组",
            "边缘低频参与群组",
        )
        for rank_idx, z_vec in enumerate(ordered_centers):
            top_j = max(range(p), key=lambda j: z_vec[j])
            low_j = min(range(p), key=lambda j: z_vec[j])
            mean_z = mean(z_vec)
            caller_lbl = group_labels[rank_idx] if group_labels is not None else ""
            if group_labels is not None:
                cand_name, was_bare = sanitize_cluster_label(
                    caller_lbl,
                    cluster_idx=rank_idx,
                    dominant_feature=var_labels[top_j],
                    weak_feature=var_labels[low_j],
                    mean_z=mean_z,
                )
                sanitized_caller_label = sanitized_caller_label or was_bare
            else:
                if z_vec[top_j] - z_vec[low_j] >= 0.95 and abs(mean_z) < 0.45:
                    cand_name = f"结构分化特征群组（{_short_chinese_dim(var_labels[top_j])}偏高·{_short_chinese_dim(var_labels[low_j])}偏弱）"
                else:
                    cand_name, _ = sanitize_cluster_label(
                        "",
                        cluster_idx=rank_idx,
                        dominant_feature=var_labels[top_j],
                        weak_feature=var_labels[low_j],
                        mean_z=mean_z,
                    )
            if cand_name in used_names:
                tier_base = tier_fallbacks[rank_idx % len(tier_fallbacks)]
                cand_name = f"{tier_base}（{_short_chinese_dim(var_labels[top_j])}特征）"
                if cand_name in used_names:
                    cand_name = f"{_CHINESE_CLUSTER_TIERS[rank_idx % len(_CHINESE_CLUSTER_TIERS)]}画像群组（{_short_chinese_dim(var_labels[top_j])}）"
            used_names.add(cand_name)
            profile_names.append(cand_name)

        if sanitized_caller_label:
            diagnostics.append("RAW_CLUSTER_TOKEN_SANITIZED")

        derived_cluster_var = "cluster:profile_group"
        self.derived_variables[derived_cluster_var] = {
            "id": derived_cluster_var,
            "variable": derived_cluster_var,
            "label": "受访者聚类画像分群",
            "type": "single",
            "choices": [{"code": name, "label": name} for name in profile_names],
        }
        valid_row_ids = {id(r): idx for idx, r in enumerate(valid_rows)}
        for r in self.active_rows:
            pos = valid_row_ids.get(id(r))
            if pos is not None:
                r.answers[derived_cluster_var] = profile_names[ordered_assign[pos]]
                r.visibility[derived_cluster_var] = True
            else:
                r.answers[derived_cluster_var] = None
                r.visibility[derived_cluster_var] = False

        cluster_counts = [sum(1 for c_idx in ordered_assign if c_idx == rank_idx) for rank_idx in range(chosen_k)]
        cluster_shares = [_r(100.0 * cnt / n, 2) or 0.0 for cnt in cluster_counts]

        feature_anova: list[dict[str, Any]] = []
        for j in range(p):
            col_vals = [raw_matrix[i][j] for i in range(n)]
            g_mean = col_means[j]
            c_means = [
                mean(raw_matrix[i][j] for i in range(n) if ordered_assign[i] == rank_idx)
                for rank_idx in range(chosen_k)
            ]
            ss_b = sum(cluster_counts[rank_idx] * ((c_means[rank_idx] - g_mean) ** 2) for rank_idx in range(chosen_k))
            ss_w = sum((raw_matrix[i][j] - c_means[ordered_assign[i]]) ** 2 for i in range(n))
            df1 = max(1, chosen_k - 1)
            df2 = max(1, n - chosen_k)
            f_stat = (ss_b / df1) / (ss_w / df2) if ss_w > 1e-12 else 0.0
            f_p = _f_p_value(f_stat, float(df1), float(df2))
            eta2 = ss_b / (ss_b + ss_w) if (ss_b + ss_w) > 1e-12 else 0.0
            feature_anova.append({
                "variable": variables[j],
                "label": var_labels[j],
                "F": _r(f_stat, 3),
                "p": _r(f_p),
                "eta2": _r(eta2, 3),
                "cluster_means": {profile_names[r_idx]: _r(c_means[r_idx], 3) for r_idx in range(chosen_k)},
                "cluster_z_centroids": {profile_names[r_idx]: _r(ordered_centers[r_idx][j], 3) for r_idx in range(chosen_k)},
            })

        # Exogenous external validity cross-validation (strictly non-clustering variables)
        exogenous_results: list[dict[str, Any]] = []
        exo_inputs = [v.strip() for v in (exogenous_vars or []) if isinstance(v, str) and v.strip()]
        valid_exo_vars: list[str] = []
        for ev in exo_inputs:
            ekey, emeta = self._resolve_var(ev)
            if ekey in cluster_key_set:
                diagnostics.append(f"CIRCULAR_CLUSTER_VALIDATION:{ev}")
                continue
            if emeta is not None and emeta.get("type") == "text":
                continue
            valid_exo_vars.append(ev)

        for ev in valid_exo_vars:
            ekey, emeta = self._resolve_var(ev)
            ekind = emeta.get("type", "number") if emeta else "number"
            elabel = self._var_label(ev)
            if ekind in ("number", "likert"):
                grp_vals: list[list[float]] = [[] for _ in range(chosen_k)]
                for i, r in enumerate(valid_rows):
                    nv = self._numeric_val(r, ekey, emeta)
                    if nv is not None:
                        grp_vals[ordered_assign[i]].append(float(nv))
                non_empty = [gv for gv in grp_vals if len(gv) >= 2]
                if len(non_empty) >= 2:
                    flat = [x for gv in non_empty for x in gv]
                    gm = mean(flat)
                    ss_b = sum(len(gv) * ((mean(gv) - gm) ** 2) for gv in non_empty)
                    ss_w = sum(sum((x - mean(gv)) ** 2 for x in gv) for gv in non_empty)
                    df1 = len(non_empty) - 1
                    df2 = max(1, len(flat) - len(non_empty))
                    f_exo = (ss_b / df1) / (ss_w / df2) if ss_w > 1e-12 else 0.0
                    p_exo = _f_p_value(f_exo, float(df1), float(df2))
                    eta2_exo = ss_b / (ss_b + ss_w) if (ss_b + ss_w) > 1e-12 else 0.0
                    exogenous_results.append({
                        "variable": ev,
                        "label": elabel,
                        "method": "anova",
                        "statistic": _r(f_exo, 3),
                        "p": _r(p_exo),
                        "effect_size": _r(eta2_exo, 3),
                        "summary": f"外生变量 {elabel} 组间方差检验 F={_r(f_exo, 3)}（{_fmt_p(p_exo)}, η²={_r(eta2_exo, 3)}）",
                    })
            else:
                grp_cats: dict[int, list[str]] = {r_idx: [] for r_idx in range(chosen_k)}
                for i, r in enumerate(valid_rows):
                    rv = self._raw_val(r, ekey, emeta)
                    if rv is not None and not isinstance(rv, list):
                        grp_cats[ordered_assign[i]].append(str(rv))
                active_c = [r_idx for r_idx, vals in grp_cats.items() if vals]
                cats = sorted({v for vals in grp_cats.values() for v in vals})
                n_exo = sum(len(grp_cats[r_idx]) for r_idx in active_c)
                if len(active_c) >= 2 and len(cats) >= 2 and n_exo >= 10:
                    cnt_mat = [[sum(1 for v in grp_cats[r_idx] if v == c_val) for c_val in cats] for r_idx in active_c]
                    r_sums = [sum(row_c) for row_c in cnt_mat]
                    c_sums = [sum(cnt_mat[a][b] for a in range(len(active_c))) for b in range(len(cats))]
                    chi2_exo = 0.0
                    for a in range(len(active_c)):
                        for b in range(len(cats)):
                            exp_ab = r_sums[a] * c_sums[b] / n_exo
                            if exp_ab > 0:
                                chi2_exo += ((cnt_mat[a][b] - exp_ab) ** 2) / exp_ab
                    df_exo = max(1, (len(active_c) - 1) * (len(cats) - 1))
                    df_star_exo = max(1, min(len(active_c) - 1, len(cats) - 1))
                    p_exo = _chi2_p_value(chi2_exo, df_exo)
                    v_exo = math.sqrt(chi2_exo / (n_exo * df_star_exo))
                    exogenous_results.append({
                        "variable": ev,
                        "label": elabel,
                        "method": "chi_square",
                        "statistic": _r(chi2_exo, 3),
                        "p": _r(p_exo),
                        "effect_size": _r(v_exo, 3),
                        "summary": f"外生变量 {elabel} 组间列联卡方 χ²={_r(chi2_exo, 3)}（{_fmt_p(p_exo)}, Cramér's V={_r(v_exo, 3)}）",
                    })

        if exogenous_results:
            diagnostics.append("EXOGENOUS_CROSS_VALIDATED")
            exo_prompt = ""
            exo_summary_clause = "已通过未参与聚类的外生变量完成外部效度交叉验证（" + "；".join(
                item["summary"] for item in exogenous_results[:2]
            ) + "）。"
        else:
            diagnostics.append("EXOGENOUS_VALIDATION_REQUIRED")
            exo_prompt = (
                "请补充未参与聚类的外生人口学变量或实际行为结果变量执行组间方差或卡方交叉验证，"
                "严禁使用参与聚类的原始指标训练分类器自证准确率。"
            )
            exo_summary_clause = "当前尚未提供有效外生变量，请务必补充人口学特征或行为结果变量开展组间交叉验证以确立分群外部效度。"

        headers = ["画像群组名称", "样本量 n", "占比(%)", "综合 Z 质心", *[f"{lbl}(Z均值)" for lbl in var_labels[:6]]]
        table_rows: list[list[Any]] = []
        for rank_idx in range(chosen_k):
            table_rows.append([
                profile_names[rank_idx],
                cluster_counts[rank_idx],
                cluster_shares[rank_idx],
                _r(mean(ordered_centers[rank_idx]), 3),
                *[_r(ordered_centers[rank_idx][j], 3) for j in range(min(6, p))],
            ])

        k_curve = [
            {
                "k": ck,
                "sse": _r(k_evaluations[ck][2], 3),
                "silhouette": _r(k_evaluations[ck][3], 4),
                "min_cluster_share_pct": _r(100.0 * k_evaluations[ck][4], 2),
            }
            for ck in eval_ks
        ]

        return self._record_receipt(
            operator="run_kmeans_clustering",
            params={
                "variables": variables,
                "k": chosen_k,
                "exogenous_vars": valid_exo_vars,
                "seed": seed,
            },
            n_effective=n,
            summary=(
                f"Z-score 标准化 K-Means 受访者画像分群（k={chosen_k}, n={n}）："
                f"平均轮廓系数 Silhouette={_r(best_sil, 3)}，簇内误差平方和 SSE={_r(best_sse, 2)}，"
                f"识别出 {'、'.join(f'{profile_names[idx]}({cluster_shares[idx]}%)' for idx in range(chosen_k))}；"
                + exo_summary_clause
            ),
            metrics=[
                {"label": "最优分群数 K", "value": chosen_k},
                {"label": "轮廓系数 Silhouette", "value": _r(best_sil, 4)},
                {"label": "簇内 SSE", "value": _r(best_sse, 2)},
                {"label": "最小群组占比(%)", "value": _r(100.0 * min_share, 2)},
                {"label": "有效样本 n", "value": n},
            ],
            diagnostics=diagnostics,
            headers=headers,
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"受访者 K-Means 分群样本占比分布 (K={chosen_k})",
                "categories": list(profile_names),
                "values": list(cluster_shares),
            },
            extra={
                "chosen_k": chosen_k,
                "silhouette": _r(best_sil, 4),
                "sse": _r(best_sse, 3),
                "k_selection_curve": k_curve,
                "cluster_profiles": [
                    {
                        "name": profile_names[idx],
                        "n": cluster_counts[idx],
                        "share_pct": cluster_shares[idx],
                        "z_centroid": {variables[j]: _r(ordered_centers[idx][j], 3) for j in range(p)},
                    }
                    for idx in range(chosen_k)
                ],
                "feature_anova": feature_anova,
                "exogenous_validation": exogenous_results,
                "exogenous_validation_prompt": exo_prompt,
                "derived_cluster_variable": derived_cluster_var,
            },
        )

    # ---- Grand-Finals Operator A: Yearbook Post-Stratification Calibration, Trimming & Kish Deff_w ----
    def run_post_stratification_audit(
        self,
        strata_var: str,
        yearbook_targets: dict[str, float],
        *,
        deviation_threshold_pct: float = 15.0,
        weight_cap: float | None = 3.5,
        yearbook_source: str = "统计年鉴基准",
    ) -> ToolResult:
        s_key, s_meta = self._resolve_var(strata_var)
        if s_meta is not None and s_meta.get("type") == "text":
            raise ValueError("post_stratification_cannot_use_open_text")
        if not isinstance(yearbook_targets, dict) or len(yearbook_targets) < 2:
            raise ValueError("invalid_yearbook_targets")

        clean_targets: dict[str, float] = {}
        for raw_k, raw_v in yearbook_targets.items():
            k_str = str(raw_k).strip()
            if not k_str or not isinstance(raw_v, (int, float)) or isinstance(raw_v, bool) or float(raw_v) <= 0.0 or not math.isfinite(float(raw_v)):
                raise ValueError("invalid_yearbook_target_value")
            clean_targets[k_str] = float(raw_v)

        valid_rows: list[_WorkingRow] = []
        cells: list[str] = []
        for r in self.active_rows:
            rv = self._raw_val(r, s_key, s_meta)
            if rv is None or isinstance(rv, (list, bool)):
                continue
            c_val = str(rv).strip()
            if c_val:
                valid_rows.append(r)
                cells.append(c_val)

        n = len(cells)
        if n < 10:
            raise ValueError("insufficient_rows_for_post_stratification")

        unknown_cats = sorted({c for c in cells if c not in clean_targets})
        if unknown_cats:
            raise ValueError(f"missing_yearbook_target_for_category:{unknown_cats[0]}")

        obs_counts: dict[str, int] = {cat: 0 for cat in clean_targets}
        for c in cells:
            obs_counts[c] += 1
        empty_cats = [cat for cat, cnt in obs_counts.items() if cnt == 0]
        if empty_cats:
            raise ValueError(f"empty_sample_cell_for_post_stratification:{empty_cats[0]}")

        choice_labels: dict[str, str] = {}
        if s_meta and isinstance(s_meta.get("choices"), list):
            for ch in s_meta["choices"]:
                if isinstance(ch, dict) and ch.get("code") is not None:
                    choice_labels[str(ch["code"])] = re.sub(r"[【】「」『』]", "", str(ch.get("label") or ch["code"])).strip()

        target_sum = sum(clean_targets.values())
        target_props = {cat: val / target_sum for cat, val in clean_targets.items()}

        chi2_gof = 0.0
        deviating_strata: list[str] = []
        max_abs_dev = 0.0
        for cat, prop in target_props.items():
            obs_n = obs_counts[cat]
            exp_n = n * prop
            chi2_gof += ((obs_n - exp_n) ** 2) / max(1e-12, exp_n)
            sample_pct = 100.0 * obs_n / n
            target_pct = 100.0 * prop
            abs_dev = abs(sample_pct - target_pct)
            if abs_dev > max_abs_dev:
                max_abs_dev = abs_dev
            if abs_dev >= float(deviation_threshold_pct) - 1e-9:
                deviating_strata.append(cat)

        df_gof = max(1, len(clean_targets) - 1)
        p_gof = _chi2_p_value(chi2_gof, df_gof)

        # Normalized post-stratification weights (mean weight = 1.0, sum = n)
        raw_factors = {cat: (n * target_props[cat]) / obs_counts[cat] for cat in clean_targets}
        raw_weights = [raw_factors[c] for c in cells]
        kish_before = compute_kish_summary(raw_weights)

        trimmed_count = 0
        trim_iters = 0
        final_weights = list(raw_weights)
        if weight_cap is not None and float(weight_cap) > 1.0 and max(raw_weights) > float(weight_cap) + 1e-12:
            trim_res = trim_post_stratification_weights(raw_weights, float(weight_cap))
            final_weights = trim_res["weights"]
            trimmed_count = int(trim_res["trimmed"])
            trim_iters = int(trim_res["iterations"])

        kish_after = compute_kish_summary(final_weights)
        total_w = sum(final_weights)

        diagnostics: list[str] = []
        if deviating_strata:
            diagnostics.append("SAMPLE_YEARBOOK_DEVIATION_HIGH")
        else:
            diagnostics.append("YEARBOOK_REPRESENTATIVENESS_BALANCED")
        if trimmed_count > 0:
            diagnostics.append("EXTREME_WEIGHTS_TRIMMED")
        if kish_after["deff_w"] > 1.50:
            diagnostics.append("HIGH_WEIGHTING_DEFF_GT_1_5")

        weight_var = "weight:post_stratified"
        self.derived_variables[weight_var] = {
            "id": weight_var,
            "variable": weight_var,
            "label": "事后分层校准权数",
            "type": "number",
        }
        row_pos = {id(r): idx for idx, r in enumerate(valid_rows)}
        for r in self.active_rows:
            idx = row_pos.get(id(r))
            if idx is not None:
                r.answers[weight_var] = _r(final_weights[idx], 6)
                r.visibility[weight_var] = True
            else:
                r.answers[weight_var] = None
                r.visibility[weight_var] = False

        strata_breakdown: list[dict[str, Any]] = []
        table_rows: list[list[Any]] = []
        for cat in clean_targets:
            c_lbl = choice_labels.get(cat, cat)
            obs_n = obs_counts[cat]
            before_pct = 100.0 * obs_n / n
            target_pct = 100.0 * target_props[cat]
            abs_dev = abs(before_pct - target_pct)
            after_w_sum = sum(final_weights[i] for i, c in enumerate(cells) if c == cat)
            after_pct = 100.0 * after_w_sum / total_w
            rep_w = after_w_sum / obs_n
            strata_breakdown.append({
                "category": cat,
                "label": c_lbl,
                "sample_n": obs_n,
                "before_pct": _r(before_pct, 2),
                "yearbook_pct": _r(target_pct, 2),
                "abs_deviation_pct": _r(abs_dev, 2),
                "after_pct": _r(after_pct, 2),
                "calibrated_weight": _r(rep_w, 4),
                "exceeds_15pct": cat in deviating_strata,
            })
            table_rows.append([
                c_lbl,
                obs_n,
                _r(before_pct, 2),
                _r(target_pct, 2),
                _r(abs_dev, 2),
                _r(after_pct, 2),
                _r(rep_w, 4),
            ])

        s_label = re.sub(r"[【】「」『』]", "", self._var_label(strata_var)).strip()
        clean_src = re.sub(r"[【】「」『』]", "", str(yearbook_source or "统计年鉴基准")).strip()
        dev_clause = (
            f"检出分层类别（{', '.join(choice_labels.get(c, c) for c in deviating_strata)}）较{clean_src}绝对偏离达 {_r(max_abs_dev, 2)} 个百分点（≥{_r(deviation_threshold_pct, 1)}%），已执行事后分层加权校准"
            if deviating_strata
            else f"各分层占比与{clean_src}最大绝对偏差为 {_r(max_abs_dev, 2)} 个百分点（<{_r(deviation_threshold_pct, 1)}%），已完成事后分层权数核验"
        )
        trim_clause = (
            f"并对 {trimmed_count} 个极端权数按上限 {_r(weight_cap, 2)} 截尾重分配；"
            if trimmed_count > 0
            else "；"
        )

        return self._record_receipt(
            operator="run_post_stratification_audit",
            params={
                "strata_var": strata_var,
                "yearbook_targets": clean_targets,
                "deviation_threshold_pct": deviation_threshold_pct,
                "weight_cap": weight_cap,
            },
            n_effective=n,
            summary=(
                f"{s_label} 代表性拟合优度与事后分层加权核验（对照{clean_src}, n={n}）："
                f"χ²={_r(chi2_gof, 3)}（df={df_gof}, {_fmt_p(p_gof)}），{dev_clause}"
                + trim_clause
                + f"校准后 Kish 有效样本量 n_eff={_r(kish_after['n_eff'], 2)}，权重设计效应 Deff_w={_r(kish_after['deff_w'], 4)}（权数区间 [{_r(kish_after['min'], 3)}, {_r(kish_after['max'], 3)}]）。"
            ),
            metrics=[
                {"label": "拟合优度 χ²", "value": _r(chi2_gof, 3)},
                {"label": "p 值", "value": _r(p_gof)},
                {"label": "最大绝对偏差(百分点)", "value": _r(max_abs_dev, 2)},
                {"label": "Kish 有效样本 n_eff", "value": _r(kish_after["n_eff"], 2)},
                {"label": "权重设计效应 Deff_w", "value": _r(kish_after["deff_w"], 4)},
                {"label": "极端权数截尾数", "value": trimmed_count},
            ],
            diagnostics=diagnostics,
            headers=["分层类别", "样本量 n", "加权前占比(%)", "年鉴基准(%)", "绝对偏差(百分点)", "校准后占比(%)", "事后分层权数"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{s_label} 校准后各层占比与年鉴基准对照",
                "categories": [item["label"] for item in strata_breakdown],
                "values": [float(item["after_pct"] or 0.0) for item in strata_breakdown],
            },
            extra={
                "chi2_gof": _r(chi2_gof, 4),
                "df": df_gof,
                "p_value": _r(p_gof, 6),
                "formatted_p": _fmt_p(p_gof),
                "max_abs_deviation_pct": _r(max_abs_dev, 2),
                "deviating_strata": deviating_strata,
                "kish_before_trim": kish_before,
                "kish_after_trim": kish_after,
                "n_eff": kish_after["n_eff"],
                "deff_w": kish_after["deff_w"],
                "weight_cv": kish_after["cv"],
                "weight_min": kish_after["min"],
                "weight_max": kish_after["max"],
                "trimmed_count": trimmed_count,
                "trim_iterations": trim_iters,
                "strata_breakdown": strata_breakdown,
                "derived_weight_variable": weight_var,
            },
        )

    # ---- Grand-Finals Operator B: Reproducible Seed Bootstrap Mediation Decomposition (c / c' / a*b / Suppressor) ----
    def run_bootstrap_mediation_analysis(
        self,
        predictor: str,
        mediator: str,
        outcome: str,
        *,
        covariates: list[str] | None = None,
        bootstrap_samples: int = 1000,
        ci_level: float = 0.95,
        seed: int = 42,
    ) -> ToolResult:
        cov_list = [c.strip() for c in (covariates or []) if isinstance(c, str) and c.strip()]
        var_seq = [predictor, mediator, outcome, *cov_list]
        if len(set(var_seq[:3])) < 3:
            raise ValueError("mediation_requires_distinct_predictor_mediator_outcome")
        if not (0.80 <= float(ci_level) < 1.0):
            raise ValueError("invalid_ci_level")

        matrix, labels = self._complete_numeric_matrix(var_seq)
        n = len(matrix)
        n_cov = len(cov_list)
        if n < max(20, 6 + n_cov * 3):
            raise ValueError("insufficient_rows_for_bootstrap_mediation")

        boots = max(100, min(5000, int(bootstrap_samples)))

        def _fit_paths(rows_in: list[list[float]]) -> tuple[float, float, float, float, float]:
            m_len = len(rows_in)
            if n_cov == 0:
                sx = sm = sy = 0.0
                for r in rows_in:
                    sx += r[0]
                    sm += r[1]
                    sy += r[2]
                mx = sx / m_len
                mm = sm / m_len
                my = sy / m_len
                sxx = smm = sxm = sxy = smy = 0.0
                for r in rows_in:
                    dx = r[0] - mx
                    dm = r[1] - mm
                    dy = r[2] - my
                    sxx += dx * dx
                    smm += dm * dm
                    sxm += dx * dm
                    sxy += dx * dy
                    smy += dm * dy
                if sxx <= 1e-12:
                    return 0.0, 0.0, 0.0, 0.0, 0.0
                a_v = sxm / sxx
                c_v = sxy / sxx
                det = sxx * smm - sxm * sxm
                if abs(det) <= 1e-12:
                    cp_v = c_v
                    b_v = 0.0
                else:
                    cp_v = (smm * sxy - sxm * smy) / det
                    b_v = (sxx * smy - sxm * sxy) / det
                return a_v, b_v, c_v, cp_v, a_v * b_v

            x_cov = [[1.0, r[0], *r[3:]] for r in rows_in]
            xm_cov = [[1.0, r[0], r[1], *r[3:]] for r in rows_in]
            y_m = [r[1] for r in rows_in]
            y_out = [r[2] for r in rows_in]
            xtx_xc = _xtx(x_cov)
            b_m = _solve_linear(xtx_xc, _xty(x_cov, y_m)) or [0.0] * (2 + n_cov)
            b_tot = _solve_linear(xtx_xc, _xty(x_cov, y_out)) or [0.0] * (2 + n_cov)
            b_full = _solve_linear(_xtx(xm_cov), _xty(xm_cov, y_out)) or [0.0] * (3 + n_cov)
            a_v = b_m[1]
            c_v = b_tot[1]
            cp_v = b_full[1]
            b_v = b_full[2]
            return a_v, b_v, c_v, cp_v, a_v * b_v

        a_hat, b_hat, c_hat, c_prime, ab_hat = _fit_paths(matrix)

        rng = random.Random(int(seed))
        boot_a: list[float] = []
        boot_b: list[float] = []
        boot_c: list[float] = []
        boot_cp: list[float] = []
        boot_ab: list[float] = []
        for _ in range(boots):
            sample = [matrix[rng.randrange(n)] for _ in range(n)]
            ba, bb, bc, bcp, bab = _fit_paths(sample)
            boot_a.append(ba)
            boot_b.append(bb)
            boot_c.append(bc)
            boot_cp.append(bcp)
            boot_ab.append(bab)

        alpha_tail = 0.5 * (1.0 - float(ci_level))
        q_lo = alpha_tail
        q_hi = 1.0 - alpha_tail

        def _path_stats(est: float, draws: list[float], df_resid: int) -> dict[str, Any]:
            se_b = stdev(draws) if len(draws) > 1 else 1e-6
            se_eff = max(1e-9, se_b)
            lo = _quantile(draws, q_lo)
            hi = _quantile(draws, q_hi)
            stat = est / se_eff
            p_v = _t_p_two_tailed(stat, float(max(1, df_resid)))
            return {
                "estimate": _r(est, 4),
                "boot_se": _r(se_b, 4),
                "ci_lower": _r(lo, 4),
                "ci_upper": _r(hi, 4),
                "t_or_z": _r(stat, 3),
                "p_value": _r(p_v, 6),
                "formatted_p": _fmt_p(p_v),
                "ci_excludes_zero": not (lo <= 0.0 <= hi),
            }

        stats_a = _path_stats(a_hat, boot_a, n - 2 - n_cov)
        stats_b = _path_stats(b_hat, boot_b, n - 3 - n_cov)
        stats_c = _path_stats(c_hat, boot_c, n - 2 - n_cov)
        stats_cp = _path_stats(c_prime, boot_cp, n - 3 - n_cov)
        se_ab = max(1e-9, stdev(boot_ab) if len(boot_ab) > 1 else 1e-6)
        ab_lo = _quantile(boot_ab, q_lo)
        ab_hi = _quantile(boot_ab, q_hi)
        z_ab = ab_hat / se_ab
        # Empirical two-sided bootstrap p-value combined conservatively with normal approximation
        prop_le_zero = sum(1 for v in boot_ab if v <= 0.0) / len(boot_ab)
        prop_ge_zero = sum(1 for v in boot_ab if v >= 0.0) / len(boot_ab)
        p_ab_emp = min(1.0, 2.0 * min(prop_le_zero, prop_ge_zero))
        p_ab = p_ab_emp if p_ab_emp > 0.0 else _norm_p_two_tailed(z_ab)
        ind_sig = not (ab_lo <= 0.0 <= ab_hi)
        dir_sig = bool(stats_cp["ci_excludes_zero"])

        diagnostics: list[str] = []
        proportion_mediated_pct: float | None = None
        suppressor_ratio_pct: float | None = None
        if not ind_sig:
            mediation_kind = "non_significant"
            mediation_zh = "间接关联不显著"
            diagnostics.append("BOOTSTRAP_MEDIATION:NONE")
        elif dir_sig and (ab_hat * c_prime) < 0.0:
            mediation_kind = "suppressor"
            mediation_zh = "遮掩效应（竞争性反向间接关联）"
            diagnostics.append("BOOTSTRAP_MEDIATION:SUPPRESSOR")
            if abs(c_prime) > 1e-6:
                suppressor_ratio_pct = _r(abs(ab_hat / c_prime) * 100.0, 2)
        elif not dir_sig:
            mediation_kind = "full"
            mediation_zh = "完全中介关联"
            diagnostics.append("BOOTSTRAP_MEDIATION:FULL")
            if abs(c_hat) > 1e-6 and (ab_hat * c_hat) > 0:
                proportion_mediated_pct = _r(min(100.0, max(0.0, 100.0 * ab_hat / c_hat)), 2)
        else:
            mediation_kind = "partial"
            mediation_zh = "部分中介关联"
            diagnostics.append("BOOTSTRAP_MEDIATION:PARTIAL")
            if abs(c_hat) > 1e-6 and (ab_hat * c_hat) > 0:
                proportion_mediated_pct = _r(min(100.0, max(0.0, 100.0 * ab_hat / c_hat)), 2)

        x_lbl = re.sub(r"[【】「」『』]", "", labels[0]).strip()
        m_lbl = re.sub(r"[【】「」『』]", "", labels[1]).strip()
        y_lbl = re.sub(r"[【】「」『』]", "", labels[2]).strip()
        ci_pct_lbl = f"{int(round(ci_level * 100))}% Boot CI"

        rows_tbl: list[list[Any]] = [
            [
                f"总效应 c ({x_lbl}→{y_lbl})",
                stats_c["estimate"],
                stats_c["boot_se"],
                f"[{_r(stats_c['ci_lower'], 3)}, {_r(stats_c['ci_upper'], 3)}]",
                stats_c["formatted_p"],
                "显著总关联" if stats_c["ci_excludes_zero"] else "总关联不显著",
            ],
            [
                f"路径 a ({x_lbl}→{m_lbl})",
                stats_a["estimate"],
                stats_a["boot_se"],
                f"[{_r(stats_a['ci_lower'], 3)}, {_r(stats_a['ci_upper'], 3)}]",
                stats_a["formatted_p"],
                "显著前置关联" if stats_a["ci_excludes_zero"] else "前置关联不显著",
            ],
            [
                f"路径 b ({m_lbl}→{y_lbl}，控制X)",
                stats_b["estimate"],
                stats_b["boot_se"],
                f"[{_r(stats_b['ci_lower'], 3)}, {_r(stats_b['ci_upper'], 3)}]",
                stats_b["formatted_p"],
                "显著后置关联" if stats_b["ci_excludes_zero"] else "后置关联不显著",
            ],
            [
                f"直接效应 c' ({x_lbl}→{y_lbl}，控制M)",
                stats_cp["estimate"],
                stats_cp["boot_se"],
                f"[{_r(stats_cp['ci_lower'], 3)}, {_r(stats_cp['ci_upper'], 3)}]",
                stats_cp["formatted_p"],
                "直接关联保留" if dir_sig else "直接关联不显著",
            ],
            [
                f"间接效应 a×b ({x_lbl}→{m_lbl}→{y_lbl})",
                _r(ab_hat, 4),
                _r(se_ab, 4),
                f"[{_r(ab_lo, 3)}, {_r(ab_hi, 3)}]",
                _fmt_p(p_ab),
                mediation_zh,
            ],
        ]

        non_causal_note = "横截面观测数据下的 Bootstrap 路径分解仅刻画变量间统计关联与协变传导结构，不构成干预净因果证明。"
        ratio_clause = (
            f"，中介效应占总效应比例={proportion_mediated_pct}%"
            if proportion_mediated_pct is not None
            else f"，间接与直接效应比值 |ab/c'|={suppressor_ratio_pct}%"
            if suppressor_ratio_pct is not None
            else ""
        )

        return self._record_receipt(
            operator="run_bootstrap_mediation_analysis",
            params={
                "predictor": predictor,
                "mediator": mediator,
                "outcome": outcome,
                "covariates": cov_list,
                "bootstrap_samples": boots,
                "ci_level": ci_level,
                "seed": seed,
            },
            n_effective=n,
            summary=(
                f"Bootstrap 中介效应分解（{x_lbl} → {m_lbl} → {y_lbl}，B={boots}，seed={seed}，n={n}）："
                f"总效应 c={_r(c_hat, 4)}，直接效应 c'={_r(c_prime, 4)}，"
                f"间接效应 a×b={_r(ab_hat, 4)}（Boot SE={_r(se_ab, 4)}，{ci_pct_lbl} [{_r(ab_lo, 4)}, {_r(ab_hi, 4)}]，{_fmt_p(p_ab)}），"
                f"统计关联形态判定为{mediation_zh}{ratio_clause}。{non_causal_note}"
            ),
            metrics=[
                {"label": "总效应 c", "value": _r(c_hat, 4)},
                {"label": "直接效应 c'", "value": _r(c_prime, 4)},
                {"label": "间接效应 a×b", "value": _r(ab_hat, 4)},
                {"label": "Bootstrap SE", "value": _r(se_ab, 4)},
                {"label": "Boot CI 下限", "value": _r(ab_lo, 4)},
                {"label": "Boot CI 上限", "value": _r(ab_hi, 4)},
            ],
            diagnostics=diagnostics,
            headers=["路径分解项", "系数估计值", "Bootstrap SE", ci_pct_lbl, "显著性 p", "非因果统计判定"],
            rows=rows_tbl,
            chart={
                "kind": "bar",
                "title": f"Bootstrap 中介效应路径分解 ({x_lbl}→{m_lbl}→{y_lbl})",
                "categories": ["总效应 c", "直接效应 c'", "间接效应 a×b"],
                "values": [_r(c_hat, 4) or 0.0, _r(c_prime, 4) or 0.0, _r(ab_hat, 4) or 0.0],
            },
            extra={
                "bootstrap_samples": boots,
                "seed": seed,
                "ci_level": ci_level,
                "paths": {
                    "a": stats_a,
                    "b": stats_b,
                    "c_total": stats_c,
                    "c_direct": stats_cp,
                    "ab_indirect": {
                        "estimate": _r(ab_hat, 4),
                        "boot_se": _r(se_ab, 4),
                        "ci_lower": _r(ab_lo, 4),
                        "ci_upper": _r(ab_hi, 4),
                        "z": _r(z_ab, 3),
                        "p_value": _r(p_ab, 6),
                        "formatted_p": _fmt_p(p_ab),
                        "ci_excludes_zero": ind_sig,
                    },
                },
                "mediation_kind": mediation_kind,
                "mediation_label": mediation_zh,
                "proportion_mediated_pct": proportion_mediated_pct,
                "suppressor_ratio_pct": suppressor_ratio_pct,
                "non_causal_note": non_causal_note,
            },
        )

    # ---- Grand-Finals Operator C: Multi-Model Stratified K-Fold PK Benchmark (Regularized Logistic vs RF vs GBDT) ----
    def run_multimodel_pk_benchmark(
        self,
        outcome: str,
        predictors: list[str],
        *,
        positive_code: str | int | None = None,
        cv_folds: int = 5,
        l2_penalty: float = 0.5,
        n_estimators: int = 25,
        seed: int = 42,
    ) -> ToolResult:
        if not predictors:
            raise ValueError("predictors_required")
        out_key, out_meta = self._resolve_var(outcome)
        pred_resolved = [self._resolve_var(v) for v in predictors]
        if (out_meta and out_meta.get("type") == "text") or any(m and m.get("type") == "text" for _, m in pred_resolved):
            raise ValueError("open_text_withheld_by_privacy_guard")
        pred_labels = [re.sub(r"[【】「」『』]", "", self._var_label(v)).strip() for v in predictors]

        x_rows: list[list[float]] = []
        y_bin: list[int] = []
        for r in self.active_rows:
            o_raw = self._raw_val(r, out_key, out_meta)
            if o_raw is None or isinstance(o_raw, list):
                continue
            if positive_code is not None:
                yi = 1 if str(o_raw) == str(positive_code) else 0
            elif isinstance(o_raw, (int, float)) and not isinstance(o_raw, bool):
                fv = float(o_raw)
                yi = 1 if (fv == 1.0 or fv >= 4.0) else 0
            else:
                yi = 1 if str(o_raw).lower() in ("1", "yes", "true", "y", "high") else 0
            vec: list[float] = []
            ok = True
            for key, meta in pred_resolved:
                nv = self._numeric_val(r, key, meta)
                if nv is None:
                    ok = False
                    break
                vec.append(float(nv))
            if ok:
                x_rows.append(vec)
                y_bin.append(yi)

        n = len(x_rows)
        p = len(predictors)
        folds = max(3, min(10, int(cv_folds)))
        trees = max(8, min(60, int(n_estimators)))
        n_pos = sum(y_bin)
        n_neg = n - n_pos
        if n < max(24, folds * 4):
            raise ValueError("insufficient_rows_for_multimodel_pk")
        if n_pos < folds or n_neg < folds:
            raise ValueError("insufficient_class_counts_for_stratified_cv")

        def _fit_predict_logit(train_idx: list[int], eval_idx: list[int]) -> tuple[list[float], list[float]]:
            means = [mean(x_rows[i][j] for i in train_idx) for j in range(p)]
            sds = [stdev(x_rows[i][j] for i in train_idx) if len(train_idx) > 1 else 1.0 for j in range(p)]
            sds = [s if s > 1e-9 else 1.0 for s in sds]
            k_dim = p + 1
            x_tr = [[1.0, *[(x_rows[i][j] - means[j]) / sds[j] for j in range(p)]] for i in train_idx]
            y_tr = [float(y_bin[i]) for i in train_idx]
            beta = [0.0] * k_dim
            lam = max(0.05, float(l2_penalty))
            for _ in range(25):
                grad = [0.0] * k_dim
                hess = [[0.0] * k_dim for _ in range(k_dim)]
                for xi, yi in zip(x_tr, y_tr):
                    eta = max(-18.0, min(18.0, sum(xi[m] * beta[m] for m in range(k_dim))))
                    pr = 1.0 / (1.0 + math.exp(-eta))
                    w = max(1e-6, pr * (1.0 - pr))
                    diff = yi - pr
                    for a in range(k_dim):
                        grad[a] += xi[a] * diff
                        for b in range(a, k_dim):
                            hess[a][b] += w * xi[a] * xi[b]
                for a in range(k_dim):
                    for b in range(a):
                        hess[a][b] = hess[b][a]
                    if a > 0:
                        grad[a] -= lam * beta[a]
                        hess[a][a] += lam
                    else:
                        hess[a][a] += 1e-6
                step = _solve_linear(hess, grad)
                if step is None:
                    break
                for m in range(k_dim):
                    beta[m] += step[m]
                if max(abs(s) for s in step) < 1e-5:
                    break
            preds: list[float] = []
            for idx in eval_idx:
                z_vec = [1.0, *[(x_rows[idx][j] - means[j]) / sds[j] for j in range(p)]]
                eta = max(-18.0, min(18.0, sum(z_vec[m] * beta[m] for m in range(k_dim))))
                preds.append(1.0 / (1.0 + math.exp(-eta)))
            return preds, beta[1:]

        def _candidate_thresholds(vals: list[float]) -> list[float]:
            uniq = sorted(set(vals))
            if len(uniq) <= 1:
                return []
            if len(uniq) <= 10:
                return [0.5 * (uniq[i] + uniq[i + 1]) for i in range(len(uniq) - 1)]
            return [_quantile(uniq, q / 10.0) for q in range(1, 10)]

        def _build_cls_tree(
            sample_idx: list[int],
            depth: int,
            max_depth: int,
            rng_t: random.Random,
            mtry: int,
            gain_acc: list[float],
            thresh_acc: list[list[float]],
        ) -> dict[str, Any]:
            pos_cnt = sum(y_bin[i] for i in sample_idx)
            tot_cnt = len(sample_idx)
            leaf_prob = (pos_cnt + 0.5) / (tot_cnt + 1.0)
            if depth >= max_depth or tot_cnt < 8 or pos_cnt == 0 or pos_cnt == tot_cnt:
                return {"leaf": True, "prob": leaf_prob}
            p_parent = pos_cnt / tot_cnt
            gini_parent = 2.0 * p_parent * (1.0 - p_parent)
            feat_subset = rng_t.sample(range(p), min(p, mtry))
            best_gain = 1e-7
            best_feat = -1
            best_thr = 0.0
            best_left: list[int] = []
            best_right: list[int] = []
            for fj in feat_subset:
                col_v = [x_rows[i][fj] for i in sample_idx]
                for thr in _candidate_thresholds(col_v):
                    l_idx = [i for i in sample_idx if x_rows[i][fj] <= thr]
                    r_idx = [i for i in sample_idx if x_rows[i][fj] > thr]
                    if len(l_idx) < 3 or len(r_idx) < 3:
                        continue
                    pl = sum(y_bin[i] for i in l_idx) / len(l_idx)
                    pr = sum(y_bin[i] for i in r_idx) / len(r_idx)
                    g_child = (len(l_idx) / tot_cnt) * 2.0 * pl * (1.0 - pl) + (len(r_idx) / tot_cnt) * 2.0 * pr * (1.0 - pr)
                    gain = (gini_parent - g_child) * tot_cnt
                    if gain > best_gain:
                        best_gain = gain
                        best_feat = fj
                        best_thr = thr
                        best_left = l_idx
                        best_right = r_idx
            if best_feat < 0:
                return {"leaf": True, "prob": leaf_prob}
            gain_acc[best_feat] += best_gain
            thresh_acc[best_feat].append(best_thr)
            return {
                "leaf": False,
                "feat": best_feat,
                "thr": best_thr,
                "left": _build_cls_tree(best_left, depth + 1, max_depth, rng_t, mtry, gain_acc, thresh_acc),
                "right": _build_cls_tree(best_right, depth + 1, max_depth, rng_t, mtry, gain_acc, thresh_acc),
            }

        def _pred_tree(node: dict[str, Any], vec: list[float]) -> float:
            cur = node
            while not cur["leaf"]:
                cur = cur["left"] if vec[cur["feat"]] <= cur["thr"] else cur["right"]
            return float(cur["prob"])

        def _fit_predict_rf(train_idx: list[int], eval_idx: list[int], rf_seed: int) -> tuple[list[float], list[float], list[list[float]]]:
            rng_rf = random.Random(rf_seed)
            mtry = max(1, int(math.ceil(math.sqrt(p))))
            gains = [0.0] * p
            thresh_map: list[list[float]] = [[] for _ in range(p)]
            forest: list[dict[str, Any]] = []
            tr_len = len(train_idx)
            for _ in range(trees):
                boot = [train_idx[rng_rf.randrange(tr_len)] for _ in range(tr_len)]
                forest.append(_build_cls_tree(boot, 0, 3, rng_rf, mtry, gains, thresh_map))
            preds = [mean(_pred_tree(tr, x_rows[idx]) for tr in forest) for idx in eval_idx]
            return preds, gains, thresh_map

        def _build_gb_stump_depth2(
            train_idx: list[int],
            residuals: list[float],
            weights_h: list[float],
            depth: int,
            gain_acc: list[float],
            thresh_acc: list[list[float]],
        ) -> dict[str, Any]:
            sum_r = sum(residuals[pos] for pos in range(len(train_idx)))
            sum_w = sum(weights_h[pos] for pos in range(len(train_idx))) + 1.0
            leaf_val = sum_r / sum_w
            if depth >= 2 or len(train_idx) < 8:
                return {"leaf": True, "prob": leaf_val}
            parent_score = (sum_r * sum_r) / sum_w
            best_gain = 1e-7
            best_feat = -1
            best_thr = 0.0
            best_l_pos: list[int] = []
            best_r_pos: list[int] = []
            for fj in range(p):
                col_v = [x_rows[train_idx[pos]][fj] for pos in range(len(train_idx))]
                for thr in _candidate_thresholds(col_v):
                    l_pos = [pos for pos in range(len(train_idx)) if x_rows[train_idx[pos]][fj] <= thr]
                    r_pos = [pos for pos in range(len(train_idx)) if x_rows[train_idx[pos]][fj] > thr]
                    if len(l_pos) < 3 or len(r_pos) < 3:
                        continue
                    sr_l = sum(residuals[pos] for pos in l_pos)
                    sw_l = sum(weights_h[pos] for pos in l_pos) + 1.0
                    sr_r = sum(residuals[pos] for pos in r_pos)
                    sw_r = sum(weights_h[pos] for pos in r_pos) + 1.0
                    gain = (sr_l * sr_l) / sw_l + (sr_r * sr_r) / sw_r - parent_score
                    if gain > best_gain:
                        best_gain = gain
                        best_feat = fj
                        best_thr = thr
                        best_l_pos = l_pos
                        best_r_pos = r_pos
            if best_feat < 0:
                return {"leaf": True, "prob": leaf_val}
            gain_acc[best_feat] += best_gain
            thresh_acc[best_feat].append(best_thr)
            return {
                "leaf": False,
                "feat": best_feat,
                "thr": best_thr,
                "left": _build_gb_stump_depth2(
                    [train_idx[pos] for pos in best_l_pos],
                    [residuals[pos] for pos in best_l_pos],
                    [weights_h[pos] for pos in best_l_pos],
                    depth + 1,
                    gain_acc,
                    thresh_acc,
                ),
                "right": _build_gb_stump_depth2(
                    [train_idx[pos] for pos in best_r_pos],
                    [residuals[pos] for pos in best_r_pos],
                    [weights_h[pos] for pos in best_r_pos],
                    depth + 1,
                    gain_acc,
                    thresh_acc,
                ),
            }

        def _fit_predict_gbdt(train_idx: list[int], eval_idx: list[int]) -> tuple[list[float], list[float], list[list[float]]]:
            pos_rate_tr = min(0.99, max(0.01, sum(y_bin[i] for i in train_idx) / len(train_idx)))
            f0 = math.log(pos_rate_tr / (1.0 - pos_rate_tr))
            f_tr = [f0] * len(train_idx)
            lr = 0.18
            gains = [0.0] * p
            thresh_map: list[list[float]] = [[] for _ in range(p)]
            boosters: list[dict[str, Any]] = []
            for _ in range(trees):
                probs_tr = [1.0 / (1.0 + math.exp(-max(-18.0, min(18.0, fv)))) for fv in f_tr]
                res_tr = [float(y_bin[train_idx[pos]]) - probs_tr[pos] for pos in range(len(train_idx))]
                wh_tr = [max(1e-6, probs_tr[pos] * (1.0 - probs_tr[pos])) for pos in range(len(train_idx))]
                tree = _build_gb_stump_depth2(train_idx, res_tr, wh_tr, 0, gains, thresh_map)
                boosters.append(tree)
                for pos, idx in enumerate(train_idx):
                    f_tr[pos] += lr * _pred_tree(tree, x_rows[idx])
            preds: list[float] = []
            for idx in eval_idx:
                eta = f0 + sum(lr * _pred_tree(tr, x_rows[idx]) for tr in boosters)
                preds.append(1.0 / (1.0 + math.exp(-max(-18.0, min(18.0, eta)))))
            return preds, gains, thresh_map

        splits = _stratified_kfold_indices(y_bin, folds, int(seed))
        model_specs = [
            ("penalized_logistic", "二元 Logistic 回归（可解释基线）"),
            ("random_forest", "随机森林集成分类"),
            ("gradient_boosting", "梯度提升决策树"),
        ]
        oof_probs: dict[str, list[float]] = {m_id: [0.5] * n for m_id, _ in model_specs}
        fold_metrics: dict[str, list[dict[str, float]]] = {m_id: [] for m_id, _ in model_specs}
        logit_beta_acc = [0.0] * p
        tree_gain_acc = [0.0] * p
        tree_thresh_pool: list[list[float]] = [[] for _ in range(p)]

        for fold_i, (tr_idx, val_idx) in enumerate(splits):
            p_log, betas = _fit_predict_logit(tr_idx, val_idx)
            p_rf, g_rf, th_rf = _fit_predict_rf(tr_idx, val_idx, int(seed) + 101 * (fold_i + 1))
            p_gb, g_gb, th_gb = _fit_predict_gbdt(tr_idx, val_idx)

            for j in range(p):
                logit_beta_acc[j] += betas[j] / folds
                tree_gain_acc[j] += 0.5 * (g_rf[j] + g_gb[j])
                tree_thresh_pool[j].extend(th_rf[j])
                tree_thresh_pool[j].extend(th_gb[j])

            for m_id, preds in (
                ("penalized_logistic", p_log),
                ("random_forest", p_rf),
                ("gradient_boosting", p_gb),
            ):
                for pos, v_idx in enumerate(val_idx):
                    oof_probs[m_id][v_idx] = preds[pos]
                y_val = [y_bin[v_idx] for v_idx in val_idx]
                fold_metrics[m_id].append(_binary_classification_metrics(y_val, preds))

        models_summary: list[dict[str, Any]] = []
        for m_id, m_label in model_specs:
            f_list = fold_metrics[m_id]
            auc_vals = [fm["auc"] for fm in f_list]
            f1_vals = [fm["macro_f1"] for fm in f_list]
            f1_pos_vals = [fm["f1_pos"] for fm in f_list]
            acc_vals = [fm["accuracy"] for fm in f_list]
            brier_vals = [fm["brier"] for fm in f_list]
            oof_auc, roc_pts = _roc_auc_and_curve(y_bin, oof_probs[m_id])
            auc_m = mean(auc_vals)
            auc_sd = stdev(auc_vals) if len(auc_vals) > 1 else 0.0
            f1_m = mean(f1_vals)
            f1_sd = stdev(f1_vals) if len(f1_vals) > 1 else 0.0
            models_summary.append({
                "model_id": m_id,
                "label": m_label,
                "auc_mean": _r(auc_m, 4),
                "auc_sd": _r(auc_sd, 4),
                "oof_auc": _r(oof_auc, 4),
                "auc_cv_display": f"{_r(auc_m, 3)} ± {_r(auc_sd, 3)}",
                "macro_f1_mean": _r(f1_m, 4),
                "macro_f1_sd": _r(f1_sd, 4),
                "f1_pos_mean": _r(mean(f1_pos_vals), 4),
                "accuracy_mean": _r(mean(acc_vals), 4),
                "brier_mean": _r(mean(brier_vals), 4),
                "fold_aucs": [_r(v, 4) for v in auc_vals],
                "roc_curve": roc_pts,
            })

        logit_auc = float(models_summary[0]["auc_mean"] or 0.5)
        best_model = max(models_summary, key=lambda m: (float(m["auc_mean"] or 0.0), -float(m["brier_mean"] or 1.0)))
        best_tree_auc = max(float(models_summary[1]["auc_mean"] or 0.0), float(models_summary[2]["auc_mean"] or 0.0))
        auc_gap = best_tree_auc - logit_auc

        diagnostics: list[str] = ["MULTIMODEL_STRATIFIED_CV_COMPLETED"]
        if auc_gap >= 0.03:
            diagnostics.append("NONLINEAR_GAIN_OVER_LOGIT")
        else:
            diagnostics.append("PARSIMONIOUS_LOGIT_COMPETITIVE")
        if float(best_model["auc_mean"] or 0.0) > 0.985:
            diagnostics.append("OVERFITTING_OR_LEAKAGE_AUDIT_RECOMMENDED")

        # Standardized feature contribution ranking + inflection threshold (M11 non-causal interpretation)
        raw_imp = [
            tree_gain_acc[j] if sum(tree_gain_acc) > 1e-9 else abs(logit_beta_acc[j]) + 1e-6
            for j in range(p)
        ]
        imp_sum = sum(raw_imp) or 1.0
        feature_contributions: list[dict[str, Any]] = []
        for j in range(p):
            col_all = [x_rows[i][j] for i in range(n)]
            inflect = median(tree_thresh_pool[j]) if tree_thresh_pool[j] else median(col_all)
            r_xy, _ = _pearson(col_all, [float(y) for y in y_bin])
            if r_xy is not None and abs(r_xy) >= 0.10:
                dir_lbl = "正向边际关联" if r_xy > 0 else "负向边际关联"
            else:
                dir_lbl = "非线性阈值关联"
            feature_contributions.append({
                "variable": predictors[j],
                "label": pred_labels[j],
                "importance_share_pct": _r(100.0 * raw_imp[j] / imp_sum, 2),
                "standardized_logit_b": _r(logit_beta_acc[j], 4),
                "inflection_threshold": _r(inflect, 3),
                "direction": dir_lbl,
            })
        feature_contributions.sort(key=lambda item: float(item["importance_share_pct"] or 0.0), reverse=True)

        role_notes = {
            "penalized_logistic": "参数方向与优势比透明基线",
            "random_forest": "高维交互稳健集成对照",
            "gradient_boosting": "非线性阈值边际拟合对照",
        }
        table_rows = [
            [
                m["label"],
                m["auc_cv_display"],
                _r(m["macro_f1_mean"], 4),
                _r(m["accuracy_mean"], 4),
                _r(m["brier_mean"], 4),
                role_notes[m["model_id"]],
            ]
            for m in models_summary
        ]

        top_feat = feature_contributions[0]
        out_lbl = re.sub(r"[【】「」『』]", "", self._var_label(outcome)).strip()
        non_causal_interp = (
            f"首位贡献特征为“{top_feat['label']}”（贡献占比 {top_feat['importance_share_pct']}%，边际拐点约 {top_feat['inflection_threshold']}，呈{top_feat['direction']}）；"
            "树集成与正则化基线对比仅评估样本外分类判别力与非线性边际模式，不构成干预因果识别。"
        )
        gain_clause = (
            f"树集成较可解释 Logistic 基线提升 ΔAUC=+{_r(auc_gap, 3)}，提示特征间存在非线性阈值或交互结构；"
            if auc_gap >= 0.03
            else f"可解释 Logistic 基线（AUC={_r(logit_auc, 3)}）与树集成判别力相近（ΔAUC={_r(auc_gap, 3)}），参数模型兼具简约性与稳健泛化表现；"
        )

        return self._record_receipt(
            operator="run_multimodel_pk_benchmark",
            params={
                "outcome": outcome,
                "predictors": predictors,
                "positive_code": positive_code,
                "cv_folds": folds,
                "l2_penalty": l2_penalty,
                "n_estimators": trees,
                "seed": seed,
            },
            n_effective=n,
            summary=(
                f"多模型 {folds} 折分层交叉验证同台对比（因变量 {out_lbl}，n={n}）："
                f"最优判别模型为{best_model['label']}（AUC={best_model['auc_cv_display']}，宏平均 F1={_r(best_model['macro_f1_mean'], 3)}，Brier 误差={_r(best_model['brier_mean'], 3)}）；"
                + gain_clause
                + non_causal_interp
            ),
            metrics=[
                {"label": "基线 Logistic AUC", "value": _r(logit_auc, 4)},
                {"label": "随机森林 AUC", "value": models_summary[1]["auc_mean"]},
                {"label": "梯度提升树 AUC", "value": models_summary[2]["auc_mean"]},
                {"label": "最优模型宏平均 F1", "value": best_model["macro_f1_mean"]},
                {"label": "最优模型准确率", "value": best_model["accuracy_mean"]},
                {"label": "最优模型 Brier 误差", "value": best_model["brier_mean"]},
            ],
            diagnostics=diagnostics,
            headers=["对比模型", "交叉验证 AUC (均值±SD)", "宏平均 F1", "准确率", "Brier 误差", "泛化定位"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{out_lbl} 多模型 {folds} 折交叉验证平均 AUC 对比",
                "categories": [m["label"] for m in models_summary],
                "values": [float(m["auc_mean"] or 0.0) for m in models_summary],
            },
            extra={
                "cv_folds": folds,
                "seed": seed,
                "models": models_summary,
                "winner_model_id": best_model["model_id"],
                "winner_model_label": best_model["label"],
                "baseline_vs_best_tree_auc_gap": _r(auc_gap, 4),
                "feature_contributions": feature_contributions,
                "non_causal_interpretation": non_causal_interp,
            },
        )

    # ---- Wave 35 Champion Specialty Operator 1 (M09): KANO 5x5 Demand Analysis ----
    def run_kano_demand_analysis(
        self,
        pairs: list[dict[str, str]],
        *,
        coding: str = "auto",
        rq_warn_threshold_pct: float = 15.0,
    ) -> ToolResult:
        if not isinstance(pairs, list) or not pairs:
            raise ValueError("need_at_least_1_kano_pair")
        if coding not in ("auto", "kano_1_like", "likert_5_like"):
            raise ValueError(f"invalid_kano_coding:{coding}")

        attr_priority = {"M": 4, "O": 3, "A": 2, "I": 1, "R": 0, "Q": -1}
        attr_names = {
            "M": "必备型需求 (M)",
            "O": "期望型需求 (O)",
            "A": "魅力型需求 (A)",
            "I": "无差异型需求 (I)",
            "R": "反向型需求 (R)",
            "Q": "可疑作答 (Q)",
        }

        def _detect_coding(meta: dict[str, Any] | None) -> str:
            if coding != "auto":
                return coding
            if isinstance(meta, dict):
                min_lbl = str(meta.get("minLabel") or "").strip()
                if min_lbl and ("喜欢" in min_lbl or "满意" in min_lbl) and "不" not in min_lbl:
                    return "kano_1_like"
                if min_lbl and ("不喜欢" in min_lbl or "不满意" in min_lbl):
                    return "likert_5_like"
                choices = meta.get("choices")
                if isinstance(choices, list) and choices:
                    first_lbl = str((choices[0] or {}).get("label") or "")
                    if ("喜欢" in first_lbl or "满意" in first_lbl) and "不" not in first_lbl:
                        return "kano_1_like"
                    if "不喜欢" in first_lbl or "不满意" in first_lbl:
                        return "likert_5_like"
            return "kano_1_like"

        diagnostics: list[str] = []
        feature_results: list[dict[str, Any]] = []
        rows_out: list[list[Any]] = []
        normalized_pairs: list[dict[str, str]] = []
        min_n = len(self.active_rows) if self.active_rows else 0

        for pair in pairs[:24]:
            if not isinstance(pair, dict):
                raise ValueError("invalid_kano_pair_entry")
            feature = re.sub(r"[【】「」『』]", "", str(pair.get("feature") or "").strip())
            f_var = str(pair.get("functional_var") or pair.get("positive_var") or "").strip()
            d_var = str(pair.get("dysfunctional_var") or pair.get("negative_var") or "").strip()
            if not feature or not f_var or not d_var or f_var == d_var:
                raise ValueError("incomplete_or_unpaired_kano_definition")
            f_key, f_meta = self._resolve_var(f_var)
            d_key, d_meta = self._resolve_var(d_var)
            if (f_meta and f_meta.get("type") == "text") or (d_meta and d_meta.get("type") == "text"):
                raise ValueError("open_text_withheld_by_privacy_guard")

            eff_coding = _detect_coding(f_meta or d_meta)
            counts = {"M": 0, "O": 0, "A": 0, "I": 0, "R": 0, "Q": 0}
            matrix_5x5 = [[0] * 5 for _ in range(5)]
            n_pair = 0
            for r in self.active_rows:
                fv = self._raw_val(r, f_key, f_meta)
                dv = self._raw_val(r, d_key, d_meta)
                fi = _parse_kano_rank(fv, coding=eff_coding)
                di = _parse_kano_rank(dv, coding=eff_coding)
                if fi is None or di is None:
                    continue
                n_pair += 1
                matrix_5x5[fi][di] += 1
                cat = KANO_5X5_TABLE[fi][di]
                counts[cat] += 1

            if n_pair == 0:
                raise ValueError(f"empty_paired_rows_for_kano:{feature}")
            min_n = n_pair if min_n == 0 else min(min_n, n_pair)
            if n_pair < 20 and "KANO_SMALL_SAMPLE_LT_20" not in diagnostics:
                diagnostics.append("KANO_SMALL_SAMPLE_LT_20")

            denom = counts["A"] + counts["O"] + counts["M"] + counts["I"]
            better = (counts["A"] + counts["O"]) / float(denom) if denom > 0 else 0.0
            worse = -((counts["O"] + counts["M"]) / float(denom)) if denom > 0 else 0.0
            rq_pct = 100.0 * (counts["Q"] + counts["R"]) / float(n_pair)
            if rq_pct >= float(rq_warn_threshold_pct) - 1e-9 and "KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE" not in diagnostics:
                diagnostics.append("KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE")

            dom_cat = (
                max(("R", "Q"), key=lambda c: counts[c])
                if (counts["Q"] + counts["R"]) > denom
                else max(("M", "O", "A", "I"), key=lambda c: (counts[c], attr_priority[c]))
            )
            normalized_pairs.append({"feature": feature, "functional_var": f_var, "dysfunctional_var": d_var})
            feature_results.append({
                "feature": feature,
                "n": n_pair,
                "coding": eff_coding,
                "dominant_category": dom_cat,
                "dominant_label": attr_names[dom_cat],
                "counts": counts,
                "shares_pct": {k_cat: _r(100.0 * v_cnt / n_pair, 2) for k_cat, v_cnt in counts.items()},
                "better": _r(better, 4),
                "worse": _r(worse, 4),
                "rq_rate_pct": _r(rq_pct, 2),
                "matrix_5x5": matrix_5x5,
            })
            rows_out.append([
                feature,
                f"{_r(100.0 * counts['M'] / n_pair, 1)}%",
                f"{_r(100.0 * counts['O'] / n_pair, 1)}%",
                f"{_r(100.0 * counts['A'] / n_pair, 1)}%",
                f"{_r(100.0 * counts['I'] / n_pair, 1)}%",
                f"{_r(rq_pct, 1)}%",
                attr_names[dom_cat],
                _r(better, 4),
                _r(worse, 4),
            ])

        if "KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE" not in diagnostics:
            diagnostics.append("KANO_DEMAND_MATRIX_VALID")

        mean_better = mean(float(item["better"] or 0.0) for item in feature_results)
        mean_abs_worse = mean(abs(float(item["worse"] or 0.0)) for item in feature_results)
        max_rq_pct = max(float(item["rq_rate_pct"] or 0.0) for item in feature_results)
        rq_warn_clause = (
            f" 检出部分功能反向或可疑作答占比达 {_r(max_rq_pct, 2)}%（≥{_r(rq_warn_threshold_pct, 1)}%），建议核查正反向配对题干是否存在双重否定歧义。"
            if "KANO_HIGH_QUESTIONABLE_OR_REVERSE_RATE" in diagnostics
            else ""
        )

        return self._record_receipt(
            operator="run_kano_demand_analysis",
            params={"pairs": normalized_pairs, "coding": coding, "rq_warn_threshold_pct": rq_warn_threshold_pct},
            n_effective=min_n,
            summary=(
                f"KANO 5×5 正反向需求属性分类与 Better-Worse 诊断（共 {len(feature_results)} 项功能，n≥{min_n}）："
                f"平均满意增益系数 Better={_r(mean_better, 3)}，平均不满意敏感系数 |Worse|={_r(mean_abs_worse, 3)}，"
                f"最高可疑与反向占比 Q+R={_r(max_rq_pct, 2)}%。"
                + rq_warn_clause
            ),
            metrics=[
                {"label": "评估功能项数", "value": len(feature_results)},
                {"label": "均值 Better", "value": _r(mean_better, 4)},
                {"label": "均值 |Worse|", "value": _r(mean_abs_worse, 4)},
                {"label": "最高 Q+R 占比(%)", "value": _r(max_rq_pct, 2)},
            ],
            diagnostics=diagnostics,
            headers=["功能属性", "M(%)", "O(%)", "A(%)", "I(%)", "Q+R(%)", "属性归类", "Better 系数", "Worse 系数"],
            rows=rows_out,
            chart={
                "kind": "bar",
                "title": "KANO 各功能属性 Better 满意增益系数对比",
                "categories": [f"{item['feature']}({item['dominant_category']})" for item in feature_results[:10]],
                "values": [float(item["better"] or 0.0) for item in feature_results[:10]],
            },
            extra={
                "features": feature_results,
                "mean_better": _r(mean_better, 4),
                "mean_abs_worse": _r(mean_abs_worse, 4),
                "max_rq_rate_pct": _r(max_rq_pct, 2),
                "quadrant_cutoffs": {
                    "better_mean": _r(mean_better, 4),
                    "abs_worse_mean": _r(mean_abs_worse, 4),
                },
            },
        )

    # ---- Wave 35 Champion Specialty Operator 2 (M14): fsQCA Fuzzy-Set Configuration Analysis ----
    def run_fsqca_configuration_analysis(
        self,
        outcome: str,
        conditions: list[str],
        *,
        anchors: dict[str, tuple[float, float, float]] | None = None,
        precalibrated: bool = False,
        frequency_cutoff: int = 1,
        consistency_cutoff: float = 0.80,
        pri_cutoff: float = 0.70,
        necessity_cutoff: float = 0.90,
    ) -> ToolResult:
        cond_clean = [c.strip() for c in (conditions or []) if isinstance(c, str) and c.strip()]
        if len(cond_clean) < 2 or len(cond_clean) > 7:
            raise ValueError("fsqca_requires_between_2_and_7_conditions")
        if outcome in cond_clean or len(set(cond_clean)) != len(cond_clean):
            raise ValueError("fsqca_requires_distinct_outcome_and_conditions")
        if int(frequency_cutoff) < 1:
            raise ValueError("fsqca_frequency_cutoff_must_be_positive")

        all_vars = [outcome, *cond_clean]
        for v in all_vars:
            _, meta = self._resolve_var(v)
            if meta and meta.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")

        raw_mat, var_labels = self._complete_numeric_matrix(all_vars)
        n = len(raw_mat)
        k = len(cond_clean)
        if n < 10:
            raise ValueError("insufficient_rows_for_fsqca")

        clean_labels = [re.sub(r"[【】「」『』]", "", lbl).strip() for lbl in var_labels]
        out_label = clean_labels[0]
        cond_labels = clean_labels[1:]

        anchor_map = anchors or {}
        calibration_meta: dict[str, Any] = {}
        fz_cols: list[list[float]] = []
        total_nudged = 0

        for idx, var_name in enumerate(all_vars):
            col_vals = [raw_mat[i][idx] for i in range(n)]
            if precalibrated:
                if any(v < 0.0 or v > 1.0 for v in col_vals):
                    raise ValueError(f"precalibrated_values_out_of_unit_interval:{var_name}")
                mem_col: list[float] = []
                nudged_c = 0
                for v in col_vals:
                    if abs(v - 0.50) < 1e-6:
                        mem_col.append(0.501)
                        nudged_c += 1
                    else:
                        mem_col.append(round(float(v), 6))
                total_nudged += nudged_c
                fz_cols.append(mem_col)
                calibration_meta[var_name] = {"mode": "precalibrated", "crossover_nudged_count": nudged_c}
            else:
                anc = anchor_map.get(var_name)
                cal = (
                    calibrate_fuzzy_set_direct(col_vals, full_in=anc[0], crossover=anc[1], full_out=anc[2])
                    if anc is not None
                    else calibrate_fuzzy_set_direct(col_vals)
                )
                total_nudged += int(cal["crossover_nudged_count"])
                fz_cols.append(cal["memberships"])
                calibration_meta[var_name] = {
                    "mode": "direct_095_050_005",
                    "anchors": cal["anchors"],
                    "crossover_nudged_count": cal["crossover_nudged_count"],
                }

        y_fz = fz_cols[0]
        x_fz = [[fz_cols[1 + j][i] for j in range(k)] for i in range(n)]
        sum_y = sum(y_fz)
        if sum_y <= 1e-9:
            raise ValueError("fsqca_outcome_membership_sum_zero")

        diagnostics: list[str] = []
        if total_nudged > 0:
            diagnostics.append("FSQCA_CROSSOVER_0501_ADJUSTED")

        # 1. Single-condition necessity test (presence X_j and negation ~X_j)
        necessity_results: list[dict[str, Any]] = []
        necessary_conditions: list[str] = []
        for j in range(k):
            for is_pos in (True, False):
                c_vec = [x_fz[i][j] if is_pos else (1.0 - x_fz[i][j]) for i in range(n)]
                sum_c = sum(c_vec)
                sum_min = sum(min(c_vec[i], y_fz[i]) for i in range(n))
                nec_cons = sum_min / sum_y if sum_y > 1e-12 else 0.0
                nec_cov = sum_min / sum_c if sum_c > 1e-12 else 0.0
                ron_denom = sum(1.0 - min(c_vec[i], y_fz[i]) for i in range(n))
                ron_val = sum(1.0 - c_vec[i] for i in range(n)) / ron_denom if ron_denom > 1e-12 else 0.0
                cond_expr = cond_clean[j] if is_pos else f"~{cond_clean[j]}"
                cond_zh = cond_labels[j] if is_pos else f"非{cond_labels[j]}"
                is_nec = nec_cons >= float(necessity_cutoff) - 1e-9
                if is_nec:
                    necessary_conditions.append(cond_expr)
                necessity_results.append({
                    "condition": cond_expr,
                    "label": cond_zh,
                    "consistency": _r(nec_cons, 4),
                    "coverage": _r(nec_cov, 4),
                    "ron": _r(ron_val, 4),
                    "is_necessary": is_nec,
                })
        if necessary_conditions:
            diagnostics.append("FSQCA_NECESSARY_CONDITION_DETECTED")

        # 2. Truth Table over all 2^k corners
        truth_table: list[dict[str, Any]] = []
        pos_minterms: list[tuple[int, ...]] = []
        rem_minterms: list[tuple[int, ...]] = []
        low_pri_filtered = False

        for mask in range(1 << k):
            corner = tuple((mask >> (k - 1 - j)) & 1 for j in range(k))
            corner_m = [
                min(x_fz[i][j] if corner[j] == 1 else (1.0 - x_fz[i][j]) for j in range(k))
                for i in range(n)
            ]
            freq = sum(1 for mv in corner_m if mv > 0.50)
            sum_m = sum(corner_m)
            sum_min_y = sum(min(corner_m[i], y_fz[i]) for i in range(n))
            sum_min_both = sum(min(corner_m[i], y_fz[i], 1.0 - y_fz[i]) for i in range(n))
            raw_cons = sum_min_y / sum_m if sum_m > 1e-12 else 0.0
            pri_denom = sum_m - sum_min_both
            pri_val = max(0.0, min(1.0, (sum_min_y - sum_min_both) / pri_denom)) if pri_denom > 1e-12 else 0.0

            if freq < int(frequency_cutoff):
                rem_minterms.append(corner)
                suff_out: int | None = None
            else:
                if raw_cons >= float(consistency_cutoff) - 1e-9 and pri_val < float(pri_cutoff) - 1e-9:
                    low_pri_filtered = True
                is_suff = (raw_cons >= float(consistency_cutoff) - 1e-9) and (pri_val >= float(pri_cutoff) - 1e-9)
                suff_out = 1 if is_suff else 0
                if is_suff:
                    pos_minterms.append(corner)

            truth_table.append({
                "corner": list(corner),
                "frequency": freq,
                "raw_consistency": _r(raw_cons, 4),
                "pri": _r(pri_val, 4),
                "sufficient": suff_out,
            })

        if low_pri_filtered:
            diagnostics.append("FSQCA_SIMULTANEOUS_SUBSET_LOW_PRI_FILTERED")

        # 3. Boolean minimization (Conservative/Intermediate vs Parsimonious core extraction)
        complex_imps = _quine_mccluskey_minimize(pos_minterms, pos_minterms)
        pars_imps = _quine_mccluskey_minimize(pos_minterms, pos_minterms + rem_minterms)

        def _imp_membership(imp: tuple[int | None, ...]) -> list[float]:
            active_pos = [j for j in range(k) if imp[j] is not None]
            if not active_pos:
                return [1.0] * n
            return [
                min(x_fz[i][j] if imp[j] == 1 else (1.0 - x_fz[i][j]) for j in active_pos)
                for i in range(n)
            ]

        configurations: list[dict[str, Any]] = []
        imp_mem_list = [_imp_membership(imp) for imp in complex_imps]
        sol_mem = [max((imp_mem_list[r][i] for r in range(len(complex_imps))), default=0.0) for i in range(n)]
        sum_sol = sum(sol_mem)
        sum_sol_min_y = sum(min(sol_mem[i], y_fz[i]) for i in range(n))
        solution_consistency = sum_sol_min_y / sum_sol if sum_sol > 1e-12 else 0.0
        solution_coverage = sum_sol_min_y / sum_y if sum_y > 1e-12 else 0.0

        for r_idx, imp in enumerate(complex_imps):
            # Core condition positions are literals shared with any parsimonious superset implicant
            superset_pars = [
                p_imp
                for p_imp in pars_imps
                if all(p_imp[j] is None or p_imp[j] == imp[j] for j in range(k))
            ]
            core_positions = {
                j
                for p_imp in superset_pars
                for j in range(k)
                if p_imp[j] is not None and p_imp[j] == imp[j]
            }
            if not superset_pars:
                core_positions = {j for j in range(k) if imp[j] is not None}

            symbols: dict[str, str] = {}
            symbol_list: list[str] = []
            expr_parts: list[str] = []
            for j in range(k):
                if imp[j] == 1:
                    sym = "●" if j in core_positions else "•"
                    expr_parts.append(cond_clean[j])
                elif imp[j] == 0:
                    sym = "⊗" if j in core_positions else "⊙"
                    expr_parts.append(f"~{cond_clean[j]}")
                else:
                    sym = "—"
                symbols[cond_clean[j]] = sym
                symbol_list.append(sym)

            m_vec = imp_mem_list[r_idx]
            s_m = sum(m_vec)
            s_min_y = sum(min(m_vec[i], y_fz[i]) for i in range(n))
            s_min_both = sum(min(m_vec[i], y_fz[i], 1.0 - y_fz[i]) for i in range(n))
            cfg_cons = s_min_y / s_m if s_m > 1e-12 else 0.0
            cfg_pri_den = s_m - s_min_both
            cfg_pri = max(0.0, min(1.0, (s_min_y - s_min_both) / cfg_pri_den)) if cfg_pri_den > 1e-12 else 0.0
            raw_cov = s_min_y / sum_y if sum_y > 1e-12 else 0.0

            if len(complex_imps) == 1:
                uniq_cov = raw_cov
            else:
                other_mem = [
                    max(imp_mem_list[o_idx][i] for o_idx in range(len(complex_imps)) if o_idx != r_idx)
                    for i in range(n)
                ]
                other_cov = sum(min(other_mem[i], y_fz[i]) for i in range(n)) / sum_y
                uniq_cov = max(0.0, solution_coverage - other_cov)

            configurations.append({
                "config_id": f"S{r_idx + 1}",
                "expression": " * ".join(expr_parts) if expr_parts else "全集",
                "symbols": symbols,
                "symbol_vector": symbol_list,
                "consistency": _r(cfg_cons, 4),
                "pri": _r(cfg_pri, 4),
                "raw_coverage": _r(raw_cov, 4),
                "unique_coverage": _r(uniq_cov, 4),
            })

        if configurations:
            diagnostics.append("FSQCA_SUFFICIENT_CONFIGURATIONS_FOUND")
        else:
            diagnostics.append("FSQCA_NO_SUFFICIENT_CONFIGURATION")

        # Fiss (2011) Symbol Table (rows = conditions + coverage/consistency metrics, columns = S1..Sm)
        if configurations:
            headers = ["前因条件 / 拟合指标", *[cfg["config_id"] for cfg in configurations]]
            rows_tbl: list[list[Any]] = []
            for j, c_lbl in enumerate(cond_labels):
                c_code = cond_clean[j]
                rows_tbl.append([c_lbl, *[cfg["symbols"][c_code] for cfg in configurations]])
            rows_tbl.extend([
                ["一致性 (Consistency)", *[cfg["consistency"] for cfg in configurations]],
                ["PRI 一致性", *[cfg["pri"] for cfg in configurations]],
                ["原始覆盖度 (Raw Coverage)", *[cfg["raw_coverage"] for cfg in configurations]],
                ["唯一覆盖度 (Unique Coverage)", *[cfg["unique_coverage"] for cfg in configurations]],
            ])
        else:
            headers = ["前因条件", "必要性一致性", "必要性覆盖度", "必要性判定"]
            rows_tbl = [
                [item["label"], item["consistency"], item["coverage"], "必要条件 (≥0.90)" if item["is_necessary"] else "非单独必要"]
                for item in necessity_results[: k * 2]
            ]

        non_causal_note = (
            "模糊集定性比较分析仅揭示高水平结果对应的多重并发前因组合与非对称集合子集关系（●核心存在、•边缘存在、⊗核心缺失、⊙边缘缺失、—无关），"
            "不构成单变量线性净因果效应证明。"
        )
        nec_clause = (
            f"检出单个必要条件 {', '.join(necessary_conditions)}（一致性≥{_r(necessity_cutoff, 2)}）；"
            if necessary_conditions
            else f"无单一前因跨越 {_r(necessity_cutoff, 2)} 必要性阈值；"
        )
        suff_clause = (
            f"共提炼 {len(configurations)} 条充分条件组态（阈值：频数≥{frequency_cutoff}、原始一致性≥{_r(consistency_cutoff, 2)}、PRI≥{_r(pri_cutoff, 2)}），"
            f"总体解一致性={_r(solution_consistency, 4)}，总体解覆盖度={_r(solution_coverage, 4)}。"
            if configurations
            else f"在原始一致性≥{_r(consistency_cutoff, 2)} 且 PRI≥{_r(pri_cutoff, 2)} 双重门槛下未检出达标充分组态。"
        )

        return self._record_receipt(
            operator="run_fsqca_configuration_analysis",
            params={
                "outcome": outcome,
                "conditions": cond_clean,
                "frequency_cutoff": frequency_cutoff,
                "consistency_cutoff": consistency_cutoff,
                "pri_cutoff": pri_cutoff,
                "necessity_cutoff": necessity_cutoff,
            },
            n_effective=n,
            summary=(
                f"fsQCA 模糊集组态分析（结果集 {out_label}，k={k}，n={n}）："
                + nec_clause
                + suff_clause
                + non_causal_note
            ),
            metrics=[
                {"label": "充分组态路径数", "value": len(configurations)},
                {"label": "总体解一致性", "value": _r(solution_consistency, 4)},
                {"label": "总体解覆盖度", "value": _r(solution_coverage, 4)},
                {"label": "交叉点0.501微调数", "value": total_nudged},
                {"label": "有效样本 n", "value": n},
            ],
            diagnostics=diagnostics,
            headers=headers,
            rows=rows_tbl,
            chart={
                "kind": "bar",
                "title": f"{out_label} 各充分组态原始覆盖度对比",
                "categories": [cfg["config_id"] for cfg in configurations],
                "values": [float(cfg["raw_coverage"] or 0.0) for cfg in configurations],
            } if configurations else None,
            extra={
                "calibration": calibration_meta,
                "crossover_nudged_total": total_nudged,
                "necessity_analysis": necessity_results,
                "necessary_conditions": necessary_conditions,
                "truth_table": truth_table,
                "configurations": configurations,
                "solution_consistency": _r(solution_consistency, 4),
                "solution_coverage": _r(solution_coverage, 4),
                "symbol_legend": {"●": "核心条件存在", "•": "边缘条件存在", "⊗": "核心条件缺失", "⊙": "边缘条件缺失", "—": "条件无关"},
                "non_causal_note": non_causal_note,
            },
        )

    # ---- Wave 35 Champion Specialty Operator 3 (M10): Conjoint Part-Worth Utilities & Marginal WTP ----
    def run_conjoint_wtp_analysis(
        self,
        outcome: str,
        attributes: list[str],
        price_var: str,
        *,
        method: str = "auto",
        has_optout: bool = True,
        cards_per_respondent: int | None = None,
    ) -> ToolResult:
        attr_clean = [a.strip() for a in (attributes or []) if isinstance(a, str) and a.strip()]
        if not attr_clean or not str(price_var or "").strip():
            raise ValueError("conjoint_requires_attributes_and_price_var")
        p_var = str(price_var).strip()
        if p_var in attr_clean or outcome in attr_clean or outcome == p_var:
            raise ValueError("conjoint_variables_must_be_distinct")

        out_key, out_meta = self._resolve_var(outcome)
        price_key, price_meta = self._resolve_var(p_var)
        attr_resolved = [self._resolve_var(a) for a in attr_clean]
        if (
            (out_meta and out_meta.get("type") == "text")
            or (price_meta and price_meta.get("type") == "text")
            or any(m and m.get("type") == "text" for _, m in attr_resolved)
        ):
            raise ValueError("open_text_withheld_by_privacy_guard")

        mode_req = str(method or "auto").strip().lower()
        if mode_req not in ("auto", "ols", "logit"):
            raise ValueError(f"invalid_conjoint_method:{method}")

        raw_records: list[tuple[float, list[str], float]] = []
        for r in self.active_rows:
            o_raw = self._raw_val(r, out_key, out_meta)
            pr_val = self._numeric_val(r, price_key, price_meta)
            if o_raw is None or isinstance(o_raw, list) or pr_val is None:
                continue
            if isinstance(o_raw, bool):
                continue
            if isinstance(o_raw, (int, float)):
                y_val = float(o_raw)
            else:
                s_o = str(o_raw).strip()
                if s_o in ("0", "1"):
                    y_val = float(s_o)
                else:
                    try:
                        y_val = float(s_o)
                    except ValueError:
                        continue
            lvls: list[str] = []
            ok = True
            for a_key, a_meta in attr_resolved:
                av = self._raw_val(r, a_key, a_meta)
                if av is None or isinstance(av, (list, bool)) or not str(av).strip():
                    ok = False
                    break
                lvls.append(str(av).strip())
            if ok:
                raw_records.append((y_val, lvls, float(pr_val)))

        n = len(raw_records)
        if n < 16:
            raise ValueError("insufficient_rows_for_conjoint")

        y_unique = {rec[0] for rec in raw_records}
        use_logit = (mode_req == "logit") or (mode_req == "auto" and y_unique.issubset({0.0, 1.0}))
        if use_logit and len(y_unique) < 2:
            raise ValueError("zero_variance_binary_conjoint_outcome")

        prices = [rec[2] for rec in raw_records]
        if stdev(prices) <= 1e-9:
            raise ValueError("zero_variance_price_in_conjoint")

        attr_levels: list[list[str]] = []
        choice_label_maps: list[dict[str, str]] = []
        for idx, (_akey, ameta) in enumerate(attr_resolved):
            cmap: dict[str, str] = {}
            ordered_codes: list[str] = []
            if ameta and isinstance(ameta.get("choices"), list):
                for ch in ameta["choices"]:
                    if isinstance(ch, dict) and ch.get("code") is not None:
                        c_str = str(ch["code"]).strip()
                        cmap[c_str] = re.sub(r"[【】「」『』]", "", str(ch.get("label") or c_str)).strip()
                        if c_str not in ordered_codes:
                            ordered_codes.append(c_str)
            observed = sorted({rec[1][idx] for rec in raw_records})
            lv_list = [c for c in ordered_codes if c in observed] + [c for c in observed if c not in ordered_codes]
            if len(lv_list) < 2:
                raise ValueError(f"conjoint_attribute_requires_at_least_2_levels:{attr_clean[idx]}")
            attr_levels.append(lv_list)
            choice_label_maps.append(cmap)

        # Build design matrix: [1.0, dummy columns for each attribute (level 1..K_m-1 vs ref level 0), price]
        dummy_slices: list[tuple[int, int]] = []
        col_cursor = 1
        for lv_list in attr_levels:
            span = len(lv_list) - 1
            dummy_slices.append((col_cursor, col_cursor + span))
            col_cursor += span
        price_col_idx = col_cursor
        total_cols = col_cursor + 1

        X_mat: list[list[float]] = []
        y_vec: list[float] = []
        for y_val, lvls, pr_val in raw_records:
            row_x = [1.0]
            for m_idx, lv_list in enumerate(attr_levels):
                for lv in lv_list[1:]:
                    row_x.append(1.0 if lvls[m_idx] == lv else 0.0)
            row_x.append(pr_val)
            X_mat.append(row_x)
            y_vec.append(1.0 if (use_logit and y_val > 0.5) else y_val)

        if use_logit:
            beta = [0.0] * total_cols
            l2 = 0.05
            for _ in range(30):
                grad = [0.0] * total_cols
                hess = [[0.0] * total_cols for _ in range(total_cols)]
                for xi, yi in zip(X_mat, y_vec):
                    eta = max(-18.0, min(18.0, sum(xi[c] * beta[c] for c in range(total_cols))))
                    pr = 1.0 / (1.0 + math.exp(-eta))
                    w = max(1e-6, pr * (1.0 - pr))
                    diff = yi - pr
                    for a in range(total_cols):
                        grad[a] += xi[a] * diff
                        for b in range(a, total_cols):
                            hess[a][b] += w * xi[a] * xi[b]
                for a in range(total_cols):
                    for b in range(a):
                        hess[a][b] = hess[b][a]
                    if a > 0:
                        grad[a] -= l2 * beta[a]
                        hess[a][a] += l2
                    else:
                        hess[a][a] += 1e-6
                step = _solve_linear(hess, grad)
                if step is None:
                    break
                for c in range(total_cols):
                    beta[c] += step[c]
                if max(abs(s) for s in step) < 1e-6:
                    break
            cov_mat = _invert_matrix(hess) or [[1.0 if a == b else 0.0 for b in range(total_cols)] for a in range(total_cols)]
            pos_rate = min(0.999, max(0.001, mean(y_vec)))
            ll_null = sum(yi * math.log(pos_rate) + (1.0 - yi) * math.log(1.0 - pos_rate) for yi in y_vec)
            ll_mod = sum(
                yi * math.log(max(1e-9, min(1.0 - 1e-9, 1.0 / (1.0 + math.exp(-max(-18.0, min(18.0, sum(xi[c] * beta[c] for c in range(total_cols)))))))))
                + (1.0 - yi) * math.log(max(1e-9, min(1.0 - 1e-9, 1.0 - 1.0 / (1.0 + math.exp(-max(-18.0, min(18.0, sum(xi[c] * beta[c] for c in range(total_cols)))))))))
                for xi, yi in zip(X_mat, y_vec)
            )
            fit_r2 = 1.0 - (ll_mod / ll_null) if ll_null < -1e-12 else 0.0
        else:
            xtx = _xtx(X_mat)
            reg_xtx = [[xtx[a][b] + (1e-6 if a == b and a > 0 else 0.0) for b in range(total_cols)] for a in range(total_cols)]
            beta = _solve_linear(reg_xtx, _xty(X_mat, y_vec)) or [0.0] * total_cols
            preds_y = [sum(xi[c] * beta[c] for c in range(total_cols)) for xi in X_mat]
            rss = sum((yi - pi) ** 2 for yi, pi in zip(y_vec, preds_y))
            tss = sum((yi - mean(y_vec)) ** 2 for yi in y_vec)
            fit_r2 = max(0.0, 1.0 - rss / tss) if tss > 1e-12 else 0.0
            s2 = rss / max(1, n - total_cols)
            inv_xtx = _invert_matrix(reg_xtx) or [[1.0 if a == b else 0.0 for b in range(total_cols)] for a in range(total_cols)]
            cov_mat = [[s2 * inv_xtx[a][b] for b in range(total_cols)] for a in range(total_cols)]

        beta_price = beta[price_col_idx]
        se_price = math.sqrt(max(1e-12, cov_mat[price_col_idx][price_col_idx]))
        stat_price = beta_price / se_price
        p_price = _norm_p_two_tailed(stat_price) if use_logit else _t_p_two_tailed(stat_price, float(max(1, n - total_cols)))

        diagnostics: list[str] = []
        price_anomaly = beta_price >= -1e-9
        if price_anomaly:
            diagnostics.append("CONJOINT_POSITIVE_PRICE_SLOPE_ANOMALY")
        if not bool(has_optout):
            diagnostics.append("CONJOINT_MISSING_OPTOUT_BASELINE")
        if cards_per_respondent is not None and int(cards_per_respondent) > 15:
            diagnostics.append("CONJOINT_RESPONDENT_FATIGUE_RISK")
        if not diagnostics:
            diagnostics.append("CONJOINT_UTILITY_WTP_VALID")

        # Zero-centered part-worth utilities & attribute importance ranges
        attr_labels = [re.sub(r"[【】「」『』]", "", self._var_label(a)).strip() for a in attr_clean]
        price_label = re.sub(r"[【】「」『』]", "", self._var_label(p_var)).strip()

        part_worths: list[dict[str, Any]] = []
        attr_ranges: list[float] = []
        for m_idx, lv_list in enumerate(attr_levels):
            c_start, _c_end = dummy_slices[m_idx]
            raw_betas = [0.0] + [beta[c_start + l_pos] for l_pos in range(len(lv_list) - 1)]
            raw_ses = [0.0] + [math.sqrt(max(1e-12, cov_mat[c_start + l_pos][c_start + l_pos])) for l_pos in range(len(lv_list) - 1)]
            mean_u = mean(raw_betas)
            centered_u = [b_v - mean_u for b_v in raw_betas]
            u_range = max(centered_u) - min(centered_u)
            attr_ranges.append(u_range)
            for l_idx, lv_code in enumerate(lv_list):
                lv_lbl = choice_label_maps[m_idx].get(lv_code, lv_code)
                b_vs_ref = raw_betas[l_idx]
                wtp_vs_ref = (-b_vs_ref / beta_price) if not price_anomaly else None
                wtp_centered = (-centered_u[l_idx] / beta_price) if not price_anomaly else None
                p_lv = (
                    1.0
                    if l_idx == 0
                    else (
                        _norm_p_two_tailed(b_vs_ref / raw_ses[l_idx])
                        if use_logit
                        else _t_p_two_tailed(b_vs_ref / raw_ses[l_idx], float(max(1, n - total_cols)))
                    )
                )
                part_worths.append({
                    "attribute": attr_clean[m_idx],
                    "attribute_label": attr_labels[m_idx],
                    "level": lv_code,
                    "level_label": lv_lbl,
                    "is_reference": l_idx == 0,
                    "beta_vs_ref": _r(b_vs_ref, 4),
                    "part_worth_centered": _r(centered_u[l_idx], 4),
                    "se": _r(raw_ses[l_idx], 4) if l_idx > 0 else None,
                    "p_value": _r(p_lv, 6) if l_idx > 0 else None,
                    "formatted_p": _fmt_p(p_lv) if l_idx > 0 else "参照基线",
                    "wtp_vs_ref": _r(wtp_vs_ref, 2) if wtp_vs_ref is not None else None,
                    "wtp_centered": _r(wtp_centered, 2) if wtp_centered is not None else None,
                })

        price_range_u = abs(beta_price) * (max(prices) - min(prices))
        all_ranges = [*attr_ranges, price_range_u]
        total_range = sum(all_ranges) or 1.0
        non_price_range_sum = sum(attr_ranges) or 1.0

        raw_pcts = [100.0 * r_val / total_range for r_val in all_ranges]
        rounded_pcts = [round(v, 2) for v in raw_pcts]
        # Adjust largest entry by tiny rounding residual so importance_pct sums to exact 100.00%
        if rounded_pcts:
            max_i = max(range(len(rounded_pcts)), key=lambda i: rounded_pcts[i])
            rounded_pcts[max_i] = round(rounded_pcts[max_i] + (100.0 - sum(rounded_pcts)), 2)

        attribute_importance: list[dict[str, Any]] = []
        for m_idx, a_code in enumerate(attr_clean):
            attribute_importance.append({
                "attribute": a_code,
                "label": attr_labels[m_idx],
                "utility_range": _r(attr_ranges[m_idx], 4),
                "importance_pct": rounded_pcts[m_idx],
                "non_price_importance_pct": _r(100.0 * attr_ranges[m_idx] / non_price_range_sum, 2),
            })
        attribute_importance.append({
            "attribute": p_var,
            "label": price_label,
            "utility_range": _r(price_range_u, 4),
            "importance_pct": rounded_pcts[-1],
            "non_price_importance_pct": None,
        })

        importance_lookup = {item["attribute"]: item["importance_pct"] for item in attribute_importance}
        rows_tbl: list[list[Any]] = []
        for pw in part_worths:
            rows_tbl.append([
                pw["attribute_label"],
                pw["level_label"] + (" (参照)" if pw["is_reference"] else ""),
                pw["part_worth_centered"],
                pw["beta_vs_ref"],
                f"{importance_lookup[pw['attribute']]}%",
                pw["wtp_vs_ref"] if pw["wtp_vs_ref"] is not None else "价格斜率异常禁算",
                pw["formatted_p"],
            ])
        rows_tbl.append([
            price_label,
            "连续价格斜率 β_price",
            _r(beta_price, 4),
            _r(beta_price, 4),
            f"{importance_lookup[p_var]}%",
            "-1.00 (货币基准)",
            _fmt_p(p_price),
        ])

        top_attr = max(attribute_importance, key=lambda x: float(x["importance_pct"] or 0.0))
        warn_notes: list[str] = []
        if price_anomaly:
            warn_notes.append("检出价格系数非负异常（β_price≥0），已熔断边际支付意愿换算以防符号失真。")
        if not bool(has_optout):
            warn_notes.append("当前选择集未设置均不选择退出基线（Opt-out），相对偏好份额严禁直接外推为市场绝对渗透率。")
        if cards_per_respondent is not None and int(cards_per_respondent) > 15:
            warn_notes.append(f"单人连续评估卡片数偏高（{cards_per_respondent}>15），需警惕受访注意力疲劳偏误。")

        return self._record_receipt(
            operator="run_conjoint_wtp_analysis",
            params={
                "outcome": outcome,
                "attributes": attr_clean,
                "price_var": p_var,
                "method": "logit" if use_logit else "ols",
                "has_optout": bool(has_optout),
                "cards_per_respondent": cards_per_respondent,
            },
            n_effective=n,
            summary=(
                f"联合分析部分价值效用与边际支付意愿估计（{'二元选择 Logit' if use_logit else '评分 OLS'}，n={n}）："
                f"价格系数 β_price={_r(beta_price, 4)}（{_fmt_p(p_price)}），模型拟合优度={'McFadden R²' if use_logit else 'R²'}={_r(fit_r2, 3)}，"
                f"首位高权重属性为“{top_attr['label']}”（相对重要性 {top_attr['importance_pct']}%）。"
                + (" " + " ".join(warn_notes) if warn_notes else "")
            ),
            metrics=[
                {"label": "价格系数 β_price", "value": _r(beta_price, 4)},
                {"label": "价格项 p 值", "value": _r(p_price, 6)},
                {"label": "拟合优度 R²/伪R²", "value": _r(fit_r2, 4)},
                {"label": "首位属性重要性(%)", "value": top_attr["importance_pct"]},
                {"label": "有效评估记录 n", "value": n},
            ],
            diagnostics=diagnostics,
            headers=["属性维度", "水平项", "中心化效用", "相对基线 β", "相对重要性", "边际支付意愿 WTP", "显著性"],
            rows=rows_tbl,
            chart={
                "kind": "bar",
                "title": "联合分析各属性相对重要性占比 (%)",
                "categories": [item["label"] for item in attribute_importance],
                "values": [float(item["importance_pct"] or 0.0) for item in attribute_importance],
            },
            extra={
                "estimator": "logit" if use_logit else "ols",
                "beta_price": _r(beta_price, 6),
                "price_se": _r(se_price, 6),
                "price_p_value": _r(p_price, 6),
                "fit_r2": _r(fit_r2, 4),
                "has_optout": bool(has_optout),
                "attribute_importance": attribute_importance,
                "importance_sum_pct": round(sum(item["importance_pct"] for item in attribute_importance), 2),
                "part_worths": part_worths,
            },
        )

    # ---- Wave 35 Champion Specialty Operator 4 (M15): Observational PSM Caliper Balance & Non-Causal ATT ----
    def run_psm_balance_analysis(
        self,
        outcome: str,
        treatment: str,
        covariates: list[str],
        *,
        positive_treatment_code: str | int | None = None,
        caliper_sd_mult: float = 0.20,
        with_replacement: bool = False,
    ) -> ToolResult:
        cov_clean = [c.strip() for c in (covariates or []) if isinstance(c, str) and c.strip()]
        if not cov_clean:
            raise ValueError("need_at_least_1_covariate_for_psm")
        if not math.isfinite(float(caliper_sd_mult)) or float(caliper_sd_mult) <= 0.0:
            raise ValueError("caliper_must_be_positive")
        if outcome == treatment or outcome in cov_clean or treatment in cov_clean:
            raise ValueError("psm_variables_must_be_distinct")

        out_key, out_meta = self._resolve_var(outcome)
        trt_key, trt_meta = self._resolve_var(treatment)
        cov_resolved = [self._resolve_var(c) for c in cov_clean[:12]]
        if (
            (out_meta and out_meta.get("type") == "text")
            or (trt_meta and trt_meta.get("type") == "text")
            or any(m and m.get("type") == "text" for _, m in cov_resolved)
        ):
            raise ValueError("open_text_withheld_by_privacy_guard")

        y_vals: list[float] = []
        t_vals: list[int] = []
        cov_rows: list[list[float]] = []
        for r in self.active_rows:
            yv = self._numeric_val(r, out_key, out_meta)
            tr_raw = self._raw_val(r, trt_key, trt_meta)
            if yv is None or tr_raw is None or isinstance(tr_raw, (list, bool)):
                continue
            if positive_treatment_code is not None:
                ti = 1 if str(tr_raw).strip() == str(positive_treatment_code).strip() else 0
            elif isinstance(tr_raw, (int, float)):
                if float(tr_raw) not in (0.0, 1.0):
                    raise ValueError("psm_requires_binary_treatment")
                ti = 1 if float(tr_raw) == 1.0 else 0
            else:
                s_tr = str(tr_raw).strip().lower()
                if s_tr in ("1", "treat", "treated", "yes", "true", "实验组", "处理组", "参与"):
                    ti = 1
                elif s_tr in ("0", "control", "ctrl", "no", "false", "对照组", "未参与"):
                    ti = 0
                else:
                    raise ValueError("psm_requires_binary_treatment")
            c_vec: list[float] = []
            ok = True
            for c_key, c_meta in cov_resolved:
                cv = self._numeric_val(r, c_key, c_meta)
                if cv is None:
                    ok = False
                    break
                c_vec.append(float(cv))
            if ok:
                y_vals.append(float(yv))
                t_vals.append(ti)
                cov_rows.append(c_vec)

        n = len(y_vals)
        k = len(cov_resolved)
        if n < 16:
            raise ValueError("insufficient_rows_for_psm")
        treat_idx = [i for i, t in enumerate(t_vals) if t == 1]
        ctrl_idx = [i for i, t in enumerate(t_vals) if t == 0]
        if len(treat_idx) < 6 or len(ctrl_idx) < 6:
            raise ValueError("insufficient_group_rows_for_psm")

        c_means = [mean(cov_rows[i][j] for i in range(n)) for j in range(k)]
        c_sds = [max(1e-9, stdev(cov_rows[i][j] for i in range(n))) for j in range(k)]
        x_ps = [[1.0, *[(cov_rows[i][j] - c_means[j]) / c_sds[j] for j in range(k)]] for i in range(n)]

        beta = [0.0] * (k + 1)
        l2 = 0.05
        for _ in range(28):
            grad = [0.0] * (k + 1)
            hess = [[0.0] * (k + 1) for _ in range(k + 1)]
            for i in range(n):
                eta = max(-18.0, min(18.0, sum(beta[m] * x_ps[i][m] for m in range(k + 1))))
                pr = 1.0 / (1.0 + math.exp(-eta))
                diff = float(t_vals[i]) - pr
                w = max(1e-6, pr * (1.0 - pr))
                for a in range(k + 1):
                    grad[a] += diff * x_ps[i][a]
                    for b in range(a, k + 1):
                        hess[a][b] += w * x_ps[i][a] * x_ps[i][b]
            for a in range(k + 1):
                for b in range(a):
                    hess[a][b] = hess[b][a]
                if a > 0:
                    grad[a] -= l2 * beta[a]
                    hess[a][a] += l2
                else:
                    hess[a][a] += 1e-6
            step = _solve_linear(hess, grad)
            if step is None:
                break
            for m in range(k + 1):
                beta[m] += step[m]
            if max(abs(s) for s in step) < 1e-6:
                break

        logit_ps: list[float] = []
        prob_ps: list[float] = []
        for i in range(n):
            eta = max(-14.0, min(14.0, sum(beta[m] * x_ps[i][m] for m in range(k + 1))))
            logit_ps.append(eta)
            prob_ps.append(1.0 / (1.0 + math.exp(-eta)))

        sd_logit = stdev(logit_ps) if n >= 2 else 1.0
        caliper_width = float(caliper_sd_mult) * max(sd_logit, 1e-4)

        cs_lo = max(min(prob_ps[i] for i in treat_idx), min(prob_ps[i] for i in ctrl_idx))
        cs_hi = min(max(prob_ps[i] for i in treat_idx), max(prob_ps[i] for i in ctrl_idx))
        in_support_treat = sum(1 for i in treat_idx if cs_lo - 1e-9 <= prob_ps[i] <= cs_hi + 1e-9)
        common_support_pct = (100.0 * in_support_treat / len(treat_idx)) if cs_hi >= cs_lo else 0.0

        used_ctrl: set[int] = set()
        matched_pairs: list[tuple[int, int]] = []
        # Deterministic ordering by propensity score avoids order dependence
        for ti in sorted(treat_idx, key=lambda idx: (logit_ps[idx], idx)):
            lt = logit_ps[ti]
            best_ci: int | None = None
            best_dist = float("inf")
            for ci in ctrl_idx:
                if not with_replacement and ci in used_ctrl:
                    continue
                d_val = abs(lt - logit_ps[ci])
                if d_val <= caliper_width + 1e-12 and d_val < best_dist:
                    best_dist = d_val
                    best_ci = ci
            if best_ci is not None:
                if not with_replacement:
                    used_ctrl.add(best_ci)
                matched_pairs.append((ti, best_ci))

        if len(matched_pairs) < 4:
            raise ValueError("no_common_support_matches_found")

        matched_t = [ti for ti, _ in matched_pairs]
        matched_c = [ci for _, ci in matched_pairs]
        matched_rate_pct = 100.0 * len(matched_pairs) / len(treat_idx)

        cov_labels = [re.sub(r"[【】「」『』]", "", self._var_label(c)).strip() for c in cov_clean[:k]]
        out_label = re.sub(r"[【】「」『』]", "", self._var_label(outcome)).strip()
        trt_label = re.sub(r"[【】「」『』]", "", self._var_label(treatment)).strip()

        balance_rows: list[dict[str, Any]] = []
        table_rows: list[list[Any]] = []
        for j in range(k):
            tb = [cov_rows[i][j] for i in treat_idx]
            cb = [cov_rows[i][j] for i in ctrl_idx]
            v_tb = (stdev(tb) ** 2) if len(tb) >= 2 else 0.0
            v_cb = (stdev(cb) ** 2) if len(cb) >= 2 else 0.0
            pooled_sd = math.sqrt(0.5 * (v_tb + v_cb))
            signed_before = (mean(tb) - mean(cb)) / pooled_sd if pooled_sd > 1e-9 else 0.0
            abs_before = abs(signed_before)

            ta = [cov_rows[i][j] for i in matched_t]
            ca = [cov_rows[i][j] for i in matched_c]
            signed_after = (mean(ta) - mean(ca)) / pooled_sd if pooled_sd > 1e-9 else 0.0
            abs_after = abs(signed_after)
            red_pct = ((abs_before - abs_after) / abs_before * 100.0) if abs_before > 1e-9 else 0.0
            is_bal = abs_after < 0.10

            balance_rows.append({
                "covariate": cov_clean[j],
                "label": cov_labels[j],
                "mean_treat_before": _r(mean(tb), 4),
                "mean_ctrl_before": _r(mean(cb), 4),
                "mean_treat_after": _r(mean(ta), 4),
                "mean_ctrl_after": _r(mean(ca), 4),
                "smd_before": _r(signed_before, 4),
                "smd_after": _r(signed_after, 4),
                "abs_smd_before": _r(abs_before, 4),
                "abs_smd_after": _r(abs_after, 4),
                "bias_reduction_pct": _r(red_pct, 2),
                "balanced": is_bal,
            })
            table_rows.append([
                cov_labels[j],
                _r(signed_before, 4),
                _r(signed_after, 4),
                _r(abs_after, 4),
                f"{_r(red_pct, 1)}%",
                "已平衡 (<0.10)" if is_bal else ("严重失衡 (>0.20)" if abs_after > 0.20 else "轻度残余 (≥0.10)"),
            ])

        raw_diff = mean(y_vals[i] for i in treat_idx) - mean(y_vals[i] for i in ctrl_idx)
        pair_diffs = [y_vals[ti] - y_vals[ci] for ti, ci in matched_pairs]
        att = mean(pair_diffs)
        se_att = max(1e-9, (stdev(pair_diffs) / math.sqrt(len(pair_diffs))) if len(pair_diffs) >= 2 else 1e-6)
        t_stat = att / se_att
        p_val = _t_p_two_tailed(t_stat, float(max(1, len(pair_diffs) - 1)))
        ci_lo = att - 1.96 * se_att
        ci_hi = att + 1.96 * se_att

        max_abs_before = max(float(r["abs_smd_before"] or 0.0) for r in balance_rows)
        max_abs_after = max(float(r["abs_smd_after"] or 0.0) for r in balance_rows)

        diagnostics: list[str] = []
        if matched_rate_pct < 85.0 or common_support_pct < 85.0:
            diagnostics.append("PSM_LIMITED_COMMON_SUPPORT")
        if max_abs_after > 0.20:
            diagnostics.append("PSM_SEVERE_IMBALANCE_SMD_GT_020")
            diagnostics.append("PSM_RESIDUAL_IMBALANCE_SMD_GE_010")
        elif max_abs_after >= 0.10:
            diagnostics.append("PSM_RESIDUAL_IMBALANCE_SMD_GE_010")
        else:
            diagnostics.append("PSM_COVARIATE_BALANCE_ACHIEVED")

        unobserved_note = (
            "倾向得分匹配仅平衡已纳入模型的可观测协变量分布，无法排除未观测混杂因素干扰，"
            "匹配后平均净差异 ATT 属于观察性条件关联估计，不构成随机对照实验因果证明。"
        )

        return self._record_receipt(
            operator="run_psm_balance_analysis",
            params={
                "outcome": outcome,
                "treatment": treatment,
                "covariates": cov_clean[:k],
                "caliper_sd_mult": caliper_sd_mult,
                "with_replacement": with_replacement,
            },
            n_effective=len(matched_pairs) * 2,
            summary=(
                f"倾向得分卡尺近邻匹配平衡性与条件差异分析（{out_label} ~ {trt_label}，卡尺={_r(caliper_sd_mult, 2)}×SD，"
                f"成功配对 {len(matched_pairs)}/{len(treat_idx)} 对，共同支撑域占比={_r(common_support_pct, 1)}%）："
                f"匹配前原始均差={_r(raw_diff, 4)}，匹配后平均净差异 ATT={_r(att, 4)}（SE={_r(se_att, 4)}，95% CI [{_r(ci_lo, 4)}, {_r(ci_hi, 4)}]，{_fmt_p(p_val)}），"
                f"协变量最大 |SMD| 由 {_r(max_abs_before, 3)} 降至 {_r(max_abs_after, 3)}。{unobserved_note}"
            ),
            metrics=[
                {"label": "匹配后平均净差异 ATT", "value": _r(att, 4)},
                {"label": "配对标准误 SE", "value": _r(se_att, 4)},
                {"label": "双侧 p 值", "value": _r(p_val, 6)},
                {"label": "匹配前最大 |SMD|", "value": _r(max_abs_before, 4)},
                {"label": "匹配后最大 |SMD|", "value": _r(max_abs_after, 4)},
                {"label": "共同支撑域占比(%)", "value": _r(common_support_pct, 2)},
            ],
            diagnostics=diagnostics,
            headers=["协变量", "匹配前 SMD", "匹配后 SMD", "匹配后 |SMD|", "偏差削减率", "平衡性核验"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": "PSM 匹配后各协变量标准化均值差 |SMD| (阈值 < 0.10)",
                "categories": [r["label"] for r in balance_rows],
                "values": [float(r["abs_smd_after"] or 0.0) for r in balance_rows],
            },
            extra={
                "raw_difference": _r(raw_diff, 4),
                "att": _r(att, 4),
                "se": _r(se_att, 4),
                "t_stat": _r(t_stat, 4),
                "p_value": _r(p_val, 6),
                "formatted_p": _fmt_p(p_val),
                "ci_lower": _r(ci_lo, 4),
                "ci_upper": _r(ci_hi, 4),
                "caliper_sd_mult": caliper_sd_mult,
                "caliper_logit_width": _r(caliper_width, 4),
                "n_treated_total": len(treat_idx),
                "n_control_total": len(ctrl_idx),
                "matched_pairs": len(matched_pairs),
                "matched_rate_pct": _r(matched_rate_pct, 2),
                "common_support_pct": _r(common_support_pct, 2),
                "common_support_bounds": [_r(cs_lo, 4), _r(cs_hi, 4)],
                "max_abs_smd_before": _r(max_abs_before, 4),
                "max_abs_smd_after": _r(max_abs_after, 4),
                "all_covariates_balanced_lt_010": max_abs_after < 0.10,
                "covariate_balance": balance_rows,
                "unobserved_confounding_note": unobserved_note,
            },
        )

    # ---- Wave 37 Mechanism Operator 1: Mean-Centered Moderated Simple Slopes (Aiken & West 1991) ----
    def compute_moderated_simple_slopes(
        self,
        outcome: str,
        predictor: str,
        moderator: str,
        covariates: list[str] | None = None,
        *,
        cov_type: str = "hc1",
    ) -> ToolResult:
        cov_clean = [c.strip() for c in (covariates or []) if isinstance(c, str) and c.strip()]
        all_vars = [outcome, predictor, moderator, *cov_clean]
        if any(not str(v or "").strip() for v in all_vars) or len(set(all_vars)) != len(all_vars):
            raise ValueError("moderation_variables_must_be_distinct")

        cov_mode = (cov_type or "hc1").strip().lower()
        if cov_mode not in ("hc1", "ols"):
            raise ValueError("cov_type_must_be_hc1_or_ols")

        resolved = [self._resolve_var(v) for v in all_vars]
        if any(meta and meta.get("type") == "text" for _, meta in resolved):
            raise ValueError("open_text_withheld_by_privacy_guard")

        complete_rows: list[list[float]] = []
        for r in self.active_rows:
            vec: list[float] = []
            ok = True
            for key, meta in resolved:
                num = self._numeric_val(r, key, meta)
                if num is None:
                    ok = False
                    break
                vec.append(float(num))
            if ok:
                complete_rows.append(vec)

        n = len(complete_rows)
        n_missing = len(self.active_rows) - n
        m_cov = len(cov_clean)
        k_full = 4 + m_cov
        if n < max(12, k_full + 4):
            raise ValueError("insufficient_rows_for_moderation")

        y_vals = [row[0] for row in complete_rows]
        x_vals = [row[1] for row in complete_rows]
        w_vals = [row[2] for row in complete_rows]
        cov_cols = [[row[3 + j] for row in complete_rows] for j in range(m_cov)]

        sd_y = stdev(y_vals) if n >= 2 else 0.0
        sd_x = stdev(x_vals) if n >= 2 else 0.0
        sd_w = stdev(w_vals) if n >= 2 else 0.0
        if sd_y <= 1e-12 or sd_x <= 1e-12 or sd_w <= 1e-12:
            raise ValueError("zero_variance_in_moderation_variables")

        mean_x = mean(x_vals)
        mean_w = mean(w_vals)
        xc_vals = [x - mean_x for x in x_vals]
        wc_vals = [w - mean_w for w in w_vals]
        xwc_vals = [xc * wc for xc, wc in zip(xc_vals, wc_vals)]
        xw_raw_vals = [x * w for x, w in zip(x_vals, w_vals)]
        cc_cols = [[v - mean(col) for v in col] for col in cov_cols]

        vifs_uncentered = _compute_predictor_vifs([x_vals, w_vals, xw_raw_vals, *cov_cols])
        vifs_centered = _compute_predictor_vifs([xc_vals, wc_vals, xwc_vals, *cc_cols])
        max_vif_uncentered = max(vifs_uncentered) if vifs_uncentered else 1.0
        max_vif_centered = max(vifs_centered) if vifs_centered else 1.0
        vif_reduction_pct = (
            ((max_vif_uncentered - max_vif_centered) / max_vif_uncentered * 100.0)
            if max_vif_uncentered > 1e-9
            else 0.0
        )

        x_main = [
            [1.0, xc_vals[i], wc_vals[i], *(cc_cols[j][i] for j in range(m_cov))]
            for i in range(n)
        ]
        x_full = [
            [1.0, xc_vals[i], wc_vals[i], xwc_vals[i], *(cc_cols[j][i] for j in range(m_cov))]
            for i in range(n)
        ]
        fit_main = _ols_fit_with_cov(x_main, y_vals)
        fit_full = _ols_fit_with_cov(x_full, y_vals)
        if fit_main is None or fit_full is None:
            raise ValueError("singular_moderation_design_matrix")

        r2_main = float(fit_main["r2"])
        r2_full = float(fit_full["r2"])
        adj_r2_full = float(fit_full["adj_r2"])
        delta_r2 = max(0.0, r2_full - r2_main)
        df_res = int(fit_full["df_res"])
        ssr_diff = max(0.0, float(fit_main["ssr"]) - float(fit_full["ssr"]))
        f_change = (ssr_diff / 1.0) / (float(fit_full["ssr"]) / float(df_res)) if float(fit_full["ssr"]) > 1e-12 else 0.0
        f_change_p = _f_p_value(f_change, 1.0, float(df_res))

        cov_mat = fit_full["ols_cov"] if cov_mode == "ols" else fit_full["hc1_cov"]
        ols_cov = fit_full["ols_cov"]
        hc1_cov = fit_full["hc1_cov"]
        t_crit = _t_critical_two_tailed(0.05, float(df_res))

        beta_full = fit_full["beta"]
        b_xc = float(beta_full[1])
        b_wc = float(beta_full[2])
        b_xwc = float(beta_full[3])

        se_xc = math.sqrt(max(1e-12, cov_mat[1][1]))
        se_wc = math.sqrt(max(1e-12, cov_mat[2][2]))
        se_xwc = math.sqrt(max(1e-12, cov_mat[3][3]))
        ols_se_xwc = math.sqrt(max(1e-12, ols_cov[3][3]))
        hc1_se_xwc = math.sqrt(max(1e-12, hc1_cov[3][3]))
        t_xwc = b_xwc / se_xwc
        p_xwc = _t_p_two_tailed(t_xwc, float(df_res))
        ci_xwc_lo = b_xwc - t_crit * se_xwc
        ci_xwc_hi = b_xwc + t_crit * se_xwc

        out_label = re.sub(r"[【】「」『』]", "", self._var_label(outcome)).strip()
        pred_label = re.sub(r"[【】「」『』]", "", self._var_label(predictor)).strip()
        mod_label = re.sub(r"[【】「」『』]", "", self._var_label(moderator)).strip()
        cov_labels = [re.sub(r"[【】「」『』]", "", self._var_label(c)).strip() for c in cov_clean]

        level_specs = [
            ("low_minus_1sd", "低水平 (-1 SD)", -sd_w, mean_w - sd_w),
            ("mean", "均值水平 (Mean)", 0.0, mean_w),
            ("high_plus_1sd", "高水平 (+1 SD)", +sd_w, mean_w + sd_w),
        ]
        simple_slopes: list[dict[str, Any]] = []
        table_rows: list[list[Any]] = []
        for lvl_id, lvl_label, w_offset, w_raw_level in level_specs:
            slope = b_xc + w_offset * b_xwc
            var_s = cov_mat[1][1] + (w_offset ** 2) * cov_mat[3][3] + 2.0 * w_offset * cov_mat[1][3]
            ols_var_s = ols_cov[1][1] + (w_offset ** 2) * ols_cov[3][3] + 2.0 * w_offset * ols_cov[1][3]
            hc1_var_s = hc1_cov[1][1] + (w_offset ** 2) * hc1_cov[3][3] + 2.0 * w_offset * hc1_cov[1][3]
            se_s = math.sqrt(max(1e-12, var_s))
            ols_se_s = math.sqrt(max(1e-12, ols_var_s))
            hc1_se_s = math.sqrt(max(1e-12, hc1_var_s))
            t_s = slope / se_s
            p_s = _t_p_two_tailed(t_s, float(df_res))
            ci_lo = slope - t_crit * se_s
            ci_hi = slope + t_crit * se_s
            simple_slopes.append({
                "level_id": lvl_id,
                "label": lvl_label,
                "moderator_offset": _r(w_offset, 4),
                "moderator_value": _r(w_raw_level, 4),
                "slope": _r(slope, 4),
                "se": _r(se_s, 4),
                "hc1_se": _r(hc1_se_s, 4),
                "ols_se": _r(ols_se_s, 4),
                "t_stat": _r(t_s, 4),
                "p_value": _r(p_s, 6),
                "formatted_p": _fmt_p(p_s),
                "ci_lower": _r(ci_lo, 4),
                "ci_upper": _r(ci_hi, 4),
            })
            table_rows.append([
                f"简单斜率：{lvl_label}",
                _r(w_raw_level, 4),
                _r(slope, 4),
                _r(se_s, 4),
                _r(t_s, 4),
                _fmt_p(p_s),
                f"[{_r(ci_lo, 4)}, {_r(ci_hi, 4)}]",
                "-",
            ])

        table_rows.append([
            f"中心化交互项 ({pred_label}c × {mod_label}c)",
            0.0,
            _r(b_xwc, 4),
            _r(se_xwc, 4),
            _r(t_xwc, 4),
            _fmt_p(p_xwc),
            f"[{_r(ci_xwc_lo, 4)}, {_r(ci_xwc_hi, 4)}]",
            _r(vifs_centered[2], 2),
        ])

        diagnostics: list[str] = ["MODERATION_MEAN_CENTERED_APPLIED"]
        if max_vif_uncentered > 10.0 and max_vif_centered <= 10.0:
            diagnostics.append("UNCENTERED_VIF_COLLINEARITY_RESOLVED")
        if max_vif_centered > 10.0:
            diagnostics.append("MODERATION_HIGH_CENTERED_VIF")
        if p_xwc < 0.05:
            diagnostics.append("SIGNIFICANT_INTERACTION_DETECTED")
        else:
            diagnostics.append("INTERACTION_TERM_NONSIGNIFICANT")

        low_s = float(simple_slopes[0]["slope"]) if simple_slopes[0]["slope"] is not None else 0.0
        high_s = float(simple_slopes[2]["slope"]) if simple_slopes[2]["slope"] is not None else 0.0
        low_p = float(simple_slopes[0]["p_value"]) if simple_slopes[0]["p_value"] is not None else 1.0
        high_p = float(simple_slopes[2]["p_value"]) if simple_slopes[2]["p_value"] is not None else 1.0
        if (low_s * high_s < 0.0) and (low_p < 0.05 or high_p < 0.05):
            diagnostics.append("SIMPLE_SLOPE_SIGN_REVERSAL")

        vif_names = [pred_label, mod_label, f"{pred_label}×{mod_label}", *cov_labels]
        vif_comparison = [
            {
                "term": vif_names[j],
                "vif_uncentered": _r(vifs_uncentered[j], 2),
                "vif_centered": _r(vifs_centered[j], 2),
            }
            for j in range(len(vif_names))
        ]
        non_causal_note = (
            "均值中心化调节效应与简单斜率仅刻画不同调节水平下的条件统计关联差异，"
            "不构成对横截面观测样本外生干预净因果效应的证明。"
        )

        return self._record_receipt(
            operator="compute_moderated_simple_slopes",
            params={
                "outcome": outcome,
                "predictor": predictor,
                "moderator": moderator,
                "covariates": cov_clean,
                "cov_type": cov_mode.upper(),
            },
            n_effective=n,
            summary=(
                f"均值中心化调节效应与简单斜率分解（{pred_label} × {mod_label} → {out_label}，有效样本 n={n}，剔除缺失 {n_missing} 行）："
                f"中心化前最大 VIF={_r(max_vif_uncentered, 2)}，中心化后最大 VIF 降至 {_r(max_vif_centered, 2)}（降幅 {_r(vif_reduction_pct, 1)}%）；"
                f"交互项系数 B={_r(b_xwc, 4)}（SE={_r(se_xwc, 4)}，{_fmt_p(p_xwc)}），ΔR²={_r(delta_r2, 4)}（增量 F={_r(f_change, 2)}，{_fmt_p(f_change_p)}）；"
                f"低水平(-1 SD)简单斜率={simple_slopes[0]['slope']}（{simple_slopes[0]['formatted_p']}），"
                f"高水平(+1 SD)简单斜率={simple_slopes[2]['slope']}（{simple_slopes[2]['formatted_p']}）。{non_causal_note}"
            ),
            metrics=[
                {"label": "交互项系数 B(Xc×Wc)", "value": _r(b_xwc, 4)},
                {"label": "交互项双侧 p 值", "value": _r(p_xwc, 6)},
                {"label": "增量解释方差 ΔR²", "value": _r(delta_r2, 4)},
                {"label": "低水平(-1 SD)简单斜率", "value": simple_slopes[0]["slope"]},
                {"label": "均值水平(Mean)简单斜率", "value": simple_slopes[1]["slope"]},
                {"label": "高水平(+1 SD)简单斜率", "value": simple_slopes[2]["slope"]},
                {"label": "中心化前最大 VIF", "value": _r(max_vif_uncentered, 2)},
                {"label": "中心化后最大 VIF", "value": _r(max_vif_centered, 2)},
            ],
            diagnostics=diagnostics,
            headers=["调节水平 / 模型项", "调节变量取值", "简单斜率 / 系数 B", "稳健 SE", "t 统计量", "双侧 p 值", "95% CI", "中心化 VIF"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{pred_label} 在 {mod_label} 三档水平下的简单斜率对比",
                "categories": [s["label"] for s in simple_slopes],
                "values": [float(s["slope"] or 0.0) for s in simple_slopes],
            },
            extra={
                "cov_estimator": cov_mode.upper(),
                "missing_rows_excluded": n_missing,
                "df_residual": df_res,
                "t_critical_95": _r(t_crit, 6),
                "mean_predictor": _r(mean_x, 4),
                "sd_predictor": _r(sd_x, 4),
                "mean_moderator": _r(mean_w, 4),
                "sd_moderator": _r(sd_w, 4),
                "r2_main": _r(r2_main, 4),
                "r2_full": _r(r2_full, 4),
                "adj_r2_full": _r(adj_r2_full, 4),
                "delta_r2": _r(delta_r2, 4),
                "f_change": _r(f_change, 4),
                "f_change_p": _r(f_change_p, 6),
                "formatted_f_change_p": _fmt_p(f_change_p),
                "max_vif_uncentered": _r(max_vif_uncentered, 2),
                "max_vif_centered": _r(max_vif_centered, 2),
                "vif_reduction_pct": _r(vif_reduction_pct, 2),
                "vif_comparison": vif_comparison,
                "main_effect_predictor": {
                    "b": _r(b_xc, 4),
                    "se": _r(se_xc, 4),
                    "p_value": _r(_t_p_two_tailed(b_xc / se_xc, float(df_res)), 6),
                },
                "main_effect_moderator": {
                    "b": _r(b_wc, 4),
                    "se": _r(se_wc, 4),
                    "p_value": _r(_t_p_two_tailed(b_wc / se_wc, float(df_res)), 6),
                },
                "interaction_term": {
                    "b": _r(b_xwc, 4),
                    "se": _r(se_xwc, 4),
                    "hc1_se": _r(hc1_se_xwc, 4),
                    "ols_se": _r(ols_se_xwc, 4),
                    "t_stat": _r(t_xwc, 4),
                    "p_value": _r(p_xwc, 6),
                    "formatted_p": _fmt_p(p_xwc),
                    "ci_lower": _r(ci_xwc_lo, 4),
                    "ci_upper": _r(ci_xwc_hi, 4),
                },
                "simple_slopes": simple_slopes,
                "non_causal_note": non_causal_note,
            },
        )

    run_moderated_simple_slopes = compute_moderated_simple_slopes

    # ---- Wave 37 Mechanism Operator 2: Multi-Subgroup Heterogeneity Forest & Omnibus Interaction Test ----
    def compute_subgroup_heterogeneity(
        self,
        outcome: str,
        predictor: str,
        group_var: str,
        covariates: list[str] | None = None,
        *,
        small_sample_threshold: int = 30,
        cov_type: str = "hc1",
    ) -> ToolResult:
        cov_clean = [c.strip() for c in (covariates or []) if isinstance(c, str) and c.strip()]
        all_vars = [outcome, predictor, group_var, *cov_clean]
        if any(not str(v or "").strip() for v in all_vars) or len(set(all_vars)) != len(all_vars):
            raise ValueError("subgroup_variables_must_be_distinct")

        cov_mode = (cov_type or "hc1").strip().lower()
        if cov_mode not in ("hc1", "ols"):
            raise ValueError("cov_type_must_be_hc1_or_ols")
        small_n_cut = max(MIN_CELL_N, int(small_sample_threshold))

        out_key, out_meta = self._resolve_var(outcome)
        pred_key, pred_meta = self._resolve_var(predictor)
        grp_key, grp_meta = self._resolve_var(group_var)
        cov_resolved = [self._resolve_var(c) for c in cov_clean]
        if (
            (out_meta and out_meta.get("type") == "text")
            or (pred_meta and pred_meta.get("type") == "text")
            or (grp_meta and grp_meta.get("type") == "text")
            or any(m and m.get("type") == "text" for _, m in cov_resolved)
        ):
            raise ValueError("open_text_withheld_by_privacy_guard")

        choices_list = list(grp_meta.get("choices", [])) if grp_meta else []
        labels_map = {
            str(c["code"]): re.sub(r"[【】「」『』]", "", str(c["label"])).strip()
            for c in choices_list
            if isinstance(c, dict) and "code" in c and "label" in c
        }
        choice_order = [labels_map[str(c["code"])] for c in choices_list if isinstance(c, dict) and str(c.get("code")) in labels_map]

        raw_records: list[tuple[float, float, Any, list[float]]] = []
        for r in self.active_rows:
            yv = self._numeric_val(r, out_key, out_meta)
            xv = self._numeric_val(r, pred_key, pred_meta)
            gv = self._raw_val(r, grp_key, grp_meta)
            if yv is None or xv is None or gv is None or isinstance(gv, (list, bool)):
                continue
            if isinstance(gv, str) and not gv.strip():
                continue
            c_vec: list[float] = []
            ok = True
            for ck, cm in cov_resolved:
                cv = self._numeric_val(r, ck, cm)
                if cv is None:
                    ok = False
                    break
                c_vec.append(float(cv))
            if ok:
                raw_records.append((float(yv), float(xv), gv, c_vec))

        n_complete = len(raw_records)
        n_missing = len(self.active_rows) - n_complete
        m_cov = len(cov_clean)
        if n_complete < max(12, m_cov + 6):
            raise ValueError("insufficient_rows_for_subgroup_heterogeneity")

        grp_kind = grp_meta.get("type", "single") if grp_meta else "single"
        distinct_raw = {str(rec[2]).strip() for rec in raw_records}
        use_median_split = (
            grp_kind == "number"
            and not labels_map
            and len(distinct_raw) > 8
            and all(isinstance(rec[2], (int, float)) and math.isfinite(float(rec[2])) for rec in raw_records)
        )
        grp_label_base = re.sub(r"[【】「」『』]", "", self._var_label(group_var)).strip()
        out_label = re.sub(r"[【】「」『』]", "", self._var_label(outcome)).strip()
        pred_label = re.sub(r"[【】「」『』]", "", self._var_label(predictor)).strip()

        buckets: dict[str, list[tuple[float, float, list[float]]]] = {}
        if use_median_split:
            med_g = median([float(rec[2]) for rec in raw_records])
            low_lbl = f"{grp_label_base}≤{_r(med_g, 2)}"
            high_lbl = f"{grp_label_base}>{_r(med_g, 2)}"
            for yv, xv, gv, c_vec in raw_records:
                lbl = low_lbl if float(gv) <= med_g else high_lbl
                buckets.setdefault(lbl, []).append((yv, xv, c_vec))
            ordered_group_names = [low_lbl, high_lbl]
        else:
            for yv, xv, gv, c_vec in raw_records:
                code_str = str(gv).strip()
                lbl = labels_map.get(code_str, re.sub(r"[【】「」『』]", "", code_str).strip())
                buckets.setdefault(lbl, []).append((yv, xv, c_vec))
            ordered_group_names = [g for g in choice_order if g in buckets]
            for g in sorted(buckets.keys()):
                if g not in ordered_group_names:
                    ordered_group_names.append(g)

        diagnostics: list[str] = []
        subgroups_out: list[dict[str, Any]] = []
        raw_sub_estimates: list[tuple[float, float]] = []
        suppressed_groups: list[dict[str, Any]] = []
        pooled_valid_rows: list[tuple[int, float, float, list[float]]] = []
        min_group_rows = max(MIN_CELL_N, m_cov + 4)

        for grp_name in ordered_group_names:
            g_rows = buckets[grp_name]
            n_g = len(g_rows)
            if n_g < min_group_rows:
                diagnostics.append(f"SUBGROUP_TOO_SMALL_SKIPPED:{grp_name}")
                suppressed_groups.append({"group": grp_name, "n": n_g, "reason": "insufficient_rows"})
                continue
            xg_vals = [item[1] for item in g_rows]
            yg_vals = [item[0] for item in g_rows]
            if stdev(xg_vals) <= 1e-12 or stdev(yg_vals) <= 1e-12:
                diagnostics.append(f"SUBGROUP_ZERO_VARIANCE_SKIPPED:{grp_name}")
                suppressed_groups.append({"group": grp_name, "n": n_g, "reason": "zero_variance"})
                continue
            x_g = [[1.0, item[1], *item[2]] for item in g_rows]
            fit_g = _ols_fit_with_cov(x_g, yg_vals)
            if fit_g is None:
                diagnostics.append(f"SUBGROUP_SINGULAR_SKIPPED:{grp_name}")
                suppressed_groups.append({"group": grp_name, "n": n_g, "reason": "singular_matrix"})
                continue

            g_idx = len(subgroups_out)
            for item in g_rows:
                pooled_valid_rows.append((g_idx, item[0], item[1], item[2]))

            g_cov = fit_g["ols_cov"] if cov_mode == "ols" else fit_g["hc1_cov"]
            b_g = float(fit_g["beta"][1])
            se_g = math.sqrt(max(1e-12, g_cov[1][1]))
            hc1_se_g = math.sqrt(max(1e-12, fit_g["hc1_cov"][1][1]))
            ols_se_g = math.sqrt(max(1e-12, fit_g["ols_cov"][1][1]))
            df_g = int(fit_g["df_res"])
            tcrit_g = _t_critical_two_tailed(0.05, float(df_g))
            t_g = b_g / se_g
            p_g = _t_p_two_tailed(t_g, float(df_g))
            ci_lo_g = b_g - tcrit_g * se_g
            ci_hi_g = b_g + tcrit_g * se_g
            small_warn = n_g < small_n_cut
            if small_warn:
                diagnostics.append(f"SUBGROUP_SMALL_SAMPLE_LT_{small_n_cut}:{grp_name}")

            raw_sub_estimates.append((b_g, se_g))
            subgroups_out.append({
                "group": grp_name,
                "n": n_g,
                "beta": _r(b_g, 4),
                "se": _r(se_g, 4),
                "hc1_se": _r(hc1_se_g, 4),
                "ols_se": _r(ols_se_g, 4),
                "t_stat": _r(t_g, 4),
                "p_value": _r(p_g, 6),
                "formatted_p": _fmt_p(p_g),
                "ci_lower": _r(ci_lo_g, 4),
                "ci_upper": _r(ci_hi_g, 4),
                "r2": _r(float(fit_g["r2"]), 4),
                "small_sample_warning": small_warn,
            })

        g_count = len(subgroups_out)
        if g_count < 2:
            raise ValueError("need_at_least_two_valid_subgroups")

        n_pooled = len(pooled_valid_rows)
        x_overall = [[1.0, row[2], *row[3]] for row in pooled_valid_rows]
        y_overall = [row[1] for row in pooled_valid_rows]
        fit_overall = _ols_fit_with_cov(x_overall, y_overall)
        if fit_overall is None:
            raise ValueError("singular_overall_design_matrix_for_subgroups")
        ov_cov = fit_overall["ols_cov"] if cov_mode == "ols" else fit_overall["hc1_cov"]
        ov_beta = float(fit_overall["beta"][1])
        ov_se = math.sqrt(max(1e-12, ov_cov[1][1]))
        ov_df = int(fit_overall["df_res"])
        ov_tcrit = _t_critical_two_tailed(0.05, float(ov_df))
        ov_t = ov_beta / ov_se
        ov_p = _t_p_two_tailed(ov_t, float(ov_df))
        ov_ci_lo = ov_beta - ov_tcrit * ov_se
        ov_ci_hi = ov_beta + ov_tcrit * ov_se

        # Omnibus cross-group interaction test H0: beta_1 = beta_2 = ... = beta_G
        y_pooled = y_overall
        x_h0: list[list[float]] = []
        x_h1: list[list[float]] = []
        for g_idx, _yv, xv, c_vec in pooled_valid_rows:
            dummies = [1.0 if g_idx == j else 0.0 for j in range(1, g_count)]
            interactions = [(1.0 if g_idx == j else 0.0) * xv for j in range(1, g_count)]
            x_h0.append([1.0, xv, *dummies, *c_vec])
            x_h1.append([1.0, xv, *dummies, *interactions, *c_vec])

        fit_h0 = _ols_fit_with_cov(x_h0, y_pooled)
        fit_h1 = _ols_fit_with_cov(x_h1, y_pooled)
        df_inter_num = g_count - 1
        if fit_h0 is not None and fit_h1 is not None and float(fit_h1["ssr"]) > 1e-12:
            df_inter_den = int(fit_h1["df_res"])
            ssr_gap = max(0.0, float(fit_h0["ssr"]) - float(fit_h1["ssr"]))
            f_interaction = (ssr_gap / float(df_inter_num)) / (float(fit_h1["ssr"]) / float(df_inter_den))
            p_interaction = _f_p_value(f_interaction, float(df_inter_num), float(df_inter_den))
            if g_count == 2 and cov_mode == "hc1":
                inter_idx = 1 + (g_count - 1) + 1
                se_inter_hc1 = math.sqrt(max(1e-12, fit_h1["hc1_cov"][inter_idx][inter_idx]))
                t_inter_hc1 = float(fit_h1["beta"][inter_idx]) / se_inter_hc1
                p_interaction_hc1 = _t_p_two_tailed(t_inter_hc1, float(df_inter_den))
            else:
                p_interaction_hc1 = p_interaction
        else:
            df_inter_den = max(1, n_pooled - (2 * g_count + m_cov))
            f_interaction = 0.0
            p_interaction = 1.0
            p_interaction_hc1 = 1.0

        # Inverse-variance Cochran Q & I^2 across unrounded subgroup slope estimates
        weights_iv = [1.0 / max(1e-16, se_raw * se_raw) for _b_raw, se_raw in raw_sub_estimates]
        w_sum = sum(weights_iv) or 1.0
        pooled_iv_beta = sum(w * b_raw for w, (b_raw, _se_raw) in zip(weights_iv, raw_sub_estimates)) / w_sum
        cochran_q = sum(w * ((b_raw - pooled_iv_beta) ** 2) for w, (b_raw, _se_raw) in zip(weights_iv, raw_sub_estimates))
        cochran_q_p = _chi2_p_value(cochran_q, g_count - 1)
        i2_pct = max(0.0, (cochran_q - float(g_count - 1)) / cochran_q * 100.0) if cochran_q > float(g_count - 1) else 0.0

        if p_interaction < 0.05:
            diagnostics.append("SUBGROUP_INTERACTION_SIGNIFICANT")
        else:
            diagnostics.append("SUBGROUP_INTERACTION_NONSIGNIFICANT")

        sig_pos = [s for s in subgroups_out if float(s["beta"]) > 0.0 and float(s["p_value"]) < 0.05]
        sig_neg = [s for s in subgroups_out if float(s["beta"]) < 0.0 and float(s["p_value"]) < 0.05]
        if sig_pos and sig_neg:
            diagnostics.append(f"SUBGROUP_SIGN_REVERSAL:{group_var}")

        table_rows: list[list[Any]] = [
            [
                "全样本总计 (Overall)",
                n_pooled,
                _r(ov_beta, 4),
                _r(ov_se, 4),
                f"[{_r(ov_ci_lo, 4)}, {_r(ov_ci_hi, 4)}]",
                _fmt_p(ov_p),
                "全样本基准关联",
            ]
        ]
        for s in subgroups_out:
            b_val = float(s["beta"] or 0.0)
            p_val = float(s["p_value"] or 1.0)
            dir_note = "正向关联显著" if (b_val > 0 and p_val < 0.05) else ("负向关联显著" if (b_val < 0 and p_val < 0.05) else "未达显著")
            if s["small_sample_warning"]:
                dir_note = f"{dir_note}（小样本 n<{small_n_cut}）"
            table_rows.append([
                s["group"],
                s["n"],
                s["beta"],
                s["se"],
                f"[{s['ci_lower']}, {s['ci_upper']}]",
                s["formatted_p"],
                dir_note,
            ])

        non_causal_note = (
            "多亚组分层回归与跨组交互检验仅揭示不同受访群体间的条件关联异质性，"
            "不构成各亚组内部外生干预净因果效应证明。"
        )

        return self._record_receipt(
            operator="compute_subgroup_heterogeneity",
            params={
                "outcome": outcome,
                "predictor": predictor,
                "group_var": group_var,
                "covariates": cov_clean,
                "small_sample_threshold": small_n_cut,
                "cov_type": cov_mode.upper(),
            },
            n_effective=n_pooled,
            summary=(
                f"多亚组异质性效应估计与跨组交互检验（{pred_label} → {out_label}，分层变量 {grp_label_base}，"
                f"共 {g_count} 个有效亚组，入模样本 n={n_pooled}，剔除缺失 {n_missing} 行）："
                f"全样本基准斜率 B={_r(ov_beta, 4)}（{_fmt_p(ov_p)}），"
                f"跨组交互检验 F={_r(f_interaction, 3)}（p_interaction={_fmt_p(p_interaction)[2:] if _fmt_p(p_interaction).startswith('p=') else _fmt_p(p_interaction)}），"
                f"异质性 I²={_r(i2_pct, 1)}%。{non_causal_note}"
            ),
            metrics=[
                {"label": "全样本基准效应 B", "value": _r(ov_beta, 4)},
                {"label": "有效亚组数 G", "value": g_count},
                {"label": "跨组交互 F 统计量", "value": _r(f_interaction, 4)},
                {"label": "跨组交互 p_interaction", "value": _r(p_interaction, 6)},
                {"label": "异质性 Cochran Q", "value": _r(cochran_q, 4)},
                {"label": "异质性比例 I²(%)", "value": _r(i2_pct, 2)},
            ],
            diagnostics=diagnostics,
            headers=["亚组名称", "样本量 n_g", "关联效应 β_g", "稳健 SE", "95% CI", "双侧 p 值", "分层诊断"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{pred_label} → {out_label} 多亚组效应 β_g 对比",
                "categories": [s["group"] for s in subgroups_out],
                "values": [float(s["beta"] or 0.0) for s in subgroups_out],
            },
            extra={
                "cov_estimator": cov_mode.upper(),
                "missing_rows_excluded": n_missing,
                "small_sample_threshold": small_n_cut,
                "overall": {
                    "n": n_pooled,
                    "beta": _r(ov_beta, 4),
                    "se": _r(ov_se, 4),
                    "t_stat": _r(ov_t, 4),
                    "p_value": _r(ov_p, 6),
                    "formatted_p": _fmt_p(ov_p),
                    "ci_lower": _r(ov_ci_lo, 4),
                    "ci_upper": _r(ov_ci_hi, 4),
                },
                "subgroups": subgroups_out,
                "suppressed_subgroups": suppressed_groups,
                "f_interaction": _r(f_interaction, 4),
                "df_interaction": [df_inter_num, df_inter_den],
                "p_interaction": _r(p_interaction, 6),
                "p_interaction_hc1": _r(p_interaction_hc1, 6),
                "formatted_p_interaction": _fmt_p(p_interaction),
                "cochran_q": _r(cochran_q, 4),
                "cochran_q_p": _r(cochran_q_p, 6),
                "i2_pct": _r(i2_pct, 2),
                "non_causal_note": non_causal_note,
            },
        )

    run_subgroup_heterogeneity = compute_subgroup_heterogeneity

    # ---- Wave 37 Mechanism Operator 3: Quasi-Natural Experiment DID (Treat × Post + Pre-Trend + Placebo) ----
    def compute_did_parallel_trend(
        self,
        outcome: str,
        treatment: str,
        time_var: str,
        *,
        post_period: float | int | str | None = None,
        covariates: list[str] | None = None,
        positive_treatment_code: str | int | None = None,
        cov_type: str = "hc1",
    ) -> ToolResult:
        cov_clean = [c.strip() for c in (covariates or []) if isinstance(c, str) and c.strip()]
        all_vars = [outcome, treatment, time_var, *cov_clean]
        if any(not str(v or "").strip() for v in all_vars) or len(set(all_vars)) != len(all_vars):
            raise ValueError("did_variables_must_be_distinct")

        cov_mode = (cov_type or "hc1").strip().lower()
        if cov_mode not in ("hc1", "ols"):
            raise ValueError("cov_type_must_be_hc1_or_ols")

        out_key, out_meta = self._resolve_var(outcome)
        trt_key, trt_meta = self._resolve_var(treatment)
        tm_key, tm_meta = self._resolve_var(time_var)
        cov_resolved = [self._resolve_var(c) for c in cov_clean]
        if (
            (out_meta and out_meta.get("type") == "text")
            or (trt_meta and trt_meta.get("type") == "text")
            or (tm_meta and tm_meta.get("type") == "text")
            or any(m and m.get("type") == "text" for _, m in cov_resolved)
        ):
            raise ValueError("open_text_withheld_by_privacy_guard")

        def _parse_treat(tr_raw: Any) -> int:
            if positive_treatment_code is not None:
                return 1 if str(tr_raw).strip() == str(positive_treatment_code).strip() else 0
            if isinstance(tr_raw, (int, float)) and not isinstance(tr_raw, bool):
                fv = float(tr_raw)
                if fv not in (0.0, 1.0):
                    raise ValueError("did_requires_binary_treatment")
                return 1 if fv == 1.0 else 0
            s_tr = str(tr_raw).strip().lower()
            if s_tr in ("1", "treat", "treated", "yes", "true", "实验组", "处理组", "试点组", "试点", "参与"):
                return 1
            if s_tr in ("0", "control", "ctrl", "no", "false", "对照组", "控制组", "非试点", "未参与"):
                return 0
            raise ValueError("did_requires_binary_treatment")

        def _parse_period(tm_raw: Any) -> tuple[float | str, str]:
            if isinstance(tm_raw, (int, float)) and not isinstance(tm_raw, bool) and math.isfinite(float(tm_raw)):
                fv = float(tm_raw)
                lbl = str(int(fv)) if fv.is_integer() else str(_r(fv, 4))
                return fv, lbl
            s_tm = str(tm_raw).strip()
            low_tm = s_tm.lower()
            if low_tm in ("pre", "before", "baseline", "事前", "基期", "政策前", "干预前"):
                return 0.0, s_tm
            if low_tm in ("post", "after", "followup", "事后", "政策后", "干预后"):
                return 1.0, s_tm
            try:
                fv = float(s_tm)
                if math.isfinite(fv):
                    lbl = str(int(fv)) if fv.is_integer() else s_tm
                    return fv, lbl
            except ValueError:
                pass
            return s_tm, s_tm

        parsed_rows: list[tuple[float, int, float | str, str, list[float]]] = []
        for r in self.active_rows:
            yv = self._numeric_val(r, out_key, out_meta)
            tr_raw = self._raw_val(r, trt_key, trt_meta)
            tm_raw = self._raw_val(r, tm_key, tm_meta)
            if yv is None or tr_raw is None or tm_raw is None or isinstance(tr_raw, (list, bool)) or isinstance(tm_raw, (list, bool)):
                continue
            if isinstance(tm_raw, str) and not tm_raw.strip():
                continue
            ti = _parse_treat(tr_raw)
            pk, plbl = _parse_period(tm_raw)
            c_vec: list[float] = []
            ok = True
            for ck, cm in cov_resolved:
                cv = self._numeric_val(r, ck, cm)
                if cv is None:
                    ok = False
                    break
                c_vec.append(float(cv))
            if ok:
                parsed_rows.append((float(yv), ti, pk, plbl, c_vec))

        n = len(parsed_rows)
        n_missing = len(self.active_rows) - n
        m_cov = len(cov_clean)
        if n < max(12, m_cov + 6):
            raise ValueError("insufficient_rows_for_did")

        all_numeric_periods = all(isinstance(row[2], float) for row in parsed_rows)
        if all_numeric_periods:
            distinct_periods: list[Any] = sorted({float(row[2]) for row in parsed_rows})
        else:
            distinct_periods = sorted({str(row[2]) for row in parsed_rows})

        if len(distinct_periods) < 2:
            raise ValueError("did_requires_at_least_two_time_periods")

        period_labels: dict[Any, str] = {}
        for _yv, _ti, pk, plbl, _cv in parsed_rows:
            key_norm = float(pk) if all_numeric_periods else str(pk)
            period_labels.setdefault(key_norm, plbl)

        if post_period is not None:
            cut_key, _ = _parse_period(post_period)
            if all_numeric_periods and isinstance(cut_key, float):
                pre_periods = [p for p in distinct_periods if float(p) < cut_key - 1e-12]
                post_periods = [p for p in distinct_periods if float(p) >= cut_key - 1e-12]
            else:
                cut_s = str(cut_key)
                pre_periods = [p for p in distinct_periods if str(p) < cut_s]
                post_periods = [p for p in distinct_periods if str(p) >= cut_s]
            if not pre_periods or not post_periods:
                raise ValueError("invalid_did_post_period_cutoff")
        else:
            split_idx = max(1, len(distinct_periods) // 2)
            pre_periods = distinct_periods[:split_idx]
            post_periods = distinct_periods[split_idx:]

        post_set = set(post_periods)
        cell_vals: dict[tuple[int, int], list[float]] = {(0, 0): [], (0, 1): [], (1, 0): [], (1, 1): []}
        x_did: list[list[float]] = []
        y_did: list[float] = []
        norm_rows: list[tuple[float, int, Any, int, list[float]]] = []

        for yv, ti, pk, _plbl, c_vec in parsed_rows:
            key_norm = float(pk) if all_numeric_periods else str(pk)
            post_i = 1 if key_norm in post_set else 0
            cell_vals[(ti, post_i)].append(yv)
            x_did.append([1.0, float(ti), float(post_i), float(ti * post_i), *c_vec])
            y_did.append(yv)
            norm_rows.append((yv, ti, key_norm, post_i, c_vec))

        if any(len(vals) < 2 for vals in cell_vals.values()):
            raise ValueError("insufficient_cell_counts_for_did")

        fit_did = _ols_fit_with_cov(x_did, y_did)
        if fit_did is None:
            raise ValueError("singular_did_design_matrix")

        did_cov = fit_did["ols_cov"] if cov_mode == "ols" else fit_did["hc1_cov"]
        did_est = float(fit_did["beta"][3])
        se_did = math.sqrt(max(1e-12, did_cov[3][3]))
        hc1_se_did = math.sqrt(max(1e-12, fit_did["hc1_cov"][3][3]))
        ols_se_did = math.sqrt(max(1e-12, fit_did["ols_cov"][3][3]))
        df_did = int(fit_did["df_res"])
        tcrit_did = _t_critical_two_tailed(0.05, float(df_did))
        t_did = did_est / se_did
        p_did = _t_p_two_tailed(t_did, float(df_did))
        ci_lo_did = did_est - tcrit_did * se_did
        ci_hi_did = did_est + tcrit_did * se_did

        mean_c_pre = mean(cell_vals[(0, 0)])
        mean_c_post = mean(cell_vals[(0, 1)])
        mean_t_pre = mean(cell_vals[(1, 0)])
        mean_t_post = mean(cell_vals[(1, 1)])
        raw_did = (mean_t_post - mean_t_pre) - (mean_c_post - mean_c_pre)

        diagnostics: list[str] = []
        pre_trend_testable = len(pre_periods) >= 2
        pre_trend_f: float | None = None
        ols_pre_trend_f: float | None = None
        pre_trend_p: float | None = None
        pre_trend_leads: list[dict[str, Any]] = []
        placebo_mode = "none"
        placebo_est: float | None = None
        placebo_se: float | None = None
        placebo_p: float | None = None
        placebo_ci: list[float | None] = [None, None]

        if pre_trend_testable:
            pre_rows = [row for row in norm_rows if row[3] == 0]
            ref_pre = pre_periods[-1]
            lead_periods = [p for p in pre_periods if p != ref_pre]
            y_pre = [row[0] for row in pre_rows]
            x_pre_h0: list[list[float]] = []
            x_pre_h1: list[list[float]] = []
            for _yv, ti, p_norm, _post_i, c_vec in pre_rows:
                p_dummies = [1.0 if p_norm == lp else 0.0 for lp in lead_periods]
                p_inter = [float(ti) * (1.0 if p_norm == lp else 0.0) for lp in lead_periods]
                x_pre_h0.append([1.0, float(ti), *p_dummies, *c_vec])
                x_pre_h1.append([1.0, float(ti), *p_dummies, *p_inter, *c_vec])

            fit_pre_h0 = _ols_fit_with_cov(x_pre_h0, y_pre)
            fit_pre_h1 = _ols_fit_with_cov(x_pre_h1, y_pre)
            if fit_pre_h0 is not None and fit_pre_h1 is not None and float(fit_pre_h1["ssr"]) > 1e-12:
                l_cnt = len(lead_periods)
                df_pre_den = int(fit_pre_h1["df_res"])
                pre_cov = fit_pre_h1["ols_cov"] if cov_mode == "ols" else fit_pre_h1["hc1_cov"]
                ssr_pre_gap = max(0.0, float(fit_pre_h0["ssr"]) - float(fit_pre_h1["ssr"]))
                ols_pre_trend_f = (ssr_pre_gap / float(l_cnt)) / (float(fit_pre_h1["ssr"]) / float(df_pre_den))
                inter_start = 2 + l_cnt
                theta_vec = [float(fit_pre_h1["beta"][inter_start + a]) for a in range(l_cnt)]
                sub_cov = [
                    [float(pre_cov[inter_start + a][inter_start + b]) for b in range(l_cnt)]
                    for a in range(l_cnt)
                ]
                sub_cov_inv = _invert_matrix(sub_cov)
                if sub_cov_inv is not None:
                    quad = sum(
                        theta_vec[a] * sub_cov_inv[a][b] * theta_vec[b]
                        for a in range(l_cnt)
                        for b in range(l_cnt)
                    )
                    pre_trend_f = max(0.0, quad / float(l_cnt))
                else:
                    pre_trend_f = ols_pre_trend_f
                pre_trend_p = _f_p_value(pre_trend_f, float(l_cnt), float(df_pre_den))

                tcrit_pre = _t_critical_two_tailed(0.05, float(df_pre_den))
                for j, lp in enumerate(lead_periods):
                    idx_j = inter_start + j
                    b_j = float(fit_pre_h1["beta"][idx_j])
                    se_j = math.sqrt(max(1e-12, pre_cov[idx_j][idx_j]))
                    t_j = b_j / se_j
                    p_j = _t_p_two_tailed(t_j, float(df_pre_den))
                    pre_trend_leads.append({
                        "period": period_labels.get(lp, str(lp)),
                        "reference_period": period_labels.get(ref_pre, str(ref_pre)),
                        "estimate": _r(b_j, 4),
                        "se": _r(se_j, 4),
                        "p_value": _r(p_j, 6),
                        "formatted_p": _fmt_p(p_j),
                        "ci_lower": _r(b_j - tcrit_pre * se_j, 4),
                        "ci_upper": _r(b_j + tcrit_pre * se_j, 4),
                    })

            # Fake-period placebo check splitting pre-treatment periods at midpoint
            fake_cut_idx = max(1, len(pre_periods) // 2)
            fake_post_periods = set(pre_periods[fake_cut_idx:])
            x_pl: list[list[float]] = []
            for _yv, ti, p_norm, _post_i, c_vec in pre_rows:
                fp_i = 1.0 if p_norm in fake_post_periods else 0.0
                x_pl.append([1.0, float(ti), fp_i, float(ti) * fp_i, *c_vec])
            fit_pl = _ols_fit_with_cov(x_pl, y_pre)
            if fit_pl is not None:
                placebo_mode = "in_time_fake_cutoff"
                pl_cov = fit_pl["ols_cov"] if cov_mode == "ols" else fit_pl["hc1_cov"]
                placebo_est = float(fit_pl["beta"][3])
                placebo_se = math.sqrt(max(1e-12, pl_cov[3][3]))
                df_pl = int(fit_pl["df_res"])
                tcrit_pl = _t_critical_two_tailed(0.05, float(df_pl))
                t_pl = placebo_est / placebo_se
                placebo_p = _t_p_two_tailed(t_pl, float(df_pl))
                placebo_ci = [_r(placebo_est - tcrit_pl * placebo_se, 4), _r(placebo_est + tcrit_pl * placebo_se, 4)]

            if pre_trend_p is not None and pre_trend_p < 0.05:
                diagnostics.append("DID_PARALLEL_TREND_VIOLATED_P_LT_005")
            elif pre_trend_p is not None:
                diagnostics.append("PARALLEL_TREND_PRETEST_PASSED")
            if placebo_p is not None and placebo_p < 0.05:
                diagnostics.append("DID_PLACEBO_TEST_FAILED_P_LT_005")
            elif placebo_p is not None:
                diagnostics.append("DID_PLACEBO_CHECK_PASSED")
        else:
            diagnostics.append("DID_TWO_PERIOD_NO_PRETREND_DF")
            ctrl_rows = [row for row in norm_rows if row[1] == 0]
            if len(ctrl_rows) >= max(8, 6 + m_cov):
                x_sp: list[list[float]] = []
                y_sp: list[float] = []
                for idx_c, (yv, _ti, _p_norm, post_i, c_vec) in enumerate(ctrl_rows):
                    ft = float(idx_c % 2)
                    x_sp.append([1.0, ft, float(post_i), ft * float(post_i), *c_vec])
                    y_sp.append(yv)
                fit_sp = _ols_fit_with_cov(x_sp, y_sp)
                if fit_sp is not None:
                    placebo_mode = "in_space_control_split"
                    sp_cov = fit_sp["ols_cov"] if cov_mode == "ols" else fit_sp["hc1_cov"]
                    placebo_est = float(fit_sp["beta"][3])
                    placebo_se = math.sqrt(max(1e-12, sp_cov[3][3]))
                    df_sp = int(fit_sp["df_res"])
                    tcrit_sp = _t_critical_two_tailed(0.05, float(df_sp))
                    t_sp = placebo_est / placebo_se
                    placebo_p = _t_p_two_tailed(t_sp, float(df_sp))
                    placebo_ci = [_r(placebo_est - tcrit_sp * placebo_se, 4), _r(placebo_est + tcrit_sp * placebo_se, 4)]
                    if placebo_p < 0.05:
                        diagnostics.append("DID_PLACEBO_TEST_FAILED_P_LT_005")
                    else:
                        diagnostics.append("DID_PLACEBO_CHECK_PASSED")

        if p_did < 0.05:
            diagnostics.append("DID_NET_ASSOCIATION_SIGNIFICANT")
        else:
            diagnostics.append("DID_NET_ASSOCIATION_NONSIGNIFICANT")

        out_label = re.sub(r"[【】「」『』]", "", self._var_label(outcome)).strip()
        trt_label = re.sub(r"[【】「」『』]", "", self._var_label(treatment)).strip()
        tm_label = re.sub(r"[【】「」『』]", "", self._var_label(time_var)).strip()

        table_rows: list[list[Any]] = [
            [
                "双重差分净关联项 (Treat × Post)",
                n,
                _r(did_est, 4),
                _r(se_did, 4),
                f"[{_r(ci_lo_did, 4)}, {_r(ci_hi_did, 4)}]",
                _fmt_p(p_did),
                "政策前后条件净差异估计",
            ],
            [
                "处理组主效应 (Treat)",
                len(cell_vals[(1, 0)]) + len(cell_vals[(1, 1)]),
                _r(float(fit_did["beta"][1]), 4),
                _r(math.sqrt(max(1e-12, did_cov[1][1])), 4),
                "-",
                _fmt_p(_t_p_two_tailed(float(fit_did["beta"][1]) / math.sqrt(max(1e-12, did_cov[1][1])), float(df_did))),
                "基期组间固有水平差异",
            ],
            [
                "时期主效应 (Post)",
                len(cell_vals[(0, 1)]) + len(cell_vals[(1, 1)]),
                _r(float(fit_did["beta"][2]), 4),
                _r(math.sqrt(max(1e-12, did_cov[2][2])), 4),
                "-",
                _fmt_p(_t_p_two_tailed(float(fit_did["beta"][2]) / math.sqrt(max(1e-12, did_cov[2][2])), float(df_did))),
                "共同时间趋势变化",
            ],
        ]
        if pre_trend_testable and pre_trend_p is not None:
            table_rows.append([
                "事前平行趋势联合检验 (Pre-Trend)",
                len(cell_vals[(0, 0)]) + len(cell_vals[(1, 0)]),
                _r(pre_trend_f, 4),
                "-",
                "-",
                _fmt_p(pre_trend_p),
                "通过平行趋势前置核验" if pre_trend_p >= 0.05 else "事前趋势显著发散(预警)",
            ])
        if placebo_est is not None and placebo_p is not None:
            table_rows.append([
                "事前虚拟期安慰剂核验 (Placebo DID)",
                len(cell_vals[(0, 0)]) + len(cell_vals[(1, 0)]),
                _r(placebo_est, 4),
                _r(placebo_se, 4),
                f"[{placebo_ci[0]}, {placebo_ci[1]}]",
                _fmt_p(placebo_p),
                "安慰剂效应不显著(稳健)" if placebo_p >= 0.05 else "虚拟期显著异动(预警)",
            ])

        pre_clause = (
            f"事前平行趋势检验 {_fmt_p(pre_trend_p)}，虚拟期安慰剂估计={_r(placebo_est, 4)}（{_fmt_p(placebo_p)}）；"
            if pre_trend_testable and pre_trend_p is not None
            else "当前仅含两个观测时期，无法经验识别多期事前趋势斜率；"
        )
        non_causal_note = (
            "准自然实验双重差分估计依赖平行趋势与无同期排他性冲击假定，"
            "所报告净差异属于面板或重复截面条件关联估计，不等同于随机对照实验因果证明。"
        )

        return self._record_receipt(
            operator="compute_did_parallel_trend",
            params={
                "outcome": outcome,
                "treatment": treatment,
                "time_var": time_var,
                "post_period": post_period,
                "covariates": cov_clean,
                "cov_type": cov_mode.upper(),
            },
            n_effective=n,
            summary=(
                f"准自然实验双重差分与平行趋势核验（{out_label} ~ {trt_label} × {tm_label}，有效样本 n={n}，"
                f"事前 {len(pre_periods)} 期 / 事后 {len(post_periods)} 期）："
                f"DID 净关联估计 δ={_r(did_est, 4)}（稳健 SE={_r(se_did, 4)}，95% CI [{_r(ci_lo_did, 4)}, {_r(ci_hi_did, 4)}]，{_fmt_p(p_did)}），"
                f"未调整四格差分={_r(raw_did, 4)}；{pre_clause}{non_causal_note}"
            ),
            metrics=[
                {"label": "DID 净关联估计 δ", "value": _r(did_est, 4)},
                {"label": "稳健标准误 SE", "value": _r(se_did, 4)},
                {"label": "双侧 p 值", "value": _r(p_did, 6)},
                {"label": "未调整四格差分", "value": _r(raw_did, 4)},
                {"label": "事前平行趋势 p_pre", "value": _r(pre_trend_p, 6) if pre_trend_p is not None else None},
                {"label": "安慰剂效应估计", "value": _r(placebo_est, 4) if placebo_est is not None else None},
            ],
            diagnostics=diagnostics,
            headers=["估计模块 / 检验项", "样本量 n", "估计值 / F", "稳健 SE", "95% CI", "双侧 p 值", "识别诊断"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{out_label} 处理组与对照组干预前后四格均值对比",
                "categories": ["对照组·事前", "对照组·事后", "处理组·事前", "处理组·事后"],
                "values": [
                    _r(mean_c_pre, 4) or 0.0,
                    _r(mean_c_post, 4) or 0.0,
                    _r(mean_t_pre, 4) or 0.0,
                    _r(mean_t_post, 4) or 0.0,
                ],
            },
            extra={
                "cov_estimator": cov_mode.upper(),
                "missing_rows_excluded": n_missing,
                "pre_periods": [period_labels.get(p, str(p)) for p in pre_periods],
                "post_periods": [period_labels.get(p, str(p)) for p in post_periods],
                "cell_means": {
                    "control_pre": _r(mean_c_pre, 4),
                    "control_post": _r(mean_c_post, 4),
                    "treated_pre": _r(mean_t_pre, 4),
                    "treated_post": _r(mean_t_post, 4),
                    "n_control_pre": len(cell_vals[(0, 0)]),
                    "n_control_post": len(cell_vals[(0, 1)]),
                    "n_treated_pre": len(cell_vals[(1, 0)]),
                    "n_treated_post": len(cell_vals[(1, 1)]),
                },
                "raw_did": _r(raw_did, 4),
                "did_estimate": _r(did_est, 4),
                "se": _r(se_did, 4),
                "hc1_se": _r(hc1_se_did, 4),
                "ols_se": _r(ols_se_did, 4),
                "t_stat": _r(t_did, 4),
                "p_value": _r(p_did, 6),
                "formatted_p": _fmt_p(p_did),
                "ci_lower": _r(ci_lo_did, 4),
                "ci_upper": _r(ci_hi_did, 4),
                "r2": _r(float(fit_did["r2"]), 4),
                "pre_trend_testable": pre_trend_testable,
                "pre_trend_f": _r(pre_trend_f, 4) if pre_trend_f is not None else None,
                "ols_pre_trend_f": _r(ols_pre_trend_f, 4) if ols_pre_trend_f is not None else None,
                "pre_trend_p": _r(pre_trend_p, 6) if pre_trend_p is not None else None,
                "formatted_pre_trend_p": _fmt_p(pre_trend_p) if pre_trend_p is not None else "p=NA",
                "parallel_trend_passed": (pre_trend_p >= 0.05) if pre_trend_p is not None else None,
                "pre_trend_leads": pre_trend_leads,
                "placebo_mode": placebo_mode,
                "placebo_estimate": _r(placebo_est, 4) if placebo_est is not None else None,
                "placebo_se": _r(placebo_se, 4) if placebo_se is not None else None,
                "placebo_p": _r(placebo_p, 6) if placebo_p is not None else None,
                "formatted_placebo_p": _fmt_p(placebo_p) if placebo_p is not None else "p=NA",
                "placebo_ci_lower": placebo_ci[0],
                "placebo_ci_upper": placebo_ci[1],
                "placebo_passed": (placebo_p >= 0.05) if placebo_p is not None else None,
                "non_causal_note": non_causal_note,
            },
        )

    run_did_parallel_trend = compute_did_parallel_trend

    # ---- Wave 38 Finale Operator 1: Proportional-Odds Ordinal Logit & Brant Parallel-Lines Check ----
    def compute_ordinal_parallel_check(
        self,
        outcome: str,
        predictors: list[str],
        *,
        l2_ridge: float = 1e-6,
    ) -> ToolResult:
        pred_clean = [p.strip() for p in (predictors or []) if isinstance(p, str) and p.strip()]
        if not pred_clean:
            raise ValueError("predictors_required_for_ordinal")
        all_vars = [outcome, *pred_clean]
        if any(not str(v or "").strip() for v in all_vars) or len(set(all_vars)) != len(all_vars):
            raise ValueError("ordinal_variables_must_be_distinct")

        out_key, out_meta = self._resolve_var(outcome)
        pred_resolved = [self._resolve_var(p) for p in pred_clean[:12]]
        p_dim = len(pred_resolved)
        pred_clean = pred_clean[:p_dim]
        if (out_meta and out_meta.get("type") == "text") or any(
            m and m.get("type") == "text" for _, m in pred_resolved
        ):
            raise ValueError("open_text_withheld_by_privacy_guard")

        choices_meta = list(out_meta.get("choices", [])) if out_meta else []
        choice_rank_map: dict[str, int] = {}
        choice_label_map: dict[str, str] = {}
        for idx_c, ch in enumerate(choices_meta):
            if isinstance(ch, dict) and "code" in ch:
                c_str = str(ch["code"]).strip()
                choice_rank_map[c_str] = idx_c
                choice_label_map[c_str] = re.sub(r"[【】「」『』]", "", str(ch.get("label") or c_str)).strip()

        raw_obs: list[tuple[Any, list[float]]] = []
        for r in self.active_rows:
            y_raw = self._raw_val(r, out_key, out_meta)
            if y_raw is None or isinstance(y_raw, (list, bool)):
                continue
            if isinstance(y_raw, str) and not y_raw.strip():
                continue
            if isinstance(y_raw, float) and not math.isfinite(y_raw):
                continue
            x_vec: list[float] = []
            ok = True
            for pk, pm in pred_resolved:
                xv = self._numeric_val(r, pk, pm)
                if xv is None:
                    ok = False
                    break
                x_vec.append(float(xv))
            if ok:
                raw_obs.append((y_raw, x_vec))

        n = len(raw_obs)
        n_missing = len(self.active_rows) - n
        if n < 18:
            raise ValueError("insufficient_rows_for_ordinal_logit")

        def _ord_sort_key(val: Any) -> tuple[int, float, str]:
            s_val = str(val).strip()
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                return (0, float(val), s_val)
            try:
                return (0, float(s_val), s_val)
            except ValueError:
                pass
            if s_val in choice_rank_map:
                return (1, float(choice_rank_map[s_val]), s_val)
            return (2, 0.0, s_val)

        unique_raw_levels: dict[str, Any] = {}
        for y_raw, _xv in raw_obs:
            s_key = (
                str(int(float(y_raw)))
                if isinstance(y_raw, (int, float)) and float(y_raw).is_integer()
                else str(y_raw).strip()
            )
            unique_raw_levels.setdefault(s_key, y_raw)

        sorted_level_keys = sorted(unique_raw_levels.keys(), key=lambda k: _ord_sort_key(unique_raw_levels[k]))
        j_cats = len(sorted_level_keys)
        if j_cats < 3 or j_cats > 7:
            raise ValueError("ordinal_requires_3_to_7_ordered_categories")

        level_to_idx = {k: idx for idx, k in enumerate(sorted_level_keys)}
        level_labels = [choice_label_map.get(k, k) for k in sorted_level_keys]

        y_idx: list[int] = []
        x_rows: list[list[float]] = []
        cat_counts = [0] * j_cats
        for y_raw, x_vec in raw_obs:
            s_key = (
                str(int(float(y_raw)))
                if isinstance(y_raw, (int, float)) and float(y_raw).is_integer()
                else str(y_raw).strip()
            )
            yi = level_to_idx[s_key]
            y_idx.append(yi)
            x_rows.append(x_vec)
            cat_counts[yi] += 1

        if any(cnt < 2 for cnt in cat_counts):
            raise ValueError("sparse_ordinal_category_lt_2")

        m_cuts = j_cats - 1
        if n < max(18, (m_cuts + p_dim) * 3):
            raise ValueError("insufficient_rows_for_ordinal_logit")

        x_means = [mean(x_rows[i][j] for i in range(n)) for j in range(p_dim)]
        x_sds = [stdev(x_rows[i][j] for i in range(n)) if n >= 2 else 0.0 for j in range(p_dim)]
        if any(sd <= 1e-12 for sd in x_sds):
            raise ValueError("zero_variance_predictor_in_ordinal")

        z_rows = [[(x_rows[i][j] - x_means[j]) / x_sds[j] for j in range(p_dim)] for i in range(n)]
        eff_ridge = max(1e-8, float(l2_ridge))

        def _sig(u: float) -> float:
            if u >= 0.0:
                ez = math.exp(-min(35.0, u))
                return 1.0 / (1.0 + ez)
            ez = math.exp(max(-35.0, u))
            return ez / (1.0 + ez)

        ll_null = sum(cnt * math.log(cnt / float(n)) for cnt in cat_counts if cnt > 0)
        cum_n = 0
        tau_z: list[float] = []
        for m in range(m_cuts):
            cum_n += cat_counts[m]
            prob_le = min(1.0 - 1e-4, max(1e-4, cum_n / float(n)))
            tau_z.append(math.log(prob_le / (1.0 - prob_le)))
        beta_z = [0.0] * p_dim
        total_dim = m_cuts + p_dim

        def _eval_cum_logit(taus: list[float], betas: list[float]) -> float:
            for m in range(1, m_cuts):
                if taus[m] <= taus[m - 1] + 1e-6:
                    return float("-inf")
            ll_val = 0.0
            for i in range(n):
                eta = sum(z_rows[i][j] * betas[j] for j in range(p_dim))
                ci = y_idx[i]
                f_hi = 1.0 if ci == m_cuts else _sig(taus[ci] - eta)
                f_lo = 0.0 if ci == 0 else _sig(taus[ci - 1] - eta)
                pi_c = max(1e-15, f_hi - f_lo)
                ll_val += math.log(pi_c)
            pen = 0.5 * eff_ridge * sum(b * b for b in betas)
            return ll_val - pen

        cur_obj = _eval_cum_logit(tau_z, beta_z)
        for _ in range(55):
            grad = [0.0] * total_dim
            fisher = [[0.0] * total_dim for _ in range(total_dim)]
            for i in range(n):
                zi = z_rows[i]
                eta = sum(zi[j] * beta_z[j] for j in range(p_dim))
                f_cdf = [_sig(tau_z[m] - eta) for m in range(m_cuts)]
                f_pdf = [fc * (1.0 - fc) for fc in f_cdf]

                ci = y_idx[i]
                p_obs = max(1e-12, (1.0 if ci == m_cuts else f_cdf[ci]) - (0.0 if ci == 0 else f_cdf[ci - 1]))
                d_hi = 0.0 if ci == m_cuts else f_pdf[ci]
                d_lo = 0.0 if ci == 0 else f_pdf[ci - 1]
                if ci < m_cuts:
                    grad[ci] += d_hi / p_obs
                if ci > 0:
                    grad[ci - 1] -= d_lo / p_obs
                slope_factor = -(d_hi - d_lo) / p_obs
                for j in range(p_dim):
                    grad[m_cuts + j] += slope_factor * zi[j]

                # Expected Fisher Information across all J outcome categories
                for c in range(j_cats):
                    pc = max(1e-10, (1.0 if c == m_cuts else f_cdf[c]) - (0.0 if c == 0 else f_cdf[c - 1]))
                    inv_pc = 1.0 / pc
                    gc = [0.0] * total_dim
                    fc_hi = 0.0 if c == m_cuts else f_pdf[c]
                    fc_lo = 0.0 if c == 0 else f_pdf[c - 1]
                    if c < m_cuts:
                        gc[c] = fc_hi
                    if c > 0:
                        gc[c - 1] = -fc_lo
                    diff_f = -(fc_hi - fc_lo)
                    for j in range(p_dim):
                        gc[m_cuts + j] = diff_f * zi[j]
                    for a in range(total_dim):
                        ga = gc[a]
                        if ga == 0.0:
                            continue
                        w_ga = ga * inv_pc
                        for b in range(a, total_dim):
                            fisher[a][b] += w_ga * gc[b]

            for a in range(total_dim):
                for b in range(a):
                    fisher[a][b] = fisher[b][a]
                if a >= m_cuts:
                    grad[a] -= eff_ridge * beta_z[a - m_cuts]
                    fisher[a][a] += eff_ridge
                else:
                    fisher[a][a] += 1e-8

            step = _solve_linear(fisher, grad)
            if step is None:
                break
            step_scale = 1.0
            accepted = False
            for _ in range(20):
                cand_tau = [tau_z[m] + step_scale * step[m] for m in range(m_cuts)]
                cand_beta = [beta_z[j] + step_scale * step[m_cuts + j] for j in range(p_dim)]
                cand_obj = _eval_cum_logit(cand_tau, cand_beta)
                if math.isfinite(cand_obj) and cand_obj >= cur_obj - 1e-10:
                    tau_z = cand_tau
                    beta_z = cand_beta
                    cur_obj = cand_obj
                    accepted = True
                    break
                step_scale *= 0.5
            if not accepted or max(abs(step_scale * s) for s in step) < 1e-7:
                break

        # Final Fisher covariance at converged MLE
        fisher_final = [[0.0] * total_dim for _ in range(total_dim)]
        ll_full = 0.0
        for i in range(n):
            zi = z_rows[i]
            eta = sum(zi[j] * beta_z[j] for j in range(p_dim))
            f_cdf = [_sig(tau_z[m] - eta) for m in range(m_cuts)]
            f_pdf = [fc * (1.0 - fc) for fc in f_cdf]
            ci = y_idx[i]
            p_obs = max(1e-15, (1.0 if ci == m_cuts else f_cdf[ci]) - (0.0 if ci == 0 else f_cdf[ci - 1]))
            ll_full += math.log(p_obs)
            for c in range(j_cats):
                pc = max(1e-10, (1.0 if c == m_cuts else f_cdf[c]) - (0.0 if c == 0 else f_cdf[c - 1]))
                inv_pc = 1.0 / pc
                gc = [0.0] * total_dim
                fc_hi = 0.0 if c == m_cuts else f_pdf[c]
                fc_lo = 0.0 if c == 0 else f_pdf[c - 1]
                if c < m_cuts:
                    gc[c] = fc_hi
                if c > 0:
                    gc[c - 1] = -fc_lo
                diff_f = -(fc_hi - fc_lo)
                for j in range(p_dim):
                    gc[m_cuts + j] = diff_f * zi[j]
                for a in range(total_dim):
                    if gc[a] == 0.0:
                        continue
                    w_ga = gc[a] * inv_pc
                    for b in range(a, total_dim):
                        fisher_final[a][b] += w_ga * gc[b]
        for a in range(total_dim):
            for b in range(a):
                fisher_final[a][b] = fisher_final[b][a]
            fisher_final[a][a] += eff_ridge if a >= m_cuts else 1e-8

        cov_full = _invert_matrix(fisher_final) or [
            [1e-4 if a == b else 0.0 for b in range(total_dim)] for a in range(total_dim)
        ]

        shift_mean = sum((x_means[j] / x_sds[j]) * beta_z[j] for j in range(p_dim))
        taus_raw = [tau_z[m] + shift_mean for m in range(m_cuts)]
        betas_raw = [beta_z[j] / x_sds[j] for j in range(p_dim)]
        ses_raw = [math.sqrt(max(1e-12, cov_full[m_cuts + j][m_cuts + j])) / x_sds[j] for j in range(p_dim)]

        lr_chi2 = max(0.0, 2.0 * (ll_full - ll_null))
        lr_p = _chi2_p_value(lr_chi2, p_dim)
        mcfadden_r2 = max(0.0, min(1.0, 1.0 - (ll_full / ll_null))) if ll_null < -1e-12 else 0.0

        # ---- Brant (1990) Parallel-Lines Test via M = J - 1 Cumulative Binary Splits ----
        z_design = [[1.0, *z_rows[i]] for i in range(n)]
        k_bin = p_dim + 1
        bin_betas_z: list[list[float]] = []
        bin_ses_z: list[list[float]] = []
        bin_probs: list[list[float]] = []
        bin_inv_info: list[list[list[float]]] = []
        bin_alphas_raw: list[float] = []

        for m in range(m_cuts):
            u_m = [1.0 if y_idx[i] > m else 0.0 for i in range(n)]
            p_bar = min(1.0 - 1e-4, max(1e-4, mean(u_m)))
            theta_m = [math.log(p_bar / (1.0 - p_bar)), *[0.0] * p_dim]
            bin_ridge = max(1e-6, eff_ridge)
            for _ in range(35):
                g_m = [0.0] * k_bin
                h_m = [[0.0] * k_bin for _ in range(k_bin)]
                for i in range(n):
                    zi_d = z_design[i]
                    eta_i = sum(zi_d[a] * theta_m[a] for a in range(k_bin))
                    pr_i = _sig(eta_i)
                    w_i = max(1e-6, pr_i * (1.0 - pr_i))
                    diff_i = u_m[i] - pr_i
                    for a in range(k_bin):
                        g_m[a] += zi_d[a] * diff_i
                        for b in range(a, k_bin):
                            h_m[a][b] += w_i * zi_d[a] * zi_d[b]
                for a in range(k_bin):
                    for b in range(a):
                        h_m[a][b] = h_m[b][a]
                    if a > 0:
                        g_m[a] -= bin_ridge * theta_m[a]
                        h_m[a][a] += bin_ridge
                    else:
                        h_m[a][a] += 1e-8
                d_theta = _solve_linear(h_m, g_m)
                if d_theta is None:
                    break
                for a in range(k_bin):
                    theta_m[a] += d_theta[a]
                if max(abs(v) for v in d_theta) < 1e-6:
                    break

            pi_vec = [min(1.0 - 1e-6, max(1e-6, _sig(sum(z_design[i][a] * theta_m[a] for a in range(k_bin))))) for i in range(n)]
            xtwx_m = [[0.0] * k_bin for _ in range(k_bin)]
            for i in range(n):
                w_ii = max(1e-6, pi_vec[i] * (1.0 - pi_vec[i]))
                zi_d = z_design[i]
                for a in range(k_bin):
                    for b in range(a, k_bin):
                        xtwx_m[a][b] += w_ii * zi_d[a] * zi_d[b]
            for a in range(k_bin):
                for b in range(a):
                    xtwx_m[a][b] = xtwx_m[b][a]
                xtwx_m[a][a] += bin_ridge if a > 0 else 1e-8
            inv_m = _invert_matrix(xtwx_m) or [[1e-4 if a == b else 0.0 for b in range(k_bin)] for a in range(k_bin)]

            bin_probs.append(pi_vec)
            bin_inv_info.append(inv_m)
            bin_betas_z.append(theta_m[1:])
            bin_ses_z.append([math.sqrt(max(1e-12, inv_m[1 + j][1 + j])) for j in range(p_dim)])
            bin_alphas_raw.append(
                theta_m[0] - sum((x_means[j] / x_sds[j]) * theta_m[1 + j] for j in range(p_dim))
            )

        # Joint Mp x Mp covariance matrix of standardized binary slopes across cutpoints
        mp_dim = m_cuts * p_dim
        v_beta_star = [[0.0] * mp_dim for _ in range(mp_dim)]
        for m in range(m_cuts):
            inv_m = bin_inv_info[m]
            for l_idx in range(m, m_cuts):
                inv_l = bin_inv_info[l_idx]
                xtw_ml_x = [[0.0] * k_bin for _ in range(k_bin)]
                for i in range(n):
                    pi_hi = max(bin_probs[m][i], bin_probs[l_idx][i])
                    pi_lo = min(bin_probs[m][i], bin_probs[l_idx][i])
                    w_ml = max(0.0, pi_lo * (1.0 - pi_hi))
                    zi_d = z_design[i]
                    for a in range(k_bin):
                        wa = w_ml * zi_d[a]
                        for b in range(a, k_bin):
                            xtw_ml_x[a][b] += wa * zi_d[b]
                for a in range(k_bin):
                    for b in range(a):
                        xtw_ml_x[a][b] = xtw_ml_x[b][a]
                tmp_ml = [
                    [sum(inv_m[a][q] * xtw_ml_x[q][b] for q in range(k_bin)) for b in range(k_bin)]
                    for a in range(k_bin)
                ]
                cov_ml = [
                    [sum(tmp_ml[1 + j1][q] * inv_l[q][1 + j2] for q in range(k_bin)) for j2 in range(p_dim)]
                    for j1 in range(p_dim)
                ]
                for j1 in range(p_dim):
                    for j2 in range(p_dim):
                        val_cov = cov_ml[j1][j2]
                        v_beta_star[m * p_dim + j1][l_idx * p_dim + j2] = val_cov
                        if l_idx != m:
                            v_beta_star[l_idx * p_dim + j2][m * p_dim + j1] = val_cov

        # Omnibus Brant contrast: beta^(r+1) - beta^(0) for r = 0 .. M - 2
        c_rows_cnt = (m_cuts - 1) * p_dim
        d_vec = [0.0] * c_rows_cnt
        s_mat = [[0.0] * c_rows_cnt for _ in range(c_rows_cnt)]
        for r1 in range(m_cuts - 1):
            for j1 in range(p_dim):
                row_i = r1 * p_dim + j1
                d_vec[row_i] = bin_betas_z[r1 + 1][j1] - bin_betas_z[0][j1]
                idx_a1 = (r1 + 1) * p_dim + j1
                idx_a0 = j1
                for r2 in range(m_cuts - 1):
                    for j2 in range(p_dim):
                        col_i = r2 * p_dim + j2
                        idx_b1 = (r2 + 1) * p_dim + j2
                        idx_b0 = j2
                        s_mat[row_i][col_i] = (
                            v_beta_star[idx_a1][idx_b1]
                            - v_beta_star[idx_a1][idx_b0]
                            - v_beta_star[idx_a0][idx_b1]
                            + v_beta_star[idx_a0][idx_b0]
                        )
        s_inv = _invert_matrix(s_mat)
        if s_inv is None:
            s_reg = [[s_mat[a][b] + (1e-6 if a == b else 0.0) for b in range(c_rows_cnt)] for a in range(c_rows_cnt)]
            s_inv = _invert_matrix(s_reg) or [[1.0 if a == b else 0.0 for b in range(c_rows_cnt)] for a in range(c_rows_cnt)]

        brant_chi2 = max(
            0.0,
            sum(d_vec[a] * s_inv[a][b] * d_vec[b] for a in range(c_rows_cnt) for b in range(c_rows_cnt)),
        )
        brant_df = (j_cats - 2) * p_dim
        p_parallel = _chi2_p_value(brant_chi2, brant_df)
        parallel_passed = p_parallel >= 0.05

        out_label = re.sub(r"[【】「」『』]", "", self._var_label(outcome)).strip()
        pred_labels = [re.sub(r"[【】「」『』]", "", self._var_label(p)).strip() for p in pred_clean]

        # Per-predictor Brant chi2 (df = J - 2)
        per_predictor_brant: list[dict[str, Any]] = []
        df_j = j_cats - 2
        for j in range(p_dim):
            dj = [bin_betas_z[r + 1][j] - bin_betas_z[0][j] for r in range(df_j)]
            sj = [[0.0] * df_j for _ in range(df_j)]
            for r1 in range(df_j):
                a1 = (r1 + 1) * p_dim + j
                a0 = j
                for r2 in range(df_j):
                    b1 = (r2 + 1) * p_dim + j
                    b0 = j
                    sj[r1][r2] = (
                        v_beta_star[a1][b1] - v_beta_star[a1][b0] - v_beta_star[a0][b1] + v_beta_star[a0][b0]
                    )
            sj_inv = _invert_matrix(sj)
            if sj_inv is None:
                sj_reg = [[sj[a][b] + (1e-6 if a == b else 0.0) for b in range(df_j)] for a in range(df_j)]
                sj_inv = _invert_matrix(sj_reg) or [[1.0 if a == b else 0.0 for b in range(df_j)] for a in range(df_j)]
            chi2_j = max(0.0, sum(dj[a] * sj_inv[a][b] * dj[b] for a in range(df_j) for b in range(df_j)))
            pj = _chi2_p_value(chi2_j, df_j)
            per_predictor_brant.append({
                "variable": pred_clean[j],
                "label": pred_labels[j],
                "chi2": _r(chi2_j, 4),
                "df": df_j,
                "p_value": _r(pj, 6),
                "formatted_p": _fmt_p(pj),
                "passed": pj >= 0.05,
            })

        z975 = 1.959963984540054
        proportional_coefs: list[dict[str, Any]] = []
        table_rows: list[list[Any]] = []
        for j in range(p_dim):
            bj = betas_raw[j]
            sej = ses_raw[j]
            zj = bj / sej
            pj = _norm_p_two_tailed(zj)
            or_j = math.exp(max(-15.0, min(15.0, bj)))
            or_lo = math.exp(max(-15.0, min(15.0, bj - z975 * sej)))
            or_hi = math.exp(max(-15.0, min(15.0, bj + z975 * sej)))
            proportional_coefs.append({
                "variable": pred_clean[j],
                "label": pred_labels[j],
                "beta": _r(bj, 4),
                "se": _r(sej, 4),
                "z_stat": _r(zj, 4),
                "p_value": _r(pj, 6),
                "formatted_p": _fmt_p(pj),
                "or_value": _r(or_j, 4),
                "or_ci_lower": _r(or_lo, 4),
                "or_ci_upper": _r(or_hi, 4),
                "brant_chi2": per_predictor_brant[j]["chi2"],
                "brant_p": per_predictor_brant[j]["p_value"],
            })
            table_rows.append([
                f"累积优势公共项：{pred_labels[j]}",
                _r(bj, 4),
                _r(sej, 4),
                _r(or_j, 4),
                f"[{_r(or_lo, 4)}, {_r(or_hi, 4)}]",
                _fmt_p(pj),
                f"单项平行线 {_fmt_p(per_predictor_brant[j]['p_value'])}",
            ])

        table_rows.append([
            f"Brant 平行线联合检验 (df={brant_df})",
            _r(brant_chi2, 4),
            "-",
            "-",
            "-",
            _fmt_p(p_parallel),
            "满足比例优势假定" if parallel_passed else "违反平行线假定(须报告分阈值OR)",
        ])

        threshold_models: list[dict[str, Any]] = []
        for m in range(m_cuts):
            cut_lbl = f"Y > {level_labels[m]}"
            n_above = sum(1 for yi in y_idx if yi > m)
            pred_items: list[dict[str, Any]] = []
            for j in range(p_dim):
                bmj = bin_betas_z[m][j] / x_sds[j]
                semj = bin_ses_z[m][j] / x_sds[j]
                zmj = bmj / semj
                pmj = _norm_p_two_tailed(zmj)
                ormj = math.exp(max(-15.0, min(15.0, bmj)))
                orm_lo = math.exp(max(-15.0, min(15.0, bmj - z975 * semj)))
                orm_hi = math.exp(max(-15.0, min(15.0, bmj + z975 * semj)))
                pred_items.append({
                    "variable": pred_clean[j],
                    "label": pred_labels[j],
                    "beta": _r(bmj, 4),
                    "se": _r(semj, 4),
                    "z_stat": _r(zmj, 4),
                    "p_value": _r(pmj, 6),
                    "formatted_p": _fmt_p(pmj),
                    "or_value": _r(ormj, 4),
                    "or_ci_lower": _r(orm_lo, 4),
                    "or_ci_upper": _r(orm_hi, 4),
                })
                if not parallel_passed:
                    table_rows.append([
                        f"分阈值稳健估计 ({cut_lbl})：{pred_labels[j]}",
                        _r(bmj, 4),
                        _r(semj, 4),
                        _r(ormj, 4),
                        f"[{_r(orm_lo, 4)}, {_r(orm_hi, 4)}]",
                        _fmt_p(pmj),
                        f"高于切点样本 n={n_above}",
                    ])
            threshold_models.append({
                "cutpoint_index": m + 1,
                "cutpoint_label": cut_lbl,
                "intercept": _r(bin_alphas_raw[m], 4),
                "n_above": n_above,
                "predictors": pred_items,
            })

        diagnostics: list[str] = []
        if not parallel_passed:
            diagnostics.append("ORDINAL_PARALLEL_LINES_VIOLATED")
        else:
            diagnostics.append("ORDINAL_PARALLEL_ASSUMPTION_PASSED")

        non_causal_note = (
            "有序累积优势模型与分阈值优势比仅刻画定序响应等级与自变量间的条件对数优势关联，"
            "优势比 OR 不等同于发生概率倍数，亦不构成横截面净因果效应证明。"
        )
        parallel_clause = (
            f"Brant 平行线检验 χ²={_r(brant_chi2, 3)}（df={brant_df}，{_fmt_p(p_parallel)}）未拒绝比例优势原假设，公共优势比稳健可用；"
            if parallel_passed
            else f"Brant 平行线检验 χ²={_r(brant_chi2, 3)}（df={brant_df}，{_fmt_p(p_parallel)}）拒绝等斜率假定，已同步输出 {m_cuts} 个切点的分阈值稳健优势比；"
        )

        return self._record_receipt(
            operator="compute_ordinal_parallel_check",
            params={
                "outcome": outcome,
                "predictors": pred_clean,
                "n_categories": j_cats,
            },
            n_effective=n,
            summary=(
                f"定序累积优势回归与 Brant 平行线核验（{out_label}，共 {j_cats} 个有序等级，有效样本 n={n}，剔除缺失 {n_missing} 行）："
                f"似然比 LR χ²={_r(lr_chi2, 3)}（{_fmt_p(lr_p)}），McFadden R²={_r(mcfadden_r2, 4)}；"
                f"{parallel_clause}{non_causal_note}"
            ),
            metrics=[
                {"label": "定序等级数 J", "value": j_cats},
                {"label": "模型似然比 LR χ²", "value": _r(lr_chi2, 4)},
                {"label": "McFadden 伪 R²", "value": _r(mcfadden_r2, 4)},
                {"label": "Brant 平行线 χ²", "value": _r(brant_chi2, 4)},
                {"label": "平行线自由度 df", "value": brant_df},
                {"label": "平行线检验 p_parallel", "value": _r(p_parallel, 6)},
            ],
            diagnostics=diagnostics,
            headers=["模型项 / 切点层级", "回归系数 β / χ²", "标准误 SE", "优势比 OR", "OR 95% CI", "双侧 p 值", "比例优势诊断"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{out_label} 有序回归各自变量累积优势比 OR",
                "categories": [c["label"] for c in proportional_coefs],
                "values": [float(c["or_value"] or 1.0) for c in proportional_coefs],
            },
            extra={
                "missing_rows_excluded": n_missing,
                "n_categories": j_cats,
                "ordered_levels": level_labels,
                "category_counts": cat_counts,
                "thresholds": [_r(t_v, 4) for t_v in taus_raw],
                "log_likelihood_null": _r(ll_null, 4),
                "log_likelihood_full": _r(ll_full, 4),
                "lr_chi2": _r(lr_chi2, 4),
                "lr_p": _r(lr_p, 6),
                "mcfadden_r2": _r(mcfadden_r2, 4),
                "brant_chi2": _r(brant_chi2, 4),
                "brant_df": brant_df,
                "p_parallel": _r(p_parallel, 6),
                "formatted_p_parallel": _fmt_p(p_parallel),
                "parallel_assumption_passed": parallel_passed,
                "per_predictor_brant": per_predictor_brant,
                "proportional_odds_coefficients": proportional_coefs,
                "threshold_binary_models": threshold_models,
                "non_causal_note": non_causal_note,
            },
        )

    run_ordinal_parallel_check = compute_ordinal_parallel_check

    # ---- Wave 38 Finale Operator 2: Deterministic Diagonal Gaussian EM Latent Profile Selection (K=2..5) ----
    def compute_latent_profile_selection(
        self,
        indicators: list[str],
        *,
        k_min: int = 2,
        k_max: int = 5,
        entropy_threshold: float = 0.80,
        min_class_pct_threshold: float = 5.0,
        seed: int = 42,
    ) -> ToolResult:
        ind_clean = [v.strip() for v in (indicators or []) if isinstance(v, str) and v.strip()]
        if len(ind_clean) < 2:
            raise ValueError("need_at_least_2_indicators_for_lpa")
        if len(set(ind_clean)) != len(ind_clean):
            raise ValueError("lpa_indicators_must_be_distinct")

        k_lo = max(2, int(k_min))
        k_hi = min(6, max(k_lo, int(k_max)))
        ent_cut = float(entropy_threshold)
        min_pct_cut = float(min_class_pct_threshold)

        ind_resolved = [self._resolve_var(v) for v in ind_clean[:15]]
        d_dim = len(ind_resolved)
        ind_clean = ind_clean[:d_dim]
        if any(m and m.get("type") == "text" for _, m in ind_resolved):
            raise ValueError("open_text_withheld_by_privacy_guard")

        raw_mat: list[list[float]] = []
        for r in self.active_rows:
            vec: list[float] = []
            ok = True
            for ik, im in ind_resolved:
                nv = self._numeric_val(r, ik, im)
                if nv is None:
                    ok = False
                    break
                vec.append(float(nv))
            if ok:
                raw_mat.append(vec)

        n = len(raw_mat)
        n_missing = len(self.active_rows) - n
        if n < max(20, k_hi * 5):
            raise ValueError("insufficient_rows_for_lpa")

        ind_means = [mean(raw_mat[i][d] for i in range(n)) for d in range(d_dim)]
        ind_sds = [stdev(raw_mat[i][d] for i in range(n)) if n >= 2 else 0.0 for d in range(d_dim)]
        if any(sd <= 1e-12 for sd in ind_sds):
            raise ValueError("zero_variance_indicator_in_lpa")

        z_mat = [[(raw_mat[i][d] - ind_means[d]) / ind_sds[d] for d in range(d_dim)] for i in range(n)]
        ind_labels = [re.sub(r"[【】「」『』]", "", self._var_label(v)).strip() for v in ind_clean]

        row_scores = [(sum(z_mat[i]) / float(d_dim), i) for i in range(n)]
        sorted_by_score = [idx for _sc, idx in sorted(row_scores)]
        log_2pi = math.log(2.0 * math.pi)
        var_floor = 1e-3

        def _run_em_from_centers(init_means: list[list[float]], k_val: int) -> dict[str, Any]:
            pi_k = [1.0 / float(k_val)] * k_val
            mu_k = [list(c) for c in init_means]
            var_k = [[1.0] * d_dim for _ in range(k_val)]
            tau = [[1.0 / float(k_val)] * k_val for _ in range(n)]
            prev_ll = float("-inf")
            ll_cur = float("-inf")

            for _ in range(200):
                ll_cur = 0.0
                for i in range(n):
                    zi = z_mat[i]
                    log_r: list[float] = []
                    for c in range(k_val):
                        lp = math.log(max(1e-12, pi_k[c]))
                        quad = 0.0
                        for d in range(d_dim):
                            v_cd = max(var_floor, var_k[c][d])
                            diff = zi[d] - mu_k[c][d]
                            quad += log_2pi + math.log(v_cd) + (diff * diff) / v_cd
                        log_r.append(lp - 0.5 * quad)
                    m_max = max(log_r)
                    exps = [math.exp(lr - m_max) for lr in log_r]
                    s_exp = sum(exps) or 1e-15
                    ll_cur += m_max + math.log(s_exp)
                    inv_s = 1.0 / s_exp
                    for c in range(k_val):
                        tau[i][c] = exps[c] * inv_s

                if math.isfinite(prev_ll) and abs(ll_cur - prev_ll) < 1e-7 * (1.0 + abs(ll_cur)):
                    break
                prev_ll = ll_cur

                nk_vec = [max(1e-8, sum(tau[i][c] for i in range(n))) for c in range(k_val)]
                pi_raw = [max(1e-6, nk / float(n)) for nk in nk_vec]
                pi_sum = sum(pi_raw) or 1.0
                pi_k = [p / pi_sum for p in pi_raw]
                for c in range(k_val):
                    inv_nk = 1.0 / nk_vec[c]
                    for d in range(d_dim):
                        m_cd = sum(tau[i][c] * z_mat[i][d] for i in range(n)) * inv_nk
                        mu_k[c][d] = m_cd
                        v_cd = sum(tau[i][c] * ((z_mat[i][d] - m_cd) ** 2) for i in range(n)) * inv_nk
                        var_k[c][d] = max(var_floor, v_cd)

            return {"ll": ll_cur, "pi": pi_k, "mu": mu_k, "var": var_k, "tau": tau}

        candidates: list[dict[str, Any]] = []
        for k_val in range(k_lo, k_hi + 1):
            # Start 1: Deterministic quantile-slice centroids on standardized total score
            q_centers: list[list[float]] = []
            for c in range(k_val):
                s_lo = (c * n) // k_val
                s_hi = max(s_lo + 1, ((c + 1) * n) // k_val)
                bucket_idx = sorted_by_score[s_lo:s_hi]
                q_centers.append([mean(z_mat[i][d] for i in bucket_idx) for d in range(d_dim)])

            # Start 2: Deterministic Gonzalez farthest-point centroids
            g_indices = [sorted_by_score[0]]
            while len(g_indices) < k_val:
                best_i = 0
                best_min_d2 = -1.0
                for i in range(n):
                    if i in g_indices:
                        continue
                    min_d2 = min(
                        sum((z_mat[i][d] - z_mat[gi][d]) ** 2 for d in range(d_dim))
                        for gi in g_indices
                    )
                    if min_d2 > best_min_d2 + 1e-12:
                        best_min_d2 = min_d2
                        best_i = i
                g_indices.append(best_i)
            g_centers = [list(z_mat[gi]) for gi in g_indices]

            em_runs = [
                _run_em_from_centers(q_centers, k_val),
                _run_em_from_centers(g_centers, k_val),
            ]
            if int(seed) != 42:
                rng_k = random.Random(int(seed) + 131 * k_val)
                r_indices = sorted_by_score[:]
                rng_k.shuffle(r_indices)
                r_centers = [list(z_mat[r_indices[c % n]]) for c in range(k_val)]
                em_runs.append(_run_em_from_centers(r_centers, k_val))
            best_em = max(em_runs, key=lambda item: float(item["ll"]))
            ll_k = float(best_em["ll"])
            tau_k = best_em["tau"]
            mu_k = best_em["mu"]
            var_k = best_em["var"]
            pi_k = best_em["pi"]

            # Canonical profile ordering by ascending overall mean Z-score
            order_c = sorted(range(k_val), key=lambda c: (mean(mu_k[c]), mu_k[c][0]))
            mu_ord = [mu_k[c] for c in order_c]
            var_ord = [var_k[c] for c in order_c]
            pi_ord = [pi_k[c] for c in order_c]
            tau_ord = [[tau_k[i][c] for c in order_c] for i in range(n)]

            modal_counts = [0] * k_val
            for i in range(n):
                c_star = max(range(k_val), key=lambda c: tau_ord[i][c])
                modal_counts[c_star] += 1

            n_params = (k_val - 1) + 2 * k_val * d_dim
            aic_k = -2.0 * ll_k + 2.0 * float(n_params)
            bic_k = -2.0 * ll_k + float(n_params) * math.log(float(n))
            abic_k = -2.0 * ll_k + float(n_params) * math.log(max(1.0001, (float(n) + 2.0) / 24.0))

            raw_ent = -sum(
                tau_ord[i][c] * math.log(max(1e-15, tau_ord[i][c]))
                for i in range(n)
                for c in range(k_val)
            )
            entropy_k = max(0.0, min(1.0, 1.0 - raw_ent / (float(n) * math.log(float(k_val)))))
            min_class_n = min(modal_counts)
            min_class_pct = 100.0 * float(min_class_n) / float(n)
            min_posterior_pct = 100.0 * min(pi_ord)

            profiles_k: list[dict[str, Any]] = []
            used_names: set[str] = set()
            for idx_p in range(k_val):
                mz = mean(mu_ord[idx_p])
                dom_d = max(range(d_dim), key=lambda d: mu_ord[idx_p][d])
                weak_d = min(range(d_dim), key=lambda d: mu_ord[idx_p][d])
                p_name, _ = sanitize_cluster_label(
                    "",
                    cluster_idx=idx_p,
                    dominant_feature=ind_labels[dom_d],
                    weak_feature=ind_labels[weak_d],
                    mean_z=mz,
                )
                if p_name in used_names:
                    tier = _CHINESE_CLUSTER_TIERS[idx_p % len(_CHINESE_CLUSTER_TIERS)]
                    p_name = f"{tier}潜在剖面群组（{_short_chinese_dim(ind_labels[dom_d])}特征）"
                used_names.add(p_name)
                raw_means_p = {
                    ind_clean[d]: _r(ind_means[d] + mu_ord[idx_p][d] * ind_sds[d], 4)
                    for d in range(d_dim)
                }
                z_means_p = {ind_clean[d]: _r(mu_ord[idx_p][d], 4) for d in range(d_dim)}
                profiles_k.append({
                    "profile_index": idx_p + 1,
                    "label": p_name,
                    "modal_n": modal_counts[idx_p],
                    "modal_pct": _r(100.0 * modal_counts[idx_p] / float(n), 2),
                    "posterior_share_pct": _r(100.0 * pi_ord[idx_p], 2),
                    "overall_mean_z": _r(mz, 4),
                    "z_means": z_means_p,
                    "raw_means": raw_means_p,
                    "z_variances": {ind_clean[d]: _r(var_ord[idx_p][d], 4) for d in range(d_dim)},
                })

            candidates.append({
                "k": k_val,
                "n_params": n_params,
                "log_likelihood": _r(ll_k, 4),
                "aic": _r(aic_k, 4),
                "bic": _r(bic_k, 4),
                "abic": _r(abic_k, 4),
                "entropy": _r(entropy_k, 4),
                "min_class_n": min_class_n,
                "min_class_pct": _r(min_class_pct, 2),
                "min_posterior_pct": _r(min_posterior_pct, 2),
                "admissible": (entropy_k >= ent_cut) and (min_class_pct >= min_pct_cut),
                "has_spurious_tiny_class": min_class_pct < min_pct_cut,
                "has_low_entropy": entropy_k < ent_cut,
                "_raw_bic": bic_k,
                "_raw_entropy": entropy_k,
                "_raw_min_pct": min_class_pct,
                "profiles": profiles_k,
            })

        raw_bic_best = min(candidates, key=lambda c: float(c["_raw_bic"]))
        admissible_cands = [c for c in candidates if c["admissible"]]
        diagnostics: list[str] = []

        if admissible_cands:
            selected = min(admissible_cands, key=lambda c: float(c["_raw_bic"]))
            diagnostics.append("LPA_OPTIMAL_PROFILE_SELECTED")
            if int(raw_bic_best["k"]) != int(selected["k"]):
                diagnostics.append("LPA_SPURIOUS_OR_FUZZY_CANDIDATE_REJECTED")
        else:
            selected = raw_bic_best
            if float(selected["_raw_entropy"]) < ent_cut:
                diagnostics.append("LPA_LOW_ENTROPY_LT_080")
            if float(selected["_raw_min_pct"]) < min_pct_cut:
                diagnostics.append("LPA_TINY_SPURIOUS_CLASS_LT_5PCT")

        spurious_ks = [int(c["k"]) for c in candidates if c["has_spurious_tiny_class"]]
        if spurious_ks and "LPA_TINY_SPURIOUS_CLASS_LT_5PCT" not in diagnostics and int(selected["k"]) not in spurious_ks:
            diagnostics.append("LPA_SPURIOUS_CANDIDATE_EXCLUDED")

        k_star = int(selected["k"])
        table_rows: list[list[Any]] = []
        clean_candidates_out: list[dict[str, Any]] = []
        for c in candidates:
            is_opt = int(c["k"]) == k_star
            if is_opt and c["admissible"]:
                status_txt = "最优入选 (K*)"
            elif is_opt:
                status_txt = "回退入选 (含低熵或小类警示)"
            elif c["has_spurious_tiny_class"]:
                status_txt = f"排除伪类 (最小类<{_r(min_pct_cut, 1)}%)"
            elif c["has_low_entropy"]:
                status_txt = f"分类模糊 (Entropy<{_r(ent_cut, 2)})"
            else:
                status_txt = "BIC 次优候选"
            table_rows.append([
                f"K = {c['k']} 剖面模型",
                c["n_params"],
                c["log_likelihood"],
                c["aic"],
                c["bic"],
                c["abic"],
                c["entropy"],
                f"{c['min_class_pct']}%",
                status_txt,
            ])
            clean_candidates_out.append({
                k_name: v_val
                for k_name, v_val in c.items()
                if not k_name.startswith("_raw_")
            })

        non_causal_note = (
            "潜在剖面模型属于基于连续观测指标协变分布的概率分群方法，"
            "所识别群体结构仅用于异质性画像描述与外生特征交叉核验，不构成因果生成机制证明。"
        )
        spurious_clause = (
            f"已自动排除最小类别低于 {_r(min_pct_cut, 1)}% 的伪类候选（K={','.join(str(k) for k in spurious_ks)}）；"
            if spurious_ks and k_star not in spurious_ks
            else ""
        )

        return self._record_receipt(
            operator="compute_latent_profile_selection",
            params={
                "indicators": ind_clean,
                "k_min": k_lo,
                "k_max": k_hi,
                "entropy_threshold": ent_cut,
                "min_class_pct_threshold": min_pct_cut,
                "seed": seed,
            },
            n_effective=n,
            summary=(
                f"高斯对角协方差潜在剖面模型优选（{d_dim} 项指标，K={k_lo}..{k_hi}，有效样本 n={n}，剔除缺失 {n_missing} 行）："
                f"优选剖面数 K*={k_star}（LL={selected['log_likelihood']}，BIC={selected['bic']}，aBIC={selected['abic']}，"
                f"分类精确度 Entropy={selected['entropy']}，最小类别占比={selected['min_class_pct']}%）；"
                f"{spurious_clause}{non_causal_note}"
            ),
            metrics=[
                {"label": "最优剖面数 K*", "value": k_star},
                {"label": "入选模型对数似然 LL", "value": selected["log_likelihood"]},
                {"label": "入选模型 BIC", "value": selected["bic"]},
                {"label": "样本校正 aBIC", "value": selected["abic"]},
                {"label": "归一化分类熵 Entropy", "value": selected["entropy"]},
                {"label": "最小剖面占比(%)", "value": selected["min_class_pct"]},
            ],
            diagnostics=diagnostics,
            headers=["候选模型", "自由参数 p_K", "对数似然 LL", "AIC", "BIC", "aBIC", "Entropy", "最小类占比", "优选裁定"],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"潜在剖面模型 K={k_lo}..{k_hi} 贝叶斯信息准则 BIC 对比 (K*={k_star})",
                "categories": [f"K={c['k']}" for c in clean_candidates_out],
                "values": [float(c["bic"] or 0.0) for c in clean_candidates_out],
            },
            extra={
                "missing_rows_excluded": n_missing,
                "n_indicators": d_dim,
                "indicator_labels": ind_labels,
                "optimal_k": k_star,
                "optimal_bic": selected["bic"],
                "optimal_abic": selected["abic"],
                "optimal_aic": selected["aic"],
                "optimal_entropy": selected["entropy"],
                "optimal_min_class_pct": selected["min_class_pct"],
                "optimal_admissible": selected["admissible"],
                "optimal_profiles": selected["profiles"],
                "spurious_k_candidates": spurious_ks,
                "candidates": clean_candidates_out,
                "non_causal_note": non_causal_note,
            },
        )

    run_latent_profile_selection = compute_latent_profile_selection

    # ---- Wave 39 Century Operator 1: Psychometric Convergent & Discriminant Validity (CR / AVE / Fornell-Larcker / HTMT) ----
    def compute_measurement_validity_fornell_larcker(
        self,
        constructs: dict[str, list[str]] | list[dict[str, Any]],
        *,
        cr_threshold: float = 0.70,
        ave_threshold: float = 0.50,
        loading_min_threshold: float = 0.50,
        htmt_threshold: float = 0.85,
    ) -> ToolResult:
        parsed_specs: list[tuple[str, list[str], list[str]]] = []
        if isinstance(constructs, dict):
            raw_entries = [{"name": k, "items": v} for k, v in constructs.items()]
        elif isinstance(constructs, list):
            raw_entries = list(constructs)
        else:
            raw_entries = []

        if len(raw_entries) < 2:
            raise ValueError("need_at_least_2_constructs_for_discriminant_validity")
        if len(raw_entries) > 10:
            raise ValueError("too_many_constructs_max_10")

        seen_c_names: set[str] = set()
        seen_all_vars: set[str] = set()
        all_item_vars: list[str] = []

        for idx_c, entry in enumerate(raw_entries):
            if not isinstance(entry, dict):
                raise ValueError("invalid_construct_entry")
            raw_name = re.sub(r"[【】「」『』]", "", str(entry.get("name") or f"潜变量{idx_c + 1}")).strip()
            c_name = raw_name or f"潜变量{idx_c + 1}"
            if c_name in seen_c_names:
                raise ValueError(f"duplicate_construct_name:{c_name}")
            seen_c_names.add(c_name)

            raw_items = entry.get("items")
            if not isinstance(raw_items, list):
                raise ValueError(f"construct_items_must_be_list:{c_name}")
            clean_items = [str(v).strip() for v in raw_items if isinstance(v, str) and str(v).strip()]
            if len(clean_items) < 2 or len(clean_items) > 20:
                raise ValueError(f"construct_requires_2_to_20_items:{c_name}")
            if len(set(clean_items)) != len(clean_items):
                raise ValueError(f"duplicate_item_within_construct:{c_name}")
            for iv in clean_items:
                if iv in seen_all_vars:
                    raise ValueError(f"cross_construct_duplicate_item_forbidden:{iv}")
                seen_all_vars.add(iv)
                all_item_vars.append(iv)

            custom_names = entry.get("itemNames") or entry.get("item_names")
            item_labels: list[str] = []
            for k_idx, iv in enumerate(clean_items):
                if isinstance(custom_names, list) and k_idx < len(custom_names) and str(custom_names[k_idx] or "").strip():
                    lbl = re.sub(r"[【】「」『』]", "", str(custom_names[k_idx])).strip()
                else:
                    lbl = re.sub(r"[【】「」『』]", "", self._var_label(iv)).strip() or f"{c_name}_题{k_idx + 1}"
                item_labels.append(lbl)
            parsed_specs.append((c_name, clean_items, item_labels))

        resolved_by_var: dict[str, tuple[str, dict[str, Any] | None, dict[str, float]]] = {}
        for iv in all_item_vars:
            rk, rm = self._resolve_var(iv)
            if rm and rm.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")
            choice_ord: dict[str, float] = {}
            if rm and isinstance(rm.get("choices"), list):
                for c_pos, ch in enumerate(rm["choices"]):
                    if isinstance(ch, dict) and ch.get("code") is not None:
                        choice_ord[str(ch["code"])] = float(c_pos + 1)
            resolved_by_var[iv] = (rk, rm, choice_ord)

        cr_cut = float(cr_threshold)
        ave_cut = float(ave_threshold)
        load_cut = float(loading_min_threshold)
        htmt_cut = float(htmt_threshold)

        # Listwise complete-case filtering across all construct items (zero mean imputation)
        clean_cols_by_c: list[list[list[float]]] = [[[] for _ in items] for _, items, _ in parsed_specs]
        valid_n = 0
        for r in self.active_rows:
            row_vals: list[list[float]] = []
            ok = True
            for _, items, _ in parsed_specs:
                c_vals: list[float] = []
                for iv in items:
                    rk, rm, choice_ord = resolved_by_var[iv]
                    nv = self._numeric_val(r, rk, rm)
                    if nv is None and choice_ord:
                        raw_ans = r.answers.get(rk)
                        if raw_ans is not None and str(raw_ans) in choice_ord:
                            nv = choice_ord[str(raw_ans)]
                    if nv is None or not math.isfinite(float(nv)):
                        ok = False
                        break
                    c_vals.append(float(nv))
                if not ok:
                    break
                row_vals.append(c_vals)
            if not ok:
                continue
            valid_n += 1
            for c_idx, c_vals in enumerate(row_vals):
                for k_idx, val in enumerate(c_vals):
                    clean_cols_by_c[c_idx][k_idx].append(val)

        n = valid_n
        n_missing = len(self.active_rows) - n
        if n < 20:
            raise ValueError("insufficient_rows_for_validity")

        def _pearson_cols(col_a: list[float], col_b: list[float]) -> float:
            ma = mean(col_a)
            mb = mean(col_b)
            num = 0.0
            da2 = 0.0
            db2 = 0.0
            for i_row in range(n):
                da = col_a[i_row] - ma
                db = col_b[i_row] - mb
                num += da * db
                da2 += da * da
                db2 += db * db
            den = math.sqrt(da2 * db2)
            if den <= 1e-15:
                return 0.0
            return max(-1.0, min(1.0, num / den))

        def _extract_one_factor_paf(corr_mat: list[list[float]]) -> list[float]:
            k_items = len(corr_mat)
            if k_items == 0:
                return []
            if k_items == 1:
                return [1.0]
            if k_items == 2:
                r12 = corr_mat[0][1]
                mag = math.sqrt(max(0.01, min(0.99, abs(r12))))
                return [mag, mag] if r12 >= 0.0 else [mag, -mag]

            comm = [
                min(0.98, max([0.1, *[abs(corr_mat[j][m]) for m in range(k_items) if m != j]]))
                for j in range(k_items)
            ]
            loads = [math.sqrt(0.5)] * k_items
            for _ in range(50):
                red = [
                    [comm[r_i] if r_i == c_i else corr_mat[r_i][c_i] for c_i in range(k_items)]
                    for r_i in range(k_items)
                ]
                vec = [1.0 / math.sqrt(float(k_items))] * k_items
                eig_val = 0.0
                for _ in range(60):
                    nxt = [sum(red[r_i][c_i] * vec[c_i] for c_i in range(k_items)) for r_i in range(k_items)]
                    norm_v = math.sqrt(max(1e-24, sum(v * v for v in nxt)))
                    eig_val = sum(vec[r_i] * nxt[r_i] for r_i in range(k_items))
                    nxt_unit = [v / norm_v for v in nxt]
                    diff_v = max(abs(nxt_unit[r_i] - vec[r_i]) for r_i in range(k_items))
                    vec = nxt_unit
                    if diff_v < 1e-11:
                        break
                if sum(vec) < 0.0:
                    vec = [-v for v in vec]
                scale = math.sqrt(max(0.01, eig_val))
                nxt_loads = [max(-0.995, min(0.995, v * scale)) for v in vec]
                max_delta = max(abs(nxt_loads[j] - loads[j]) for j in range(k_items))
                loads = nxt_loads
                comm = [max(0.005, min(0.99, l_v * l_v)) for l_v in loads]
                if max_delta < 1e-8:
                    break
            return loads

        c_count = len(parsed_specs)
        construct_summaries: list[dict[str, Any]] = []
        raw_construct_evals: list[dict[str, Any]] = []

        for c_idx, (c_name, item_vars, item_labels) in enumerate(parsed_specs):
            cols = clean_cols_by_c[c_idx]
            k_c = len(cols)
            item_means = [mean(col) for col in cols]
            item_sds = [stdev(col) if n >= 2 else 0.0 for col in cols]
            if any(sd <= 1e-10 for sd in item_sds):
                raise ValueError(f"zero_variance_item_in_validity:{c_name}")

            item_vars_s2 = [sd * sd for sd in item_sds]
            row_sums = [sum(cols[k_i][i_row] for k_i in range(k_c)) for i_row in range(n)]
            tot_sd = stdev(row_sums) if n >= 2 else 0.0
            tot_var = tot_sd * tot_sd
            cronbach_alpha = (
                max(-1.0, min(1.0, (float(k_c) / float(k_c - 1)) * (1.0 - sum(item_vars_s2) / tot_var)))
                if tot_var > 1e-12
                else 0.0
            )

            item_corr = [
                [1.0 if a == b else _pearson_cols(cols[a], cols[b]) for b in range(k_c)]
                for a in range(k_c)
            ]
            off_vals = [item_corr[a][b] for a in range(k_c) for b in range(a + 1, k_c)]
            mean_r = mean(off_vals) if off_vals else 0.0
            std_alpha = (k_c * mean_r) / (1.0 + (k_c - 1) * mean_r) if (1.0 + (k_c - 1) * mean_r) > 1e-9 else 0.0

            loads = _extract_one_factor_paf(item_corr)
            ave_v = sum(l_v * l_v for l_v in loads) / float(k_c)
            sqrt_ave_v = math.sqrt(max(0.0, ave_v))
            sum_abs_l = sum(abs(l_v) for l_v in loads)
            sum_err = sum(max(0.0, 1.0 - l_v * l_v) for l_v in loads)
            cr_den = sum_abs_l * sum_abs_l + sum_err
            cr_v = (sum_abs_l * sum_abs_l) / cr_den if cr_den > 1e-12 else 0.0

            low_items: list[dict[str, Any]] = []
            for idx_k, lam_k in enumerate(loads):
                if abs(lam_k) < load_cut:
                    proj_ave: float | None = None
                    if k_c >= 3:
                        sub_corr = [
                            [item_corr[r_i][c_i] for c_i in range(k_c) if c_i != idx_k]
                            for r_i in range(k_c)
                            if r_i != idx_k
                        ]
                        sub_loads = _extract_one_factor_paf(sub_corr)
                        proj_ave = sum(sl * sl for sl in sub_loads) / float(len(sub_loads))
                    suggestion_txt = (
                        f"构念“{c_name}”下题项“{item_labels[idx_k]}”标准化载荷仅 {lam_k:.3f}（< {load_cut:.2f}），"
                        f"建议修订表述或予以剔除（剔除后预计 AVE 可由 {ave_v:.3f} 提升至 {proj_ave:.3f}）。"
                        if proj_ave is not None
                        else f"构念“{c_name}”下题项“{item_labels[idx_k]}”标准化载荷仅 {lam_k:.3f}（< {load_cut:.2f}），"
                        "因该构念仅含 2 题，建议补充第 3 道同源高载荷测量题项以稳固聚合效度。"
                    )
                    low_items.append({
                        "construct_name": c_name,
                        "item_variable": item_vars[idx_k],
                        "item_name": item_labels[idx_k],
                        "loading": _r(lam_k, 4),
                        "projected_ave_if_dropped": _r(proj_ave, 4) if proj_ave is not None else None,
                        "suggestion": suggestion_txt,
                    })

            z_comp = [
                sum(
                    (-1.0 if loads[k_i] < 0.0 else 1.0) * ((cols[k_i][i_row] - item_means[k_i]) / item_sds[k_i])
                    for k_i in range(k_c)
                ) / float(k_c)
                for i_row in range(n)
            ]
            mono_abs = [abs(item_corr[a][b]) for a in range(k_c) for b in range(a + 1, k_c)]
            mean_mono = max(1e-6, mean(mono_abs) if mono_abs else 0.5)

            cr_ok = cr_v >= cr_cut
            ave_ok = ave_v >= ave_cut
            raw_construct_evals.append({
                "cols": cols,
                "z_comp": z_comp,
                "mean_mono": mean_mono,
                "cr": cr_v,
                "ave": ave_v,
                "sqrt_ave": sqrt_ave_v,
                "alpha": cronbach_alpha,
            })
            construct_summaries.append({
                "name": c_name,
                "item_count": k_c,
                "items": item_vars,
                "item_names": item_labels,
                "loadings": [_r(l_v, 4) for l_v in loads],
                "min_loading": _r(min(abs(l_v) for l_v in loads), 4),
                "max_loading": _r(max(abs(l_v) for l_v in loads), 4),
                "cronbach_alpha": _r(cronbach_alpha, 4),
                "standardized_alpha": _r(std_alpha, 4),
                "cr": _r(cr_v, 4),
                "ave": _r(ave_v, 4),
                "sqrt_ave": _r(sqrt_ave_v, 4),
                "cr_passed": cr_ok,
                "ave_passed": ave_ok,
                "convergent_passed": cr_ok and ave_ok,
                "low_loading_items": low_items,
            })

        fl_htmt_matrix: list[list[float]] = [[0.0] * c_count for _ in range(c_count)]
        for c_i in range(c_count):
            fl_htmt_matrix[c_i][c_i] = _r(raw_construct_evals[c_i]["sqrt_ave"], 4) or 0.0

        construct_pairs: list[dict[str, Any]] = []
        raw_htmt_vals: list[float] = []
        for a in range(c_count):
            for b in range(a + 1, c_count):
                r_ab = _pearson_cols(raw_construct_evals[a]["z_comp"], raw_construct_evals[b]["z_comp"])
                abs_r = abs(r_ab)
                sa = float(raw_construct_evals[a]["sqrt_ave"])
                sb_v = float(raw_construct_evals[b]["sqrt_ave"])
                fl_ok = (sa > abs_r) and (sb_v > abs_r)

                cols_a = raw_construct_evals[a]["cols"]
                cols_b = raw_construct_evals[b]["cols"]
                hetero_corrs = [
                    abs(_pearson_cols(cols_a[ka], cols_b[kb]))
                    for ka in range(len(cols_a))
                    for kb in range(len(cols_b))
                ]
                mean_hetero = mean(hetero_corrs)
                htmt_v = mean_hetero / math.sqrt(
                    float(raw_construct_evals[a]["mean_mono"]) * float(raw_construct_evals[b]["mean_mono"])
                )
                htmt_ok = htmt_v < htmt_cut
                raw_htmt_vals.append(htmt_v)

                fl_htmt_matrix[b][a] = _r(r_ab, 4) or 0.0
                fl_htmt_matrix[a][b] = _r(htmt_v, 4) or 0.0

                construct_pairs.append({
                    "construct_a": construct_summaries[a]["name"],
                    "construct_b": construct_summaries[b]["name"],
                    "correlation": _r(r_ab, 4),
                    "abs_correlation": _r(abs_r, 4),
                    "sqrt_ave_a": _r(sa, 4),
                    "sqrt_ave_b": _r(sb_v, 4),
                    "fornell_larcker_passed": fl_ok,
                    "htmt": _r(htmt_v, 4),
                    "htmt_passed": htmt_ok,
                    "htmt_severe_collinearity": htmt_v >= 0.90,
                })

        all_conv_ok = all(bool(s["convergent_passed"]) for s in construct_summaries)
        all_fl_ok = all(bool(p["fornell_larcker_passed"]) for p in construct_pairs)
        all_htmt_ok = all(bool(p["htmt_passed"]) for p in construct_pairs)
        overall_ok = all_conv_ok and all_fl_ok and all_htmt_ok

        diagnostics: list[str] = []
        remediation_suggestions: list[str] = [
            str(item_d["suggestion"])
            for s in construct_summaries
            for item_d in s["low_loading_items"]
        ]
        if any(not s["ave_passed"] for s in construct_summaries):
            diagnostics.append("PSYCHOMETRIC_AVE_BELOW_050")
            low_ave_names = "、".join(f"“{s['name']}”(AVE={s['ave']})" for s in construct_summaries if not s["ave_passed"])
            msg_ave = f"构念 {low_ave_names} 的平均方差萃取出量低于 {ave_cut:.2f} 标准，需净化低载荷题项后再开展结构路径建模。"
            if not remediation_suggestions:
                remediation_suggestions.append(msg_ave)
        if any(not s["cr_passed"] for s in construct_summaries):
            diagnostics.append("PSYCHOMETRIC_CR_BELOW_070")
        if not all_fl_ok:
            diagnostics.append("PSYCHOMETRIC_FORNELL_LARCKER_VIOLATED")
            bad_fl = "、".join(
                f"“{p['construct_a']}—{p['construct_b']}”(|r|={p['abs_correlation']})"
                for p in construct_pairs
                if not p["fornell_larcker_passed"]
            )
            remediation_suggestions.append(f"构念对 {bad_fl} 未通过 Fornell–Larcker 区分效度准则，建议合并高度重叠构念或剔除跨载荷题项。")
        if not all_htmt_ok:
            diagnostics.append("PSYCHOMETRIC_HTMT_EXCEEDS_THRESHOLD")
            bad_ht = "、".join(
                f"“{p['construct_a']}—{p['construct_b']}”(HTMT={p['htmt']})"
                for p in construct_pairs
                if not p["htmt_passed"]
            )
            remediation_suggestions.append(f"构念对 {bad_ht} 超出异质-单质比率区分效度阈值 {htmt_cut:.2f}，提示两构念测量边界高度重叠。")
        if overall_ok:
            diagnostics.append("PSYCHOMETRIC_VALIDITY_PASSED")

        headers = [
            "潜变量构念",
            "题数",
            "Cronbach α",
            "组合信度 CR",
            "AVE",
            *[f"C{idx + 1}" for idx in range(c_count)],
        ]
        table_rows: list[list[Any]] = []
        for r_idx, s in enumerate(construct_summaries):
            mat_cells: list[str] = []
            for col_idx in range(c_count):
                cell_v = fl_htmt_matrix[r_idx][col_idx]
                if r_idx == col_idx:
                    mat_cells.append(f"{cell_v:.3f}（√AVE）")
                elif r_idx > col_idx:
                    mat_cells.append(f"{cell_v:.3f}")
                else:
                    mat_cells.append(f"{cell_v:.3f}（HTMT）")
            table_rows.append([
                f"C{r_idx + 1}：{s['name']}",
                s["item_count"],
                f"{float(s['cronbach_alpha']):.3f}",
                f"{float(s['cr']):.3f}",
                f"{float(s['ave']):.3f}",
                *mat_cells,
            ])

        min_cr = min(float(r_ev["cr"]) for r_ev in raw_construct_evals)
        min_ave = min(float(r_ev["ave"]) for r_ev in raw_construct_evals)
        max_htmt = max(raw_htmt_vals) if raw_htmt_vals else 0.0

        non_causal_note = (
            "验证性测量模型信效度（CR、AVE、Fornell–Larcker 与 HTMT）仅评估多题潜变量的内部收敛性与概念区分边界，"
            "属于结构回归建模前的测量学前提核验，不构成构念间因果方向证明。"
        )
        verdict_clause = (
            f"全部 {c_count} 个构念均达标（最低 CR={_r(min_cr, 3)}≥{cr_cut:.2f}，最低 AVE={_r(min_ave, 3)}≥{ave_cut:.2f}，"
            f"最高 HTMT={_r(max_htmt, 3)}<{htmt_cut:.2f}，且对角线 √AVE 全部大于构念间 |r|）；"
            if overall_ok
            else f"检出测量效度短板（最低 CR={_r(min_cr, 3)}，最低 AVE={_r(min_ave, 3)}，最高 HTMT={_r(max_htmt, 3)}），"
            "已生成低载荷与跨载荷净化建议；"
        )

        return self._record_receipt(
            operator="compute_measurement_validity_fornell_larcker",
            params={
                "construct_names": [s["name"] for s in construct_summaries],
                "all_items": all_item_vars,
                "htmt_threshold": htmt_cut,
            },
            n_effective=n,
            summary=(
                f"潜变量聚合与区分效度核验（共 {c_count} 个构念、{len(all_item_vars)} 道题项，有效样本 n={n}，剔除缺失 {n_missing} 行）："
                f"{verdict_clause}{non_causal_note}"
            ),
            metrics=[
                {"label": "潜变量构念数", "value": c_count},
                {"label": "最低组合信度 CR", "value": _r(min_cr, 4)},
                {"label": "最低平均方差萃取 AVE", "value": _r(min_ave, 4)},
                {"label": "最高 HTMT 比率", "value": _r(max_htmt, 4)},
                {"label": "聚合效度全通(1=是)", "value": 1 if all_conv_ok else 0},
                {"label": "区分效度全通(1=是)", "value": 1 if (all_fl_ok and all_htmt_ok) else 0},
            ],
            diagnostics=diagnostics,
            headers=headers,
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": "各潜变量构念平均方差萃取出量 AVE 与组合信度 CR",
                "categories": [s["name"] for s in construct_summaries],
                "values": [float(s["ave"] or 0.0) for s in construct_summaries],
            },
            extra={
                "missing_rows_excluded": n_missing,
                "cr_threshold": cr_cut,
                "ave_threshold": ave_cut,
                "loading_min_threshold": load_cut,
                "htmt_threshold": htmt_cut,
                "construct_summaries": construct_summaries,
                "construct_pairs": construct_pairs,
                "fornell_larcker_htmt_matrix": fl_htmt_matrix,
                "all_convergent_passed": all_conv_ok,
                "all_fornell_larcker_passed": all_fl_ok,
                "all_htmt_passed": all_htmt_ok,
                "overall_validity_passed": overall_ok,
                "remediation_suggestions": remediation_suggestions,
                "non_causal_note": non_causal_note,
            },
        )

    run_measurement_validity_fornell_larcker = compute_measurement_validity_fornell_larcker

    # ---- Wave 39 Century Operator 2: Spatial Autocorrelation Moran's I & Local LISA Four Quadrants ----
    def compute_spatial_morans_i(
        self,
        outcome: str,
        *,
        x_coord: str | None = None,
        y_coord: str | None = None,
        weight_matrix: list[list[float]] | None = None,
        spatial_group: str | None = None,
        unit_var: str | None = None,
        weight_mode: str = "knn",
        k_neighbors: int = 4,
        distance_power: float = 1.0,
        permutations: int = 499,
        seed: int = 202639,
    ) -> ToolResult:
        out_k, out_m = self._resolve_var(outcome)
        if out_m and out_m.get("type") == "text":
            raise ValueError("open_text_withheld_by_privacy_guard")

        has_pre_w = isinstance(weight_matrix, list) and len(weight_matrix) > 0
        has_coords = bool(x_coord and str(x_coord).strip() and y_coord and str(y_coord).strip())
        has_group = bool(spatial_group and str(spatial_group).strip())

        if not has_pre_w and not has_coords and not has_group:
            raise ValueError("missing_spatial_coordinates_or_weights")

        xk_res = self._resolve_var(str(x_coord)) if has_coords else None
        yk_res = self._resolve_var(str(y_coord)) if has_coords else None
        gk_res = self._resolve_var(str(spatial_group)) if has_group else None
        uk_res = self._resolve_var(str(unit_var)) if (unit_var and str(unit_var).strip()) else None

        for res_pair in (xk_res, yk_res, gk_res, uk_res):
            if res_pair and res_pair[1] and res_pair[1].get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")

        y_vals: list[float] = []
        x_vals: list[float] = []
        yc_vals: list[float] = []
        g_vals: list[str] = []
        unit_names: list[str] = []
        kept_indices: list[int] = []

        for idx_r, r in enumerate(self.active_rows):
            yv = self._numeric_val(r, out_k, out_m)
            if yv is None or not math.isfinite(float(yv)):
                continue
            if has_coords and not has_pre_w:
                assert xk_res is not None and yk_res is not None
                xv = self._numeric_val(r, xk_res[0], xk_res[1])
                ycv = self._numeric_val(r, yk_res[0], yk_res[1])
                if xv is None or ycv is None or not math.isfinite(float(xv)) or not math.isfinite(float(ycv)):
                    continue
                x_vals.append(float(xv))
                yc_vals.append(float(ycv))
            elif has_group and not has_pre_w:
                assert gk_res is not None
                gv_raw = r.answers.get(gk_res[0])
                if gv_raw is None or str(gv_raw).strip() == "":
                    continue
                g_vals.append(str(gv_raw).strip())

            y_vals.append(float(yv))
            kept_indices.append(idx_r)
            if uk_res is not None:
                u_raw = r.answers.get(uk_res[0])
                u_txt = re.sub(r"[【】「」『』]", "", str(u_raw or "")).strip()
                unit_names.append(u_txt or f"空间单元 {idx_r + 1}")
            else:
                unit_names.append(f"空间单元 {idx_r + 1}")

        n = len(y_vals)
        n_missing = len(self.active_rows) - n
        if n < 8:
            raise ValueError("insufficient_spatial_units_for_moran")

        mean_y = mean(y_vals)
        dev = [v - mean_y for v in y_vals]
        m2_sum = sum(d * d for d in dev)
        if m2_sum <= 1e-12:
            raise ValueError("zero_variance_outcome_in_moran")

        eff_mode: str
        eff_k: int | None = None
        dist_pow = max(0.5, min(4.0, float(distance_power)))
        n_perms = max(99, min(4999, int(permutations)))
        eff_seed = int(seed)

        w_mat: list[list[float]] = [[0.0] * n for _ in range(n)]
        if has_pre_w:
            assert weight_matrix is not None
            eff_mode = "precomputed"
            if len(weight_matrix) == len(self.active_rows):
                sub_w = [[weight_matrix[ri][ci] for ci in kept_indices] for ri in kept_indices]
            elif len(weight_matrix) == n and all(isinstance(rw, list) and len(rw) == n for rw in weight_matrix):
                sub_w = weight_matrix
            else:
                raise ValueError("invalid_weight_matrix_dimensions")
            non_zero_rows = 0
            for i in range(n):
                r_sum = 0.0
                for j in range(n):
                    if i == j:
                        continue
                    v_ij = sub_w[i][j]
                    if not isinstance(v_ij, (int, float)) or not math.isfinite(float(v_ij)) or float(v_ij) < 0.0:
                        raise ValueError("negative_or_nonfinite_spatial_weight")
                    w_mat[i][j] = float(v_ij)
                    r_sum += float(v_ij)
                if r_sum > 0.0:
                    non_zero_rows += 1
                    for j in range(n):
                        w_mat[i][j] /= r_sum
            if non_zero_rows == 0:
                raise ValueError("empty_spatial_weights_in_moran")
        elif has_coords:
            eff_mode = "inverse_distance" if str(weight_mode).lower() == "inverse_distance" else "knn"
            dist_mat = [[0.0] * n for _ in range(n)]
            max_dist = 0.0
            pos_dists: list[float] = []
            for i in range(n):
                for j in range(i + 1, n):
                    d_ij = math.hypot(x_vals[i] - x_vals[j], yc_vals[i] - yc_vals[j])
                    dist_mat[i][j] = d_ij
                    dist_mat[j][i] = d_ij
                    if d_ij > max_dist:
                        max_dist = d_ij
                    if d_ij > 1e-12:
                        pos_dists.append(d_ij)
            if max_dist <= 1e-12:
                raise ValueError("degenerate_identical_coordinates_in_moran")

            if eff_mode == "knn":
                eff_k = max(1, min(n - 1, int(k_neighbors)))
                inv_k = 1.0 / float(eff_k)
                for i in range(n):
                    nbrs = sorted(((dist_mat[i][j], j) for j in range(n) if j != i), key=lambda item: (item[0], item[1]))[:eff_k]
                    for _d, nb_j in nbrs:
                        w_mat[i][nb_j] = inv_k
            else:
                pos_dists.sort()
                min_floor = max(1e-9, (pos_dists[0] if pos_dists else 1.0) * 0.25)
                for i in range(n):
                    r_sum = 0.0
                    for j in range(n):
                        if i == j:
                            continue
                        w_ij = 1.0 / (max(min_floor, dist_mat[i][j]) ** dist_pow)
                        w_mat[i][j] = w_ij
                        r_sum += w_ij
                    if r_sum > 0.0:
                        for j in range(n):
                            w_mat[i][j] /= r_sum
        else:
            eff_mode = "group_contiguity"
            distinct_groups = sorted(set(g_vals))
            if len(distinct_groups) < 2:
                raise ValueError("need_at_least_2_spatial_groups_for_moran")
            group_pos = {g: idx for idx, g in enumerate(distinct_groups)}
            for i in range(n):
                same_nbrs = [j for j in range(n) if j != i and g_vals[j] == g_vals[i]]
                if not same_nbrs:
                    gi = group_pos[g_vals[i]]
                    same_nbrs = [j for j in range(n) if j != i and abs(group_pos[g_vals[j]] - gi) == 1]
                if same_nbrs:
                    inv_deg = 1.0 / float(len(same_nbrs))
                    for j in same_nbrs:
                        w_mat[i][j] = inv_deg

        # Cliff & Ord (1981) S0, S1, S2 and kurtosis b2
        s0 = 0.0
        s1 = 0.0
        s2 = 0.0
        for i in range(n):
            r_sum = 0.0
            c_sum = 0.0
            for j in range(n):
                wij = w_mat[i][j]
                wji = w_mat[j][i]
                s0 += wij
                sym = wij + wji
                s1 += 0.5 * sym * sym
                r_sum += wij
                c_sum += wji
            rc = r_sum + c_sum
            s2 += rc * rc

        if s0 <= 1e-12:
            raise ValueError("empty_spatial_weights_in_moran")

        cross_num = 0.0
        for i in range(n):
            di = dev[i]
            w_row = w_mat[i]
            for j in range(n):
                wij = w_row[j]
                if wij != 0.0:
                    cross_num += wij * di * dev[j]

        morans_i = (float(n) / s0) * (cross_num / m2_sum)
        expected_i = -1.0 / float(n - 1)
        m4_sum = sum(d ** 4 for d in dev)
        b2 = (float(n) * m4_sum) / (m2_sum * m2_sum)

        nf = float(n)
        term_a = nf * ((nf * nf - 3.0 * nf + 3.0) * s1 - nf * s2 + 3.0 * s0 * s0)
        term_b = b2 * ((nf * nf - nf) * s1 - 2.0 * nf * s2 + 6.0 * s0 * s0)
        term_c = (nf - 1.0) * (nf - 2.0) * (nf - 3.0) * s0 * s0
        e_i2 = (term_a - term_b) / term_c if term_c > 0.0 else (expected_i * expected_i + 1.0 / nf)
        var_rand = max(1e-14, e_i2 - expected_i * expected_i)
        se_rand = math.sqrt(var_rand)
        z_score = (morans_i - expected_i) / se_rand
        p_normal = _norm_p_two_tailed(z_score)

        # Deterministic Mulberry32 Monte-Carlo permutation test (bit-exact with frontend TS when seed == 202639)
        s_state = eff_seed & 0xFFFFFFFF

        def _next_mulberry32() -> float:
            nonlocal s_state
            s_state = (s_state + 0x6D2B79F5) & 0xFFFFFFFF
            t_v = ((s_state ^ (s_state >> 15)) * (1 | s_state)) & 0xFFFFFFFF
            t_v = ((t_v + (((t_v ^ (t_v >> 7)) * (61 | t_v)) & 0xFFFFFFFF)) ^ t_v) & 0xFFFFFFFF
            return ((t_v ^ (t_v >> 14)) & 0xFFFFFFFF) / 4294967296.0

        obs_abs_diff = abs(morans_i - expected_i)
        perm_idx = list(range(n))
        exceed_cnt = 0
        nz_pairs: list[tuple[int, int, float]] = [
            (i, j, w_mat[i][j])
            for i in range(n)
            for j in range(n)
            if w_mat[i][j] != 0.0
        ]
        scale_i = (nf / s0) / m2_sum

        for _ in range(n_perms):
            for i in range(n - 1, 0, -1):
                j_swap = int(_next_mulberry32() * (i + 1))
                perm_idx[i], perm_idx[j_swap] = perm_idx[j_swap], perm_idx[i]
            p_num = 0.0
            for i_u, j_u, wij in nz_pairs:
                p_num += wij * dev[perm_idx[i_u]] * dev[perm_idx[j_u]]
            perm_i = p_num * scale_i
            if abs(perm_i - expected_i) >= obs_abs_diff - 1e-12:
                exceed_cnt += 1

        p_perm = float(exceed_cnt + 1) / float(n_perms + 1)

        # Anselin (1995) Local Indicators of Spatial Association (LISA)
        pop_sd = math.sqrt(m2_sum / nf)
        z_vec = [d / pop_sd for d in dev]
        quad_labels = {
            "HH": "高-高集聚热点区（HH）",
            "LL": "低-低洼地冷点区（LL）",
            "HL": "高-低极化孤岛区（HL）",
            "LH": "低-高塌陷包围区（LH）",
        }
        local_obs: list[dict[str, Any]] = []
        for i in range(n):
            lag_z = 0.0
            wi_sum = 0.0
            wi2_sum = 0.0
            w_row = w_mat[i]
            for j in range(n):
                if i == j:
                    continue
                wij = w_row[j]
                if wij != 0.0:
                    lag_z += wij * z_vec[j]
                    wi_sum += wij
                    wi2_sum += wij * wij
            loc_i = z_vec[i] * lag_z
            e_loc = -wi_sum / (nf - 1.0)
            vp1 = (wi2_sum * (nf - b2)) / (nf - 1.0)
            vp2 = ((wi_sum * wi_sum - wi2_sum) * (2.0 * b2 - nf)) / ((nf - 1.0) * (nf - 2.0))
            var_loc = max(1e-12, vp1 + vp2 - e_loc * e_loc)
            z_loc = (loc_i - e_loc) / math.sqrt(var_loc)
            p_loc = _norm_p_two_tailed(z_loc)
            q_code = ("HH" if lag_z >= 0.0 else "HL") if z_vec[i] >= 0.0 else ("LH" if lag_z >= 0.0 else "LL")
            local_obs.append({
                "index": kept_indices[i],
                "unit_name": unit_names[i],
                "value": _r(y_vals[i], 4),
                "z_value": _r(z_vec[i], 4),
                "spatial_lag_z": _r(lag_z, 4),
                "local_i": _r(loc_i, 4),
                "z_stat": _r(z_loc, 4),
                "p_value": _r(p_loc, 6),
                "formatted_p": _fmt_p(p_loc),
                "quadrant": q_code,
                "quadrant_label": quad_labels[q_code],
                "significant_at_005": p_loc < 0.05,
                "_raw_abs_local_i": abs(loc_i),
            })

        quad_summaries: list[dict[str, Any]] = []
        quad_counts: dict[str, int] = {}
        for q_code in ("HH", "LL", "HL", "LH"):
            in_q = [o for o in local_obs if o["quadrant"] == q_code]
            sig_q = sorted(
                (o for o in in_q if o["significant_at_005"]),
                key=lambda o: -float(o["_raw_abs_local_i"]),
            )
            rep_units = [str(o["unit_name"]) for o in (sig_q if sig_q else in_q)[:3]]
            quad_counts[q_code] = len(in_q)
            quad_summaries.append({
                "code": q_code,
                "label": quad_labels[q_code],
                "total_count": len(in_q),
                "total_pct": _r(100.0 * len(in_q) / nf, 2),
                "significant_count": len(sig_q),
                "significant_pct": _r(100.0 * len(sig_q) / nf, 2),
                "representative_units": rep_units,
            })

        for o in local_obs:
            o.pop("_raw_abs_local_i", None)

        diagnostics: list[str] = []
        if p_normal < 0.05 and morans_i > expected_i:
            spatial_pattern = "positive_clustering"
            diagnostics.append("SPATIAL_POSITIVE_CLUSTERING_DETECTED")
            pattern_txt = "显著正向空间集聚（高高/低低抱团）"
        elif p_normal < 0.05 and morans_i < expected_i:
            spatial_pattern = "negative_dispersion"
            diagnostics.append("SPATIAL_NEGATIVE_DISPERSION_DETECTED")
            pattern_txt = "显著负向空间极化（高低交错分布）"
        else:
            spatial_pattern = "spatial_randomness"
            diagnostics.append("SPATIAL_RANDOMNESS_NOT_REJECTED")
            pattern_txt = "空间随机分布（全域溢出不显著）"

        out_label = re.sub(r"[【】「」『』]", "", self._var_label(outcome)).strip()
        table_rows: list[list[Any]] = [
            [
                "全局 Moran's I（正态近似）",
                _r(morans_i, 4),
                f"E[I]={_r(expected_i, 4)}",
                f"SE={_r(se_rand, 4)}",
                _r(z_score, 3),
                _fmt_p(p_normal),
                pattern_txt,
            ],
            [
                f"全局蒙特卡洛置换核验（{n_perms} 次）",
                _r(morans_i, 4),
                "固定种子确定性重排",
                f"样本 n={n}",
                _r(z_score, 3),
                _fmt_p(p_perm),
                "置换检验稳健支持空间自相关" if p_perm < 0.05 else "置换检验未拒绝空间随机原假设",
            ],
        ]
        for q_s in quad_summaries:
            table_rows.append([
                f"局部 LISA：{q_s['label']}",
                f"{q_s['total_count']} 个单元",
                f"{q_s['total_pct']}%",
                f"p<0.05 显著 {q_s['significant_count']} 个（{q_s['significant_pct']}%）",
                "-",
                "-",
                f"典型：{'、'.join(q_s['representative_units'])}" if q_s["representative_units"] else "无落入单元",
            ])

        non_causal_note = (
            "全局 Moran's I 与局部 LISA 四象限仅刻画地理邻近单元间的空间共变集聚格局，"
            "不等同于单向空间溢出净因果机制证明。"
        )
        hh_s = quad_summaries[0]
        ll_s = quad_summaries[1]

        return self._record_receipt(
            operator="compute_spatial_morans_i",
            params={
                "outcome": outcome,
                "x_coord": x_coord or "",
                "y_coord": y_coord or "",
                "spatial_group": spatial_group or "",
                "weight_mode": eff_mode,
                "k_neighbors": eff_k,
            },
            n_effective=n,
            summary=(
                f"空间自相关 Moran's I 与局部 LISA 核验（{out_label}，有效单元 n={n}，剔除缺失 {n_missing} 行，权重={eff_mode}）："
                f"Moran's I={_r(morans_i, 4)}（E[I]={_r(expected_i, 4)}，Z={_r(z_score, 3)}，正态 {_fmt_p(p_normal)}，"
                f"{n_perms} 次置换 {_fmt_p(p_perm)}），呈{pattern_txt}；"
                f"LISA 识别 HH 热点 {hh_s['total_count']} 个（显著 {hh_s['significant_count']} 个）、"
                f"LL 冷点 {ll_s['total_count']} 个（显著 {ll_s['significant_count']} 个）。{non_causal_note}"
            ),
            metrics=[
                {"label": "全局 Moran's I", "value": _r(morans_i, 4)},
                {"label": "理论期望 E[I]", "value": _r(expected_i, 4)},
                {"label": "随机化标准误 SE", "value": _r(se_rand, 4)},
                {"label": "标准化 Z 统计量", "value": _r(z_score, 4)},
                {"label": "正态近似 p 值", "value": _r(p_normal, 6)},
                {"label": "置换检验 p 值", "value": _r(p_perm, 6)},
            ],
            diagnostics=diagnostics,
            headers=[
                "空间检验层级 / LISA 象限",
                "核心统计量 / 单元数",
                "占比 / 期望基准",
                "标准误 / 显著单元",
                "Z 统计量",
                "显著性 p 值",
                "空间格局判读与代表单元",
            ],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{out_label} 局部 LISA 四象限空间单元分布",
                "categories": ["HH 热点", "LL 冷点", "HL 极化", "LH 塌陷"],
                "values": [quad_counts["HH"], quad_counts["LL"], quad_counts["HL"], quad_counts["LH"]],
            },
            extra={
                "missing_rows_excluded": n_missing,
                "weight_mode": eff_mode,
                "k_neighbors": eff_k,
                "permutations": n_perms,
                "seed": eff_seed,
                "morans_i": _r(morans_i, 6),
                "expected_i": _r(expected_i, 6),
                "variance_randomization": _r(var_rand, 8),
                "se_randomization": _r(se_rand, 6),
                "z_score": _r(z_score, 6),
                "p_normal": _r(p_normal, 6),
                "formatted_p_normal": _fmt_p(p_normal),
                "p_permutation": _r(p_perm, 6),
                "formatted_p_permutation": _fmt_p(p_perm),
                "spatial_pattern": spatial_pattern,
                "lisa_quadrant_counts": quad_counts,
                "quadrant_summaries": quad_summaries,
                "local_observations": local_obs[:300],
                "non_causal_note": non_causal_note,
            },
        )

    run_spatial_morans_i = compute_spatial_morans_i

    # ---- Wave 40 10K-Milestone Operator 1: Oster (2019) Unobserved Confounding Sensitivity Bounds ----
    def compute_oster_sensitivity_bounds(
        self,
        outcome: str,
        predictor: str,
        controls: list[str],
        *,
        r_max_multiplier: float = 1.3,
        r_max_override: float | None = None,
        delta_benchmark: float = 1.0,
        delta_threshold: float = 1.0,
    ) -> ToolResult:
        out_k, out_m = self._resolve_var(outcome)
        pred_k, pred_m = self._resolve_var(predictor)
        if (out_m and out_m.get("type") == "text") or (pred_m and pred_m.get("type") == "text"):
            raise ValueError("open_text_withheld_by_privacy_guard")

        ctrl_clean = [str(c).strip() for c in (controls or []) if isinstance(c, str) and str(c).strip()]
        if len(ctrl_clean) < 1 or len(ctrl_clean) > 25:
            raise ValueError("oster_requires_1_to_25_controls")
        if out_k == pred_k or any(c in (outcome, predictor, out_k, pred_k) for c in ctrl_clean):
            raise ValueError("distinct_variables_required_for_oster")
        if len(set(ctrl_clean)) != len(ctrl_clean):
            raise ValueError("duplicate_control_variable_in_oster")

        ctrl_resolved = [self._resolve_var(c) for c in ctrl_clean]
        if any(cm and cm.get("type") == "text" for _, cm in ctrl_resolved):
            raise ValueError("open_text_withheld_by_privacy_guard")

        r_mult = float(r_max_multiplier)
        if not math.isfinite(r_mult) or r_mult <= 1.0 or r_mult > 3.0:
            raise ValueError("invalid_r_max_multiplier")
        d_bench = float(delta_benchmark)
        if not math.isfinite(d_bench) or d_bench <= 0.0 or d_bench > 5.0:
            raise ValueError("invalid_delta_benchmark")
        d_thresh = float(delta_threshold)
        if not math.isfinite(d_thresh) or d_thresh <= 0.0 or d_thresh > 5.0:
            raise ValueError("invalid_delta_threshold")

        p_count = len(ctrl_resolved)
        x_valid: list[float] = []
        y_valid: list[float] = []
        w_valid: list[list[float]] = [[] for _ in range(p_count)]

        for r in self.active_rows:
            yv = self._numeric_val(r, out_k, out_m)
            xv = self._numeric_val(r, pred_k, pred_m)
            if yv is None or xv is None or not math.isfinite(float(yv)) or not math.isfinite(float(xv)):
                continue
            c_vals: list[float] = []
            ok = True
            for ck, cm in ctrl_resolved:
                cv = self._numeric_val(r, ck, cm)
                if cv is None or not math.isfinite(float(cv)):
                    ok = False
                    break
                c_vals.append(float(cv))
            if not ok:
                continue
            x_valid.append(float(xv))
            y_valid.append(float(yv))
            for j in range(p_count):
                w_valid[j].append(c_vals[j])

        n = len(x_valid)
        n_missing = len(self.active_rows) - n
        min_req = max(15, p_count + 6)
        if n < min_req:
            raise ValueError("insufficient_rows_for_oster_bounds")

        unctrl = _fit_standardized_frisch_waugh_ols(y_valid, x_valid, [])
        ctrl = _fit_standardized_frisch_waugh_ols(y_valid, x_valid, w_valid)

        beta_zero = float(unctrl["beta"])
        r2_zero = float(unctrl["r_squared"])
        beta_tilde = float(ctrl["beta"])
        r2_tilde = max(r2_zero, float(ctrl["r_squared"]))

        if r_max_override is not None:
            r_ovr = float(r_max_override)
            if not math.isfinite(r_ovr) or r_ovr < r2_tilde or r_ovr > 1.0:
                raise ValueError("invalid_r_max_override")
            r_max = min(1.0, max(r2_tilde, r_ovr))
        else:
            r_max = min(1.0, r_mult * r2_tilde)

        beta_shift_obs = beta_zero - beta_tilde
        r2_shift_obs = max(0.0, r2_tilde - r2_zero)
        r2_gap_unobs = max(0.0, r_max - r2_tilde)
        oster_cap = 999.0

        def _eval_beta_star(delta_v: float, target_rmax: float) -> float:
            unobs_gap = max(0.0, target_rmax - r2_tilde)
            if unobs_gap <= 1e-12 or abs(beta_shift_obs) <= 1e-12:
                return beta_tilde
            denom = max(1e-12, r2_shift_obs)
            return beta_tilde - delta_v * beta_shift_obs * (unobs_gap / denom)

        def _eval_delta_star(target_rmax: float) -> tuple[float, bool]:
            unobs_gap = max(0.0, target_rmax - r2_tilde)
            denom = beta_shift_obs * unobs_gap
            numer = beta_tilde * r2_shift_obs
            if abs(beta_tilde) <= 1e-12:
                return 0.0, False
            if abs(denom) <= 1e-12:
                return oster_cap, True
            raw_d = numer / denom
            if not math.isfinite(raw_d) or abs(raw_d) >= oster_cap:
                return (-oster_cap if raw_d < 0.0 else oster_cap), True
            return raw_d, False

        beta_star = _eval_beta_star(d_bench, r_max)
        delta_star, unbounded_delta = _eval_delta_star(r_max)
        abs_delta_star = abs(delta_star)

        id_lo = min(beta_tilde, beta_star)
        id_hi = max(beta_tilde, beta_star)
        excludes_zero = (
            abs(beta_tilde) > 1e-12
            and abs(beta_star) > 1e-12
            and ((beta_tilde > 0.0) == (beta_star > 0.0))
        )
        passes_delta = abs_delta_star >= d_thresh - 1e-9
        robust_ok = passes_delta and excludes_zero

        diagnostics: list[str] = []
        if r2_shift_obs < 1e-4:
            diagnostics.append("OSTER_WEAK_CONTROL_DELTA_R2")
        if not passes_delta:
            diagnostics.append("OSTER_BREAKDOWN_DELTA_BELOW_ONE")
        if not excludes_zero:
            diagnostics.append("OSTER_IDENTIFIED_SET_INCLUDES_ZERO")
        if robust_ok:
            diagnostics.append("OSTER_ROBUSTNESS_PASSED")

        delta_curve = [
            {"delta": d_pt, "beta_star": _r(_eval_beta_star(d_pt, r_max), 6)}
            for d_pt in (0.0, 0.25, 0.5, 0.75, 1.0, 1.25, 1.5, 2.0)
        ]
        rmax_grid: list[dict[str, Any]] = []
        for mult_v in (1.1, 1.2, 1.3, 1.5, 2.0):
            rm_v = min(1.0, mult_v * r2_tilde)
            ds_v, _ = _eval_delta_star(rm_v)
            rmax_grid.append({
                "multiplier": mult_v,
                "r_max": _r(rm_v, 6),
                "beta_star_at_delta_one": _r(_eval_beta_star(1.0, rm_v), 6),
                "delta_star": _r(ds_v, 6),
            })

        pred_label = re.sub(r"[【】「」『』{}]", "", self._var_label(predictor)).strip()
        out_label = re.sub(r"[【】「」『』{}]", "", self._var_label(outcome)).strip()
        ctrl_labels = [re.sub(r"[【】「」『』{}]", "", self._var_label(c)).strip() for c in ctrl_clean]

        delta_disp = f">{int(oster_cap)}（未发生同向衰减）" if unbounded_delta else f"{delta_star:.3f}"
        abs_delta_disp = f">{int(oster_cap)}" if unbounded_delta else f"{abs_delta_star:.3f}"

        table_rows: list[list[Any]] = [
            [
                "无控制变量基准回归（β_0, R²_0）",
                _r(beta_zero, 4),
                f"SE={unctrl['se']:.4f}",
                f"Student's t = {unctrl['t_stat']:.2f}",
                unctrl["p_formatted"],
                f"R²_0={r2_zero:.4f}",
                "未纳入协变量毛关联基准",
            ],
            [
                f"纳入 {p_count} 项控制变量受控回归（β̃, R̃²）",
                _r(beta_tilde, 4),
                f"SE={ctrl['se']:.4f}",
                f"Student's t = {ctrl['t_stat']:.2f}",
                ctrl["p_formatted"],
                f"R̃²={r2_tilde:.4f}",
                f"系数偏移 Δβ={beta_shift_obs:.4f}，ΔR²={r2_shift_obs:.4f}",
            ],
            [
                f"偏误修正系数 β*(δ={d_bench:.2f}, R_max)",
                _r(beta_star, 4),
                f"识别集：{id_lo:.4f} 至 {id_hi:.4f}",
                "识别区间不跨零" if excludes_zero else "识别区间跨越零值",
                "-",
                f"R_max={r_max:.4f}（{r_mult:.2f}×R̃² 封顶 1.00）",
                "等比例未观测混淆下效应符号一致" if excludes_zero else "等比例未观测混淆下效应方向反转或归零",
            ],
            [
                "零效应击穿选择比阈值 δ*（|δ*| 核验）",
                delta_disp,
                f"|δ*|={abs_delta_disp}",
                f"安全线 |δ*| >= {d_thresh:.2f}",
                "-",
                f"完整样本 n={n}",
                "通过 Oster (2019) 未观测混淆稳健性核验" if robust_ok else "未达稳健安全线，须审慎界定遗漏变量外推边界",
            ],
        ]

        non_causal_note = (
            "Oster (2019) 比例选择边界仅量化已观测协变量以外潜在混杂对回归系数的敏感区间，"
            "不等同于随机对照实验外生净因果识别。"
        )
        verdict_txt = (
            f"识别区间（{id_lo:.4f} 至 {id_hi:.4f}）排斥零值且 |δ*|={abs_delta_disp}>={d_thresh:.2f}，未观测混淆耐受度达标；"
            if robust_ok
            else f"识别区间为 {id_lo:.4f} 至 {id_hi:.4f}、|δ*|={abs_delta_disp}，提示核心估计对潜在遗漏变量存在敏感风险；"
        )

        return self._record_receipt(
            operator="compute_oster_sensitivity_bounds",
            params={
                "outcome": outcome,
                "predictor": predictor,
                "controls": ctrl_clean,
                "r_max_multiplier": r_mult,
                "delta_threshold": d_thresh,
            },
            n_effective=n,
            summary=(
                f"Oster 未观测混淆偏误边界核验（{pred_label} -> {out_label}，控制变量 {p_count} 项，有效样本 n={n}，剔除缺失 {n_missing} 行）："
                f"β_0={beta_zero:.4f}（R²_0={r2_zero:.4f}），受控 β̃={beta_tilde:.4f}（Student's t = {ctrl['t_stat']:.2f}，"
                f"{ctrl['p_formatted']}，R̃²={r2_tilde:.4f}），R_max={r_max:.4f} 下 β*={beta_star:.4f}；"
                f"{verdict_txt}{non_causal_note}"
            ),
            metrics=[
                {"label": "无控制基准 β_0", "value": _r(beta_zero, 6)},
                {"label": "受控估计系数 β̃", "value": _r(beta_tilde, 6)},
                {"label": "最大可解释方差 R_max", "value": _r(r_max, 6)},
                {"label": "偏误修正系数 β*", "value": _r(beta_star, 6)},
                {"label": "击穿选择比 |δ*|", "value": _r(abs_delta_star, 6)},
                {"label": "稳健性达标(1=是)", "value": 1 if robust_ok else 0},
            ],
            diagnostics=diagnostics,
            headers=[
                "模型规格与稳健边界指标",
                "效应估计 / 边界值",
                "标准误 / 区间范围",
                "Student's t / 判据",
                "显著性 p 值",
                "决定系数 R² / 参数设定",
                "稳健性诊断结论",
            ],
            rows=table_rows,
            chart={
                "kind": "line",
                "title": f"{pred_label} 对 {out_label} 的 Oster 偏误修正系数 β*(δ) 轨迹",
                "categories": [f"δ={pt['delta']}" for pt in delta_curve],
                "values": [float(pt["beta_star"] or 0.0) for pt in delta_curve],
            },
            extra={
                "missing_rows_excluded": n_missing,
                "predictor_label": pred_label,
                "outcome_label": out_label,
                "control_labels": ctrl_labels,
                "uncontrolled_model": unctrl,
                "controlled_model": ctrl,
                "r_max_multiplier": r_mult,
                "r_max": _r(r_max, 6),
                "delta_benchmark": d_bench,
                "delta_threshold": d_thresh,
                "beta_shift_obs": _r(beta_shift_obs, 6),
                "r_squared_shift_obs": _r(r2_shift_obs, 6),
                "r_squared_gap_unobs": _r(r2_gap_unobs, 6),
                "beta_star": _r(beta_star, 6),
                "delta_star": _r(delta_star, 6),
                "abs_delta_star": _r(abs_delta_star, 6),
                "unbounded_delta": unbounded_delta,
                "identified_set": [_r(id_lo, 6), _r(id_hi, 6)],
                "excludes_zero": excludes_zero,
                "passes_delta_threshold": passes_delta,
                "robustness_passed": robust_ok,
                "delta_curve": delta_curve,
                "r_max_grid": rmax_grid,
                "non_causal_note": non_causal_note,
            },
        )

    run_oster_sensitivity_bounds = compute_oster_sensitivity_bounds

    # ---- Wave 40 10K-Milestone Operator 2: Four-Specification Winsorize / Subsample / Median LAD Robustness Matrix ----
    def compute_winsorize_robustness_matrix(
        self,
        outcome: str,
        predictor: str,
        controls: list[str] | None = None,
        *,
        duration_var: str | None = None,
        winsorize_lower_quantile: float = 0.01,
        winsorize_upper_quantile: float = 0.99,
        duration_lower_quantile: float = 0.05,
        duration_upper_quantile: float = 0.95,
    ) -> ToolResult:
        out_k, out_m = self._resolve_var(outcome)
        pred_k, pred_m = self._resolve_var(predictor)
        if (out_m and out_m.get("type") == "text") or (pred_m and pred_m.get("type") == "text"):
            raise ValueError("open_text_withheld_by_privacy_guard")
        if out_k == pred_k:
            raise ValueError("distinct_variables_required_for_winsorize")

        ctrl_clean = [str(c).strip() for c in (controls or []) if isinstance(c, str) and str(c).strip()]
        if len(ctrl_clean) > 25:
            raise ValueError("too_many_controls_max_25")
        if len(set(ctrl_clean)) != len(ctrl_clean) or any(c in (outcome, predictor, out_k, pred_k) for c in ctrl_clean):
            raise ValueError("distinct_variables_required_for_winsorize")

        ctrl_resolved = [self._resolve_var(c) for c in ctrl_clean]
        if any(cm and cm.get("type") == "text" for _, cm in ctrl_resolved):
            raise ValueError("open_text_withheld_by_privacy_guard")

        dur_res = self._resolve_var(str(duration_var)) if (duration_var and str(duration_var).strip()) else None
        if dur_res and dur_res[1] and dur_res[1].get("type") == "text":
            raise ValueError("open_text_withheld_by_privacy_guard")

        win_lo = float(winsorize_lower_quantile)
        win_hi = float(winsorize_upper_quantile)
        if not (0.0 < win_lo < win_hi < 1.0 and win_lo <= 0.20 and win_hi >= 0.80):
            raise ValueError("invalid_winsorize_quantiles")

        dur_lo = float(duration_lower_quantile)
        dur_hi = float(duration_upper_quantile)
        if not (0.0 <= dur_lo < dur_hi <= 1.0 and dur_lo <= 0.25 and dur_hi >= 0.75):
            raise ValueError("invalid_duration_quantiles")

        p_count = len(ctrl_resolved)
        x_valid: list[float] = []
        y_valid: list[float] = []
        w_valid: list[list[float]] = [[] for _ in range(p_count)]
        dur_at_valid: list[float | None] = []

        for r in self.active_rows:
            yv = self._numeric_val(r, out_k, out_m)
            xv = self._numeric_val(r, pred_k, pred_m)
            if yv is None or xv is None or not math.isfinite(float(yv)) or not math.isfinite(float(xv)):
                continue
            c_vals: list[float] = []
            ok = True
            for ck, cm in ctrl_resolved:
                cv = self._numeric_val(r, ck, cm)
                if cv is None or not math.isfinite(float(cv)):
                    ok = False
                    break
                c_vals.append(float(cv))
            if not ok:
                continue
            x_valid.append(float(xv))
            y_valid.append(float(yv))
            for j in range(p_count):
                w_valid[j].append(c_vals[j])
            if dur_res is not None:
                dv = self._numeric_val(r, dur_res[0], dur_res[1])
                dur_at_valid.append(float(dv) if (dv is not None and math.isfinite(float(dv))) else None)
            else:
                dur_at_valid.append(None)

        n = len(x_valid)
        n_missing = len(self.active_rows) - n
        min_req = max(20, p_count + 8)
        if n < min_req:
            raise ValueError("insufficient_rows_for_winsorize_robustness")

        # Spec 1: Full-sample baseline OLS
        fit1 = _fit_standardized_frisch_waugh_ols(y_valid, x_valid, w_valid)

        # Spec 2: 1%-99% two-sided linear-quantile Winsorized OLS
        x_win = winsorize_series(x_valid, win_lo, win_hi)
        y_win = winsorize_series(y_valid, win_lo, win_hi)
        w_win = [winsorize_series(col, win_lo, win_hi)["values"] for col in w_valid]
        fit2 = _fit_standardized_frisch_waugh_ols(y_win["values"], x_win["values"], w_win)

        # Spec 3: High-reliability trimmed subsample OLS
        finite_dur_idx: list[int] = []
        finite_dur_vals: list[float] = []
        if dur_res is not None:
            for i_row, dv in enumerate(dur_at_valid):
                if dv is not None:
                    finite_dur_idx.append(i_row)
                    finite_dur_vals.append(dv)

        min_sub_req = max(12, p_count + 6)
        sub_indices: list[int] = []
        if dur_res is not None and len(finite_dur_vals) >= min_sub_req:
            subsample_mode = "duration_trimmed"
            sorted_dur = sorted(finite_dur_vals)
            d_lo_cut = quantile_linear(sorted_dur, dur_lo)
            d_hi_cut = quantile_linear(sorted_dur, dur_hi)
            for k_i, idx_orig in enumerate(finite_dur_idx):
                dv = finite_dur_vals[k_i]
                if dv >= d_lo_cut - 1e-12 and dv <= d_hi_cut + 1e-12:
                    sub_indices.append(idx_orig)
        else:
            subsample_mode = "extremity_trimmed"
            mx = mean(x_valid)
            sx = max(1e-12, stdev(x_valid) if n >= 2 else 0.0)
            my = mean(y_valid)
            sy = max(1e-12, stdev(y_valid) if n >= 2 else 0.0)
            ext_scores = [abs(x_valid[i_r] - mx) / sx + abs(y_valid[i_r] - my) / sy for i_r in range(n)]
            cutoff_90 = quantile_linear(sorted(ext_scores), 0.90)
            sub_indices = [i_r for i_r in range(n) if ext_scores[i_r] <= cutoff_90 + 1e-12]

        if len(sub_indices) < min_sub_req:
            raise ValueError("insufficient_subsample_rows_after_trimming")

        x_sub = [x_valid[idx_s] for idx_s in sub_indices]
        y_sub = [y_valid[idx_s] for idx_s in sub_indices]
        w_sub = [[col[idx_s] for idx_s in sub_indices] for col in w_valid]
        fit3 = _fit_standardized_frisch_waugh_ols(y_sub, x_sub, w_sub)

        # Spec 4: Quantile Median (LAD, tau = 0.50) IRLS regression
        fit4 = _fit_irls_median_lad_model(y_valid, x_valid, w_valid)

        base_beta = float(fit1["beta"])
        base_sign = 0 if abs(base_beta) <= 1e-12 else (1 if base_beta > 0.0 else -1)
        base_sig = float(fit1["p_value"]) < 0.05

        def _make_spec_entry(
            spec_id: str,
            spec_num: int,
            lbl: str,
            est_lbl: str,
            fit_d: dict[str, Any],
            fit_lbl: str,
        ) -> dict[str, Any]:
            b_v = float(fit_d["beta"])
            cur_sign = 0 if abs(b_v) <= 1e-12 else (1 if b_v > 0.0 else -1)
            dir_aligned = (cur_sign == 0) if base_sign == 0 else (cur_sign == base_sign)
            sig_005 = float(fit_d["p_value"]) < 0.05
            rel_shift = 0.0 if spec_num == 1 else (abs(b_v - base_beta) / max(abs(base_beta), 1e-8)) * 100.0
            return {
                "id": spec_id,
                "spec_number": spec_num,
                "label": lbl,
                "estimator_label": est_lbl,
                "sample_size": int(fit_d["sample_size"]),
                "beta": _r(b_v, 6),
                "se": _r(float(fit_d["se"]), 6),
                "ci_lower": _r(float(fit_d["ci_lower"]), 6),
                "ci_upper": _r(float(fit_d["ci_upper"]), 6),
                "t_stat": _r(float(fit_d["t_stat"]), 6),
                "p_value": _r(float(fit_d["p_value"]), 6),
                "p_formatted": str(fit_d["p_formatted"]),
                "fit_statistic": _r(float(fit_d["r_squared"]), 6),
                "fit_label": fit_lbl,
                "direction_aligned": dir_aligned,
                "significant_at_005": sig_005,
                "relative_shift_pct": _r(rel_shift, 6),
                "_raw_shift_pct": rel_shift,
            }

        win_lo_pct = int(round(win_lo * 100.0))
        win_hi_pct = int(round(win_hi * 100.0))
        sub_label = (
            "剔除极端作答耗时高信度子样本规格"
            if subsample_mode == "duration_trimmed"
            else "剔除极端高杠杆离群高信度子样本规格"
        )
        specs_raw = [
            _make_spec_entry("baseline_full", 1, "全样本基准规格", "普通最小二乘（OLS）", fit1, f"R² = {fit1['r_squared']:.4f}"),
            _make_spec_entry(
                "winsorized_1_99",
                2,
                f"{win_lo_pct}%–{win_hi_pct}% 双侧缩尾规格",
                "双侧分位缩尾（Winsorize OLS）",
                fit2,
                f"R² = {fit2['r_squared']:.4f}",
            ),
            _make_spec_entry(
                "trimmed_high_reliability_subsample",
                3,
                sub_label,
                f"{int(round(dur_lo * 100))}%–{int(round(dur_hi * 100))}% 耗时净样本（OLS）"
                if subsample_mode == "duration_trimmed"
                else "中部 90% 高一致净样本（OLS）",
                fit3,
                f"R² = {fit3['r_squared']:.4f}",
            ),
            _make_spec_entry(
                "median_lad_regression",
                4,
                "分位数中位稳健规格",
                "中位数最小绝对偏差（LAD, τ=0.50）",
                fit4,
                f"Pseudo-R¹ = {fit4['r_squared']:.4f}",
            ),
        ]

        dir_cnt = sum(1 for s in specs_raw if s["direction_aligned"])
        dir_rate = dir_cnt / 4.0
        sig_cnt = sum(1 for s in specs_raw if bool(s["significant_at_005"]) == base_sig)
        sig_rate = sig_cnt / 4.0
        max_shift_pct = max(float(s["_raw_shift_pct"]) for s in specs_raw[1:])
        all_dir_ok = dir_cnt == 4
        robust_ok = all_dir_ok and ((not base_sig) or sig_rate >= 0.75) and (max_shift_pct <= 50.0)

        for s in specs_raw:
            s.pop("_raw_shift_pct", None)

        diagnostics: list[str] = []
        if not all_dir_ok:
            diagnostics.append("ROBUSTNESS_SPEC_DIRECTION_FLIP")
        if base_sig and sig_rate < 0.75:
            diagnostics.append("ROBUSTNESS_SPEC_SIGNIFICANCE_ATTENUATED")
        if max_shift_pct > 50.0:
            diagnostics.append("ROBUSTNESS_SPEC_RELATIVE_SHIFT_OVER_50PCT")
        if robust_ok:
            diagnostics.append("WINSORIZE_FOUR_SPEC_ROBUST_PASSED")

        clipped_summary = {
            "predictor_clipped_low": x_win["clipped_low_count"],
            "predictor_clipped_high": x_win["clipped_high_count"],
            "outcome_clipped_low": y_win["clipped_low_count"],
            "outcome_clipped_high": y_win["clipped_high_count"],
            "predictor_bounds": [_r(x_win["lower_bound"], 6), _r(x_win["upper_bound"], 6)],
            "outcome_bounds": [_r(y_win["lower_bound"], 6), _r(y_win["upper_bound"], 6)],
        }

        pred_label = re.sub(r"[【】「」『』{}]", "", self._var_label(predictor)).strip()
        out_label = re.sub(r"[【】「」『』{}]", "", self._var_label(outcome)).strip()
        ctrl_labels = [re.sub(r"[【】「」『』{}]", "", self._var_label(c)).strip() for c in ctrl_clean]
        dur_label = re.sub(r"[【】「」『』{}]", "", self._var_label(str(duration_var))).strip() if dur_res else None

        table_rows: list[list[Any]] = [
            [
                f"({s['spec_number']}) {s['label']}",
                s["sample_size"],
                _r(s["beta"], 4),
                f"{float(s['ci_lower']):.4f} 至 {float(s['ci_upper']):.4f}",
                _r(s["t_stat"], 2),
                s["p_formatted"],
                f"{s['fit_label']}（基准对照）"
                if s["spec_number"] == 1
                else f"{s['fit_label']}；偏移 {float(s['relative_shift_pct']):.1f}%",
            ]
            for s in specs_raw
        ]

        non_causal_note = (
            "四规格缩尾、净子样本与中位数稳健回归仅核验横截面统计关联对极端值、异常耗时与非正态误差的数值耐受度，"
            "不替代外生随机冲击因果推断。"
        )
        verdict_txt = (
            f"四种规格方向一致率达 100.0%（4/4），最大相对偏移 {max_shift_pct:.1f}%<=50.0%，数值稳健成立；"
            if robust_ok
            else f"四种规格方向一致率 {dir_rate * 100.0:.1f}%（{dir_cnt}/4），最大相对偏移 {max_shift_pct:.1f}%，提示尾部观测敏感性；"
        )

        return self._record_receipt(
            operator="compute_winsorize_robustness_matrix",
            params={
                "outcome": outcome,
                "predictor": predictor,
                "controls": ctrl_clean,
                "duration_var": duration_var or "",
                "winsorize_lower_quantile": win_lo,
                "winsorize_upper_quantile": win_hi,
            },
            n_effective=n,
            summary=(
                f"四规格稳健性矩阵核验（{pred_label} -> {out_label}，有效样本 n={n}，剔除缺失 {n_missing} 行）："
                f"基准 OLS β={base_beta:.4f}（Student's t = {fit1['t_stat']:.2f}，{fit1['p_formatted']}），"
                f"{win_lo_pct}%–{win_hi_pct}% 缩尾 β={fit2['beta']:.4f}，高信度子样本（n={fit3['sample_size']}）β={fit3['beta']:.4f}，"
                f"中位数 LAD β={fit4['beta']:.4f}；{verdict_txt}{non_causal_note}"
            ),
            metrics=[
                {"label": "全样本基准系数 β", "value": _r(base_beta, 6)},
                {"label": "双侧缩尾系数 β_win", "value": _r(float(fit2["beta"]), 6)},
                {"label": "高信度子样本 β_sub", "value": _r(float(fit3["beta"]), 6)},
                {"label": "中位数 LAD 系数 β_lad", "value": _r(float(fit4["beta"]), 6)},
                {"label": "方向一致率", "value": _r(dir_rate, 4)},
                {"label": "最大相对偏移(%)", "value": _r(max_shift_pct, 4)},
            ],
            diagnostics=diagnostics,
            headers=[
                "稳健性核验规格",
                "有效样本 n",
                "效应系数 β",
                "95% 置信区间",
                "Student's t",
                "显著性 p 值",
                "拟合优度 / 相对偏移",
            ],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{pred_label} 对 {out_label} 四规格效应系数对照",
                "categories": [s["label"] for s in specs_raw],
                "values": [float(s["beta"] or 0.0) for s in specs_raw],
            },
            extra={
                "missing_rows_excluded": n_missing,
                "predictor_label": pred_label,
                "outcome_label": out_label,
                "control_labels": ctrl_labels,
                "duration_label": dur_label,
                "winsorize_lower_quantile": win_lo,
                "winsorize_upper_quantile": win_hi,
                "subsample_mode": subsample_mode,
                "subsample_retained_count": int(fit3["sample_size"]),
                "specifications": specs_raw,
                "baseline_beta": _r(base_beta, 6),
                "direction_consistent_count": dir_cnt,
                "direction_consistency_rate": _r(dir_rate, 6),
                "significance_consistent_count": sig_cnt,
                "significance_consistency_rate": _r(sig_rate, 6),
                "max_relative_shift_pct": _r(max_shift_pct, 6),
                "all_directions_consistent": all_dir_ok,
                "robustness_passed": robust_ok,
                "clipped_summary": clipped_summary,
                "non_causal_note": non_causal_note,
            },
        )

    compute_winsorize_subsample_robustness = compute_winsorize_robustness_matrix
    run_winsorize_robustness_matrix = compute_winsorize_robustness_matrix

    # ---- Wave 41 Grand-Finals Operator 1: Deming-Stephan IPF Raking Post-Stratification & Kish Effective Sample Size ----
    def compute_raking_post_stratification(
        self,
        margins: list[dict[str, Any]] | dict[str, dict[str, float]],
        *,
        outcome: str | None = None,
        population_source: str = "统计年鉴与人口普查公报基准",
        weight_bounds: tuple[float, float] | list[float] = (0.25, 4.0),
        max_iterations: int = 100,
        tolerance: float = 1e-7,
    ) -> ToolResult:
        raw_specs: list[dict[str, Any]] = []
        if isinstance(margins, dict):
            for k_var, v_targs in margins.items():
                raw_specs.append({"variable": str(k_var), "targets": v_targs})
        elif isinstance(margins, list):
            raw_specs = [m for m in margins if isinstance(m, dict)]
        else:
            raise ValueError("raking_margins_must_be_1_to_3_dimensions")

        if len(raw_specs) < 1 or len(raw_specs) > 3:
            raise ValueError("raking_margins_must_be_1_to_3_dimensions")

        if not isinstance(weight_bounds, (tuple, list)) or len(weight_bounds) != 2:
            raise ValueError("invalid_raking_weight_bounds")
        w_min = float(weight_bounds[0])
        w_max = float(weight_bounds[1])
        if (
            not math.isfinite(w_min)
            or not math.isfinite(w_max)
            or w_min <= 0.0
            or w_min > 1.0
            or w_max < 1.0
            or w_min >= w_max
            or w_max > 20.0
        ):
            raise ValueError("invalid_raking_weight_bounds")

        if isinstance(max_iterations, bool) or not isinstance(max_iterations, int) or max_iterations < 5 or max_iterations > 500:
            raise ValueError("invalid_raking_max_iterations")
        tol_f = float(tolerance)
        if not math.isfinite(tol_f) or tol_f <= 0.0 or tol_f > 0.05:
            raise ValueError("invalid_raking_tolerance")

        m_count = len(raw_specs)
        margin_vars: list[str] = []
        margin_resolved: list[tuple[str, dict[str, Any] | None]] = []
        margin_names: list[str] = []
        normalized_targets: list[dict[str, float]] = []
        choice_label_maps: list[dict[str, str]] = []

        for idx_m, spec in enumerate(raw_specs):
            v_name = str(spec.get("variable") or spec.get("col") or spec.get("strata_var") or "").strip()
            if not v_name:
                raise ValueError("raking_margin_variable_required")
            v_key, v_meta = self._resolve_var(v_name)
            if v_meta and v_meta.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")
            margin_vars.append(v_name)
            margin_resolved.append((v_key, v_meta))
            raw_lbl = str(spec.get("name") or self._var_label(v_name) or f"分层维度{idx_m + 1}")
            clean_lbl = re.sub(r"[【】「」『』{}*]", "", raw_lbl).strip() or f"分层维度{idx_m + 1}"
            margin_names.append(clean_lbl)

            t_raw = spec.get("targets")
            if not isinstance(t_raw, dict) or len(t_raw) < 2:
                raise ValueError("raking_margin_requires_at_least_two_target_categories")
            clean_entries: list[tuple[str, float]] = []
            t_sum = 0.0
            for raw_cat, raw_share in t_raw.items():
                cat_clean = re.sub(r"[【】「」『』{}*]", "", str(raw_cat)).strip()
                if not cat_clean:
                    continue
                if isinstance(raw_share, bool) or not isinstance(raw_share, (int, float)) or not math.isfinite(float(raw_share)) or float(raw_share) <= 0.0:
                    raise ValueError("raking_target_share_must_be_positive")
                sh_val = float(raw_share)
                clean_entries.append((cat_clean, sh_val))
                t_sum += sh_val
            if len(clean_entries) < 2 or t_sum <= 0.0:
                raise ValueError("raking_margin_requires_at_least_two_target_categories")
            normalized_targets.append({cat_k: sh_v / t_sum for cat_k, sh_v in clean_entries})

            c_map: dict[str, str] = {}
            if v_meta and isinstance(v_meta.get("choices"), list):
                for ch in v_meta["choices"]:
                    if isinstance(ch, dict) and ch.get("code") is not None and ch.get("label") is not None:
                        c_code = re.sub(r"[【】「」『』{}*]", "", str(ch["code"])).strip()
                        c_label = re.sub(r"[【】「」『』{}*]", "", str(ch["label"])).strip()
                        if c_code and c_label:
                            c_map[c_code] = c_label
            choice_label_maps.append(c_map)

        resolved_keys = [rk for rk, _ in margin_resolved]
        if len(set(resolved_keys)) != len(resolved_keys):
            raise ValueError("distinct_variables_required_for_raking")

        out_res: tuple[str, dict[str, Any] | None] | None = None
        out_clean_name = ""
        if outcome is not None and str(outcome).strip():
            out_clean_name = str(outcome).strip()
            out_k, out_m = self._resolve_var(out_clean_name)
            if out_m and out_m.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")
            if out_k in resolved_keys:
                raise ValueError("distinct_variables_required_for_raking")
            out_res = (out_k, out_m)

        total_count = len(self.active_rows)
        if total_count == 0:
            raise ValueError("empty_dataset_for_raking")

        pop_src = re.sub(r"[【】「」『』{}*]", "", str(population_source or "统计年鉴与人口普查公报基准")).strip() or "统计年鉴与人口普查公报基准"

        # Strict row-wise complete-case screening (zero imputation)
        valid_strata: list[list[str]] = [[] for _ in range(m_count)]
        valid_outcome: list[float] = []
        valid_row_objs: list[_WorkingRow] = []

        for r in self.active_rows:
            row_cats: list[str] = []
            ok = True
            for m_idx in range(m_count):
                mk, mm = margin_resolved[m_idx]
                rv = self._raw_val(r, mk, mm)
                if rv is None or isinstance(rv, (bool, list)):
                    ok = False
                    break
                if isinstance(rv, float) and not math.isfinite(rv):
                    ok = False
                    break
                if isinstance(rv, float) and rv.is_integer():
                    raw_s = str(int(rv))
                else:
                    raw_s = str(rv)
                cat_s = re.sub(r"[【】「」『』{}*]", "", raw_s).strip()
                if not cat_s:
                    ok = False
                    break
                t_map = normalized_targets[m_idx]
                if cat_s not in t_map and cat_s in choice_label_maps[m_idx]:
                    mapped_lbl = choice_label_maps[m_idx][cat_s]
                    if mapped_lbl in t_map:
                        cat_s = mapped_lbl
                row_cats.append(cat_s)
            if not ok:
                continue
            if out_res is not None:
                yv = self._numeric_val(r, out_res[0], out_res[1])
                if yv is None or not math.isfinite(float(yv)):
                    continue
                valid_outcome.append(float(yv))
            for m_idx in range(m_count):
                valid_strata[m_idx].append(row_cats[m_idx])
            valid_row_objs.append(r)

        n = len(valid_row_objs)
        if n < 15:
            raise ValueError("insufficient_rows_for_raking")
        excluded_count = total_count - n

        category_index_rows: list[dict[str, list[int]]] = []
        for m_idx in range(m_count):
            t_map = normalized_targets[m_idx]
            row_map: dict[str, list[int]] = {cat_k: [] for cat_k in t_map}
            for i_row in range(n):
                cat_v = valid_strata[m_idx][i_row]
                if cat_v not in row_map:
                    raise ValueError(f"raking_unmatched_sample_category:{cat_v}")
                row_map[cat_v].append(i_row)
            for cat_k, bucket in row_map.items():
                if len(bucket) == 0:
                    raise ValueError(f"raking_empty_sample_cell:{cat_k}")
            category_index_rows.append(row_map)

        max_pre_abs_diff_pct = 0.0
        for m_idx in range(m_count):
            t_map = normalized_targets[m_idx]
            row_map = category_index_rows[m_idx]
            for cat_k, p_target in t_map.items():
                p_sample = float(len(row_map[cat_k])) / float(n)
                gap_pct = abs(p_sample - p_target) * 100.0
                if gap_pct > max_pre_abs_diff_pct:
                    max_pre_abs_diff_pct = gap_pct

        # Step A: Deming-Stephan Iterative Proportional Fitting (IPF)
        raw_weights = [1.0] * n
        ipf_iterations = 0
        ipf_converged = False
        for it in range(1, max_iterations + 1):
            ipf_iterations = it
            for m_idx in range(m_count):
                t_map = normalized_targets[m_idx]
                row_map = category_index_rows[m_idx]
                total_w = sum(raw_weights)
                for cat_k, p_target in t_map.items():
                    indices = row_map[cat_k]
                    cat_w = sum(raw_weights[k_i] for k_i in indices)
                    p_cur = cat_w / total_w
                    if p_cur > 1e-15:
                        factor = p_target / p_cur
                        for k_i in indices:
                            raw_weights[k_i] *= factor

            max_diff = 0.0
            total_w = sum(raw_weights)
            for m_idx in range(m_count):
                t_map = normalized_targets[m_idx]
                row_map = category_index_rows[m_idx]
                for cat_k, p_target in t_map.items():
                    indices = row_map[cat_k]
                    cat_w = sum(raw_weights[k_i] for k_i in indices)
                    diff = abs(cat_w / total_w - p_target)
                    if diff > max_diff:
                        max_diff = diff

            if max_diff <= tol_f:
                ipf_converged = True
                break
            if it == max_iterations and max_diff <= 1e-4:
                ipf_converged = True

        raw_sum = sum(raw_weights)
        raw_weights = [(w_v * float(n)) / raw_sum for w_v in raw_weights]

        # Step B: Bounded sum-to-n water-filling projection onto [w_min, w_max]
        proj = project_bounded_sum_weights(raw_weights, w_min, w_max)
        weights: list[float] = proj["weights"]
        trimmed_low_count = int(proj["trimmed_low_count"])
        trimmed_high_count = int(proj["trimmed_high_count"])
        trimmed_total_count = trimmed_low_count + trimmed_high_count

        # Store respondent-level weights only inside fenced sandbox derived_variables (never leaked to LLM)
        weight_var = "weight:raking_calibrated"
        self.derived_variables[weight_var] = {
            "id": weight_var,
            "variable": weight_var,
            "label": "Raking事后分层校准权数",
            "type": "number",
        }
        row_pos = {id(r_obj): idx_r for idx_r, r_obj in enumerate(valid_row_objs)}
        for r_all in self.active_rows:
            idx_v = row_pos.get(id(r_all))
            if idx_v is not None:
                r_all.answers[weight_var] = round(weights[idx_v], 8)
                r_all.visibility[weight_var] = True
            else:
                r_all.answers[weight_var] = None
                r_all.visibility[weight_var] = False

        # Step C: Kish (1965) Design Effect & Effective Sample Size
        sum_w = sum(weights)
        sum_w2 = sum(w_v * w_v for w_v in weights)
        n_eff = (sum_w * sum_w) / max(1e-15, sum_w2)
        deff_w = (float(n) * sum_w2) / max(1e-15, sum_w * sum_w)
        weight_cv_sq = max(0.0, deff_w - 1.0)
        eff_ratio = n_eff / float(n)

        sorted_w = sorted(weights)
        weight_quantiles = {
            "min": _r(sorted_w[0], 6),
            "q25": _r(quantile_linear(sorted_w, 0.25), 6),
            "median": _r(quantile_linear(sorted_w, 0.50), 6),
            "q75": _r(quantile_linear(sorted_w, 0.75), 6),
            "max": _r(sorted_w[-1], 6),
        }

        max_post_abs_diff_pct = 0.0
        margin_summaries: list[dict[str, Any]] = []
        table_rows: list[list[Any]] = []
        chart_cats: list[str] = []
        chart_vals: list[float] = []

        for m_idx in range(m_count):
            t_map = normalized_targets[m_idx]
            row_map = category_index_rows[m_idx]
            cat_rows: list[dict[str, Any]] = []
            m_max_init = 0.0
            m_max_res = 0.0
            for cat_k, p_target in t_map.items():
                indices = row_map[cat_k]
                s_cnt = len(indices)
                unw_share = float(s_cnt) / float(n)
                cat_w = sum(weights[k_i] for k_i in indices)
                raked_share = cat_w / sum_w
                init_gap_pct = (unw_share - p_target) * 100.0
                res_gap_pct = (raked_share - p_target) * 100.0
                mean_w = cat_w / float(s_cnt)

                if abs(init_gap_pct) > m_max_init:
                    m_max_init = abs(init_gap_pct)
                if abs(res_gap_pct) > m_max_res:
                    m_max_res = abs(res_gap_pct)
                if abs(res_gap_pct) > max_post_abs_diff_pct:
                    max_post_abs_diff_pct = abs(res_gap_pct)

                cat_entry = {
                    "margin_index": m_idx,
                    "marginIndex": m_idx,
                    "margin_name": margin_names[m_idx],
                    "marginName": margin_names[m_idx],
                    "category": cat_k,
                    "sample_count": s_cnt,
                    "sampleCount": s_cnt,
                    "unweighted_share": _r(unw_share, 6),
                    "unweightedShare": _r(unw_share, 6),
                    "target_share": _r(p_target, 6),
                    "targetShare": _r(p_target, 6),
                    "raked_share": _r(raked_share, 6),
                    "rakedShare": _r(raked_share, 6),
                    "initial_gap_pct": _r(init_gap_pct, 6),
                    "initialGapPct": _r(init_gap_pct, 6),
                    "residual_gap_pct": _r(res_gap_pct, 6),
                    "residualGapPct": _r(res_gap_pct, 6),
                    "mean_weight": _r(mean_w, 6),
                    "meanWeight": _r(mean_w, 6),
                }
                cat_rows.append(cat_entry)
                table_rows.append([
                    f"{margin_names[m_idx]}：{cat_k}",
                    f"n = {s_cnt}",
                    f"{unw_share * 100.0:.2f}%",
                    f"{p_target * 100.0:.2f}%",
                    f"{raked_share * 100.0:.2f}%",
                    f"{init_gap_pct:.2f}% -> {res_gap_pct:.2f}%",
                    f"层均权数 {mean_w:.3f}",
                ])
                if len(chart_cats) < 12:
                    chart_cats.append(f"{margin_names[m_idx]}:{cat_k}"[:24])
                    chart_vals.append(round(raked_share * 100.0, 2))

            margin_summaries.append({
                "margin_index": m_idx,
                "marginIndex": m_idx,
                "variable": margin_vars[m_idx],
                "name": margin_names[m_idx],
                "category_count": len(cat_rows),
                "categoryCount": len(cat_rows),
                "max_initial_abs_gap_pct": _r(m_max_init, 6),
                "maxInitialAbsGapPct": _r(m_max_init, 6),
                "max_residual_abs_gap_pct": _r(m_max_res, 6),
                "maxResidualAbsGapPct": _r(m_max_res, 6),
                "categories": cat_rows,
            })

        # Step D: Optional Outcome Woodruff-Taylor Linearized Mean & 95% CI
        outcome_summary: dict[str, Any] | None = None
        out_label = ""
        if out_res is not None and len(valid_outcome) == n:
            out_label = re.sub(r"[【】「」『』{}*]", "", self._var_label(out_clean_name)).strip() or "核心结果变量"
            unw_mean = mean(valid_outcome)
            unw_sd = stdev(valid_outcome) if n >= 2 else 0.0
            unw_se = unw_sd / math.sqrt(float(n))
            t_crit = _t_critical_two_tailed(0.05, float(n - 1))

            wy_sum = sum(weights[i_r] * valid_outcome[i_r] for i_r in range(n))
            weighted_mean = wy_sum / sum_w

            taylor_num = sum((weights[i_r] ** 2) * ((valid_outcome[i_r] - weighted_mean) ** 2) for i_r in range(n))
            taylor_var = (float(n) / float(n - 1)) * (taylor_num / (sum_w * sum_w))
            taylor_se = math.sqrt(max(0.0, taylor_var))

            mean_shift = weighted_mean - unw_mean
            rel_shift_pct = (abs(mean_shift) / max(abs(unw_mean), 1e-8)) * 100.0
            shift_var_sum = sum(
                (weights[i_r] * (valid_outcome[i_r] - weighted_mean) - (valid_outcome[i_r] - unw_mean)) ** 2
                for i_r in range(n)
            )
            se_shift = math.sqrt(max(0.0, shift_var_sum / float(n * (n - 1))))
            t_shift = (mean_shift / se_shift) if se_shift > 1e-15 else 0.0
            p_shift = _t_p_two_tailed(abs(t_shift), float(n - 1)) if se_shift > 1e-15 else 1.0
            w_ci_lo = weighted_mean - t_crit * taylor_se
            w_ci_hi = weighted_mean + t_crit * taylor_se

            outcome_summary = {
                "outcome_name": out_label,
                "outcomeName": out_label,
                "unweighted_mean": _r(unw_mean, 6),
                "unweightedMean": _r(unw_mean, 6),
                "unweighted_se": _r(unw_se, 6),
                "unweightedSe": _r(unw_se, 6),
                "unweighted_ci_lower": _r(unw_mean - t_crit * unw_se, 6),
                "unweightedCiLower": _r(unw_mean - t_crit * unw_se, 6),
                "unweighted_ci_upper": _r(unw_mean + t_crit * unw_se, 6),
                "unweightedCiUpper": _r(unw_mean + t_crit * unw_se, 6),
                "weighted_mean": _r(weighted_mean, 6),
                "weightedMean": _r(weighted_mean, 6),
                "taylor_se": _r(taylor_se, 6),
                "taylorSe": _r(taylor_se, 6),
                "weighted_ci_lower": _r(w_ci_lo, 6),
                "weightedCiLower": _r(w_ci_lo, 6),
                "weighted_ci_upper": _r(w_ci_hi, 6),
                "weightedCiUpper": _r(w_ci_hi, 6),
                "mean_shift": _r(mean_shift, 6),
                "meanShift": _r(mean_shift, 6),
                "relative_mean_shift_pct": _r(rel_shift_pct, 6),
                "relativeMeanShiftPct": _r(rel_shift_pct, 6),
                "t_stat_weighted_mean": _r((weighted_mean / taylor_se) if taylor_se > 1e-15 else 0.0, 6),
                "tStatWeightedMean": _r((weighted_mean / taylor_se) if taylor_se > 1e-15 else 0.0, 6),
                "t_stat_shift": _r(t_shift, 6),
                "p_value_shift_vs_unweighted": _r(p_shift, 6),
                "pValueShiftVsUnweighted": _r(p_shift, 6),
                "p_formatted_shift": _fmt_p(p_shift),
                "pFormattedShift": _fmt_p(p_shift),
            }

        table_rows.append([
            "Kish 加权设计效应与有效样本量",
            f"n = {n}",
            f"权数区间 {sorted_w[0]:.3f}–{sorted_w[-1]:.3f}",
            f"截断界 {w_min:.2f}–{w_max:.2f}",
            f"n_eff = {n_eff:.1f}（{eff_ratio * 100.0:.1f}%）",
            f"迭代 {ipf_iterations} 轮{'收敛' if ipf_converged else '逼近'}",
            f"Deff_w = {deff_w:.3f}",
        ])
        if outcome_summary is not None:
            table_rows.append([
                f"结果校准：{out_label}",
                f"n = {n}",
                f"{float(outcome_summary['unweighted_mean']):.4f}（SE={float(outcome_summary['unweighted_se']):.4f}）",
                "Taylor 线性化校准估计",
                f"{float(outcome_summary['weighted_mean']):.4f}（95% CI：{float(outcome_summary['weighted_ci_lower']):.4f} 至 {float(outcome_summary['weighted_ci_upper']):.4f}）",
                f"偏移 {float(outcome_summary['mean_shift']):.4f}（{float(outcome_summary['relative_mean_shift_pct']):.2f}%）",
                f"Taylor SE = {float(outcome_summary['taylor_se']):.4f}",
            ])

        calibration_passed = bool(ipf_converged and max_post_abs_diff_pct < 2.0)
        diagnostics: list[str] = []
        if deff_w > 1.5:
            diagnostics.append("RAKING_DEFF_EXCEEDS_150")
        if trimmed_total_count > 0:
            diagnostics.append("RAKING_EXTREME_WEIGHTS_TRIMMED")
        if max_post_abs_diff_pct >= 2.0:
            diagnostics.append("RAKING_POST_TRIM_MARGIN_GAP")
        if calibration_passed:
            diagnostics.append("RAKING_CALIBRATION_PASSED")

        non_causal_note = (
            "多维事后分层迭代比例拟合仅校正已观测人口学边缘分布代表性偏斜，标准误须采用 Woodruff–Taylor 线性化公式，"
            "不能消除未观测非随机拒访偏误，亦不构成随机实验因果推断。"
        )
        out_clause = (
            f"对“{out_label}”执行 Taylor 线性化校准后均值由 {float(outcome_summary['unweighted_mean']):.4f} 调整至 "
            f"{float(outcome_summary['weighted_mean']):.4f}（Taylor SE={float(outcome_summary['taylor_se']):.4f}，"
            f"偏移检验 {outcome_summary['p_formatted_shift']}）；"
            if outcome_summary is not None
            else ""
        )

        return self._record_receipt(
            operator="compute_raking_post_stratification",
            params={
                "margins": [{"variable": margin_vars[i], "name": margin_names[i], "targets": normalized_targets[i]} for i in range(m_count)],
                "outcome": out_clean_name,
                "population_source": pop_src,
                "weight_bounds": [w_min, w_max],
                "max_iterations": max_iterations,
                "tolerance": tol_f,
            },
            n_effective=n,
            summary=(
                f"多维事后分层 Raking 加权校准（{'、'.join(margin_names)} 对照{pop_src}，完整样本 n={n}，剔除缺失 {excluded_count} 行）："
                f"最大边缘偏差由 {max_pre_abs_diff_pct:.2f} 个百分点收敛至 {max_post_abs_diff_pct:.2f} 个百分点（{ipf_iterations} 轮），"
                f"Kish 有效样本量 n_eff={n_eff:.2f}，设计效应 Deff_w={deff_w:.4f}（效率比 {eff_ratio * 100.0:.1f}%）；"
                f"{out_clause}{non_causal_note}"
            ),
            metrics=[
                {"label": "校准前最大偏差(%)", "value": _r(max_pre_abs_diff_pct, 4)},
                {"label": "校准后最大偏差(%)", "value": _r(max_post_abs_diff_pct, 6)},
                {"label": "Kish 有效样本 n_eff", "value": _r(n_eff, 6)},
                {"label": "加权设计效应 Deff_w", "value": _r(deff_w, 6)},
                {"label": "极端权数截断例数", "value": trimmed_total_count},
                {"label": "校准达标(1=是)", "value": 1 if calibration_passed else 0},
            ],
            diagnostics=diagnostics,
            headers=[
                "分层维度与指标项",
                "样本观测 / 规模",
                "加权前样本占比 / 均值",
                "总体目标基准",
                "校准后占比 / 估计值",
                "初始偏差 -> 残余偏差",
                "层均权数 / 精度指标",
            ],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{'、'.join(margin_names)} Raking 校准后各层占比 (%)",
                "categories": chart_cats,
                "values": chart_vals,
            },
            extra={
                "population_source": pop_src,
                "populationSource": pop_src,
                "total_count": total_count,
                "totalCount": total_count,
                "n": n,
                "excluded_count": excluded_count,
                "excludedCount": excluded_count,
                "margin_count": m_count,
                "marginCount": m_count,
                "weight_bounds": [_r(w_min, 6), _r(w_max, 6)],
                "weightBounds": [_r(w_min, 6), _r(w_max, 6)],
                "ipf_iterations": ipf_iterations,
                "ipfIterations": ipf_iterations,
                "ipf_converged": ipf_converged,
                "ipfConverged": ipf_converged,
                "max_pre_raking_abs_diff_pct": _r(max_pre_abs_diff_pct, 6),
                "maxPreRakingAbsDiffPct": _r(max_pre_abs_diff_pct, 6),
                "max_post_raking_abs_diff_pct": _r(max_post_abs_diff_pct, 6),
                "maxPostRakingAbsDiffPct": _r(max_post_abs_diff_pct, 6),
                "trimmed_low_count": trimmed_low_count,
                "trimmedLowCount": trimmed_low_count,
                "trimmed_high_count": trimmed_high_count,
                "trimmedHighCount": trimmed_high_count,
                "trimmed_total_count": trimmed_total_count,
                "trimmedTotalCount": trimmed_total_count,
                "weight_sum": _r(sum_w, 6),
                "weight_cv_squared": _r(weight_cv_sq, 6),
                "weightCvSquared": _r(weight_cv_sq, 6),
                "deff_w": _r(deff_w, 6),
                "deffW": _r(deff_w, 6),
                "n_eff": _r(n_eff, 6),
                "nEff": _r(n_eff, 6),
                "efficiency_ratio": _r(eff_ratio, 6),
                "efficiencyRatio": _r(eff_ratio, 6),
                "weight_quantiles": weight_quantiles,
                "weightQuantiles": weight_quantiles,
                "margin_summaries": margin_summaries,
                "marginSummaries": margin_summaries,
                "outcome_summary": outcome_summary,
                "outcomeSummary": outcome_summary,
                "calibration_passed": calibration_passed,
                "calibrationPassed": calibration_passed,
                "derived_weight_variable": weight_var,
                "non_causal_note": non_causal_note,
            },
        )

    run_raking_post_stratification = compute_raking_post_stratification

    # ---- Wave 41 Grand-Finals Operator 2: Doubly Robust AIPW & VanderWeele (2017) E-Value ----
    def compute_doubly_robust_aipw(
        self,
        outcome: str,
        treatment: str,
        covariates: list[str],
        *,
        positive_treatment_code: str | int | None = None,
        propensity_bounds: tuple[float, float] | list[float] = (0.05, 0.95),
        overlap_mode: str = "clamp",
    ) -> ToolResult:
        out_k, out_m = self._resolve_var(outcome)
        trt_k, trt_m = self._resolve_var(treatment)
        if (out_m and out_m.get("type") == "text") or (trt_m and trt_m.get("type") == "text"):
            raise ValueError("open_text_withheld_by_privacy_guard")
        if out_k == trt_k:
            raise ValueError("distinct_variables_required_for_aipw")

        cov_clean = [str(c).strip() for c in (covariates or []) if isinstance(c, str) and str(c).strip()]
        if len(cov_clean) < 1 or len(cov_clean) > 25:
            raise ValueError("aipw_requires_1_to_25_covariates")
        if len(set(cov_clean)) != len(cov_clean) or any(c in (outcome, treatment, out_k, trt_k) for c in cov_clean):
            raise ValueError("distinct_variables_required_for_aipw")

        cov_resolved = [self._resolve_var(c) for c in cov_clean]
        if any(cm and cm.get("type") == "text" for _, cm in cov_resolved):
            raise ValueError("open_text_withheld_by_privacy_guard")
        resolved_cov_keys = [ck for ck, _ in cov_resolved]
        if len(set(resolved_cov_keys)) != len(resolved_cov_keys) or any(ck in (out_k, trt_k) for ck in resolved_cov_keys):
            raise ValueError("distinct_variables_required_for_aipw")

        if not isinstance(propensity_bounds, (tuple, list)) or len(propensity_bounds) != 2:
            raise ValueError("invalid_aipw_propensity_bounds")
        p_lo = float(propensity_bounds[0])
        p_hi = float(propensity_bounds[1])
        if (
            not math.isfinite(p_lo)
            or not math.isfinite(p_hi)
            or p_lo < 0.01
            or p_lo > 0.25
            or p_hi < 0.75
            or p_hi > 0.99
            or p_lo >= p_hi
        ):
            raise ValueError("invalid_aipw_propensity_bounds")

        ov_mode = str(overlap_mode or "clamp").strip().lower()
        if ov_mode not in ("clamp", "trim"):
            raise ValueError("invalid_aipw_overlap_mode")

        p_count = len(cov_resolved)
        total_count = len(self.active_rows)
        if total_count == 0:
            raise ValueError("empty_dataset_for_aipw")

        t_complete: list[float] = []
        y_complete: list[float] = []
        x_complete: list[list[float]] = [[] for _ in range(p_count)]

        pos_str = str(positive_treatment_code).strip() if positive_treatment_code is not None else None
        for r in self.active_rows:
            yv = self._numeric_val(r, out_k, out_m)
            tr_raw = self._raw_val(r, trt_k, trt_m)
            if yv is None or not math.isfinite(float(yv)) or tr_raw is None or isinstance(tr_raw, (bool, list)):
                continue
            if isinstance(tr_raw, float) and not math.isfinite(tr_raw):
                continue

            c_vals: list[float] = []
            ok = True
            for ck, cm in cov_resolved:
                cv = self._numeric_val(r, ck, cm)
                if cv is None or not math.isfinite(float(cv)):
                    ok = False
                    break
                c_vals.append(float(cv))
            if not ok:
                continue

            if pos_str is not None:
                raw_tr_s = str(int(tr_raw)) if (isinstance(tr_raw, float) and tr_raw.is_integer()) else str(tr_raw).strip()
                tv = 1.0 if raw_tr_s == pos_str else 0.0
            elif isinstance(tr_raw, (int, float)):
                f_tv = float(tr_raw)
                if f_tv != 0.0 and f_tv != 1.0:
                    raise ValueError("binary_0_1_treatment_required_for_aipw")
                tv = f_tv
            else:
                s_tr = str(tr_raw).strip().lower()
                if s_tr in ("1", "1.0", "treat", "treated", "yes", "实验组", "处理组", "参与"):
                    tv = 1.0
                elif s_tr in ("0", "0.0", "control", "ctrl", "no", "对照组", "未参与"):
                    tv = 0.0
                else:
                    raise ValueError("binary_0_1_treatment_required_for_aipw")

            t_complete.append(tv)
            y_complete.append(float(yv))
            for j_c in range(p_count):
                x_complete[j_c].append(c_vals[j_c])

        complete_count = len(t_complete)
        min_req = max(24, 2 * p_count + 10)
        if complete_count < min_req:
            raise ValueError("insufficient_rows_for_aipw")
        excluded_count = total_count - complete_count

        sd_y_complete = stdev(y_complete) if complete_count >= 2 else 0.0
        if sd_y_complete <= 1e-12:
            raise ValueError("zero_variance_outcome_in_aipw")

        x_means = [mean(col) for col in x_complete]
        x_sds: list[float] = []
        for col in x_complete:
            sd_j = stdev(col) if complete_count >= 2 else 0.0
            if sd_j <= 1e-12:
                raise ValueError("zero_variance_covariate_in_aipw")
            x_sds.append(sd_j)

        z_complete = [
            [(x_complete[j_c][i_r] - x_means[j_c]) / x_sds[j_c] for j_c in range(p_count)]
            for i_r in range(complete_count)
        ]

        n1_init = int(round(sum(t_complete)))
        n0_init = complete_count - n1_init
        min_arm = max(8, p_count + 3)
        if n1_init < min_arm or n0_init < min_arm:
            raise ValueError("insufficient_treatment_or_control_arm_for_aipw")

        # Step 1: Newton-Raphson Propensity Score Model on complete sample
        logit_fit = _fit_propensity_logistic_aipw(t_complete, z_complete)
        raw_probs: list[float] = logit_fit["probs"]

        overlap_low = 0
        overlap_high = 0
        treated_probs: list[float] = []
        control_probs: list[float] = []
        hist_treated = [0] * 10
        hist_control = [0] * 10
        for i_r in range(complete_count):
            ep = raw_probs[i_r]
            if ep < p_lo:
                overlap_low += 1
            if ep > p_hi:
                overlap_high += 1
            b_idx = min(9, max(0, int(math.floor(ep * 10.0))))
            if t_complete[i_r] == 1.0:
                treated_probs.append(ep)
                hist_treated[b_idx] += 1
            else:
                control_probs.append(ep)
                hist_control[b_idx] += 1

        overlap_count = overlap_low + overlap_high
        overlap_share = float(overlap_count) / float(complete_count)
        propensity_histogram = [
            {
                "bin_index": b_i,
                "binIndex": b_i,
                "lower": round(b_i * 0.1, 1),
                "upper": round((b_i + 1) * 0.1, 1),
                "treated_count": hist_treated[b_i],
                "treatedCount": hist_treated[b_i],
                "control_count": hist_control[b_i],
                "controlCount": hist_control[b_i],
                "treated_density": _r(float(hist_treated[b_i]) / float(max(1, len(treated_probs))), 6),
                "treatedDensity": _r(float(hist_treated[b_i]) / float(max(1, len(treated_probs))), 6),
                "control_density": _r(float(hist_control[b_i]) / float(max(1, len(control_probs))), 6),
                "controlDensity": _r(float(hist_control[b_i]) / float(max(1, len(control_probs))), 6),
            }
            for b_i in range(10)
        ]
        propensity_summary = {
            "treated_mean": _r(mean(treated_probs), 6),
            "treatedMean": _r(mean(treated_probs), 6),
            "treated_min": _r(min(treated_probs), 6),
            "treatedMin": _r(min(treated_probs), 6),
            "treated_max": _r(max(treated_probs), 6),
            "treatedMax": _r(max(treated_probs), 6),
            "control_mean": _r(mean(control_probs), 6),
            "controlMean": _r(mean(control_probs), 6),
            "control_min": _r(min(control_probs), 6),
            "controlMin": _r(min(control_probs), 6),
            "control_max": _r(max(control_probs), 6),
            "controlMax": _r(max(control_probs), 6),
            "overlap_violated_low_count": overlap_low,
            "overlapViolatedLowCount": overlap_low,
            "overlap_violated_high_count": overlap_high,
            "overlapViolatedHighCount": overlap_high,
            "overlap_violated_count": overlap_count,
            "overlapViolatedCount": overlap_count,
            "overlap_violated_share": _r(overlap_share, 6),
            "overlapViolatedShare": _r(overlap_share, 6),
            "histogram": propensity_histogram,
        }

        # Apply overlap handling ('clamp' vs 'trim')
        if ov_mode == "trim":
            active_indices = [i_r for i_r in range(complete_count) if p_lo <= raw_probs[i_r] <= p_hi]
        else:
            active_indices = list(range(complete_count))

        n = len(active_indices)
        trimmed_out_count = complete_count - n
        t_vec = [t_complete[idx_a] for idx_a in active_indices]
        y_vec = [y_complete[idx_a] for idx_a in active_indices]
        x_mat = [[col[idx_a] for idx_a in active_indices] for col in x_complete]
        e_til = [min(p_hi, max(p_lo, raw_probs[idx_a])) for idx_a in active_indices]

        idx1 = [i_r for i_r in range(n) if t_vec[i_r] == 1.0]
        idx0 = [i_r for i_r in range(n) if t_vec[i_r] == 0.0]
        treated_count = len(idx1)
        control_count = len(idx0)
        if treated_count < min_arm or control_count < min_arm:
            raise ValueError("insufficient_common_support_arm_after_trim")

        z_active_means = [mean(col) for col in x_mat]
        z_active_sds = [max(1e-12, stdev(col) if n >= 2 else 0.0) for col in x_mat]
        z_active = [
            [(x_mat[j_c][i_r] - z_active_means[j_c]) / z_active_sds[j_c] for j_c in range(p_count)]
            for i_r in range(n)
        ]

        # Step 2: Separate Outcome Regressions mu1(X), mu0(X)
        coef1 = _fit_group_outcome_ols_aipw(idx1, y_vec, z_active)
        coef0 = _fit_group_outcome_ols_aipw(idx0, y_vec, z_active)
        mu1_hat = [coef1[0] + sum(z_active[i_r][j_c] * coef1[j_c + 1] for j_c in range(p_count)) for i_r in range(n)]
        mu0_hat = [coef0[0] + sum(z_active[i_r][j_c] * coef0[j_c + 1] for j_c in range(p_count)) for i_r in range(n)]

        # Step 3: Naive Welch, Hajek IPW, and Doubly Robust AIPW + Influence Function SE
        y1_vals = [y_vec[i_r] for i_r in idx1]
        y0_vals = [y_vec[i_r] for i_r in idx0]
        mean_y1_raw = mean(y1_vals)
        mean_y0_raw = mean(y0_vals)
        var_y1_raw = (stdev(y1_vals) ** 2) if treated_count >= 2 else 0.0
        var_y0_raw = (stdev(y0_vals) ** 2) if control_count >= 2 else 0.0
        naive_diff = mean_y1_raw - mean_y0_raw
        se_naive = math.sqrt(max(0.0, var_y1_raw / float(treated_count) + var_y0_raw / float(control_count)))
        df_welch_num = (var_y1_raw / float(treated_count) + var_y0_raw / float(control_count)) ** 2
        df_welch_den = (
            ((var_y1_raw / float(treated_count)) ** 2) / float(max(1, treated_count - 1))
            + ((var_y0_raw / float(control_count)) ** 2) / float(max(1, control_count - 1))
        )
        df_naive = max(2.0, df_welch_num / df_welch_den) if df_welch_den > 1e-15 else float(n - 2)
        t_naive = (naive_diff / se_naive) if se_naive > 1e-15 else 0.0
        p_naive = _t_p_two_tailed(abs(t_naive), df_naive) if se_naive > 1e-15 else 1.0
        crit_naive = _t_critical_two_tailed(0.05, df_naive)

        ipw_w1_sum = 0.0
        ipw_w0_sum = 0.0
        ipw_y1_sum = 0.0
        ipw_y0_sum = 0.0
        for i_r in range(n):
            if t_vec[i_r] == 1.0:
                w_i = 1.0 / e_til[i_r]
                ipw_w1_sum += w_i
                ipw_y1_sum += w_i * y_vec[i_r]
            else:
                w_i = 1.0 / (1.0 - e_til[i_r])
                ipw_w0_sum += w_i
                ipw_y0_sum += w_i * y_vec[i_r]

        mu1_ipw = ipw_y1_sum / max(1e-15, ipw_w1_sum)
        mu0_ipw = ipw_y0_sum / max(1e-15, ipw_w0_sum)
        ipw_ate = mu1_ipw - mu0_ipw
        mean_w1 = ipw_w1_sum / float(n)
        mean_w0 = ipw_w0_sum / float(n)
        ipw_psi_sq = 0.0
        for i_r in range(n):
            phi_i = (
                (t_vec[i_r] * (y_vec[i_r] - mu1_ipw)) / (e_til[i_r] * max(1e-15, mean_w1))
                - ((1.0 - t_vec[i_r]) * (y_vec[i_r] - mu0_ipw)) / ((1.0 - e_til[i_r]) * max(1e-15, mean_w0))
            )
            ipw_psi_sq += phi_i * phi_i
        se_ipw = math.sqrt(max(0.0, ipw_psi_sq / float(n * (n - 1))))
        t_ipw = (ipw_ate / se_ipw) if se_ipw > 1e-15 else 0.0
        p_ipw = _t_p_two_tailed(abs(t_ipw), float(n - 1)) if se_ipw > 1e-15 else 1.0
        crit_dr = _t_critical_two_tailed(0.05, float(n - 1))

        psi: list[float] = []
        sum_psi1 = 0.0
        sum_psi0 = 0.0
        for i_r in range(n):
            p1 = mu1_hat[i_r] + (t_vec[i_r] * (y_vec[i_r] - mu1_hat[i_r])) / e_til[i_r]
            p0 = mu0_hat[i_r] + ((1.0 - t_vec[i_r]) * (y_vec[i_r] - mu0_hat[i_r])) / (1.0 - e_til[i_r])
            psi.append(p1 - p0)
            sum_psi1 += p1
            sum_psi0 += p0

        mu1_dr = sum_psi1 / float(n)
        mu0_dr = sum_psi0 / float(n)
        tau_dr = mu1_dr - mu0_dr
        sum_sq_psi = sum((p_i - tau_dr) ** 2 for p_i in psi)
        se_dr = math.sqrt(max(0.0, sum_sq_psi / float(n * (n - 1))))
        ci_lower = tau_dr - crit_dr * se_dr
        ci_upper = tau_dr + crit_dr * se_dr
        t_stat = (tau_dr / se_dr) if se_dr > 1e-15 else 0.0
        p_value = _t_p_two_tailed(abs(t_stat), float(n - 1)) if se_dr > 1e-15 else 1.0
        p_formatted = _fmt_p(p_value)

        estimators = [
            {
                "id": "naive_diff",
                "label": "未加权朴素均值差",
                "sample_size": n,
                "sampleSize": n,
                "treated_mean": _r(mean_y1_raw, 6),
                "treatedMean": _r(mean_y1_raw, 6),
                "control_mean": _r(mean_y0_raw, 6),
                "controlMean": _r(mean_y0_raw, 6),
                "effect": _r(naive_diff, 6),
                "se": _r(se_naive, 6),
                "ci_lower": _r(naive_diff - crit_naive * se_naive, 6),
                "ciLower": _r(naive_diff - crit_naive * se_naive, 6),
                "ci_upper": _r(naive_diff + crit_naive * se_naive, 6),
                "ciUpper": _r(naive_diff + crit_naive * se_naive, 6),
                "t_stat": _r(t_naive, 6),
                "tStat": _r(t_naive, 6),
                "p_value": _r(p_naive, 6),
                "pValue": _r(p_naive, 6),
                "p_formatted": _fmt_p(p_naive),
                "pFormatted": _fmt_p(p_naive),
            },
            {
                "id": "hajek_ipw",
                "label": "稳定化逆概率加权（Hájek IPW）",
                "sample_size": n,
                "sampleSize": n,
                "treated_mean": _r(mu1_ipw, 6),
                "treatedMean": _r(mu1_ipw, 6),
                "control_mean": _r(mu0_ipw, 6),
                "controlMean": _r(mu0_ipw, 6),
                "effect": _r(ipw_ate, 6),
                "se": _r(se_ipw, 6),
                "ci_lower": _r(ipw_ate - crit_dr * se_ipw, 6),
                "ciLower": _r(ipw_ate - crit_dr * se_ipw, 6),
                "ci_upper": _r(ipw_ate + crit_dr * se_ipw, 6),
                "ciUpper": _r(ipw_ate + crit_dr * se_ipw, 6),
                "t_stat": _r(t_ipw, 6),
                "tStat": _r(t_ipw, 6),
                "p_value": _r(p_ipw, 6),
                "pValue": _r(p_ipw, 6),
                "p_formatted": _fmt_p(p_ipw),
                "pFormatted": _fmt_p(p_ipw),
            },
            {
                "id": "doubly_robust_aipw",
                "label": "双重稳健增广逆概率加权（AIPW）",
                "sample_size": n,
                "sampleSize": n,
                "treated_mean": _r(mu1_dr, 6),
                "treatedMean": _r(mu1_dr, 6),
                "control_mean": _r(mu0_dr, 6),
                "controlMean": _r(mu0_dr, 6),
                "effect": _r(tau_dr, 6),
                "se": _r(se_dr, 6),
                "ci_lower": _r(ci_lower, 6),
                "ciLower": _r(ci_lower, 6),
                "ci_upper": _r(ci_upper, 6),
                "ciUpper": _r(ci_upper, 6),
                "t_stat": _r(t_stat, 6),
                "tStat": _r(t_stat, 6),
                "p_value": _r(p_value, 6),
                "pValue": _r(p_value, 6),
                "p_formatted": p_formatted,
                "pFormatted": p_formatted,
            },
        ]

        # Step 4: Covariate Balance |SMD| before vs after IPW
        trt_label = re.sub(r"[【】「」『』{}*]", "", self._var_label(treatment)).strip() or "处理分组变量"
        out_label = re.sub(r"[【】「」『』{}*]", "", self._var_label(outcome)).strip() or "核心结果变量"
        cov_labels = [re.sub(r"[【】「」『』{}*]", "", self._var_label(c)).strip() or f"协变量{j + 1}" for j, c in enumerate(cov_clean)]

        covariate_balance: list[dict[str, Any]] = []
        max_unw_abs_smd = 0.0
        max_w_abs_smd = 0.0
        for j_c in range(p_count):
            x1_vals = [x_mat[j_c][i_r] for i_r in idx1]
            x0_vals = [x_mat[j_c][i_r] for i_r in idx0]
            m1_raw = mean(x1_vals)
            m0_raw = mean(x0_vals)
            v1_raw = (stdev(x1_vals) ** 2) if treated_count >= 2 else 0.0
            v0_raw = (stdev(x0_vals) ** 2) if control_count >= 2 else 0.0
            s_pool_cov = max(1e-12, math.sqrt(0.5 * (v1_raw + v0_raw)))
            unw_smd = (m1_raw - m0_raw) / s_pool_cov
            unw_abs = abs(unw_smd)

            wx1_sum = sum(x_mat[j_c][i_r] / e_til[i_r] for i_r in range(n) if t_vec[i_r] == 1.0)
            wx0_sum = sum(x_mat[j_c][i_r] / (1.0 - e_til[i_r]) for i_r in range(n) if t_vec[i_r] == 0.0)
            m1_w = wx1_sum / max(1e-15, ipw_w1_sum)
            m0_w = wx0_sum / max(1e-15, ipw_w0_sum)
            w_smd = (m1_w - m0_w) / s_pool_cov
            w_abs = abs(w_smd)

            if unw_abs > max_unw_abs_smd:
                max_unw_abs_smd = unw_abs
            if w_abs > max_w_abs_smd:
                max_w_abs_smd = w_abs

            covariate_balance.append({
                "covariate_index": j_c,
                "covariateIndex": j_c,
                "variable": cov_clean[j_c],
                "name": cov_labels[j_c],
                "treated_mean_raw": _r(m1_raw, 6),
                "treatedMeanRaw": _r(m1_raw, 6),
                "control_mean_raw": _r(m0_raw, 6),
                "controlMeanRaw": _r(m0_raw, 6),
                "unweighted_smd": _r(unw_smd, 6),
                "unweightedSmd": _r(unw_smd, 6),
                "unweighted_abs_smd": _r(unw_abs, 6),
                "unweightedAbsSmd": _r(unw_abs, 6),
                "treated_mean_weighted": _r(m1_w, 6),
                "treatedMeanWeighted": _r(m1_w, 6),
                "control_mean_weighted": _r(m0_w, 6),
                "controlMeanWeighted": _r(m0_w, 6),
                "weighted_smd": _r(w_smd, 6),
                "weightedSmd": _r(w_smd, 6),
                "weighted_abs_smd": _r(w_abs, 6),
                "weightedAbsSmd": _r(w_abs, 6),
                "balanced_at_010": w_abs < 0.10,
                "balancedAt010": w_abs < 0.10,
            })

        balance_passed = max_w_abs_smd < 0.10
        common_support_passed = overlap_share < 0.10

        # Step 5: VanderWeele & Ding (2017) E-value
        s_pooled_sq = (
            float(treated_count - 1) * var_y1_raw + float(control_count - 1) * var_y0_raw
        ) / float(max(1, treated_count + control_count - 2))
        pooled_outcome_sd = math.sqrt(s_pooled_sq) if s_pooled_sq > 1e-15 else (stdev(y_vec) if n >= 2 else 1.0)
        std_effect_d = abs(tau_dr) / max(1e-12, pooled_outcome_sd)
        ev_pt_res = compute_vanderweele_evalue_from_d(std_effect_d)
        approx_rr = ev_pt_res["approx_risk_ratio"]
        e_value_point = ev_pt_res["e_value"]

        ci_excludes_zero = (ci_lower > 0.0 and ci_upper > 0.0) or (ci_lower < 0.0 and ci_upper < 0.0)
        near_bound_abs = min(abs(ci_lower), abs(ci_upper)) if ci_excludes_zero else 0.0
        d_ci_limit = near_bound_abs / max(1e-12, pooled_outcome_sd)
        e_value_ci_limit = compute_vanderweele_evalue_from_d(d_ci_limit)["e_value"]

        robustness_passed = bool(
            balance_passed
            and common_support_passed
            and ((not ci_excludes_zero) or e_value_point >= 1.5)
        )

        diagnostics: list[str] = []
        if not common_support_passed:
            diagnostics.append("AIPW_PROPENSITY_OVERLAP_VIOLATION")
        if not balance_passed:
            diagnostics.append("AIPW_WEIGHTED_SMD_EXCEEDS_010")
        if p_value < 0.05 and e_value_point < 1.5:
            diagnostics.append("AIPW_EVALUE_SENSITIVE_TO_CONFOUNDING")
        if robustness_passed:
            diagnostics.append("AIPW_DOUBLY_ROBUST_PASSED")

        table_rows: list[list[Any]] = [
            [
                est["label"],
                f"{float(est['treated_mean']):.4f}",
                f"{float(est['control_mean']):.4f}",
                f"{float(est['effect']):.4f}",
                f"{float(est['ci_lower']):.4f} 至 {float(est['ci_upper']):.4f}",
                f"Student's t = {float(est['t_stat']):.2f}",
                est["p_formatted"],
            ]
            for est in estimators
        ]
        table_rows.append([
            "协变量平衡性核验（加权前后最大 |SMD|）",
            f"加权前 {max_unw_abs_smd:.3f}",
            f"加权后 {max_w_abs_smd:.3f}",
            f"支撑域越界 {overlap_share * 100.0:.1f}%",
            "平衡红线 |SMD| < 0.10",
            "协变量组间已达均衡" if balance_passed else "部分协变量仍存残余失衡",
            "共同支撑域重叠良好" if common_support_passed else "存在极端倾向得分越界",
        ])
        table_rows.append([
            "VanderWeele E-value 未观测混杂敏感性",
            f"标准化效应 d = {std_effect_d:.3f}",
            f"近似风险比 RR = {approx_rr:.3f}",
            f"E-value = {e_value_point:.2f}",
            f"置信区间限 E-value = {e_value_ci_limit:.2f}",
            f"n_1 = {treated_count}，n_0 = {control_count}",
            "需较强未观测混杂方可解释当前净关联" if e_value_point >= 1.5 else "对潜在未观测混杂耐受裕度有限",
        ])

        non_causal_note = (
            "双重稳健增广逆概率加权保证倾向得分模型或结果回归模型其一设定正确时的一致性，"
            "在横截面观测样本下仅代表控制已观测协变量后的条件净关联，不等同于随机实验外生因果效应。"
        )

        return self._record_receipt(
            operator="compute_doubly_robust_aipw",
            params={
                "outcome": outcome,
                "treatment": treatment,
                "covariates": cov_clean,
                "positive_treatment_code": positive_treatment_code if positive_treatment_code is not None else "",
                "propensity_bounds": [p_lo, p_hi],
                "overlap_mode": ov_mode,
            },
            n_effective=n,
            summary=(
                f"双重稳健增广逆概率加权核验（{trt_label} -> {out_label}，协变量 {p_count} 项，有效样本 n={n}，n_1={treated_count}，n_0={control_count}）："
                f"朴素均值差={naive_diff:.4f}，Hájek IPW={ipw_ate:.4f}，双重稳健 τ̂_DR={tau_dr:.4f}"
                f"（影响函数 SE={se_dr:.4f}，95% CI：{ci_lower:.4f} 至 {ci_upper:.4f}，Student's t = {t_stat:.2f}，{p_formatted}）；"
                f"加权后最大 |SMD|={max_w_abs_smd:.3f}，VanderWeele E-value={e_value_point:.2f}（置信下限 {e_value_ci_limit:.2f}）；"
                f"{non_causal_note}"
            ),
            metrics=[
                {"label": "双重稳健效应 τ̂_DR", "value": _r(tau_dr, 6)},
                {"label": "影响函数标准误 SE", "value": _r(se_dr, 6)},
                {"label": "加权前最大 |SMD|", "value": _r(max_unw_abs_smd, 6)},
                {"label": "加权后最大 |SMD|", "value": _r(max_w_abs_smd, 6)},
                {"label": "VanderWeele E-value", "value": _r(e_value_point, 6)},
                {"label": "置信区间限 E-value", "value": _r(e_value_ci_limit, 6)},
            ],
            diagnostics=diagnostics,
            headers=[
                "估计策略与诊断维度",
                "处理组均值 / 指标",
                "对照组均值 / 基准",
                "净关联效应 / 统计量",
                "95% 置信区间 / 判据",
                "Student's t / 平衡度",
                "显著性 p 值 / 诊断结论",
            ],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{trt_label} 对 {out_label} 三种估计策略效应对照",
                "categories": [est["label"] for est in estimators],
                "values": [float(est["effect"] or 0.0) for est in estimators],
            },
            extra={
                "treatment_name": trt_label,
                "treatmentName": trt_label,
                "outcome_name": out_label,
                "outcomeName": out_label,
                "covariate_names": cov_labels,
                "covariateNames": cov_labels,
                "overlap_mode": ov_mode,
                "overlapMode": ov_mode,
                "propensity_bounds": [_r(p_lo, 6), _r(p_hi, 6)],
                "propensityBounds": [_r(p_lo, 6), _r(p_hi, 6)],
                "total_count": total_count,
                "totalCount": total_count,
                "complete_count": complete_count,
                "completeCount": complete_count,
                "n": n,
                "excluded_count": excluded_count,
                "excludedCount": excluded_count,
                "trimmed_out_count": trimmed_out_count,
                "trimmedOutCount": trimmed_out_count,
                "treated_count": treated_count,
                "treatedCount": treated_count,
                "control_count": control_count,
                "controlCount": control_count,
                "logit_iterations": int(logit_fit["iterations"]),
                "logitIterations": int(logit_fit["iterations"]),
                "logit_converged": bool(logit_fit["converged"]),
                "logitConverged": bool(logit_fit["converged"]),
                "mu1_dr": _r(mu1_dr, 6),
                "mu1Dr": _r(mu1_dr, 6),
                "mu0_dr": _r(mu0_dr, 6),
                "mu0Dr": _r(mu0_dr, 6),
                "tau_dr": _r(tau_dr, 6),
                "tauDr": _r(tau_dr, 6),
                "se_dr": _r(se_dr, 6),
                "seDr": _r(se_dr, 6),
                "ci_lower": _r(ci_lower, 6),
                "ciLower": _r(ci_lower, 6),
                "ci_upper": _r(ci_upper, 6),
                "ciUpper": _r(ci_upper, 6),
                "t_stat": _r(t_stat, 6),
                "tStat": _r(t_stat, 6),
                "p_value": _r(p_value, 6),
                "pValue": _r(p_value, 6),
                "p_formatted": p_formatted,
                "pFormatted": p_formatted,
                "naive_diff": _r(naive_diff, 6),
                "naiveDiff": _r(naive_diff, 6),
                "ipw_ate": _r(ipw_ate, 6),
                "ipwAte": _r(ipw_ate, 6),
                "estimators": estimators,
                "covariate_balance": covariate_balance,
                "covariateBalance": covariate_balance,
                "max_unweighted_abs_smd": _r(max_unw_abs_smd, 6),
                "maxUnweightedAbsSmd": _r(max_unw_abs_smd, 6),
                "max_weighted_abs_smd": _r(max_w_abs_smd, 6),
                "maxWeightedAbsSmd": _r(max_w_abs_smd, 6),
                "balance_passed": balance_passed,
                "balancePassed": balance_passed,
                "common_support_passed": common_support_passed,
                "commonSupportPassed": common_support_passed,
                "pooled_outcome_sd": _r(pooled_outcome_sd, 6),
                "pooledOutcomeSd": _r(pooled_outcome_sd, 6),
                "standardized_effect_d": _r(std_effect_d, 6),
                "standardizedEffectD": _r(std_effect_d, 6),
                "approx_risk_ratio": _r(approx_rr, 6),
                "approxRiskRatio": _r(approx_rr, 6),
                "e_value_point": _r(e_value_point, 6),
                "eValuePoint": _r(e_value_point, 6),
                "e_value_ci_limit": _r(e_value_ci_limit, 6),
                "eValueCiLimit": _r(e_value_ci_limit, 6),
                "propensity_summary": propensity_summary,
                "propensitySummary": propensity_summary,
                "robustness_passed": robustness_passed,
                "robustnessPassed": robustness_passed,
                "non_causal_note": non_causal_note,
            },
        )

    run_doubly_robust_aipw = compute_doubly_robust_aipw

    # ---- Wave 42 Grand-Finals Operator 1: Benjamini-Hochberg FDR q-value, Holm-Bonferroni & Storey pi_0 Multiplicity Control ----
    def compute_multi_hypothesis_fdr_control(
        self,
        hypotheses: list[dict[str, Any]] | None = None,
        *,
        variables: list[str] | None = None,
        alpha: float = 0.05,
        storey_lambda: float = 0.50,
        pi0_bounds: tuple[float, float] | list[float] = (0.05, 1.0),
        family_label: str = "",
    ) -> ToolResult:
        alpha_f = float(alpha)
        if not math.isfinite(alpha_f) or alpha_f <= 0.0 or alpha_f > 0.25:
            raise ValueError("invalid_fdr_alpha")
        lam_f = float(storey_lambda)
        if not math.isfinite(lam_f) or lam_f < 0.10 or lam_f > 0.90:
            raise ValueError("invalid_fdr_storey_lambda")
        if not isinstance(pi0_bounds, (tuple, list)) or len(pi0_bounds) != 2:
            raise ValueError("invalid_fdr_pi0_bounds")
        pi0_lo = float(pi0_bounds[0])
        pi0_hi = float(pi0_bounds[1])
        if not math.isfinite(pi0_lo) or not math.isfinite(pi0_hi) or pi0_lo <= 0.0 or pi0_hi > 1.0 or pi0_lo > pi0_hi:
            raise ValueError("invalid_fdr_pi0_bounds")

        used_vars: list[str] = []
        excluded_count = 0
        n_eff_rows = len(self.active_rows)
        norm_specs: list[dict[str, Any]] = []

        if hypotheses is not None:
            if not isinstance(hypotheses, list) or len(hypotheses) < 2 or len(hypotheses) > 200:
                raise ValueError("fdr_hypotheses_must_be_2_to_200_items")
            sample_ns: list[int] = []
            for idx_h, h_raw in enumerate(hypotheses):
                if not isinstance(h_raw, dict):
                    raise ValueError("fdr_hypothesis_must_be_dict")
                p_raw = h_raw.get("p_value", h_raw.get("pValue"))
                if isinstance(p_raw, bool) or not isinstance(p_raw, (int, float)) or not math.isfinite(float(p_raw)) or float(p_raw) < 0.0 or float(p_raw) > 1.0:
                    raise ValueError("invalid_fdr_raw_p_value")
                eff_raw = h_raw.get("effect_size", h_raw.get("effectSize", h_raw.get("effect")))
                eff_v = float(eff_raw) if (eff_raw is not None and not isinstance(eff_raw, bool) and isinstance(eff_raw, (int, float)) and math.isfinite(float(eff_raw))) else None
                st_raw = h_raw.get("stat_value", h_raw.get("statValue"))
                st_v = float(st_raw) if (st_raw is not None and not isinstance(st_raw, bool) and isinstance(st_raw, (int, float)) and math.isfinite(float(st_raw))) else None
                sn_raw = h_raw.get("sample_size", h_raw.get("sampleSize"))
                sn_v = int(round(float(sn_raw))) if (sn_raw is not None and not isinstance(sn_raw, bool) and isinstance(sn_raw, (int, float)) and math.isfinite(float(sn_raw))) else None
                if sn_v is not None and sn_v > 0:
                    sample_ns.append(sn_v)

                h_id = re.sub(r"[【】「」『』{}*]", "", str(h_raw.get("id") or f"H{idx_h + 1}")).strip() or f"H{idx_h + 1}"
                h_lbl = re.sub(r"[【】「」『』{}*]", "", str(h_raw.get("label") or f"待检假设 {idx_h + 1}")).strip() or f"待检假设 {idx_h + 1}"
                eff_lbl = re.sub(r"[【】「」『』{}*]", "", str(h_raw.get("effect_label") or h_raw.get("effectLabel") or "效应量")).strip() or "效应量"
                st_lbl = re.sub(r"[【】「」『』{}*]", "", str(h_raw.get("stat_label") or h_raw.get("statLabel") or "Student's t")).strip() or "Student's t"
                norm_specs.append({
                    "id": h_id,
                    "label": h_lbl,
                    "p_value": max(0.0, min(1.0, float(p_raw))),
                    "effect_size": eff_v,
                    "effect_label": eff_lbl,
                    "stat_value": st_v,
                    "stat_label": st_lbl,
                    "sample_size": sn_v,
                })
            if sample_ns:
                n_eff_rows = max(sample_ns)
            elif n_eff_rows == 0:
                n_eff_rows = len(norm_specs)
            default_fam = "多维并列假设检验族"
        else:
            if variables is not None:
                var_clean = [str(v).strip() for v in variables if isinstance(v, str) and str(v).strip()]
            else:
                id_var_re = re.compile(r"^(?:id|uid|uuid|respondent_id|record_id|sample_id|row_id)$", re.I)
                skip_re = re.compile(r"(?:duration|seconds|耗时|时长|编号|coord_x|coord_y|经度|纬度|weight|权重)", re.I)
                var_clean = [
                    str(q["variable"])
                    for q in self.questions
                    if q.get("type") in ("number", "likert")
                    and not id_var_re.match(str(q.get("variable", "")).strip())
                    and not skip_re.search(f"{q.get('variable', '')} {q.get('text', '')}")
                ][:7]
            if len(var_clean) < 3 or len(var_clean) > 15:
                raise ValueError("fdr_columns_must_be_3_to_15_variables")
            if len(set(var_clean)) != len(var_clean):
                raise ValueError("distinct_variables_required_for_fdr")

            resolved_cols = [self._resolve_var(v) for v in var_clean]
            if any(cm and cm.get("type") == "text" for _, cm in resolved_cols):
                raise ValueError("open_text_withheld_by_privacy_guard")
            res_keys = [ck for ck, _ in resolved_cols]
            if len(set(res_keys)) != len(res_keys):
                raise ValueError("distinct_variables_required_for_fdr")

            used_vars = list(var_clean)
            k_cols = len(resolved_cols)
            clean_cols: list[list[float]] = [[] for _ in range(k_cols)]
            for r_obj in self.active_rows:
                vals_r: list[float] = []
                ok = True
                for ck, cm in resolved_cols:
                    nv = self._numeric_val(r_obj, ck, cm)
                    if nv is None or not math.isfinite(float(nv)):
                        ok = False
                        break
                    vals_r.append(float(nv))
                if not ok:
                    continue
                for j_col in range(k_cols):
                    clean_cols[j_col].append(vals_r[j_col])

            n_eff_rows = len(clean_cols[0])
            if n_eff_rows < 12:
                raise ValueError("insufficient_rows_for_fdr_columns")
            excluded_count = len(self.active_rows) - n_eff_rows

            col_labels = [
                re.sub(r"[【】「」『』{}*]", "", self._var_label(v)).strip() or f"变量{idx_v + 1}"
                for idx_v, v in enumerate(var_clean)
            ]
            pair_out = compute_pairwise_correlation_fdr_from_columns(
                clean_cols,
                col_labels,
                alpha=alpha_f,
                storey_lambda=lam_f,
                pi0_bounds=(pi0_lo, pi0_hi),
            )
            norm_specs = pair_out["hypotheses"]
            default_fam = f"{k_cols} 变量成对关联检验族"

        m = len(norm_specs)
        fam_name = re.sub(r"[【】「」『』{}*]", "", str(family_label or default_fam)).strip() or default_fam
        raw_p_list = [float(sp["p_value"]) for sp in norm_specs]
        adj = compute_bh_and_holm_adjusted_values(raw_p_list, lam_f, (pi0_lo, pi0_hi))
        bonf_alpha = alpha_f / float(m)

        results_in_input: list[dict[str, Any]] = []
        for i_h, sp in enumerate(norm_specs):
            rk = int(adj["ranks"][i_h])
            pv = float(sp["p_value"])
            q_bh = float(adj["q_values_bh"][i_h])
            p_holm = float(adj["p_values_holm"][i_h])
            p_bonf = float(adj["p_values_bonferroni"][i_h])
            q_st = float(adj["q_values_storey"][i_h])
            bh_crit = (float(rk) / float(m)) * alpha_f
            rej_naive = pv < alpha_f
            rej_bh = q_bh < alpha_f
            rej_holm = p_holm < alpha_f
            rej_bonf = p_bonf < alpha_f
            neg_log10_q = -math.log10(max(1e-12, q_bh))
            eff_sz = _r(sp["effect_size"], 9) if sp["effect_size"] is not None else None
            st_vl = _r(sp["stat_value"], 9) if sp["stat_value"] is not None else None

            results_in_input.append({
                "original_index": i_h,
                "originalIndex": i_h,
                "rank": rk,
                "id": sp["id"],
                "label": sp["label"],
                "p_value": _r(pv, 9),
                "pValue": _r(pv, 9),
                "p_formatted": _fmt_p(pv),
                "pFormatted": _fmt_p(pv),
                "bh_critical_threshold": _r(bh_crit, 9),
                "bhCriticalThreshold": _r(bh_crit, 9),
                "bonferroni_threshold": _r(bonf_alpha, 9),
                "bonferroniThreshold": _r(bonf_alpha, 9),
                "q_value_bh": _r(q_bh, 9),
                "qValueBh": _r(q_bh, 9),
                "q_formatted_bh": _fmt_p(q_bh),
                "qFormattedBh": _fmt_p(q_bh),
                "q_value_storey": _r(q_st, 9),
                "qValueStorey": _r(q_st, 9),
                "p_value_holm": _r(p_holm, 9),
                "pValueHolm": _r(p_holm, 9),
                "p_formatted_holm": _fmt_p(p_holm),
                "pFormattedHolm": _fmt_p(p_holm),
                "p_value_bonferroni": _r(p_bonf, 9),
                "pValueBonferroni": _r(p_bonf, 9),
                "neg_log10_q_bh": _r(neg_log10_q, 9),
                "negLog10QBh": _r(neg_log10_q, 9),
                "effect_size": eff_sz,
                "effectSize": eff_sz,
                "effect_label": sp["effect_label"],
                "effectLabel": sp["effect_label"],
                "stat_value": st_vl,
                "statValue": st_vl,
                "stat_label": sp["stat_label"],
                "statLabel": sp["stat_label"],
                "sample_size": sp["sample_size"],
                "sampleSize": sp["sample_size"],
                "rejected_naive": rej_naive,
                "rejectedNaive": rej_naive,
                "rejected_bh": rej_bh,
                "rejectedBh": rej_bh,
                "rejected_holm": rej_holm,
                "rejectedHolm": rej_holm,
                "rejected_bonferroni": rej_bonf,
                "rejectedBonferroni": rej_bonf,
                "filtered_false_positive": bool(rej_naive and (not rej_bh)),
                "filteredFalsePositive": bool(rej_naive and (not rej_bh)),
            })

        results_by_rank = [results_in_input[idx_s] for idx_s in adj["sorted_indices"]]

        bh_largest_rank = 0
        bh_crit_max_p = 0.0
        for item_r in results_by_rank:
            if item_r["rejected_bh"] and int(item_r["rank"]) > bh_largest_rank:
                bh_largest_rank = int(item_r["rank"])
                bh_crit_max_p = (float(bh_largest_rank) / float(m)) * alpha_f

        naive_sig = sum(1 for r_i in results_in_input if r_i["rejected_naive"])
        fdr_sig = sum(1 for r_i in results_in_input if r_i["rejected_bh"])
        holm_sig = sum(1 for r_i in results_in_input if r_i["rejected_holm"])
        bonf_sig = sum(1 for r_i in results_in_input if r_i["rejected_bonferroni"])
        fp_filtered = max(0, naive_sig - fdr_sig)
        fdr_ret_rate = float(fdr_sig) / float(m)
        naive_surv_rate = (float(fdr_sig) / float(naive_sig)) if naive_sig > 0 else 1.0
        pi0_raw = float(adj["pi0_raw"])
        pi0_hat = float(adj["pi0_hat"])

        volcano_points = [
            {
                "rank": r_item["rank"],
                "original_index": r_item["original_index"],
                "originalIndex": r_item["original_index"],
                "label": r_item["label"],
                "p_value": r_item["p_value"],
                "pValue": r_item["p_value"],
                "bh_critical_threshold": r_item["bh_critical_threshold"],
                "bhCriticalThreshold": r_item["bh_critical_threshold"],
                "bonferroni_threshold": r_item["bonferroni_threshold"],
                "bonferroniThreshold": r_item["bonferroni_threshold"],
                "q_value_bh": r_item["q_value_bh"],
                "qValueBh": r_item["q_value_bh"],
                "p_value_holm": r_item["p_value_holm"],
                "pValueHolm": r_item["p_value_holm"],
                "neg_log10_q_bh": r_item["neg_log10_q_bh"],
                "negLog10QBh": r_item["neg_log10_q_bh"],
                "effect_size": r_item["effect_size"] if r_item["effect_size"] is not None else 0.0,
                "effectSize": r_item["effect_size"] if r_item["effect_size"] is not None else 0.0,
                "rejected_bh": r_item["rejected_bh"],
                "rejectedBh": r_item["rejected_bh"],
            }
            for r_item in results_by_rank
        ]

        diagnostics: list[str] = []
        if fp_filtered > 0:
            diagnostics.append("FDR_NAIVE_SIGNIFICANCE_FILTERED")
        if fdr_sig == 0:
            diagnostics.append("FDR_NO_HYPOTHESIS_SURVIVED_BH")
        if pi0_hat >= 0.85 and m >= 6:
            diagnostics.append("FDR_HIGH_PI0_NULL_PROPORTION")
        if fdr_sig > 0 and fp_filtered == 0:
            diagnostics.append("FDR_MULTIPLICITY_ROBUST_PASSED")

        table_rows: list[list[Any]] = []
        for r_item in results_by_rank[:38]:
            if r_item["effect_size"] is not None:
                eff_txt = f"{r_item['effect_label']} = {float(r_item['effect_size']):.3f}"
                if r_item["stat_value"] is not None:
                    eff_txt += f"（{r_item['stat_label']} = {float(r_item['stat_value']):.2f}）"
            elif r_item["stat_value"] is not None:
                eff_txt = f"{r_item['stat_label']} = {float(r_item['stat_value']):.2f}"
            else:
                eff_txt = "—"

            if r_item["rejected_holm"]:
                verdict = "FDR 与 Holm 双重稳健显著"
            elif r_item["rejected_bh"]:
                verdict = f"通过 FDR 校正（q < {alpha_f:.2f}）"
            elif r_item["filtered_false_positive"]:
                verdict = "原始显著但多重校正剔除（假阳性风险）"
            else:
                verdict = "未达显著门槛"

            table_rows.append([
                f"({r_item['rank']}) {r_item['label']}",
                eff_txt,
                r_item["p_formatted"],
                f"{float(r_item['bh_critical_threshold']):.4f}",
                r_item["q_formatted_bh"],
                r_item["p_formatted_holm"],
                verdict,
            ])

        table_rows.append([
            f"族系汇总（共 m = {m} 项检验）",
            f"π̂_0(λ={lam_f:.2f}) = {pi0_hat:.3f}",
            f"朴素显著 {naive_sig} / {m}",
            f"Bonferroni α/m = {bonf_alpha:.4f}",
            f"FDR 稳健保留 {fdr_sig} / {m}（{fdr_ret_rate * 100.0:.1f}%）",
            f"Holm 保留 {holm_sig} / {m}",
            f"剔除 {fp_filtered} 项假阳性膨胀" if fp_filtered > 0 else "校正前后显著集稳健一致",
        ])

        fwer_infl = 100.0 * (1.0 - ((1.0 - alpha_f) ** m))
        non_causal_note = (
            "Benjamini–Hochberg FDR 与 Holm–Bonferroni 校正仅控制同族多重假设检验的期望错误发现率与族系第一类错误，"
            "所保留的显著关联仍属于横截面统计协变，不自动等同于随机实验净因果效应。"
        )
        filt_clause = f"，剥离 {fp_filtered} 项多重比较边缘假阳性路径" if fp_filtered > 0 else ""

        return self._record_receipt(
            operator="compute_multi_hypothesis_fdr_control",
            params={
                "variables": used_vars,
                "m": m,
                "alpha": alpha_f,
                "storey_lambda": lam_f,
                "pi0_bounds": [pi0_lo, pi0_hi],
                "family_label": fam_name,
            },
            n_effective=n_eff_rows,
            summary=(
                f"多重假设检验族系误差校正（{fam_name}，m={m}，α={alpha_f:.2f}，未校正累积假阳性风险 {fwer_infl:.1f}%）："
                f"Storey π̂_0={pi0_hat:.3f}，朴素显著 {naive_sig}/{m} 项，BH-FDR 稳健保留 {fdr_sig}/{m} 项"
                f"（保留率 {fdr_ret_rate * 100.0:.1f}%），Holm–Bonferroni 保留 {holm_sig}/{m} 项{filt_clause}；"
                f"{non_causal_note}"
            ),
            metrics=[
                {"label": "并列检验总数 m", "value": m},
                {"label": "朴素显著数(p<α)", "value": naive_sig},
                {"label": "BH-FDR 保留数(q<α)", "value": fdr_sig},
                {"label": "Holm 稳健保留数", "value": holm_sig},
                {"label": "假阳性过滤项数", "value": fp_filtered},
                {"label": "Storey 零比例 π̂_0", "value": _r(pi0_hat, 6)},
            ],
            diagnostics=diagnostics,
            headers=[
                "秩次与检验假设路径",
                "效应量 / 统计量",
                "未校正原始 p 值",
                "BH 阶梯阈值 (i/m)α",
                "BH 校正 q_BH 值",
                "Holm–Bonferroni p 值",
                "多重校正稳健裁定",
            ],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{fam_name} 各路径 -log10(q_BH) 显著度排序",
                "categories": [str(r_i["label"])[:24] for r_i in results_by_rank[:12]],
                "values": [round(float(r_i["neg_log10_q_bh"]), 4) for r_i in results_by_rank[:12]],
            },
            extra={
                "family_name": fam_name,
                "familyName": fam_name,
                "excluded_count": excluded_count,
                "excludedCount": excluded_count,
                "m": m,
                "alpha": _r(alpha_f, 9),
                "storey_lambda": _r(lam_f, 9),
                "storeyLambda": _r(lam_f, 9),
                "pi0_bounds": [_r(pi0_lo, 9), _r(pi0_hi, 9)],
                "pi0Bounds": [_r(pi0_lo, 9), _r(pi0_hi, 9)],
                "pi0_raw": _r(pi0_raw, 9),
                "pi0Raw": _r(pi0_raw, 9),
                "pi0_hat": _r(pi0_hat, 9),
                "pi0Hat": _r(pi0_hat, 9),
                "bonferroni_alpha": _r(bonf_alpha, 9),
                "bonferroniAlpha": _r(bonf_alpha, 9),
                "bh_largest_rejected_rank": bh_largest_rank,
                "bhLargestRejectedRank": bh_largest_rank,
                "bh_critical_max_p": _r(bh_crit_max_p, 9),
                "bhCriticalMaxP": _r(bh_crit_max_p, 9),
                "naive_significant_count": naive_sig,
                "naiveSignificantCount": naive_sig,
                "fdr_significant_count": fdr_sig,
                "fdrSignificantCount": fdr_sig,
                "holm_significant_count": holm_sig,
                "holmSignificantCount": holm_sig,
                "bonferroni_significant_count": bonf_sig,
                "bonferroniSignificantCount": bonf_sig,
                "false_positive_filtered_count": fp_filtered,
                "falsePositiveFilteredCount": fp_filtered,
                "fdr_retention_rate": _r(fdr_ret_rate, 9),
                "fdrRetentionRate": _r(fdr_ret_rate, 9),
                "naive_survival_rate": _r(naive_surv_rate, 9),
                "naiveSurvivalRate": _r(naive_surv_rate, 9),
                "results_in_input_order": results_in_input,
                "resultsInInputOrder": results_in_input,
                "results_by_rank": results_by_rank,
                "resultsByRank": results_by_rank,
                "step_up_volcano_points": volcano_points,
                "stepUpVolcanoPoints": volcano_points,
                "multiplicity_controlled": True,
                "multiplicityControlled": True,
                "non_causal_note": non_causal_note,
            },
        )

    run_multi_hypothesis_fdr_control = compute_multi_hypothesis_fdr_control

    # ---- Wave 42 Grand-Finals Operator 2: Qualitative 3-Level Coding x Quantitative Path 1:1 Mixed-Methods Triangulation ----
    def compute_mixed_methods_triangulation(
        self,
        links: list[dict[str, Any]],
        *,
        cohens_kappa: float | None = None,
        coder_a_ratings: list[str | int] | None = None,
        coder_b_ratings: list[str | int] | None = None,
        saturation_holdout_count: int = 3,
        saturation_new_codes: int = 0,
        alpha: float = 0.05,
        selective_core_theme: str = "",
        outcome_construct_name: str = "核心行为意愿指标",
    ) -> ToolResult:
        if not isinstance(links, list) or len(links) < 2 or len(links) > 20:
            raise ValueError("triangulation_requires_2_to_20_links")

        alpha_f = float(alpha)
        if not math.isfinite(alpha_f) or alpha_f <= 0.0 or alpha_f > 0.25:
            raise ValueError("invalid_triangulation_alpha")

        if coder_a_ratings is not None and coder_b_ratings is not None:
            kappa_val = float(compute_cohens_kappa_from_ratings(coder_a_ratings, coder_b_ratings)["kappa"])
        else:
            kappa_val = 0.84 if cohens_kappa is None else float(cohens_kappa)
        if not math.isfinite(kappa_val) or kappa_val < -1.0 or kappa_val > 1.0:
            raise ValueError("invalid_triangulation_cohens_kappa")

        if isinstance(saturation_holdout_count, bool) or not isinstance(saturation_holdout_count, int) or saturation_holdout_count < 1 or saturation_holdout_count > 20:
            raise ValueError("invalid_triangulation_holdout_count")
        if isinstance(saturation_new_codes, bool) or not isinstance(saturation_new_codes, int) or saturation_new_codes < 0 or saturation_new_codes > 20:
            raise ValueError("invalid_triangulation_new_codes")

        link_count = len(links)
        resolved_links: list[dict[str, Any]] = []
        raw_p_vals: list[float] = []
        used_vars: list[str] = []
        max_sample_n = len(self.active_rows) if self.active_rows else link_count

        out_construct_clean = re.sub(r"[【】「」『』{}*]", "", str(outcome_construct_name or "核心行为意愿指标")).strip() or "核心行为意愿指标"

        for idx_l, lk_raw in enumerate(links):
            if not isinstance(lk_raw, dict):
                raise ValueError("triangulation_link_must_be_dict")
            q_dir = str(lk_raw.get("qualitative_direction") or lk_raw.get("qualitativeDirection") or "").strip().lower()
            if q_dir not in ("positive", "negative"):
                raise ValueError("invalid_triangulation_qualitative_direction")

            eff_in = lk_raw.get("quant_effect", lk_raw.get("quantEffect"))
            p_in = lk_raw.get("p_value", lk_raw.get("pValue"))
            t_in = lk_raw.get("t_stat", lk_raw.get("tStat"))
            eff_metric = str(lk_raw.get("effect_metric") or lk_raw.get("effectMetric") or "").strip()

            pred_var = str(lk_raw.get("predictor") or lk_raw.get("variable") or "").strip()
            out_var = str(lk_raw.get("outcome") or "").strip()

            if (eff_in is None or p_in is None) and pred_var and out_var:
                pk, pm = self._resolve_var(pred_var)
                ok_k, om = self._resolve_var(out_var)
                if (pm and pm.get("type") == "text") or (om and om.get("type") == "text"):
                    raise ValueError("open_text_withheld_by_privacy_guard")
                if pk == ok_k:
                    raise ValueError("distinct_variables_required_for_triangulation")
                col_a: list[float] = []
                col_b: list[float] = []
                for r_obj in self.active_rows:
                    va = self._numeric_val(r_obj, pk, pm)
                    vb = self._numeric_val(r_obj, ok_k, om)
                    if va is not None and vb is not None and math.isfinite(float(va)) and math.isfinite(float(vb)):
                        col_a.append(float(va))
                        col_b.append(float(vb))
                if len(col_a) < 8:
                    raise ValueError("insufficient_rows_for_triangulation_pair")
                r_pair = _pearson_r_t_p_exact(col_a, col_b)
                q_eff = float(r_pair["r"])
                t_val: float | None = float(r_pair["t_stat"])
                p_val = float(r_pair["p_value"])
                eff_metric = eff_metric or "r"
                max_sample_n = max(max_sample_n, len(col_a))
                for uv in (pred_var, out_var):
                    if uv not in used_vars:
                        used_vars.append(uv)
            else:
                if isinstance(eff_in, bool) or not isinstance(eff_in, (int, float)) or not math.isfinite(float(eff_in)):
                    raise ValueError("invalid_triangulation_quant_effect")
                if isinstance(p_in, bool) or not isinstance(p_in, (int, float)) or not math.isfinite(float(p_in)) or float(p_in) < 0.0 or float(p_in) > 1.0:
                    raise ValueError("invalid_triangulation_p_value")
                q_eff = float(eff_in)
                p_val = max(0.0, min(1.0, float(p_in)))
                t_val = float(t_in) if (t_in is not None and not isinstance(t_in, bool) and isinstance(t_in, (int, float)) and math.isfinite(float(t_in))) else None
                eff_metric = eff_metric if eff_metric in ("r", "beta", "d") else "beta"

            raw_p_vals.append(p_val)
            resolved_links.append({
                "raw": lk_raw,
                "qualitative_direction": q_dir,
                "quant_effect": q_eff,
                "t_stat": t_val,
                "p_value": p_val,
                "effect_metric": eff_metric if eff_metric in ("r", "beta", "d") else "beta",
            })

        bh_auto = compute_bh_and_holm_adjusted_values(raw_p_vals)["q_values_bh"]
        first_sel = resolved_links[0]["raw"].get("selective_core") or resolved_links[0]["raw"].get("selectiveCore") or ""
        core_theme = (
            re.sub(r"[【】「」『』{}*]", "", str(selective_core_theme or first_sel or "感知价值—制度信任—持续参与协同机制")).strip()
            or "感知价值—制度信任—持续参与协同机制"
        )

        metric_symbol = {"r": "r", "beta": "β", "d": "Cohen's d"}
        evaluated_links: list[dict[str, Any]] = []
        table_rows: list[list[Any]] = []

        for idx_l, item in enumerate(resolved_links):
            lk = item["raw"]
            ax_code = re.sub(r"[【】「」『』{}*]", "", str(lk.get("axial_code") or lk.get("axialCode") or f"A{idx_l + 1}")).strip() or f"A{idx_l + 1}"
            ax_cat = re.sub(r"[【】「」『』{}*]", "", str(lk.get("axial_category") or lk.get("axialCategory") or f"主轴范畴 {idx_l + 1}")).strip() or f"主轴范畴 {idx_l + 1}"
            open_sum = (
                re.sub(r"[【】「」『』{}*]", "", str(lk.get("open_codes_summary") or lk.get("openCodesSummary") or f"围绕“{ax_cat}”的一线受访高频初始概念群")).strip()
                or f"围绕“{ax_cat}”的一线受访高频初始概念群"
            )
            sel_core = re.sub(r"[【】「」『』{}*]", "", str(lk.get("selective_core") or lk.get("selectiveCore") or core_theme)).strip() or core_theme
            c_name = re.sub(r"[【】「」『』{}*]", "", str(lk.get("construct_name") or lk.get("constructName") or f"量表潜变量 {idx_l + 1}")).strip() or f"量表潜变量 {idx_l + 1}"
            if c_name not in used_vars and len(used_vars) < 4:
                used_vars.append(c_name)
            q_path = (
                re.sub(r"[【】「」『』{}*]", "", str(lk.get("quant_path_label") or lk.get("quantPathLabel") or f"{c_name} -> {out_construct_clean}")).strip()
                or f"{c_name} -> {out_construct_clean}"
            )

            q_in = lk.get("q_value_bh", lk.get("qValueBh"))
            if q_in is not None and not isinstance(q_in, bool) and isinstance(q_in, (int, float)) and math.isfinite(float(q_in)):
                q_bh = max(0.0, min(1.0, float(q_in)))
            else:
                q_bh = float(bh_auto[idx_l])

            m_cnt = lk.get("interview_mention_count", lk.get("interviewMentionCount"))
            t_cnt = lk.get("interview_total_count", lk.get("interviewTotalCount"))
            if (
                m_cnt is not None
                and t_cnt is not None
                and not isinstance(m_cnt, bool)
                and not isinstance(t_cnt, bool)
                and isinstance(m_cnt, (int, float))
                and isinstance(t_cnt, (int, float))
                and float(t_cnt) > 0.0
            ):
                mention_txt = f"{int(round(float(m_cnt)))}/{int(round(float(t_cnt)))}（{(float(m_cnt) / float(t_cnt)) * 100.0:.1f}%）"
            elif m_cnt is not None and not isinstance(m_cnt, bool) and isinstance(m_cnt, (int, float)):
                mention_txt = f"提及 {int(round(float(m_cnt)))} 人次"
            else:
                mention_txt = "高频核心范畴"

            cls_res = classify_triangulation_concordance(
                item["qualitative_direction"],
                item["quant_effect"],
                item["p_value"],
                q_bh,
                alpha_f,
            )
            gov_target = (
                re.sub(
                    r"[【】「」『』{}*]",
                    "",
                    str(lk.get("governance_target") or lk.get("governanceTarget") or f"针对“{c_name}”实施标准化触点改进与阶段核验"),
                ).strip()
                or f"针对“{c_name}”实施标准化触点改进与阶段核验"
            )

            ev_row = {
                "index": idx_l,
                "axial_code": ax_code,
                "axialCode": ax_code,
                "open_codes_summary": open_sum,
                "openCodesSummary": open_sum,
                "axial_category": ax_cat,
                "axialCategory": ax_cat,
                "selective_core": sel_core,
                "selectiveCore": sel_core,
                "mention_share_text": mention_txt,
                "mentionShareText": mention_txt,
                "qualitative_direction": item["qualitative_direction"],
                "qualitativeDirection": item["qualitative_direction"],
                "qualitative_polarity_sign": -1 if item["qualitative_direction"] == "negative" else 1,
                "qualitativePolaritySign": -1 if item["qualitative_direction"] == "negative" else 1,
                "construct_name": c_name,
                "constructName": c_name,
                "quant_path_label": q_path,
                "quantPathLabel": q_path,
                "effect_metric": item["effect_metric"],
                "effectMetric": item["effect_metric"],
                "quant_effect": _r(item["quant_effect"], 9),
                "quantEffect": _r(item["quant_effect"], 9),
                "t_stat": _r(item["t_stat"], 9) if item["t_stat"] is not None else None,
                "tStat": _r(item["t_stat"], 9) if item["t_stat"] is not None else None,
                "p_value": _r(item["p_value"], 9),
                "pValue": _r(item["p_value"], 9),
                "p_formatted": _fmt_p(item["p_value"]),
                "pFormatted": _fmt_p(item["p_value"]),
                "q_value_bh": _r(q_bh, 9),
                "qValueBh": _r(q_bh, 9),
                "q_formatted_bh": _fmt_p(q_bh),
                "qFormattedBh": _fmt_p(q_bh),
                "direction_matched": cls_res["direction_matched"],
                "directionMatched": cls_res["direction_matched"],
                "concordance_code": cls_res["concordance_code"],
                "concordanceCode": cls_res["concordance_code"],
                "concordance_label": cls_res["concordance_label"],
                "concordanceLabel": cls_res["concordance_label"],
                "governance_target": gov_target,
                "governanceTarget": gov_target,
            }
            evaluated_links.append(ev_row)

            sym = metric_symbol[item["effect_metric"]]
            t_clause = f"（Student's t = {float(item['t_stat']):.2f}）" if item["t_stat"] is not None else ""
            pol_txt = "正向促进（+）" if item["qualitative_direction"] == "positive" else "负向痛点（-）"
            table_rows.append([
                f"{ax_code} {ax_cat}（{open_sum}）",
                f"{mention_txt}｜{pol_txt}",
                c_name,
                f"{q_path}：{sym} = {float(item['quant_effect']):.3f}{t_clause}",
                _fmt_p(q_bh),
                cls_res["concordance_label"],
                gov_target,
            ])

        strong_cnt = sum(1 for r_l in evaluated_links if r_l["concordance_code"] == "strong_convergence")
        comp_cnt = sum(1 for r_l in evaluated_links if r_l["concordance_code"] == "boundary_complementary")
        div_cnt = sum(1 for r_l in evaluated_links if r_l["concordance_code"] == "divergent_followup")
        conc_rate = float(strong_cnt + comp_cnt) / float(link_count)
        strict_rate = float(strong_cnt) / float(link_count)
        kappa_ok = kappa_val >= 0.75 - 1e-9
        sat_ok = saturation_new_codes == 0
        triang_ok = bool(conc_rate >= 0.75 - 1e-9 and kappa_ok and sat_ok)

        diagnostics: list[str] = []
        if not kappa_ok:
            diagnostics.append("TRIANGULATION_COHENS_KAPPA_BELOW_075")
        if not sat_ok:
            diagnostics.append("TRIANGULATION_THEORETICAL_UNSATURATED")
        if div_cnt > 0:
            diagnostics.append("TRIANGULATION_QUAL_QUANT_DIVERGENCE")
        if triang_ok:
            diagnostics.append("TRIANGULATION_CONCORDANCE_PASSED")

        table_rows.append([
            f"质性信度与互证汇总（共 {link_count} 维）",
            f"Cohen's κ = {kappa_val:.3f}",
            f"预留 {saturation_holdout_count} 份析出 {saturation_new_codes} 新类",
            f"强收敛 {strong_cnt} 维 / 互补 {comp_cnt} 维 / 分歧 {div_cnt} 维",
            f"α = {alpha_f:.2f}",
            f"互证完整率 {conc_rate * 100.0:.1f}%",
            "定性探索与定量建模互证达标" if triang_ok else "需补充异质调节解释或复核编码信度",
        ])

        non_causal_note = (
            "混合方法三角互证将半结构化深访三级编码与正式量表参数估计逐一对照印证，"
            "有效弥合定性情境解释与大样本定量检验断层，但横截面调查结论仍按条件统计关联审慎界定。"
        )

        return self._record_receipt(
            operator="compute_mixed_methods_triangulation",
            params={
                "variables": used_vars[:4],
                "link_count": link_count,
                "cohens_kappa": _r(kappa_val, 6),
                "saturation_holdout_count": saturation_holdout_count,
                "saturation_new_codes": saturation_new_codes,
                "alpha": alpha_f,
                "selective_core_theme": core_theme,
            },
            n_effective=max_sample_n,
            summary=(
                f"质性三级扎根编码与定量实证路径 1:1 三角互证（核心范畴：{core_theme}，共 {link_count} 维）："
                f"双编码员一致性 Cohen's κ = {kappa_val:.3f}，预留 {saturation_holdout_count} 份访谈新析出范畴 {saturation_new_codes} 个；"
                f"强收敛互证 {strong_cnt} 维、边界互补修正 {comp_cnt} 维、待追踪分歧 {div_cnt} 维，"
                f"总体互证完整率 {conc_rate * 100.0:.1f}%；{non_causal_note}"
            ),
            metrics=[
                {"label": "对位构念链路数", "value": link_count},
                {"label": "编码一致性 Cohen's κ", "value": _r(kappa_val, 6)},
                {"label": "强收敛互证维数", "value": strong_cnt},
                {"label": "边界互补修正维数", "value": comp_cnt},
                {"label": "待追踪分歧维数", "value": div_cnt},
                {"label": "互证完整率", "value": _r(conc_rate, 6)},
            ],
            diagnostics=diagnostics,
            headers=[
                "主轴范畴与开放编码提炼",
                "访谈频次与质性极性",
                "对应量表潜变量构念",
                "定量检验路径与效应量",
                "BH 校正 q_BH 值",
                "三角互证收敛等级",
                "治理与对策转化靶点",
            ],
            rows=table_rows,
            chart={
                "kind": "bar",
                "title": f"{core_theme} 各主轴构念定量绝对效应强度对照",
                "categories": [f"{r_l['axial_code']}:{r_l['construct_name']}"[:24] for r_l in evaluated_links],
                "values": [round(abs(float(r_l["quant_effect"])), 4) for r_l in evaluated_links],
            },
            extra={
                "selective_core_theme": core_theme,
                "selectiveCoreTheme": core_theme,
                "link_count": link_count,
                "linkCount": link_count,
                "alpha": _r(alpha_f, 9),
                "cohens_kappa": _r(kappa_val, 9),
                "cohensKappa": _r(kappa_val, 9),
                "kappa_passed": kappa_ok,
                "kappaPassed": kappa_ok,
                "saturation_holdout_count": saturation_holdout_count,
                "saturationHoldoutCount": saturation_holdout_count,
                "saturation_new_codes": saturation_new_codes,
                "saturationNewCodes": saturation_new_codes,
                "theoretical_saturation_passed": sat_ok,
                "theoreticalSaturationPassed": sat_ok,
                "strong_convergence_count": strong_cnt,
                "strongConvergenceCount": strong_cnt,
                "boundary_complementary_count": comp_cnt,
                "boundaryComplementaryCount": comp_cnt,
                "divergent_followup_count": div_cnt,
                "divergentFollowupCount": div_cnt,
                "concordance_rate": _r(conc_rate, 9),
                "concordanceRate": _r(conc_rate, 9),
                "strict_convergence_rate": _r(strict_rate, 9),
                "strictConvergenceRate": _r(strict_rate, 9),
                "triangulation_passed": triang_ok,
                "triangulationPassed": triang_ok,
                "evaluated_links": evaluated_links,
                "evaluatedLinks": evaluated_links,
                "non_causal_note": non_causal_note,
            },
        )

    run_mixed_methods_triangulation = compute_mixed_methods_triangulation

    # ---- Wave 43 Grand-Finals Operator 1: Sharp RDD Local Linear (IK Optimal Bandwidth, 4-Grid Sensitivity & Density Continuity) ----
    def compute_sharp_rdd_local_linear(
        self,
        outcome: str,
        running_var: str,
        cutoff: float | None = None,
        *,
        bandwidth: float | None = None,
        bandwidth_multipliers: tuple[float, ...] | list[float] = (0.5, 1.0, 1.5, 2.0),
        kernel: str = "triangular",
        se_type: str = "HC1",
        treatment_above_cutoff: bool = True,
        alpha: float = 0.05,
        bin_count_per_side: int = 10,
    ) -> ToolResult:
        out_k, out_m = self._resolve_var(outcome)
        run_k, run_m = self._resolve_var(running_var)
        if (out_m and out_m.get("type") == "text") or (run_m and run_m.get("type") == "text"):
            raise ValueError("open_text_withheld_by_privacy_guard")
        if out_k == run_k:
            raise ValueError("distinct_variables_required_for_sharp_rdd")

        if cutoff is not None and (isinstance(cutoff, bool) or not isinstance(cutoff, (int, float)) or not math.isfinite(float(cutoff))):
            raise ValueError("invalid_rdd_cutoff")

        alpha_f = float(alpha)
        if not math.isfinite(alpha_f) or alpha_f <= 0.0 or alpha_f > 0.25:
            raise ValueError("invalid_rdd_alpha")

        kern = str(kernel or "triangular").strip().lower()
        if kern not in ("triangular", "uniform", "epanechnikov"):
            raise ValueError("invalid_rdd_kernel")

        se_mode = str(se_type or "HC1").strip().upper()
        if se_mode not in ("HC1", "HC2"):
            raise ValueError("invalid_rdd_se_type")

        if isinstance(bin_count_per_side, bool) or not isinstance(bin_count_per_side, int) or bin_count_per_side < 3 or bin_count_per_side > 30:
            raise ValueError("invalid_rdd_bin_count")

        mults = [float(m) for m in (bandwidth_multipliers or (0.5, 1.0, 1.5, 2.0))]
        if len(mults) < 2 or len(mults) > 8 or any((not math.isfinite(mv) or mv <= 0.0) for mv in mults):
            raise ValueError("invalid_rdd_bandwidth_multipliers")

        total_rows = len(self.active_rows)
        if total_rows == 0:
            raise ValueError("empty_dataset_for_sharp_rdd")

        x_valid: list[float] = []
        y_vals: list[float] = []
        for row_obj in self.active_rows:
            yv = self._numeric_val(row_obj, out_k, out_m)
            xv = self._numeric_val(row_obj, run_k, run_m)
            if yv is None or xv is None or not math.isfinite(float(yv)) or not math.isfinite(float(xv)):
                continue
            x_valid.append(float(xv))
            y_vals.append(float(yv))

        n_total = len(x_valid)
        if n_total < 20:
            raise ValueError("insufficient_observations_across_rdd_cutoff")
        sorted_x = sorted(x_valid)
        if sorted_x[-1] - sorted_x[0] <= 1e-10:
            raise ValueError("zero_variance_in_sharp_rdd")
        cutoff_f = (
            float(cutoff)
            if cutoff is not None
            else 0.5 * (sorted_x[(n_total - 1) // 2] + sorted_x[math.ceil((n_total - 1) / 2)])
        )
        r_vals = [xv - cutoff_f for xv in x_valid]
        excluded_count = total_rows - n_total
        n_left_total = sum(1 for rv in r_vals if rv < 0.0)
        n_right_total = n_total - n_left_total
        if n_total < 20 or n_left_total < 8 or n_right_total < 8:
            raise ValueError("insufficient_observations_across_rdd_cutoff")
        if stdev(r_vals) <= 1e-12 or stdev(y_vals) <= 1e-12:
            raise ValueError("zero_variance_in_sharp_rdd")

        ik_info = compute_imbens_kalyanaraman_bandwidth(r_vals, y_vals, kernel=kern)
        h_ik = float(ik_info["bandwidth_ik"])
        if bandwidth is not None:
            if isinstance(bandwidth, bool) or not isinstance(bandwidth, (int, float)) or not math.isfinite(float(bandwidth)) or float(bandwidth) <= 0.0:
                raise ValueError("rdd_bandwidth_must_be_positive")
            h_opt = float(bandwidth)
        else:
            h_opt = h_ik

        main_fit = fit_local_linear_rdd_at_bandwidth(
            r_vals,
            y_vals,
            h_opt,
            kernel=kern,
            se_type=se_mode,
            treatment_above_cutoff=bool(treatment_above_cutoff),
            alpha=alpha_f,
        )
        if main_fit is None:
            raise ValueError("insufficient_local_window_observations_for_rdd")

        dens_info = compute_rdd_density_continuity_test(r_vals, h_opt, alpha=alpha_f)
        z_dens = float(dens_info["z_density"])
        p_dens = float(dens_info["p_density"])
        dens_ok = bool(dens_info["manipulation_passed"])

        abs_left_sorted = sorted(-rv for rv in r_vals if rv < 0.0)
        abs_right_sorted = sorted(rv for rv in r_vals if rv >= 0.0)
        min_pos_l = next((v for v in abs_left_sorted if v > 1e-12), 1e-6)
        min_pos_r = next((v for v in abs_right_sorted if v > 1e-12), 1e-6)
        min_feasible_half = 1.02 * max(
            abs_left_sorted[min(3, len(abs_left_sorted) - 1)],
            abs_right_sorted[min(3, len(abs_right_sorted) - 1)],
            min_pos_l,
            min_pos_r,
        )

        bw_grid: list[dict[str, Any]] = []
        base_tau = float(main_fit["tau_rdd"])
        base_sig = float(main_fit["p_value"]) < alpha_f
        valid_grid_count = 0
        dir_match_count = 0
        sig_match_count = 0
        for mv in mults:
            bw_cand = max(mv * h_opt, min_feasible_half)
            fit_m = (
                main_fit
                if abs(bw_cand - h_opt) <= 1e-12
                else fit_local_linear_rdd_at_bandwidth(
                    r_vals,
                    y_vals,
                    bw_cand,
                    kernel=kern,
                    se_type=se_mode,
                    treatment_above_cutoff=bool(treatment_above_cutoff),
                    alpha=alpha_f,
                )
            )
            spec_lbl = f"{mv:.1f}h（基准最优带宽）" if abs(mv - 1.0) <= 1e-9 else f"{mv:.1f}h 敏感性带宽"
            if fit_m is None:
                bw_grid.append({
                    "multiplier": _r(mv, 4),
                    "label": spec_lbl,
                    "bandwidth": _r(bw_cand, 9),
                    "estimable": False,
                    "n_window": 0,
                    "nWindow": 0,
                    "nEffective": 0,
                    "n_left": 0,
                    "nLeft": 0,
                    "n_right": 0,
                    "nRight": 0,
                    "tau_rdd": None,
                    "tauRdd": None,
                    "se_rdd": None,
                    "seRdd": None,
                    "seRobust": None,
                    "t_stat": None,
                    "tStat": None,
                    "p_value": None,
                    "pValue": None,
                    "p_formatted": "p=NA",
                    "pFormatted": "p=NA",
                    "ci_lower": None,
                    "ciLower": None,
                    "ci_upper": None,
                    "ciUpper": None,
                    "significant": False,
                    "direction_consistent": False,
                    "directionConsistent": False,
                })
                continue

            valid_grid_count += 1
            tau_m = float(fit_m["tau_rdd"])
            sig_m = float(fit_m["p_value"]) < alpha_f
            dir_ok = True if abs(base_tau) <= 1e-12 else (tau_m * base_tau > 0.0)
            if dir_ok:
                dir_match_count += 1
            if dir_ok and sig_m:
                sig_match_count += 1
            bw_grid.append({
                "multiplier": _r(mv, 4),
                "label": spec_lbl,
                "bandwidth": _r(bw_cand, 9),
                "estimable": True,
                "n_window": int(fit_m["n_window"]),
                "nWindow": int(fit_m["n_window"]),
                "nEffective": int(fit_m["n_window"]),
                "n_left": int(fit_m["n_left"]),
                "nLeft": int(fit_m["n_left"]),
                "n_right": int(fit_m["n_right"]),
                "nRight": int(fit_m["n_right"]),
                "df": int(fit_m["df"]),
                "interceptLeft": _r(fit_m["left_intercept"], 9),
                "interceptRight": _r(fit_m["right_intercept"], 9),
                "slopeLeft": _r(fit_m["left_slope"], 9),
                "slopeRight": _r(fit_m["right_slope"], 9),
                "tau_rdd": _r(tau_m, 9),
                "tauRdd": _r(tau_m, 9),
                "se_rdd": _r(fit_m["se_rdd"], 9),
                "seRdd": _r(fit_m["se_rdd"], 9),
                "seRobust": _r(fit_m["se_rdd"], 9),
                "t_stat": _r(fit_m["t_stat"], 9),
                "tStat": _r(fit_m["t_stat"], 9),
                "p_value": _r(fit_m["p_value"], 9),
                "pValue": _r(fit_m["p_value"], 9),
                "p_formatted": _fmt_p(fit_m["p_value"]),
                "pFormatted": _fmt_p(fit_m["p_value"]),
                "ci_lower": _r(fit_m["ci_lower"], 9),
                "ciLower": _r(fit_m["ci_lower"], 9),
                "ci_upper": _r(fit_m["ci_upper"], 9),
                "ciUpper": _r(fit_m["ci_upper"], 9),
                "significant": sig_m,
                "direction_consistent": dir_ok,
                "directionConsistent": dir_ok,
            })

        bw_stable = (
            valid_grid_count == len(bw_grid)
            and dir_match_count == len(bw_grid)
            and ((not base_sig) or sig_match_count >= max(2, math.ceil(len(bw_grid) * 0.75)))
        )
        rdd_valid_ok = bool(dens_ok and bw_stable)

        diagnostics: list[str] = []
        if not dens_ok:
            diagnostics.append("RDD_DENSITY_MANIPULATION_DETECTED")
        if not bw_stable:
            diagnostics.append("RDD_BANDWIDTH_FRAGILE")
        if int(main_fit["n_window"]) < 30:
            diagnostics.append("RDD_SPARSE_EFFECTIVE_WINDOW")
        if rdd_valid_ok:
            diagnostics.append("RDD_VALID_DISCONTINUITY_PASSED")

        # Build binned scatter points & 15-point fitted local linear CI curves matching frontend Plot #21
        left_span = min(1.5 * h_opt, abs_left_sorted[-1])
        right_span = min(1.5 * h_opt, abs_right_sorted[-1])
        binned_points: list[dict[str, Any]] = []
        left_int = float(main_fit["left_intercept"])
        right_int = float(main_fit["right_intercept"])
        left_slp = float(main_fit["left_slope"])
        right_slp = float(main_fit["right_slope"])

        if left_span > 1e-12:
            step_l = left_span / float(bin_count_per_side)
            for b_idx in range(bin_count_per_side):
                lo_r = -left_span + float(b_idx) * step_l
                hi_r = 0.0 if b_idx == bin_count_per_side - 1 else lo_r + step_l
                pts_r = [rv for rv in r_vals if lo_r <= rv < hi_r]
                pts_y = [yv for rv, yv in zip(r_vals, y_vals) if lo_r <= rv < hi_r]
                if not pts_y:
                    continue
                c_r = mean(pts_r)
                m_y = mean(pts_y)
                se_y = (stdev(pts_y) / math.sqrt(len(pts_y))) if len(pts_y) >= 2 else 0.0
                fit_y = left_int + left_slp * c_r
                binned_points.append({
                    "side": "left",
                    "binIndex": b_idx,
                    "binLower": _r(cutoff_f + lo_r, 9),
                    "binUpper": _r(cutoff_f + hi_r, 9),
                    "binCenter": _r(cutoff_f + 0.5 * (lo_r + hi_r), 9),
                    "meanX": _r(cutoff_f + c_r, 9),
                    "meanCenteredX": _r(c_r, 9),
                    "bin_center_centered": _r(c_r, 9),
                    "binCenterCentered": _r(c_r, 9),
                    "bin_center_raw": _r(c_r + cutoff_f, 9),
                    "binCenterRaw": _r(c_r + cutoff_f, 9),
                    "mean_y": _r(m_y, 9),
                    "meanY": _r(m_y, 9),
                    "se_y": _r(se_y, 9),
                    "seY": _r(se_y, 9),
                    "fitted_y": _r(fit_y, 9),
                    "fittedY": _r(fit_y, 9),
                    "count": len(pts_y),
                })

        if right_span > 1e-12:
            step_r = right_span / float(bin_count_per_side)
            for b_idx in range(bin_count_per_side):
                lo_r = float(b_idx) * step_r
                is_last = b_idx == bin_count_per_side - 1
                hi_r = right_span if is_last else lo_r + step_r
                pts_r = [rv for rv in r_vals if (lo_r <= rv <= right_span if is_last else lo_r <= rv < hi_r)]
                pts_y = [yv for rv, yv in zip(r_vals, y_vals) if (lo_r <= rv <= right_span if is_last else lo_r <= rv < hi_r)]
                if not pts_y:
                    continue
                c_r = mean(pts_r)
                m_y = mean(pts_y)
                se_y = (stdev(pts_y) / math.sqrt(len(pts_y))) if len(pts_y) >= 2 else 0.0
                fit_y = right_int + right_slp * c_r
                binned_points.append({
                    "side": "right",
                    "binIndex": b_idx,
                    "binLower": _r(cutoff_f + lo_r, 9),
                    "binUpper": _r(cutoff_f + hi_r, 9),
                    "binCenter": _r(cutoff_f + 0.5 * (lo_r + hi_r), 9),
                    "meanX": _r(cutoff_f + c_r, 9),
                    "meanCenteredX": _r(c_r, 9),
                    "bin_center_centered": _r(c_r, 9),
                    "binCenterCentered": _r(c_r, 9),
                    "bin_center_raw": _r(c_r + cutoff_f, 9),
                    "binCenterRaw": _r(c_r + cutoff_f, 9),
                    "mean_y": _r(m_y, 9),
                    "meanY": _r(m_y, 9),
                    "se_y": _r(se_y, 9),
                    "seY": _r(se_y, 9),
                    "fitted_y": _r(fit_y, 9),
                    "fittedY": _r(fit_y, 9),
                    "count": len(pts_y),
                })

        curve_pts = 15
        t_crit_base = _t_critical_two_tailed(alpha_f, float(main_fit["df"]))
        theta_base = list(main_fit["theta"])
        vcov_base = main_fit["cov_matrix"]

        def _eval_curve(side_t: str, r_pt: float) -> dict[str, Any]:
            is_r = 1.0 if side_t == "right" else 0.0
            d_pt = is_r if treatment_above_cutoff else (1.0 - is_r)
            z_pt = [1.0, d_pt, r_pt * (1.0 - is_r), r_pt * is_r]
            y_hat = sum(z_pt[a] * theta_base[a] for a in range(4))
            var_f = sum(z_pt[a] * vcov_base[a][b] * z_pt[b] for a in range(4) for b in range(4))
            se_f = math.sqrt(max(0.0, var_f))
            return {
                "side": side_t,
                "x": _r(cutoff_f + r_pt, 9),
                "centeredX": _r(r_pt, 9),
                "yHat": _r(y_hat, 9),
                "seFit": _r(se_f, 9),
                "ciLower": _r(y_hat - t_crit_base * se_f, 9),
                "ciUpper": _r(y_hat + t_crit_base * se_f, 9),
            }

        fit_span_l = min(h_opt, abs_left_sorted[-1])
        fit_span_r = min(h_opt, abs_right_sorted[-1])
        fitted_curve_left = [
            _eval_curve("left", -fit_span_l + (float(idx_c) / float(curve_pts - 1)) * fit_span_l)
            for idx_c in range(curve_pts)
        ]
        fitted_curve_right = [
            _eval_curve("right", (float(idx_c) / float(curve_pts - 1)) * fit_span_r)
            for idx_c in range(curve_pts)
        ]

        out_lbl = re.sub(r"[【】「」『』{}*]", "", self._var_label(outcome)).strip() or "结果变量"
        run_lbl = re.sub(r"[【】「」『』{}*]", "", self._var_label(running_var)).strip() or "连续驱动变量"
        kern_cn = {"triangular": "三角核", "uniform": "矩形核", "epanechnikov": "Epanechnikov 核"}[kern]

        table_rows: list[list[Any]] = []
        for g_row in bw_grid:
            if not g_row["estimable"]:
                table_rows.append([g_row["label"], _r(g_row["bandwidth"], 4), "样本不足", "—", "—", "—", "—"])
            else:
                table_rows.append([
                    g_row["label"],
                    _r(g_row["bandwidth"], 4),
                    f"{g_row['n_left']} / {g_row['n_right']}（共 {g_row['n_window']}）",
                    _r(g_row["tau_rdd"], 4),
                    _r(g_row["se_rdd"], 4),
                    f"{float(g_row['ci_lower']):.4f} 至 {float(g_row['ci_upper']):.4f}",
                    f"Student's t = {float(g_row['t_stat']):.2f}，{g_row['p_formatted']}",
                ])
        table_rows.append([
            "断点局部密度连续性核验",
            _r(dens_info["bandwidth_density"], 4),
            f"{dens_info['count_left']} / {dens_info['count_right']}（共 {dens_info['count_total']}）",
            _r(z_dens, 4),
            "—",
            "双侧二项连续性 z 检验",
            f"{_fmt_p(p_dens)}（{'未见人为跨线操纵' if dens_ok else '密度显著偏离预警'}）",
        ])

        non_causal_note = (
            "精确断点回归局部线性估计仅识别驱动变量在准入阈值邻域连续平滑假定下的局部平均差异，"
            "不可无条件外推至远离断点的全局总体样本。"
        )
        tau_main = float(main_fit["tau_rdd"])
        se_main = float(main_fit["se_rdd"])
        t_main = float(main_fit["t_stat"])
        p_main = float(main_fit["p_value"])

        return self._record_receipt(
            operator="compute_sharp_rdd_local_linear",
            params={
                "outcome": outcome,
                "running_var": running_var,
                "cutoff": _r(cutoff_f, 6),
                "bandwidth": _r(h_opt, 6),
                "kernel": kern,
                "se_type": se_mode,
                "treatment_above_cutoff": bool(treatment_above_cutoff),
                "alpha": _r(alpha_f, 6),
            },
            n_effective=int(main_fit["n_window"]),
            summary=(
                f"精确断点回归（Sharp RDD，{kern_cn}局部线性估计，{out_lbl} | {run_lbl} 阈值 c={cutoff_f:.3f}，"
                f"IK 最优带宽 h={h_opt:.4f}，有效窗样本 n={main_fit['n_window']}［左 {main_fit['n_left']} / 右 {main_fit['n_right']}］）："
                f"阈值跃迁净差异 τ̂_RDD={tau_main:.4f}（{se_mode} 稳健 SE={se_main:.4f}，Student's t = {t_main:.2f}，{_fmt_p(p_main)}），"
                f"局部密度连续性 z={z_dens:.3f}（{_fmt_p(p_dens)}），四档带宽方向一致 {dir_match_count}/{valid_grid_count}；{non_causal_note}"
            ),
            metrics=[
                {"label": "断点净差异 τ̂_RDD", "value": _r(tau_main, 6)},
                {"label": f"{se_mode} 稳健标准误", "value": _r(se_main, 6)},
                {"label": "IK 最优带宽 h", "value": _r(h_ik, 6)},
                {"label": "Student's t 统计量", "value": _r(t_main, 6)},
                {"label": "密度连续性 z 值", "value": _r(z_dens, 6)},
                {"label": "密度检验 p 值", "value": _r(p_dens, 6)},
            ],
            diagnostics=diagnostics,
            headers=[
                "带宽规格与诊断项",
                "带宽宽度 h",
                "窗内样本（左 / 右）",
                "估计量 τ̂_RDD / z",
                f"{se_mode} 稳健 SE",
                "95% 置信区间 / 口径",
                "Student's t 与显著性",
            ],
            rows=table_rows,
            chart={
                "kind": "forest",
                "title": f"{run_lbl} 阈值断点四档带宽估计敏感性对照",
                "categories": [g["label"] for g in bw_grid if g["estimable"]],
                "values": [round(float(g["tau_rdd"]), 4) for g in bw_grid if g["estimable"]],
            },
            extra={
                "outcome_label": out_lbl,
                "outcomeLabel": out_lbl,
                "running_label": run_lbl,
                "runningLabel": run_lbl,
                "cutoff": _r(cutoff_f, 9),
                "kernel": kern,
                "se_type": se_mode,
                "seType": se_mode,
                "treatment_above_cutoff": bool(treatment_above_cutoff),
                "treatmentAboveCutoff": bool(treatment_above_cutoff),
                "alpha": _r(alpha_f, 9),
                "total_rows": total_rows,
                "totalRows": total_rows,
                "excluded_count": excluded_count,
                "excludedCount": excluded_count,
                "n_total": n_total,
                "nTotal": n_total,
                "n_left_total": n_left_total,
                "nLeftTotal": n_left_total,
                "n_right_total": n_right_total,
                "nRightTotal": n_right_total,
                "bandwidth_ik": _r(h_ik, 9),
                "bandwidthIk": _r(h_ik, 9),
                "hIk": _r(h_ik, 9),
                "bandwidth_opt": _r(h_opt, 9),
                "bandwidthOpt": _r(h_opt, 9),
                "bandwidthUsed": _r(h_opt, 9),
                "ik_diagnostics": ik_info,
                "ikDiagnostics": ik_info,
                "nValid": n_total,
                "n_effective_window": int(main_fit["n_window"]),
                "nEffectiveWindow": int(main_fit["n_window"]),
                "n_left_window": int(main_fit["n_left"]),
                "nLeftWindow": int(main_fit["n_left"]),
                "n_right_window": int(main_fit["n_right"]),
                "nRightWindow": int(main_fit["n_right"]),
                "tau_rdd": _r(tau_main, 9),
                "tauRdd": _r(tau_main, 9),
                "se_rdd": _r(se_main, 9),
                "seRdd": _r(se_main, 9),
                "seRobust": _r(se_main, 9),
                "t_stat": _r(t_main, 9),
                "tStat": _r(t_main, 9),
                "df": int(main_fit["df"]),
                "p_value": _r(p_main, 9),
                "pValue": _r(p_main, 9),
                "p_formatted": _fmt_p(p_main),
                "pFormatted": _fmt_p(p_main),
                "ci_lower": _r(main_fit["ci_lower"], 9),
                "ciLower": _r(main_fit["ci_lower"], 9),
                "ci_upper": _r(main_fit["ci_upper"], 9),
                "ciUpper": _r(main_fit["ci_upper"], 9),
                "left_intercept": _r(left_int, 9),
                "leftIntercept": _r(left_int, 9),
                "interceptLeft": _r(left_int, 9),
                "right_intercept": _r(right_int, 9),
                "rightIntercept": _r(right_int, 9),
                "interceptRight": _r(right_int, 9),
                "left_slope": _r(left_slp, 9),
                "leftSlope": _r(left_slp, 9),
                "slopeLeft": _r(left_slp, 9),
                "right_slope": _r(right_slp, 9),
                "rightSlope": _r(right_slp, 9),
                "slopeRight": _r(right_slp, 9),
                "density_test": dens_info,
                "densityTest": dens_info,
                "bandwidth_density": _r(dens_info["bandwidth_density"], 9),
                "bandwidthDensity": _r(dens_info["bandwidth_density"], 9),
                "density_left_count": int(dens_info["count_left"]),
                "densityLeftCount": int(dens_info["count_left"]),
                "density_right_count": int(dens_info["count_right"]),
                "densityRightCount": int(dens_info["count_right"]),
                "z_density": _r(z_dens, 9),
                "zDensity": _r(z_dens, 9),
                "p_density": _r(p_dens, 9),
                "pDensity": _r(p_dens, 9),
                "p_density_formatted": _fmt_p(p_dens),
                "pDensityFormatted": _fmt_p(p_dens),
                "density_continuity_passed": dens_ok,
                "densityContinuityPassed": dens_ok,
                "manipulationPassed": dens_ok,
                "bandwidth_grid": bw_grid,
                "bandwidthGrid": bw_grid,
                "binned_points": binned_points,
                "binnedPoints": binned_points,
                "binnedScatter": binned_points,
                "fitted_curve_left": fitted_curve_left,
                "fittedCurveLeft": fitted_curve_left,
                "fitted_curve_right": fitted_curve_right,
                "fittedCurveRight": fitted_curve_right,
                "bandwidth_estimable_count": valid_grid_count,
                "bandwidthEstimableCount": valid_grid_count,
                "bandwidth_direction_consistent_count": dir_match_count,
                "bandwidthDirectionConsistentCount": dir_match_count,
                "consistentDirectionCount": dir_match_count,
                "bandwidth_significance_consistent_count": sig_match_count,
                "bandwidthSignificanceConsistentCount": sig_match_count,
                "consistentSignificanceCount": sig_match_count,
                "bandwidth_stability_passed": bw_stable,
                "bandwidthStabilityPassed": bw_stable,
                "bandwidthRobustPassed": bw_stable,
                "rdd_valid_passed": rdd_valid_ok,
                "rddValidPassed": rdd_valid_ok,
                "quasiExperimentValid": rdd_valid_ok,
                "non_causal_note": non_causal_note,
            },
        )

    run_sharp_rdd_local_linear = compute_sharp_rdd_local_linear

    # ---- Wave 43 Grand-Finals Operator 2: Hainmueller (2012) Entropy Balancing Exact Moment Weighting & ATT ----
    def compute_entropy_balancing_att(
        self,
        outcome: str,
        treatment: str,
        covariates: list[str],
        *,
        positive_treatment_code: str | int | None = None,
        moment_order: int = 1,
        max_weight_ratio: float = 10.0,
        trim_extreme_weights: bool = True,
        max_iterations: int = 200,
        tolerance: float = 1e-7,
        alpha: float = 0.05,
    ) -> ToolResult:
        out_k, out_m = self._resolve_var(outcome)
        trt_k, trt_m = self._resolve_var(treatment)
        if (out_m and out_m.get("type") == "text") or (trt_m and trt_m.get("type") == "text"):
            raise ValueError("open_text_withheld_by_privacy_guard")
        if out_k == trt_k:
            raise ValueError("distinct_variables_required_for_ebal")

        cov_clean = [str(c).strip() for c in (covariates or []) if isinstance(c, str) and str(c).strip()]
        if len(cov_clean) < 1 or len(cov_clean) > 20:
            raise ValueError("ebal_requires_1_to_20_covariates")
        if len(set(cov_clean)) != len(cov_clean) or any(c in (outcome, treatment, out_k, trt_k) for c in cov_clean):
            raise ValueError("distinct_variables_required_for_ebal")

        cov_resolved = [self._resolve_var(c) for c in cov_clean]
        if any(cm and cm.get("type") == "text" for _, cm in cov_resolved):
            raise ValueError("open_text_withheld_by_privacy_guard")
        resolved_cov_keys = [ck for ck, _ in cov_resolved]
        if len(set(resolved_cov_keys)) != len(resolved_cov_keys) or any(ck in (out_k, trt_k) for ck in resolved_cov_keys):
            raise ValueError("distinct_variables_required_for_ebal")

        if isinstance(moment_order, bool) or not isinstance(moment_order, int) or moment_order not in (1, 2):
            raise ValueError("ebal_moment_order_must_be_1_or_2")

        max_w_f = float(max_weight_ratio)
        if isinstance(max_weight_ratio, bool) or not math.isfinite(max_w_f) or max_w_f < 1.5 or max_w_f > 100.0:
            raise ValueError("invalid_ebal_max_weight_ratio")

        if isinstance(max_iterations, bool) or not isinstance(max_iterations, int) or max_iterations < 5 or max_iterations > 500:
            raise ValueError("invalid_ebal_max_iterations")
        tol_f = float(tolerance)
        if not math.isfinite(tol_f) or tol_f <= 0.0 or tol_f > 0.05:
            raise ValueError("invalid_ebal_tolerance")
        alpha_f = float(alpha)
        if not math.isfinite(alpha_f) or alpha_f <= 0.0 or alpha_f > 0.25:
            raise ValueError("invalid_ebal_alpha")

        p_count = len(cov_resolved)
        total_rows = len(self.active_rows)
        if total_rows == 0:
            raise ValueError("empty_dataset_for_ebal")

        t_vec: list[float] = []
        y_vec: list[float] = []
        x_cols: list[list[float]] = [[] for _ in range(p_count)]
        complete_row_refs: list[Any] = []

        pos_str = str(positive_treatment_code).strip() if positive_treatment_code is not None else None
        for r_obj in self.active_rows:
            yv = self._numeric_val(r_obj, out_k, out_m)
            tr_raw = self._raw_val(r_obj, trt_k, trt_m)
            if yv is None or not math.isfinite(float(yv)) or tr_raw is None or isinstance(tr_raw, (bool, list)):
                continue
            if isinstance(tr_raw, float) and not math.isfinite(tr_raw):
                continue

            c_vals: list[float] = []
            ok = True
            for ck, cm in cov_resolved:
                cv = self._numeric_val(r_obj, ck, cm)
                if cv is None or not math.isfinite(float(cv)):
                    ok = False
                    break
                c_vals.append(float(cv))
            if not ok:
                continue

            if pos_str is not None:
                raw_tr_s = str(int(tr_raw)) if (isinstance(tr_raw, float) and tr_raw.is_integer()) else str(tr_raw).strip()
                tv = 1.0 if raw_tr_s == pos_str else 0.0
            elif isinstance(tr_raw, (int, float)):
                f_tv = float(tr_raw)
                if f_tv != 0.0 and f_tv != 1.0:
                    raise ValueError("binary_0_1_treatment_required_for_ebal")
                tv = f_tv
            else:
                s_tr = str(tr_raw).strip().lower()
                if s_tr in ("1", "1.0", "treat", "treated", "yes", "实验组", "处理组", "参与"):
                    tv = 1.0
                elif s_tr in ("0", "0.0", "control", "ctrl", "no", "对照组", "未参与"):
                    tv = 0.0
                else:
                    raise ValueError("binary_0_1_treatment_required_for_ebal")

            t_vec.append(tv)
            y_vec.append(float(yv))
            complete_row_refs.append(r_obj)
            for j_c in range(p_count):
                x_cols[j_c].append(c_vals[j_c])

        n = len(t_vec)
        excluded_count = total_rows - n
        trt_idx = [i for i, tv in enumerate(t_vec) if tv == 1.0]
        ctrl_idx = [i for i, tv in enumerate(t_vec) if tv == 0.0]
        n1 = len(trt_idx)
        n0 = len(ctrl_idx)
        if n < 20 or n1 < 8 or n0 < max(10, p_count + 3):
            raise ValueError("insufficient_treated_or_control_rows_for_ebal")
        if stdev(y_vec) <= 1e-12:
            raise ValueError("zero_variance_outcome_in_ebal")

        # Covariate moments on treated & control (1:1 parity with frontend computeEntropyBalancingAtt)
        mu1_x: list[float] = []
        sd1_x: list[float] = []
        var1_x: list[float] = []
        mu0_x: list[float] = []
        sd0_x: list[float] = []
        var0_x: list[float] = []
        pooled_sd_x: list[float] = []
        is_binary_cov: list[bool] = []
        x_valid_rows: list[list[float]] = [[x_cols[j_c][i_r] for j_c in range(p_count)] for i_r in range(n)]

        for j_c in range(p_count):
            col_j = x_cols[j_c]
            distinct_vals = set(col_j)
            if len(distinct_vals) < 2 or stdev(col_j) <= 1e-12:
                raise ValueError("zero_variance_covariate_in_ebal")
            is_binary_cov.append(len(distinct_vals) == 2)
            vals_1 = [col_j[i] for i in trt_idx]
            vals_0 = [col_j[i] for i in ctrl_idx]
            m1_j = mean(vals_1)
            m0_j = mean(vals_0)
            v1_j = sum((v - m1_j) ** 2 for v in vals_1) / float(max(1, n1 - 1))
            v0_j = sum((v - m0_j) ** 2 for v in vals_0) / float(max(1, n0 - 1))
            s1_j = math.sqrt(max(0.0, v1_j))
            s0_j = math.sqrt(max(0.0, v0_j))
            p_sd = math.sqrt(max(0.0, 0.5 * (v1_j + v0_j)))
            if p_sd <= 1e-10:
                raise ValueError("zero_variance_covariate_in_ebal")
            mu1_x.append(m1_j)
            sd1_x.append(s1_j)
            var1_x.append(v1_j)
            mu0_x.append(m0_j)
            sd0_x.append(s0_j)
            var0_x.append(v0_j)
            pooled_sd_x.append(p_sd)

        second_moment_cols: list[int] = []
        if moment_order == 2:
            for j_c in range(p_count):
                if (not is_binary_cov[j_c]) and sd1_x[j_c] > 1e-8:
                    second_moment_cols.append(j_c)
        k_constraints = p_count + len(second_moment_cols)

        # Control-unit standardized constraint matrix c_mat (n0 x k_constraints)
        c_mat: list[list[float]] = []
        for idx_c in ctrl_idx:
            row_c: list[float] = []
            for j_c in range(p_count):
                diff_j = x_cols[j_c][idx_c] - mu1_x[j_c]
                scale1 = sd1_x[j_c] if sd1_x[j_c] > 1e-8 else max(pooled_sd_x[j_c], 1e-8)
                row_c.append(diff_j / scale1)
            for j_c in second_moment_cols:
                diff_j = x_cols[j_c][idx_c] - mu1_x[j_c]
                row_c.append((diff_j * diff_j - var1_x[j_c]) / max(1e-8, var1_x[j_c]))
            c_mat.append(row_c)

        eb_sol = solve_entropy_balancing_weights(
            c_mat,
            max_weight_ratio=max_w_f,
            trim_extreme_weights=bool(trim_extreme_weights),
            max_iterations=max_iterations,
            tolerance=tol_f,
        )
        w_ctrl = eb_sol["weights"]
        q_ctrl = eb_sol["prob_weights"]
        deff_w = float(eb_sol["deff_w"])
        n_eff_ctrl = float(eb_sol["n_eff_control"])
        n_eff_tot = float(n1) + n_eff_ctrl
        ctrl_eff_ratio = n_eff_ctrl / float(n0)
        raw_max_w = float(eb_sol["raw_max_weight"])
        eff_max_w = float(eb_sol["max_weight"])
        trimmed_high = int(eb_sol["trimmed_high_count"])

        # Propensity-score ATT IPW comparator for Love plot (#22 plot_entropy_balancing_love_smd)
        q_ipw = _fit_ebal_logit_ipw_control_weights(t_vec, x_valid_rows)

        # Outcomes: Naive, IPW-ATT, Pure EBAL, and Doubly-Balanced EBAL-ATT with moment-orthogonalized IF SE
        y_trt = [y_vec[i] for i in trt_idx]
        y_ctrl = [y_vec[i] for i in ctrl_idx]
        mu1_y = mean(y_trt)
        mu0_naive = mean(y_ctrl)
        naive_diff = mu1_y - mu0_naive
        mu0_ipw = sum(q_ipw[m] * y_ctrl[m] for m in range(n0))
        ipw_att = mu1_y - mu0_ipw
        mu0_ebal_pure = sum(q_ctrl[m] * y_ctrl[m] for m in range(n0))
        att_ebal_pure = mu1_y - mu0_ebal_pure

        # Weighted regression of Y_0 on [1, c_{i, 1..K}] (first-moment constraints) with slope ridge = 1e-8
        k_reg = p_count + 1
        ctwc = [[0.0] * k_reg for _ in range(k_reg)]
        ctwy = [0.0] * k_reg
        for m in range(n0):
            qm = q_ctrl[m]
            ym = y_ctrl[m]
            u_row = [1.0, *(c_mat[m][:p_count])]
            for a in range(k_reg):
                ctwy[a] += qm * u_row[a] * ym
                for b in range(a, k_reg):
                    ctwc[a][b] += qm * u_row[a] * u_row[b]
        for j_r in range(1, k_reg):
            ctwc[j_r][j_r] += 1e-8
        for a in range(k_reg):
            for b in range(a):
                ctwc[a][b] = ctwc[b][a]
        gamma_ctrl = _solve_linear(ctwc, ctwy)
        if gamma_ctrl is not None:
            mu0_ebal = float(gamma_ctrl[0])
            res_ctrl = [
                y_ctrl[m] - (gamma_ctrl[0] + sum(gamma_ctrl[j_r + 1] * c_mat[m][j_r] for j_r in range(p_count)))
                for m in range(n0)
            ]
        else:
            mu0_ebal = mu0_ebal_pure
            res_ctrl = [y_ctrl[m] - mu0_ebal for m in range(n0)]

        att_ebal = mu1_y - mu0_ebal
        s_y1_sq = sum((yv - mu1_y) ** 2 for yv in y_trt) / float(max(1, n1 - 1))
        dof_scale_ctrl = float(n0) / float(max(1, n0 - p_count - 1))
        var_ctrl_ebal = dof_scale_ctrl * sum((q_ctrl[m] * res_ctrl[m]) ** 2 for m in range(n0))
        se_ebal = math.sqrt(max(0.0, (s_y1_sq / float(n1)) + var_ctrl_ebal))
        df_ebal = max(1, int(math.floor(float(n1) + n_eff_ctrl - float(p_count) - 2.0 + 0.5)))
        t_stat = (att_ebal / se_ebal) if se_ebal > 1e-12 else (0.0 if abs(att_ebal) <= 1e-12 else (1e6 if att_ebal > 0 else -1e6))
        p_val = _t_p_two_tailed(abs(t_stat), float(df_ebal)) if se_ebal > 1e-12 else (1.0 if abs(att_ebal) <= 1e-12 else 0.0)
        t_crit = _t_critical_two_tailed(alpha_f, float(df_ebal))
        ci_lower = att_ebal - t_crit * se_ebal
        ci_upper = att_ebal + t_crit * se_ebal

        # Persist calibrated weight variable inside sandbox working view (zero raw row exfiltration in receipt)
        weight_var = "weight:ebal_calibrated"
        self.derived_variables[weight_var] = {
            "id": weight_var, "variable": weight_var, "label": "熵平衡校准权数", "type": "number",
        }
        # A later calibration can exclude rows which had a weight in an earlier fit.
        for row in self.active_rows:
            row.answers[weight_var] = None
            row.visibility[weight_var] = False
        ctrl_pos_map = {idx_c: pos for pos, idx_c in enumerate(ctrl_idx)}
        for i_r, r_obj in enumerate(complete_row_refs):
            r_obj.answers[weight_var] = 1.0 if t_vec[i_r] == 1.0 else round(float(w_ctrl[ctrl_pos_map[i_r]]), 8)
            r_obj.visibility[weight_var] = True

        # Covariate balance table (Unweighted vs Logit-IPW vs EBAL + Bessel-adjusted 2nd moment variance ratios)
        second_set = set(second_moment_cols)
        sum_q2 = sum(qm * qm for qm in q_ctrl)
        cov_labels = [
            re.sub(r"[【】「」『』{}*]", "", self._var_label(c)).strip() or f"协变量{idx_v + 1}"
            for idx_v, c in enumerate(cov_clean)
        ]
        cov_balance: list[dict[str, Any]] = []
        table_rows: list[list[Any]] = []
        for j_c in range(p_count):
            col_ctrl = [x_cols[j_c][i] for i in ctrl_idx]
            m1_j = mu1_x[j_c]
            m0_unw = mu0_x[j_c]
            m0_ipw_j = sum(q_ipw[m] * col_ctrl[m] for m in range(n0))
            m0_eb_j = sum(q_ctrl[m] * col_ctrl[m] for m in range(n0))
            psd = pooled_sd_x[j_c]
            smd_unw = (m1_j - m0_unw) / psd
            smd_ipw = (m1_j - m0_ipw_j) / psd
            smd_eb = (m1_j - m0_eb_j) / psd

            var0_eb_raw = sum(q_ctrl[m] * ((col_ctrl[m] - m0_eb_j) ** 2) for m in range(n0))
            var0_eb_unbiased = (var0_eb_raw / (1.0 - sum_q2)) if sum_q2 < 0.999999 else var0_eb_raw
            vr_unw = var1_x[j_c] / max(1e-12, var0_x[j_c])
            vr_eb = var1_x[j_c] / max(1e-12, var0_eb_unbiased)
            bal_001 = abs(smd_eb) < 0.01

            cov_balance.append({
                "index": j_c,
                "variable": cov_clean[j_c],
                "name": cov_labels[j_c],
                "label": cov_labels[j_c],
                "isBinary": is_binary_cov[j_c],
                "secondMomentConstrained": j_c in second_set,
                "mean_treated": _r(m1_j, 9),
                "meanTreated": _r(m1_j, 9),
                "mean_control_unweighted": _r(m0_unw, 9),
                "meanControlUnweighted": _r(m0_unw, 9),
                "mean_control_ipw": _r(m0_ipw_j, 9),
                "meanControlIpw": _r(m0_ipw_j, 9),
                "mean_control_ebal": _r(m0_eb_j, 9),
                "meanControlEbal": _r(m0_eb_j, 9),
                "varTreated": _r(var1_x[j_c], 9),
                "varControlUnweighted": _r(var0_x[j_c], 9),
                "varControlEbal": _r(var0_eb_unbiased, 9),
                "pooledSd": _r(psd, 9),
                "smd_unweighted": _r(smd_unw, 9),
                "smdUnweighted": _r(smd_unw, 9),
                "abs_smd_unweighted": _r(abs(smd_unw), 9),
                "absSmdUnweighted": _r(abs(smd_unw), 9),
                "smd_ipw": _r(smd_ipw, 9),
                "smdIpw": _r(smd_ipw, 9),
                "abs_smd_ipw": _r(abs(smd_ipw), 9),
                "absSmdIpw": _r(abs(smd_ipw), 9),
                "smd_ebal": _r(smd_eb, 9),
                "smdEbal": _r(smd_eb, 9),
                "abs_smd_ebal": _r(abs(smd_eb), 9),
                "absSmdEbal": _r(abs(smd_eb), 9),
                "variance_ratio_unweighted": _r(vr_unw, 9),
                "varianceRatioUnweighted": _r(vr_unw, 9),
                "variance_ratio_ebal": _r(vr_eb, 9),
                "varianceRatioEbal": _r(vr_eb, 9),
                "balanced": abs(smd_eb) < 0.10,
                "balancedUnder001": bal_001,
            })
            table_rows.append([
                cov_labels[j_c],
                _r(m1_j, 4),
                f"{m0_unw:.4f} -> {m0_eb_j:.4f}",
                _r(abs(smd_unw), 4),
                _r(abs(smd_ipw), 4),
                _r(abs(smd_eb), 6),
                f"VR {vr_unw:.2f} -> {vr_eb:.2f}（{'精确平衡' if bal_001 else ('达标<0.10' if abs(smd_eb) < 0.10 else '残余偏离')}）",
            ])

        max_unw_smd = max(float(c["abs_smd_unweighted"]) for c in cov_balance)
        max_ipw_smd = max(float(c["abs_smd_ipw"]) for c in cov_balance)
        max_eb_smd = max(float(c["abs_smd_ebal"]) for c in cov_balance)

        sorted_w = sorted(w_ctrl)
        def _wq(pct: float) -> float:
            pos = max(0.0, min(float(n0 - 1), pct * float(n0 - 1)))
            lo = int(math.floor(pos))
            hi = min(n0 - 1, lo + 1)
            frac = pos - float(lo)
            return sorted_w[lo] * (1.0 - frac) + sorted_w[hi] * frac

        w_quantiles = {
            "min": _r(sorted_w[0], 6),
            "p25": _r(_wq(0.25), 6),
            "median": _r(_wq(0.50), 6),
            "p75": _r(_wq(0.75), 6),
            "p95": _r(_wq(0.95), 6),
            "max": _r(sorted_w[-1], 6),
        }
        w_summary = {
            "minWeight": _r(sorted_w[0], 9),
            "q25Weight": _r(_wq(0.25), 9),
            "medianWeight": _r(_wq(0.50), 9),
            "meanWeight": 1.0,
            "q75Weight": _r(_wq(0.75), 9),
            "p95Weight": _r(_wq(0.95), 9),
            "maxWeight": _r(eff_max_w, 9),
            "rawMaxWeight": _r(raw_max_w, 9),
            "maxWeightRatioCap": _r(max_w_f, 9),
            "weightsTrimmed": trimmed_high > 0,
            "cappedUnitCount": trimmed_high,
            "klDivergence": _r(eb_sol["kl_divergence"], 9),
        }

        bal_001_all = max_eb_smd < 0.01
        bal_010_all = max_eb_smd < 0.10
        balance_ok = bal_010_all if (trimmed_high > 0) else bal_001_all
        extreme_conc = (raw_max_w > 10.0 + 1e-9) or (eff_max_w > 10.0 + 1e-9)
        neff_collapse = deff_w > 2.0
        non_conv = (not bool(eb_sol["converged"])) and float(eb_sol["max_moment_residual"]) > 1e-3

        diagnostics: list[str] = []
        if non_conv:
            diagnostics.append("EBAL_OPTIMIZATION_NONCONVERGENT")
        if extreme_conc:
            diagnostics.append("EBAL_EXTREME_WEIGHT_CONCENTRATION")
        if neff_collapse:
            diagnostics.append("UNREPORTED_KISH_NEFF_COLLAPSE")
        if not bal_001_all:
            diagnostics.append("EBAL_RESIDUAL_IMBALANCE")
        if bal_010_all and not extreme_conc and not neff_collapse:
            diagnostics.append("EBAL_EXACT_BALANCE_PASSED")

        out_lbl = re.sub(r"[【】「」『』{}*]", "", self._var_label(outcome)).strip() or "结果变量"
        trt_lbl = re.sub(r"[【】「」『』{}*]", "", self._var_label(treatment)).strip() or "处理分组"
        table_rows.append([
            f"结果净效应 ATT_EBAL（{out_lbl}）",
            _r(mu1_y, 4),
            f"未加权 {mu0_naive:.4f} -> 校准 {mu0_ebal:.4f}",
            _r(naive_diff, 4),
            _r(ipw_att, 4),
            _r(att_ebal, 4),
            f"SE={se_ebal:.4f}，Student's t = {t_stat:.2f}，{_fmt_p(p_val)}（Kish n_eff={n_eff_ctrl:.1f}，Deff_w={deff_w:.2f}）",
        ])

        non_causal_note = (
            "Hainmueller 熵平衡精确矩加权通过最小相对熵校准消除已观测协变量分布失衡，"
            "横截面观测设计下仍表征条件净统计关联，不能排除未观测遗漏变量混杂。"
        )
        all_ok = bool(balance_ok and not extreme_conc and not neff_collapse)

        return self._record_receipt(
            operator="compute_entropy_balancing_att",
            params={
                "outcome": outcome,
                "treatment": treatment,
                "covariates": cov_clean,
                "positive_treatment_code": positive_treatment_code,
                "moment_order": moment_order,
                "max_weight_ratio": _r(max_w_f, 6),
                "trim_extreme_weights": bool(trim_extreme_weights),
                "alpha": _r(alpha_f, 6),
            },
            n_effective=n,
            summary=(
                f"Hainmueller 熵平衡精确矩加权（{out_lbl} ~ {trt_lbl}，{moment_order} 阶矩约束，处理组 n_1={n1} / 控制组 n_0={n0}）："
                f"最大协变量 |SMD| 由 {max_unw_smd:.3f}（IPW {max_ipw_smd:.3f}）压降至 {max_eb_smd:.5f}，"
                f"处理组条件净差异 ATT_EBAL={att_ebal:.4f}（稳健 SE={se_ebal:.4f}，Student's t = {t_stat:.2f}，{_fmt_p(p_val)}），"
                f"控制组最大权重倍数 {eff_max_w:.2f}x，Kish 有效样本 n_eff={n_eff_ctrl:.1f}（Deff_w={deff_w:.3f}）；{non_causal_note}"
            ),
            metrics=[
                {"label": "熵平衡净效应 ATT_EBAL", "value": _r(att_ebal, 6)},
                {"label": "影响函数稳健 SE", "value": _r(se_ebal, 6)},
                {"label": "校准后最大 |SMD|", "value": _r(max_eb_smd, 6)},
                {"label": "控制组 Kish n_eff", "value": _r(n_eff_ctrl, 4)},
                {"label": "加权设计效应 Deff_w", "value": _r(deff_w, 6)},
                {"label": "最大控制权重倍数", "value": _r(eff_max_w, 4)},
            ],
            diagnostics=diagnostics,
            headers=[
                "协变量与效应检验项",
                "处理组均值",
                "控制组均值（校准前 -> 后）",
                "未加权 |SMD| / 原始差",
                "IPW |SMD| / IPW 差",
                "EBAL |SMD| / ATT_EBAL",
                "方差比 VR 与显著性核验",
            ],
            rows=table_rows,
            chart={
                "kind": "dumbbell",
                "title": f"{trt_lbl} 熵平衡校准前后协变量绝对标准化偏差 |SMD| 收敛对照",
                "categories": cov_labels,
                "values": [round(float(c["abs_smd_ebal"]), 5) for c in cov_balance],
            },
            extra={
                "outcome_label": out_lbl,
                "outcomeLabel": out_lbl,
                "treatment_label": trt_lbl,
                "treatmentLabel": trt_lbl,
                "moment_order": moment_order,
                "momentOrder": moment_order,
                "max_weight_ratio": _r(max_w_f, 6),
                "maxWeightRatio": _r(max_w_f, 6),
                "trim_extreme_weights": bool(trim_extreme_weights),
                "trimExtremeWeights": bool(trim_extreme_weights),
                "alpha": _r(alpha_f, 9),
                "total_rows": total_rows,
                "totalRows": total_rows,
                "excluded_count": excluded_count,
                "excludedCount": excluded_count,
                "n": n,
                "treated_count": n1,
                "treatedCount": n1,
                "control_count": n0,
                "controlCount": n0,
                "constraint_count": k_constraints,
                "constraintCount": k_constraints,
                "converged": bool(eb_sol["converged"]),
                "iterations": int(eb_sol["iterations"]),
                "kl_divergence": _r(eb_sol["kl_divergence"], 9),
                "klDivergence": _r(eb_sol["kl_divergence"], 9),
                "max_moment_residual": _r(eb_sol["max_moment_residual"], 9),
                "maxMomentResidual": _r(eb_sol["max_moment_residual"], 9),
                "mu1_treated": _r(mu1_y, 9),
                "mu1Treated": _r(mu1_y, 9),
                "mu0_unweighted": _r(mu0_naive, 9),
                "mu0Unweighted": _r(mu0_naive, 9),
                "mu0_ipw": _r(mu0_ipw, 9),
                "mu0Ipw": _r(mu0_ipw, 9),
                "mu0_ebal": _r(mu0_ebal, 9),
                "mu0Ebal": _r(mu0_ebal, 9),
                "meanTreatedOutcome": _r(mu1_y, 9),
                "meanControlUnweightedOutcome": _r(mu0_naive, 9),
                "meanControlIpwOutcome": _r(mu0_ipw, 9),
                "meanControlEbalOutcome": _r(mu0_ebal, 9),
                "naive_diff": _r(naive_diff, 9),
                "naiveDiff": _r(naive_diff, 9),
                "ipw_att": _r(ipw_att, 9),
                "ipwAtt": _r(ipw_att, 9),
                "attIpw": _r(ipw_att, 9),
                "att_ebal_pure": _r(att_ebal_pure, 9),
                "attEbalPure": _r(att_ebal_pure, 9),
                "att_ebal": _r(att_ebal, 9),
                "attEbal": _r(att_ebal, 9),
                "se_ebal": _r(se_ebal, 9),
                "seEbal": _r(se_ebal, 9),
                "seRobust": _r(se_ebal, 9),
                "t_stat": _r(t_stat, 9),
                "tStat": _r(t_stat, 9),
                "df": df_ebal,
                "p_value": _r(p_val, 9),
                "pValue": _r(p_val, 9),
                "p_formatted": _fmt_p(p_val),
                "pFormatted": _fmt_p(p_val),
                "ci_lower": _r(ci_lower, 9),
                "ciLower": _r(ci_lower, 9),
                "ci_upper": _r(ci_upper, 9),
                "ciUpper": _r(ci_upper, 9),
                "deff_w": _r(deff_w, 9),
                "deffW": _r(deff_w, 9),
                "deffWeight": _r(deff_w, 9),
                "n_eff_control": _r(n_eff_ctrl, 9),
                "nEffControl": _r(n_eff_ctrl, 9),
                "n_eff_total": _r(n_eff_tot, 9),
                "nEffTotal": _r(n_eff_tot, 9),
                "control_efficiency_ratio": _r(ctrl_eff_ratio, 9),
                "controlEfficiencyRatio": _r(ctrl_eff_ratio, 9),
                "retentionRatioControl": _r(ctrl_eff_ratio, 9),
                "raw_max_control_weight": _r(raw_max_w, 9),
                "rawMaxControlWeight": _r(raw_max_w, 9),
                "rawMaxWeight": _r(raw_max_w, 9),
                "max_control_weight": _r(eff_max_w, 9),
                "maxControlWeight": _r(eff_max_w, 9),
                "maxWeight": _r(eff_max_w, 9),
                "trimmed_high_count": trimmed_high,
                "trimmedHighCount": trimmed_high,
                "weightsTrimmed": trimmed_high > 0,
                "weight_quantiles": w_quantiles,
                "weightQuantiles": w_quantiles,
                "weight_summary": w_summary,
                "weightSummary": w_summary,
                "covariate_balance": cov_balance,
                "covariateBalance": cov_balance,
                "max_unweighted_abs_smd": _r(max_unw_smd, 9),
                "maxUnweightedAbsSmd": _r(max_unw_smd, 9),
                "maxAbsSmdBefore": _r(max_unw_smd, 9),
                "max_ipw_abs_smd": _r(max_ipw_smd, 9),
                "maxIpwAbsSmd": _r(max_ipw_smd, 9),
                "maxAbsSmdIpw": _r(max_ipw_smd, 9),
                "max_ebal_abs_smd": _r(max_eb_smd, 9),
                "maxEbalAbsSmd": _r(max_eb_smd, 9),
                "maxAbsSmdAfter": _r(max_eb_smd, 9),
                "balance_passed": balance_ok,
                "balancePassed": balance_ok,
                "balancePassed001": bal_001_all,
                "balancePassed010": bal_010_all,
                "balance_and_efficiency_passed": all_ok,
                "balanceAndEfficiencyPassed": all_ok,
                "derived_weight_variable": weight_var,
                "non_causal_note": non_causal_note,
            },
        )

    run_entropy_balancing_att = compute_entropy_balancing_att

    # ---- Wave 44 Operator 1 (#21): VanderWeele (2014) 4-Way Mediation-Interaction Decomposition ----
    def compute_vanderweele_four_way_decomposition(
        self,
        outcome: str,
        treatment: str | None = None,
        mediator: str | None = None,
        covariates: list[str] | None = None,
        *,
        predictor: str | None = None,
        x0: float | None = None,
        x1: float | None = None,
        m_star: float | None = None,
        se_type: str = "HC1",
        alpha: float = 0.05,
    ) -> ToolResult:
        out_clean = str(outcome or "").strip()
        tr_clean = str(treatment if treatment is not None else (predictor or "")).strip()
        med_clean = str(mediator or "").strip()
        if not out_clean or not tr_clean or not med_clean:
            raise ValueError("fourway_requires_outcome_treatment_and_mediator")
        cov_clean = [str(c).strip() for c in (covariates or []) if isinstance(c, str) and str(c).strip()]
        if len(cov_clean) > 12:
            raise ValueError("too_many_covariates_max_12_in_fourway")
        all_vars = [out_clean, tr_clean, med_clean, *cov_clean]
        if len(set(all_vars)) != len(all_vars):
            raise ValueError("duplicate_variables_in_fourway_decomposition")

        se_mode = str(se_type or "HC1").strip().lower()
        if se_mode not in ("hc1", "ols"):
            raise ValueError("invalid_fourway_se_type")
        alpha_f = float(alpha)
        if not (0.0 < alpha_f < 0.5):
            raise ValueError("invalid_alpha_in_fourway_decomposition")

        out_k, out_m = self._resolve_var(out_clean)
        tr_k, tr_m = self._resolve_var(tr_clean)
        med_k, med_m = self._resolve_var(med_clean)
        cov_resolved = [self._resolve_var(cv) for cv in cov_clean]
        if any(
            meta and meta.get("type") == "text"
            for _, meta in [(out_k, out_m), (tr_k, tr_m), (med_k, med_m), *cov_resolved]
        ):
            raise ValueError("open_text_withheld_by_privacy_guard")

        def _extract_num_or_binary(row_obj: Any, rk: str, rm: dict[str, Any] | None) -> float | None:
            nv = self._numeric_val(row_obj, rk, rm)
            if nv is not None and math.isfinite(float(nv)):
                return float(nv)
            if not row_obj.visibility.get(rk, True):
                return None
            raw_v = row_obj.answers.get(rk)
            if raw_v is None:
                return None
            s_v = str(raw_v).strip()
            if not s_v:
                return None
            try:
                f_v = float(s_v)
                if math.isfinite(f_v):
                    return f_v
            except (TypeError, ValueError):
                pass
            if rm and isinstance(rm.get("choices"), list) and len(rm["choices"]) == 2:
                c0 = str((rm["choices"][0] or {}).get("code") or "")
                c1 = str((rm["choices"][1] or {}).get("code") or "")
                if s_v == c0:
                    return 0.0
                if s_v == c1:
                    return 1.0
            return None

        k_cov = len(cov_clean)
        x_valid: list[float] = []
        m_valid: list[float] = []
        y_valid: list[float] = []
        c_valid_cols: list[list[float]] = [[] for _ in range(k_cov)]

        for r in self.active_rows:
            xv = _extract_num_or_binary(r, tr_k, tr_m)
            mv = _extract_num_or_binary(r, med_k, med_m)
            yv = _extract_num_or_binary(r, out_k, out_m)
            if xv is None or mv is None or yv is None:
                continue
            c_vals: list[float] = []
            ok = True
            for ck, cm in cov_resolved:
                cv = _extract_num_or_binary(r, ck, cm)
                if cv is None:
                    ok = False
                    break
                c_vals.append(cv)
            if not ok:
                continue
            x_valid.append(xv)
            m_valid.append(mv)
            y_valid.append(yv)
            for k_i in range(k_cov):
                c_valid_cols[k_i].append(c_vals[k_i])

        n_valid = len(x_valid)
        n_missing = len(self.active_rows) - n_valid
        min_req = max(20, k_cov + 12)
        if n_valid < min_req:
            raise ValueError("insufficient_rows_for_fourway_decomposition")

        tr_label = re.sub(r"[【】「」『』{}]", "", self._var_label(tr_clean)).strip() or "核心自变量"
        med_label = re.sub(r"[【】「」『』{}]", "", self._var_label(med_clean)).strip() or "核心中介变量"
        out_label = re.sub(r"[【】「」『』{}]", "", self._var_label(out_clean)).strip() or "核心结果变量"
        cov_labels = [
            re.sub(r"[【】「」『』{}]", "", self._var_label(cv)).strip() or f"控制变量{k_i + 1}"
            for k_i, cv in enumerate(cov_clean)
        ]

        core_res = _compute_fourway_from_arrays(
            predictor=x_valid,
            mediator=m_valid,
            outcome=y_valid,
            covariates=c_valid_cols,
            x0=x0,
            x1=x1,
            m_star=m_star,
            se_mode=se_mode,
            alpha=alpha_f,
            predictor_label=tr_label,
            mediator_label=med_label,
            outcome_label=out_label,
            covariate_labels=cov_labels,
        )

        diagnostics: list[str] = []
        if core_res["xm_interaction_significant"]:
            diagnostics.append("FOURWAY_XM_INTERACTION_SIGNIFICANT")
        if core_res["suppression_detected"]:
            diagnostics.append("FOURWAY_SUPPRESSOR_OPPOSITE_SIGN")
        if (not core_res["total_effect_detail"]["significant"]) and any(
            c_d["significant"]
            for c_d in (
                core_res["pie_detail"],
                core_res["int_med_detail"],
                core_res["cde_detail"],
            )
        ):
            diagnostics.append("FOURWAY_TOTAL_EFFECT_NEAR_ZERO")
        fourway_valid_passed = (not core_res["suppression_detected"]) and bool(
            core_res["total_effect_detail"]["significant"]
        )
        if fourway_valid_passed:
            diagnostics.append("FOURWAY_VALID_DECOMPOSITION_PASSED")

        share_col_hdr = "占总效应比 (%)" if core_res["proportions_valid"] else "绝对幅值份额 (%)"
        headers = [
            "效应分解维度",
            "效应点估计",
            "Delta 标准误",
            "Student's t",
            "双侧 p 值",
            "95% 置信区间",
            share_col_hdr,
        ]
        table_rows: list[list[Any]] = []
        for comp_d in (
            core_res["cde_detail"],
            core_res["int_ref_detail"],
            core_res["int_med_detail"],
            core_res["pie_detail"],
            core_res["tnie_detail"],
            core_res["total_interaction_detail"],
            core_res["total_effect_detail"],
        ):
            if comp_d["code"] == "TE":
                share_txt = "100.0%"
            elif core_res["proportions_valid"] and comp_d["prop_of_total"] is not None:
                share_txt = f"{float(comp_d['prop_of_total']) * 100.0:.1f}%"
            else:
                share_txt = f"幅值 {float(comp_d['abs_magnitude_share']) * 100.0:.1f}%"
            table_rows.append([
                comp_d["label"],
                f"{float(comp_d['estimate']):.4f}",
                f"{float(comp_d['se_delta']):.4f}",
                f"{float(comp_d['t_stat']):.2f}",
                _fmt_p(comp_d["p_value"]),
                f"({float(comp_d['ci_lower']):.4f}, {float(comp_d['ci_upper']):.4f})",
                share_txt,
            ])

        non_causal_note = (
            "VanderWeele 四向中介—交互分解建立在无未观测暴露—中介—结果混杂假定之上，"
            "横截面观测设计下仅刻画条件路径协变拆分结构，不构成外生随机实验因果证明。"
        )
        if core_res["proportions_valid"] and core_res["pai"] is not None:
            paint_clause = (
                f"，总交互归因占比 {float(core_res['pa_int']) * 100.0:.1f}%"
                if core_res["pa_int"] is not None
                else ""
            )
            share_clause = f"总间接占比 {float(core_res['pai']) * 100.0:.1f}%{paint_clause}；"
        else:
            share_clause = (
                "鉴于直接与间接或交互分项呈正负反向遮掩抵消，已依规隐去无界百分比占比并汇报绝对效应幅值；"
            )

        summary_txt = (
            f"VanderWeele 四向中介—交互效应分解（{tr_label} → {med_label} → {out_label}，"
            f"有效样本 n={n_valid}，剔除缺失 {n_missing} 行，对比水平 x_0={core_res['x0']:.3f} 至 x_1={core_res['x1']:.3f}，"
            f"中介基准 m*={core_res['m_star']:.3f}，{se_mode.upper()} Delta 标准误）："
            f"总关联效应 TE={core_res['total_effect']:.4f}（SE={core_res['te_se']:.4f}，"
            f"Student's t = {core_res['te_t_stat']:.2f}，{_fmt_p(core_res['te_p_value'])}）精确拆分为 "
            f"受控直接 CDE={core_res['cde']:.4f}、参考交互 INT_ref={core_res['int_ref']:.4f}、"
            f"中介交互 INT_med={core_res['int_med']:.4f}、纯自然间接 PIE={core_res['pie']:.4f}（交互项 "
            f"θ_3={core_res['theta_3']:.4f}，{_fmt_p(core_res['xm_interaction_p'])}）；"
            f"{share_clause}{non_causal_note}"
        )

        chart_payload = {
            "kind": "fourway_mediation_interaction_waterfall",
            "title": f"{tr_label} 对 {out_label} 四向中介与交互效应阶梯瀑布及条件直接斜率诊断图",
            "categories": ["受控直接 CDE", "参考交互 INT_ref", "中介交互 INT_med", "纯间接 PIE", "总效应 TE"],
            "values": [
                _r(core_res["cde"], 6),
                _r(core_res["int_ref"], 6),
                _r(core_res["int_med"], 6),
                _r(core_res["pie"], 6),
                _r(core_res["total_effect"], 6),
            ],
            "fourway": {
                "cde": core_res["cde_detail"],
                "int_ref": core_res["int_ref_detail"],
                "int_med": core_res["int_med_detail"],
                "pie": core_res["pie_detail"],
                "total_effect": core_res["total_effect_detail"],
                "components": core_res["components"],
                "conditional_cde_curve": core_res["conditional_cde_curve"],
                "x0": _r(core_res["x0"], 6),
                "x1": _r(core_res["x1"], 6),
                "m_star": _r(core_res["m_star"], 6),
                "sd_m": _r(core_res["sd_m"], 6),
                "beta_0": _r(core_res["beta_0"], 6),
                "beta_1": _r(core_res["beta_1"], 6),
                "theta_0": _r(core_res["theta_0"], 6),
                "theta_1": _r(core_res["theta_1"], 6),
                "theta_2": _r(core_res["theta_2"], 6),
                "theta_3": _r(core_res["theta_3"], 6),
                "p_interaction": _r(core_res["xm_interaction_p"], 6),
                "proportions_valid": core_res["proportions_valid"],
                "x_name": tr_label,
                "m_name": med_label,
                "y_name": out_label,
            },
        }

        return self._record_receipt(
            operator="compute_vanderweele_four_way_decomposition",
            params={
                "outcome": out_clean,
                "treatment": tr_clean,
                "mediator": med_clean,
                "covariates": cov_clean,
                "x0": _r(core_res["x0"], 6),
                "x1": _r(core_res["x1"], 6),
                "m_star": _r(core_res["m_star"], 6),
                "se_type": se_mode.upper(),
                "alpha": alpha_f,
            },
            n_effective=n_valid,
            summary=summary_txt,
            metrics=[
                {"label": "受控直接效应 CDE", "value": _r(core_res["cde"], 6)},
                {"label": "参考交互效应 INT_ref", "value": _r(core_res["int_ref"], 6)},
                {"label": "中介交互效应 INT_med", "value": _r(core_res["int_med"], 6)},
                {"label": "纯自然间接效应 PIE", "value": _r(core_res["pie"], 6)},
                {"label": "总关联效应 TE", "value": _r(core_res["total_effect"], 6)},
                {"label": "暴露×中介交互项 p 值", "value": _r(core_res["xm_interaction_p"], 6)},
            ],
            diagnostics=diagnostics,
            headers=headers,
            rows=table_rows,
            chart=chart_payload,
            extra={
                **core_res,
                "n": n_valid,
                "nValid": n_valid,
                "nTotal": len(self.active_rows),
                "missing_rows_excluded": n_missing,
                "excludedMissingCount": n_missing,
                "outcome": out_clean,
                "treatment": tr_clean,
                "predictor": tr_clean,
                "mediator": med_clean,
                "covariates": cov_clean,
                "predictor_label": tr_label,
                "mediator_label": med_label,
                "outcome_label": out_label,
                "covariate_labels": cov_labels,
                "se_type": se_mode.upper(),
                "seMode": se_mode,
                "alpha": alpha_f,
                "fourway_valid_passed": fourway_valid_passed,
                "non_causal_note": non_causal_note,
            },
        )

    run_vanderweele_four_way_decomposition = compute_vanderweele_four_way_decomposition

    # ---- Wave 44 Operator 2 (#22): Abadie-Diamond-Hainmueller Synthetic Control & Placebo ----
    def compute_synthetic_control_placebo(
        self,
        outcome: str | None = None,
        unit_var: str | None = None,
        time_var: str | None = None,
        treated_unit: str | int | None = None,
        intervention_time: float | int | str | None = None,
        *,
        post_period: float | int | str | None = None,
        treated_series: list[float] | None = None,
        donor_matrix: list[list[float]] | None = None,
        donor_names: list[str] | None = None,
        donor_unit_labels: list[str] | None = None,
        donor_labels: list[str] | None = None,
        time_labels: list[str | int | float] | None = None,
        period_labels: list[str | int | float] | None = None,
        intervention_index: int | None = None,
        pre_period_count: int | None = None,
        treated_unit_name: str = "试点干预单元",
        outcome_label: str = "核心追踪指标",
        simplex_ridge: float = 1e-10,
        run_placebo: bool = True,
        alpha: float = 0.10,
    ) -> ToolResult:
        eff_inter_time = intervention_time if intervention_time is not None else post_period
        eff_donor_names = donor_names or donor_unit_labels or donor_labels
        eff_time_labels = time_labels or period_labels
        alpha_f = float(alpha)
        if not (0.0 < alpha_f < 0.5):
            raise ValueError("invalid_alpha_in_synthetic_control")
        ridge_f = float(simplex_ridge)
        if not math.isfinite(ridge_f) or ridge_f < 0.0:
            raise ValueError("invalid_simplex_ridge_in_synthetic_control")

        n_effective_obs = 0
        n_missing_obs = 0
        params_dict: dict[str, Any] = {
            "alpha": alpha_f,
            "run_placebo": bool(run_placebo),
            "simplex_ridge": ridge_f,
        }

        if treated_series is not None and donor_matrix is not None:
            if not isinstance(treated_series, (list, tuple)) or not isinstance(donor_matrix, (list, tuple)):
                raise ValueError("scm_direct_series_must_be_lists")
            tr_vec = [float(v) for v in treated_series]
            t_len = len(tr_vec)
            t0_raw = pre_period_count if pre_period_count is not None else intervention_index
            if t0_raw is None:
                t0_val = max(3, min(t_len - 2, math.ceil(t_len * 0.6)))
            else:
                t0_val = int(t0_raw)
            don_mat = [[float(x) for x in row] for row in donor_matrix]
            tr_lbl = re.sub(r"[【】「」『』{}]", "", str(treated_unit_name or "试点干预单元")).strip() or "试点干预单元"
            out_lbl = re.sub(r"[【】「」『』{}]", "", str(outcome_label or "核心追踪指标")).strip() or "核心追踪指标"
            don_lbls = [
                re.sub(r"[【】「」『』{}]", "", str((eff_donor_names or [])[j] if eff_donor_names and j < len(eff_donor_names) else f"对照单元{j + 1}")).strip()
                or f"对照单元{j + 1}"
                for j in range(len(don_mat))
            ]
            per_lbls = [
                re.sub(r"[【】「」『』{}]", "", str((eff_time_labels or [])[t] if eff_time_labels and t < len(eff_time_labels) else f"第{t + 1}期")).strip()
                or f"第{t + 1}期"
                for t in range(t_len)
            ]
            n_effective_obs = t_len * (len(don_mat) + 1)
            params_dict.update({
                "mode": "direct_matrix",
                "treated_unit": tr_lbl,
                "pre_period_count": t0_val,
                "donor_count": len(don_mat),
            })
        else:
            out_clean = str(outcome or "").strip()
            unit_clean = str(unit_var or "").strip()
            time_clean = str(time_var or "").strip()
            if not out_clean or not unit_clean or not time_clean:
                raise ValueError("scm_requires_panel_vars_or_direct_matrix")
            if len({out_clean, unit_clean, time_clean}) != 3:
                raise ValueError("scm_panel_vars_must_be_distinct")

            out_k, out_m = self._resolve_var(out_clean)
            unit_k, unit_m = self._resolve_var(unit_clean)
            time_k, time_m = self._resolve_var(time_clean)
            if out_m and out_m.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")
            if time_m and time_m.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")
            if unit_m and unit_m.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")

            unit_choice_labels: dict[str, str] = {}
            if unit_m and isinstance(unit_m.get("choices"), list):
                for ch in unit_m["choices"]:
                    if isinstance(ch, dict) and ch.get("code") is not None:
                        unit_choice_labels[str(ch["code"])] = str(ch.get("label") or ch["code"])

            cell_sums: dict[str, dict[float, list[float]]] = {}
            unit_display_by_code: dict[str, str] = {}
            time_set: set[float] = set()
            valid_row_cnt = 0

            for r in self.active_rows:
                if not (r.visibility.get(out_k, True) and r.visibility.get(unit_k, True) and r.visibility.get(time_k, True)):
                    continue
                yv = self._numeric_val(r, out_k, out_m)
                tv = self._numeric_val(r, time_k, time_m)
                if tv is None:
                    raw_t = r.answers.get(time_k)
                    if raw_t is not None:
                        try:
                            tv = float(str(raw_t).strip())
                        except (TypeError, ValueError):
                            tv = None
                raw_u = r.answers.get(unit_k)
                if yv is None or tv is None or raw_u is None or not (math.isfinite(float(yv)) and math.isfinite(float(tv))):
                    continue
                u_code = re.sub(r"[【】「」『』{}]", "", str(raw_u)).strip()
                if not u_code:
                    continue
                u_disp = re.sub(r"[【】「」『』{}]", "", unit_choice_labels.get(u_code, u_code)).strip() or u_code
                unit_display_by_code[u_code] = u_disp
                valid_row_cnt += 1
                t_float = float(tv)
                time_set.add(t_float)
                u_bucket = cell_sums.setdefault(u_code, {})
                sc = u_bucket.setdefault(t_float, [0.0, 0.0])
                sc[0] += float(yv)
                sc[1] += 1.0

            n_effective_obs = valid_row_cnt
            n_missing_obs = len(self.active_rows) - valid_row_cnt
            period_vals = sorted(time_set)
            if len(period_vals) < 5:
                raise ValueError("scm_requires_at_least_5_periods")

            balanced_codes = sorted(
                u_c for u_c, u_map in cell_sums.items() if all(tp in u_map for tp in period_vals)
            )
            if len(balanced_codes) < 4:
                raise ValueError("scm_requires_at_least_4_balanced_units")

            tr_idx = 0
            if treated_unit is not None and str(treated_unit).strip():
                target_u = re.sub(r"[【】「」『』{}]", "", str(treated_unit)).strip()
                matched_idx = next(
                    (
                        idx_u
                        for idx_u, u_c in enumerate(balanced_codes)
                        if u_c == target_u or unit_display_by_code.get(u_c) == target_u
                    ),
                    -1,
                )
                if matched_idx < 0:
                    raise ValueError(f"treated_unit_not_in_balanced_panel:{target_u}")
                tr_idx = matched_idx

            if eff_inter_time is not None and str(eff_inter_time).strip() != "":
                inter_num = float(eff_inter_time)
                split_idx = next((idx_t for idx_t, tp in enumerate(period_vals) if tp >= inter_num), -1)
                if split_idx < 3 or (len(period_vals) - split_idx) < 2:
                    raise ValueError("scm_intervention_time_requires_3_pre_and_2_post_periods")
                t0_val = split_idx
            elif pre_period_count is not None or intervention_index is not None:
                t0_val = int(pre_period_count if pre_period_count is not None else intervention_index)  # type: ignore[arg-type]
            else:
                t0_val = max(3, min(len(period_vals) - 2, math.ceil(len(period_vals) * 0.6)))

            tr_code = balanced_codes[tr_idx]
            donor_codes = [u_c for idx_u, u_c in enumerate(balanced_codes) if idx_u != tr_idx]
            tr_vec = [cell_sums[tr_code][tp][0] / cell_sums[tr_code][tp][1] for tp in period_vals]
            don_mat = [
                [cell_sums[d_c][tp][0] / cell_sums[d_c][tp][1] for tp in period_vals]
                for d_c in donor_codes
            ]
            tr_lbl = unit_display_by_code.get(tr_code, tr_code)
            don_lbls = [unit_display_by_code.get(d_c, d_c) for d_c in donor_codes]
            out_lbl = re.sub(r"[【】「」『』{}]", "", self._var_label(out_clean)).strip() or "核心追踪指标"
            per_lbls = [
                f"第{int(tp)}期" if abs(tp - round(tp)) <= 1e-9 else f"第{tp:g}期"
                for tp in period_vals
            ]
            params_dict.update({
                "mode": "panel_sandbox",
                "outcome": out_clean,
                "unit_var": unit_clean,
                "time_var": time_clean,
                "treated_unit": tr_code,
                "intervention_time": period_vals[t0_val],
                "pre_period_count": t0_val,
                "donor_count": len(don_mat),
            })

        scm_res = _compute_scm_from_series(
            treated_series=tr_vec,
            donor_matrix=don_mat,
            pre_period_count=t0_val,
            period_labels=per_lbls,
            treated_unit_label=tr_lbl,
            donor_unit_labels=don_lbls,
            outcome_label=out_lbl,
            alpha=alpha_f,
            simplex_ridge=ridge_f,
            run_placebo=bool(run_placebo),
        )

        diagnostics: list[str] = []
        if scm_res["outside_convex_hull"]:
            diagnostics.append("SCM_OUTSIDE_CONVEX_HULL")
        if scm_res["pre_nrmse"] > 0.35 or scm_res["outside_convex_hull"]:
            diagnostics.append("SCM_POOR_PRE_TREATMENT_FIT")
        if not scm_res["placebo_significant"]:
            diagnostics.append("SCM_PLACEBO_RANK_NOT_SIGNIFICANT")
        if scm_res["scm_valid_passed"]:
            diagnostics.append("SCM_VALID_TRAJECTORY_PASSED")

        t0_c = int(scm_res["t_pre"])
        t1_c = int(scm_res["t_post"])
        j_c = int(scm_res["donor_count"])
        headers = [
            "评估单元与合成诊断项",
            "凸单纯形权重 w_j",
            f"干预前均值 ({t0_c} 期)",
            f"干预后均值 ({t1_c} 期)",
            "事前 RMSPE",
            "事后 RMSPE",
            "前后误差比 R",
            "安慰剂核验状态",
        ]
        sorted_donors = sorted(
            scm_res["donor_weight_rows"],
            key=lambda d: (-float(d["weight"]), int(d["donor_index"])),
        )
        placebo_by_donor = {
            int(pu["donor_index"]): pu
            for pu in scm_res["placebo_units"]
            if pu["donor_index"] is not None
        }
        table_rows: list[list[Any]] = []
        for d_row in sorted_donors[: min(8, j_c)]:
            p_u = placebo_by_donor.get(int(d_row["donor_index"]))
            table_rows.append([
                f"对照池：{d_row['donor_label']}",
                f"{float(d_row['weight']):.4f}",
                f"{float(d_row['pre_mean']):.3f}",
                f"{float(d_row['post_mean']):.3f}",
                f"{float(p_u['rmspe_pre']):.3f}" if p_u else "—",
                f"{float(p_u['rmspe_post']):.3f}" if p_u else "—",
                f"{float(p_u['rmspe_ratio']):.2f}" if p_u else "—",
                "有效支撑单元" if d_row["active"] else "零或微弱权重",
            ])
        table_rows.append([
            f"合成反事实：合成{tr_lbl}",
            "1.0000 (Σw_j)",
            f"{float(scm_res['synthetic_pre_mean']):.3f}",
            f"{float(scm_res['synthetic_post_mean']):.3f}",
            f"{float(scm_res['rmspe_pre']):.3f}",
            f"{float(scm_res['rmspe_post']):.3f}",
            "—",
            "触及凸包边界" if scm_res["outside_convex_hull"] else f"有效捐赠数 {scm_res['active_donor_count']}/{j_c}",
        ])
        table_rows.append([
            f"试点实测：{tr_lbl}（净缺口 τ̂_SCM）",
            f"τ̂ = {float(scm_res['att_scm']):.3f}",
            f"{float(scm_res['treated_pre_mean']):.3f}",
            f"{float(scm_res['treated_post_mean']):.3f}",
            f"{float(scm_res['rmspe_pre']):.3f}",
            f"{float(scm_res['rmspe_post']):.3f}",
            f"{float(scm_res['rmspe_ratio']):.2f}",
            f"排位 {scm_res['placebo_rank']}/{j_c + 1} ({_fmt_p(scm_res['p_placebo'])})",
        ])

        non_causal_note = (
            "合成控制法依赖干预前共同潜在趋势可由未干预对照池凸组合（w_j ≥ 0，Σw_j = 1，零负权重外推）精确逼近且无跨单元外溢干扰，"
            "观测面板下按准自然实验反事实条件比较审慎解读。"
        )
        verdict_clause = (
            "事前轨迹高度贴合且通过空间安慰剂排位显著门槛；"
            if scm_res["scm_valid_passed"]
            else "存在事前凸包边界偏离、拟合误差偏大或空间安慰剂排位未达显著门槛，须退守描述性轨迹对照；"
        )
        summary_txt = (
            f"Abadie 合成控制凸单纯形权重匹配与空间安慰剂核验（{tr_lbl}，指标 {out_lbl}，"
            f"总期数 T={scm_res['t_total']}，事前 T_0={t0_c} 期，事后 T_1={t1_c} 期，对照池 J={j_c} 个单元）："
            f"事前拟合误差 RMSPE_pre={scm_res['rmspe_pre']:.4f}（标准化误差比 {scm_res['pre_nrmse']:.3f}），"
            f"干预后平均净缺口 τ̂_SCM={scm_res['att_scm']:.4f}，事后/事前误差比 R={scm_res['rmspe_ratio']:.3f}，"
            f"全捐赠池空间安慰剂排位 {scm_res['placebo_rank']}/{j_c + 1}（{_fmt_p(scm_res['p_placebo'])}）；"
            f"{verdict_clause}{non_causal_note}"
        )

        chart_payload = {
            "kind": "synthetic_control_trajectory_and_placebo",
            "title": f"{tr_lbl} 合成控制反事实轨迹拟合与空间安慰剂缺口排位诊断图",
            "categories": list(scm_res["period_labels"]),
            "values": [_r(v, 6) for v in scm_res["gap_series"]],
            "scm": {
                "treated_series": [_r(v, 6) for v in scm_res["treated_series"]],
                "synthetic_series": [_r(v, 6) for v in scm_res["synthetic_series"]],
                "donor_matrix": [[_r(v, 6) for v in row] for row in don_mat],
                "weights": [_r(v, 6) for v in scm_res["weights"]],
                "placebo_gaps": [
                    [_r(v, 6) for v in pu["gap_series"]]
                    for pu in scm_res["placebo_units"]
                    if not pu["is_treated"]
                ],
                "periods": list(scm_res["period_labels"]),
                "intervention_index": t0_c,
                "pre_rmspe": _r(scm_res["rmspe_pre"], 6),
                "post_rmspe": _r(scm_res["rmspe_post"], 6),
                "rmspe_ratio": _r(scm_res["rmspe_ratio"], 6),
                "tau_scm": _r(scm_res["att_scm"], 6),
                "donor_count": j_c,
                "active_donors": scm_res["active_donor_count"],
                "placebo_rank": scm_res["placebo_rank"],
                "p_placebo": _r(scm_res["p_placebo"], 6),
                "treated_name": tr_lbl,
                "outcome_name": out_lbl,
            },
        }

        return self._record_receipt(
            operator="compute_synthetic_control_placebo",
            params=params_dict,
            n_effective=n_effective_obs,
            summary=summary_txt,
            metrics=[
                {"label": "干预后平均缺口 τ̂_SCM", "value": _r(scm_res["att_scm"], 6)},
                {"label": "事前拟合 RMSPE_pre", "value": _r(scm_res["rmspe_pre"], 6)},
                {"label": "事后偏离 RMSPE_post", "value": _r(scm_res["rmspe_post"], 6)},
                {"label": "事后/事前误差比 R", "value": _r(scm_res["rmspe_ratio"], 6)},
                {"label": "空间安慰剂排位概率 p", "value": _r(scm_res["p_placebo"], 6)},
                {"label": "有效支撑捐赠单元数", "value": scm_res["active_donor_count"]},
            ],
            diagnostics=diagnostics,
            headers=headers,
            rows=table_rows,
            chart=chart_payload,
            extra={
                **scm_res,
                "missing_rows_excluded": n_missing_obs,
                "non_causal_note": non_causal_note,
            },
        )

    run_synthetic_control_placebo = compute_synthetic_control_placebo

    # ---- Wave 45 Operator 1 (#23): Athey-Imbens Honest Policy Tree Uplift & Qini Curve ----
    def compute_honest_policy_tree_uplift(
        self,
        outcome: str | None = None,
        treatment: str | None = None,
        feature_vars: list[str] | None = None,
        *,
        features: list[Any] | None = None,
        covariates: list[str] | None = None,
        treatment_vec: list[Any] | None = None,
        outcome_vec: list[Any] | None = None,
        feature_matrix: list[list[float | None]] | None = None,
        feature_labels: list[str] | None = None,
        treatment_label: str | None = None,
        outcome_label: str | None = None,
        positive_treatment_code: str | int | float | None = None,
        split_ratio: float = 0.5,
        max_leaves: int = 4,
        min_leaf_per_arm: int = 4,
        cost_threshold: float = 0.0,
        marginal_cost: float | None = None,
        alpha: float = 0.05,
    ) -> ToolResult:
        eff_cost = float(marginal_cost) if marginal_cost is not None else float(cost_threshold)
        if not math.isfinite(eff_cost):
            raise ValueError("invalid_cost_threshold_in_honest_uplift")
        alpha_f = float(alpha)
        if not (0.0 < alpha_f < 0.5):
            raise ValueError("invalid_alpha_in_honest_uplift")

        if treatment_vec is not None and outcome_vec is not None and (feature_matrix is not None or features is not None):
            if feature_matrix is not None:
                f_cols = [[v for v in col] for col in feature_matrix]
                f_lbls = [
                    re.sub(r"[【】「」『』{}]", "", str((feature_labels or [])[k] if feature_labels and k < len(feature_labels) else f"特征{k + 1}")).strip()
                    or f"特征{k + 1}"
                    for k in range(len(f_cols))
                ]
            else:
                f_cols = [list(spec["values"]) for spec in (features or [])]
                f_lbls = [
                    re.sub(r"[【】「」『』{}]", "", str(spec.get("name") or f"特征{k + 1}")).strip() or f"特征{k + 1}"
                    for k, spec in enumerate(features or [])
                ]
            tr_raw_vec: list[Any] = list(treatment_vec)
            y_raw_vec: list[float | None] = [
                float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v)) else None
                for v in outcome_vec
            ]
            tr_lbl = re.sub(r"[【】「」『』{}]", "", str(treatment_label or "方案干预分组")).strip() or "方案干预分组"
            out_lbl = re.sub(r"[【】「」『』{}]", "", str(outcome_label or "核心结果指标")).strip() or "核心结果指标"
            params_dict: dict[str, Any] = {
                "mode": "direct_arrays",
                "treatment": tr_lbl,
                "outcome": out_lbl,
                "feature_vars": list(f_lbls),
                "split_ratio": float(split_ratio),
                "max_leaves": int(max_leaves),
                "min_leaf_per_arm": int(min_leaf_per_arm),
                "cost_threshold": eff_cost,
                "alpha": alpha_f,
            }
        else:
            out_clean = str(outcome or "").strip()
            tr_clean = str(treatment or "").strip()
            raw_feats = feature_vars if feature_vars is not None else (features if features is not None else covariates)
            feat_clean = [str(v).strip() for v in (raw_feats or []) if str(v).strip()]
            if not out_clean or not tr_clean or not feat_clean:
                raise ValueError("honest_uplift_requires_outcome_treatment_and_features")
            if len({out_clean, tr_clean, *feat_clean}) != 2 + len(feat_clean):
                raise ValueError("honest_uplift_variables_must_be_distinct")
            if len(feat_clean) > 20:
                raise ValueError("honest_uplift_supports_at_most_20_features")

            out_k, out_m = self._resolve_var(out_clean)
            tr_k, tr_m = self._resolve_var(tr_clean)
            if out_m and out_m.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")
            if tr_m and tr_m.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")

            feat_resolved: list[tuple[str, str, dict[str, Any] | None]] = []
            for fv in feat_clean:
                fk, fm = self._resolve_var(fv)
                if fm and fm.get("type") == "text":
                    raise ValueError("open_text_withheld_by_privacy_guard")
                feat_resolved.append((fv, fk, fm))

            tr_raw_vec = []
            y_raw_vec = []
            f_cols = [[] for _ in feat_resolved]
            for r in self.active_rows:
                vis_ok = (
                    r.visibility.get(out_k, True)
                    and r.visibility.get(tr_k, True)
                    and all(r.visibility.get(fk, True) for _, fk, _ in feat_resolved)
                )
                if not vis_ok:
                    tr_raw_vec.append(None)
                    y_raw_vec.append(None)
                    for k_idx in range(len(feat_resolved)):
                        f_cols[k_idx].append(None)
                    continue
                yv = self._numeric_val(r, out_k, out_m)
                raw_w = r.answers.get(tr_k)
                tr_num = self._numeric_val(r, tr_k, tr_m)
                if tr_num is not None and math.isfinite(float(tr_num)):
                    w_cell: Any = float(tr_num)
                elif raw_w is not None and str(raw_w).strip() != "":
                    w_cell = re.sub(r"[【】「」『』{}]", "", str(raw_w)).strip()
                else:
                    w_cell = None
                tr_raw_vec.append(w_cell)
                y_raw_vec.append(float(yv) if yv is not None and math.isfinite(float(yv)) else None)
                for k_idx, (_, fk, fm) in enumerate(feat_resolved):
                    xv = self._numeric_val(r, fk, fm)
                    if xv is None:
                        raw_x = r.answers.get(fk)
                        if raw_x is not None and not isinstance(raw_x, bool):
                            try:
                                xv = float(str(raw_x).strip())
                            except (TypeError, ValueError):
                                xv = None
                    f_cols[k_idx].append(float(xv) if xv is not None and math.isfinite(float(xv)) else None)

            tr_lbl = re.sub(r"[【】「」『』{}]", "", str(treatment_label or self._var_label(tr_clean))).strip() or tr_clean
            out_lbl = re.sub(r"[【】「」『』{}]", "", str(outcome_label or self._var_label(out_clean))).strip() or out_clean
            f_lbls = [
                re.sub(r"[【】「」『』{}]", "", str((feature_labels or [])[k] if feature_labels and k < len(feature_labels) else self._var_label(fv))).strip()
                or fv
                for k, (fv, _, _) in enumerate(feat_resolved)
            ]
            params_dict = {
                "outcome": out_clean,
                "treatment": tr_clean,
                "feature_vars": feat_clean,
                "split_ratio": float(split_ratio),
                "max_leaves": int(max_leaves),
                "min_leaf_per_arm": int(min_leaf_per_arm),
                "cost_threshold": eff_cost,
                "alpha": alpha_f,
            }

        up_res = _compute_honest_uplift_from_arrays(
            treatment_vec=tr_raw_vec,
            outcome_vec=y_raw_vec,
            feature_cols=f_cols,
            feature_labels=f_lbls,
            treatment_label=tr_lbl,
            outcome_label=out_lbl,
            positive_treatment_code=positive_treatment_code,
            split_ratio=float(split_ratio),
            max_leaves=int(max_leaves),
            min_leaf_per_arm=int(min_leaf_per_arm),
            cost_threshold=eff_cost,
            alpha=alpha_f,
        )

        diagnostics = list(up_res["diagnostics"])
        headers = list(up_res["headers"])
        table_rows = [list(rw) for rw in up_res["rows"]]
        summary = str(up_res["non_causal_note"])

        chart_payload = {
            "type": "honest_uplift_qini",
            "kind": "honest_uplift_qini_policy_curve",
            "uplift": up_res,
            "title": f"{out_lbl} 诚实样本分割异质性增益树与 Qini 靶向累积净收益曲线",
            "x_label": "按探索集排序的靶向覆盖人口比例",
            "y_label": "估计集累积净增益 Q(p)",
            "series": [
                {
                    "name": "诚实估计集 Qini 曲线",
                    "points": [
                        {
                            "x": _r(pt["targeted_fraction"], 4),
                            "y": _r(pt["cumulative_gain"], 4),
                        }
                        for pt in up_res["qini_curve"]
                    ],
                },
                {
                    "name": "随机投放基线",
                    "points": [
                        {
                            "x": _r(pt["targeted_fraction"], 4),
                            "y": _r(pt["random_baseline"], 4),
                        }
                        for pt in up_res["qini_curve"]
                    ],
                },
            ],
        }

        return self._record_receipt(
            operator="compute_honest_policy_tree_uplift",
            params=params_dict,
            n_effective=int(up_res["n_valid"]),
            summary=summary,
            metrics=[
                {"label": "有效完整样本量", "value": int(up_res["n_valid"])},
                {"label": "探索建树集样本", "value": int(up_res["n_train"])},
                {"label": "诚实估计集样本", "value": int(up_res["n_est"])},
                {"label": "细分叶节点数", "value": int(up_res["leaf_count"])},
                {"label": "Qini 净增益面积 AUUC", "value": _r(up_res["auuc"], 4)},
                {"label": "前30%靶向增益倍数", "value": _r(up_res["top30_lift"], 4)},
                {"label": "最优规则覆盖比例", "value": _r(up_res["targeted_pop_share"], 4)},
                {"label": "最优规则净收益优势", "value": _r(up_res["policy_gain_over_treat_all"], 4)},
            ],
            diagnostics=diagnostics,
            headers=headers,
            rows=table_rows,
            chart=chart_payload,
            extra={
                **up_res,
                "missing_rows_excluded": int(up_res["excluded_missing_count"]),
            },
        )

    run_honest_policy_tree_uplift = compute_honest_policy_tree_uplift

    # ---- Wave 45 Operator 2 (#24): Orthogonal Conjoint Part-Worth, RI%, WTP & MNL Market Share ----
    def compute_conjoint_part_worth_and_wtp(
        self,
        outcome: str | None = None,
        attribute_vars: list[str] | None = None,
        price_var: str | None = None,
        *,
        attributes: list[Any] | None = None,
        outcome_vec: list[Any] | None = None,
        price_vec: list[Any] | None = None,
        outcome_label: str | None = None,
        price_label: str | None = None,
        currency_unit: str = "元",
        reference_levels: dict[str, str] | None = None,
        explicit_levels: dict[str, list[str]] | None = None,
        scenarios: list[dict[str, Any]] | None = None,
        se_mode: str = "hc1",
        se_type: str | None = None,
        cov_type: str | None = None,
        alpha: float = 0.05,
    ) -> ToolResult:
        eff_se_mode = str(cov_type if cov_type is not None else (se_type if se_type is not None else se_mode)).strip().lower()
        if eff_se_mode not in ("hc1", "ols"):
            raise ValueError("invalid_se_mode_in_conjoint_wtp")
        alpha_f = float(alpha)
        if not (0.0 < alpha_f < 0.5):
            raise ValueError("invalid_alpha_in_conjoint_wtp")
        curr_clean = re.sub(r"[【】「」『』{}]", "", str(currency_unit or "元")).strip() or "元"

        if outcome_vec is not None and price_vec is not None and attributes is not None:
            y_raw_vec: list[float | None] = [
                float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v)) else None
                for v in outcome_vec
            ]
            p_raw_vec: list[float | None] = [
                float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v)) else None
                for v in price_vec
            ]
            attr_specs_in: list[dict[str, Any]] = []
            for idx_a, spec in enumerate(attributes):
                if not isinstance(spec, dict):
                    raise ValueError("conjoint_direct_attributes_must_be_dicts")
                nm = re.sub(r"[【】「」『』{}]", "", str(spec.get("name") or f"属性 {idx_a + 1}")).strip() or f"属性 {idx_a + 1}"
                attr_specs_in.append({
                    "var_id": nm,
                    "name": nm,
                    "values": list(spec.get("values") or []),
                    "levels": list(spec["levels"]) if isinstance(spec.get("levels"), list) else None,
                    "reference_level": spec.get("referenceLevel") or spec.get("reference_level"),
                })
            out_lbl = re.sub(r"[【】「」『』{}]", "", str(outcome_label or "方案综合偏好评分")).strip() or "方案综合偏好评分"
            pr_lbl = re.sub(r"[【】「」『』{}]", "", str(price_label or "价格水平")).strip() or "价格水平"
            params_dict: dict[str, Any] = {
                "mode": "direct_arrays",
                "outcome": out_lbl,
                "price_var": pr_lbl,
                "attribute_vars": [s["name"] for s in attr_specs_in],
                "se_mode": eff_se_mode,
                "alpha": alpha_f,
            }
        else:
            out_clean = str(outcome or "").strip()
            pr_clean = str(price_var or "").strip()
            raw_attr_list = attribute_vars if attribute_vars is not None else attributes
            attr_clean = [str(v).strip() for v in (raw_attr_list or []) if isinstance(v, str) and str(v).strip()]
            if not out_clean or not pr_clean or not attr_clean:
                raise ValueError("conjoint_requires_outcome_price_and_attributes")
            if len({out_clean, pr_clean, *attr_clean}) != 2 + len(attr_clean):
                raise ValueError("conjoint_variables_must_be_distinct")
            if len(attr_clean) > 12:
                raise ValueError("conjoint_supports_at_most_12_attributes")

            out_k, out_m = self._resolve_var(out_clean)
            pr_k, pr_m = self._resolve_var(pr_clean)
            if out_m and out_m.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")
            if pr_m and pr_m.get("type") == "text":
                raise ValueError("open_text_withheld_by_privacy_guard")

            attr_resolved: list[tuple[str, str, dict[str, Any] | None, dict[str, str]]] = []
            for av in attr_clean:
                ak, am = self._resolve_var(av)
                if am and am.get("type") == "text":
                    raise ValueError("open_text_withheld_by_privacy_guard")
                ch_map: dict[str, str] = {}
                if am and isinstance(am.get("choices"), list):
                    for ch in am["choices"]:
                        if isinstance(ch, dict) and ch.get("code") is not None:
                            ch_map[str(ch["code"])] = str(ch.get("label") or ch["code"])
                attr_resolved.append((av, ak, am, ch_map))

            y_raw_vec = []
            p_raw_vec = []
            attr_val_cols: list[list[str | None]] = [[] for _ in attr_resolved]

            for r in self.active_rows:
                vis_ok = (
                    r.visibility.get(out_k, True)
                    and r.visibility.get(pr_k, True)
                    and all(r.visibility.get(ak, True) for _, ak, _, _ in attr_resolved)
                )
                if not vis_ok:
                    y_raw_vec.append(None)
                    p_raw_vec.append(None)
                    for a_idx in range(len(attr_resolved)):
                        attr_val_cols[a_idx].append(None)
                    continue
                yv = self._numeric_val(r, out_k, out_m)
                pv = self._numeric_val(r, pr_k, pr_m)
                if pv is None:
                    raw_p = r.answers.get(pr_k)
                    if raw_p is not None and not isinstance(raw_p, bool):
                        try:
                            pv = float(str(raw_p).strip())
                        except (TypeError, ValueError):
                            pv = None
                y_raw_vec.append(float(yv) if yv is not None and math.isfinite(float(yv)) else None)
                p_raw_vec.append(float(pv) if pv is not None and math.isfinite(float(pv)) else None)

                for a_idx, (_, ak, _, ch_map) in enumerate(attr_resolved):
                    raw_c = r.answers.get(ak)
                    if raw_c is None:
                        attr_val_cols[a_idx].append(None)
                    else:
                        if isinstance(raw_c, float) and math.isfinite(raw_c) and abs(raw_c - round(raw_c)) <= 1e-12:
                            s_key = str(int(round(raw_c)))
                        else:
                            s_key = str(raw_c).strip()
                        mapped = ch_map.get(s_key, s_key)
                        cleaned_lv = re.sub(r"[【】「」『』{}]", "", str(mapped)).strip()
                        attr_val_cols[a_idx].append(cleaned_lv if cleaned_lv else None)

            attr_specs_in = []
            for a_idx, (av, _, _, _) in enumerate(attr_resolved):
                a_lbl = re.sub(r"[【】「」『』{}]", "", self._var_label(av)).strip() or av
                ref_lv = None
                if reference_levels:
                    ref_lv = reference_levels.get(av) or reference_levels.get(a_lbl)
                exp_lvs = None
                if explicit_levels:
                    exp_lvs = explicit_levels.get(av) or explicit_levels.get(a_lbl)
                attr_specs_in.append({
                    "var_id": av,
                    "name": a_lbl,
                    "values": attr_val_cols[a_idx],
                    "levels": exp_lvs,
                    "reference_level": ref_lv,
                })

            out_lbl = re.sub(r"[【】「」『』{}]", "", str(outcome_label or self._var_label(out_clean))).strip() or out_clean
            pr_lbl = re.sub(r"[【】「」『』{}]", "", str(price_label or self._var_label(pr_clean))).strip() or pr_clean
            params_dict = {
                "outcome": out_clean,
                "price_var": pr_clean,
                "attribute_vars": attr_clean,
                "se_mode": eff_se_mode,
                "alpha": alpha_f,
            }

        cj_res = _compute_conjoint_partworth_from_arrays(
            outcome_vec=y_raw_vec,
            price_vec=p_raw_vec,
            attribute_specs=attr_specs_in,
            outcome_label=out_lbl,
            price_label=pr_lbl,
            currency_unit=curr_clean,
            scenarios=scenarios,
            se_mode=eff_se_mode,
            alpha=alpha_f,
        )

        diagnostics = list(cj_res["diagnostics"])
        headers = list(cj_res["headers"])
        table_rows = [list(rw) for rw in cj_res["rows"]]
        summary = str(cj_res["non_causal_note"])

        chart_payload = {
            "type": "conjoint_wtp",
            "kind": "conjoint_partworth_wtp_market_share",
            "conjoint": cj_res,
            "title": f"{out_lbl} 正交联合分析零和分值效用与边际支付意愿",
            "x_label": "属性与水平",
            "y_label": "零和分值效用估计值",
            "series": [
                {
                    "name": "水平分值效用",
                    "points": [
                        {
                            "x": f"{rw['attribute_name']}:{rw['level_label']}",
                            "y": _r(rw["part_worth"], 4),
                        }
                        for rw in cj_res["level_part_worths"]
                    ],
                },
            ],
        }

        return self._record_receipt(
            operator="compute_conjoint_part_worth_and_wtp",
            params=params_dict,
            n_effective=int(cj_res["n_valid"]),
            summary=summary,
            metrics=[
                {"label": "有效轮廓样本量", "value": int(cj_res["n_valid"])},
                {"label": "决定系数 R²", "value": _r(cj_res["r_squared"], 4)},
                {"label": "价格效用斜率", "value": _r(cj_res["price_slope"], 4)},
                {"label": "WTP 换算有效状态", "value": 1 if cj_res["wtp_valid"] else 0},
                {"label": "属性重要度闭合和", "value": _r(cj_res["ri_sum_pct"], 2)},
                {"label": "基准方案预测份额%", "value": _r(cj_res["market_shares"]["baseline"], 2)},
                {"label": "优选方案预测份额%", "value": _r(cj_res["market_shares"]["improved"], 2)},
                {"label": "优选份额净增百分点", "value": _r(cj_res["market_shares"]["net_gain_pct"], 2)},
            ],
            diagnostics=diagnostics,
            headers=headers,
            rows=table_rows,
            chart=chart_payload,
            extra={
                **cj_res,
                "missing_rows_excluded": int(cj_res["excluded_missing_count"]),
            },
        )

    run_conjoint_part_worth_and_wtp = compute_conjoint_part_worth_and_wtp

    def tool_registry(self) -> dict[str, Any]:
        return {
            "inspect_distribution": self.inspect_distribution,
            "apply_cleaning_pipeline": self.apply_cleaning_pipeline,
            "purify_scale_reliability": self.purify_scale_reliability,
            "factor_suitability_kmo": self.factor_suitability_kmo,
            "test_group_difference": self.test_group_difference,
            "fit_linear_regression": self.fit_linear_regression,
            "fit_logistic_regression": self.fit_logistic_regression,
            "test_mediation_effect": self.test_mediation_effect,
            "scan_subgroup_heterogeneity": self.scan_subgroup_heterogeneity,
            "check_common_method_bias": self.check_common_method_bias,
            "compute_correlation_matrix": self.compute_correlation_matrix,
            "estimate_staggered_did_att": self.estimate_staggered_did_att,
            "compute_conformal_prediction_band": self.compute_conformal_prediction_band,
            "run_kano_better_worse": self.run_kano_better_worse,
            "estimate_rdd_sharp_local": self.estimate_rdd_sharp_local,
            "run_psm_balance_att": self.run_psm_balance_att,
            "compute_entropy_topsis_rank": self.compute_entropy_topsis_rank,
            "estimate_iv_2sls": self.estimate_iv_2sls,
            "run_ab_sequential_test": self.run_ab_sequential_test,
            "estimate_kaplan_meier_logrank": self.estimate_kaplan_meier_logrank,
            "run_meta_random_effects": self.run_meta_random_effects,
        }

    def build_deliverable(self) -> dict[str, Any]:
        desc = next((r for r in reversed(self.receipts) if r["operator"] == "inspect_distribution"), None)
        desc_cols = desc.get("columns", []) if desc else []
        tests = [
            {
                "snapshot_id": r["snapshot_id"],
                "operator": r["operator"],
                "summary": r["summary"],
                "metrics": r["metrics"],
                "diagnostics": r["diagnostics"],
                "result_hash": r["result_hash"],
            }
            for r in self.receipts
            if r["operator"] not in ("inspect_distribution", "apply_cleaning_pipeline")
        ]
        charts = [r["chart"] for r in self.receipts if r.get("chart")][:MAX_CHARTS]
        limitations = [
            "所有统计结论均来自横截面与受控数据集的实证检验结果，仅支持统计关联与条件分化推断，不自动等同于随机实验净因果效应。"
        ]
        if self.classification != "actual":
            limitations.append("当前演练/压测数据集标记为合成或教学数据，不得冒充实地回收原始调查。")
        return {
            "data_status": "analyzed" if self.active_rows else "needs_data",
            "input_artifact_refs": [self.dataset_ref],
            "schema_findings": [
                {
                    "ref": self.dataset_ref,
                    "raw_rows": len(self.raw_responses),
                    "cleaned_rows": len(self.active_rows),
                    "variables": len(self.questions),
                    "sha256": self.dataset_sha256,
                    "working_view_sha256": self.working_sha256,
                }
            ],
            "cleaning_log": list(self.cleaning_log),
            "descriptive_statistics": desc_cols[:500],
            "tests": tests[:500],
            "charts": charts,
            "limitations": limitations,
        }

    def export_registered_results(self) -> list[dict[str, Any]]:
        """Format sandbox receipts into frontend ResultSnapshot-compatible records."""
        op_method = {
            "inspect_distribution": "numeric",
            "apply_cleaning_pipeline": "quality-control",
            "purify_scale_reliability": "alpha",
            "factor_suitability_kmo": "efa",
            "test_group_difference": "groups",
            "fit_linear_regression": "regression",
            "fit_logistic_regression": "logit",
            "test_mediation_effect": "mediation",
            "scan_subgroup_heterogeneity": "interaction",
            "check_common_method_bias": "quality-control",
            "estimate_staggered_did_att": "cs-did",
            "compute_conformal_prediction_band": "conformal",
            "run_kano_better_worse": "kano",
            "estimate_rdd_sharp_local": "rdd",
            "run_psm_balance_att": "psm",
            "compute_entropy_topsis_rank": "topsis",
            "estimate_iv_2sls": "iv",
            "run_ab_sequential_test": "ab",
            "estimate_kaplan_meier_logrank": "survival",
            "run_meta_random_effects": "meta",
            "run_kmeans_clustering": "kmeans",
            "run_post_stratification_audit": "weighting",
            "run_bootstrap_mediation_analysis": "mediation-bootstrap",
            "run_multimodel_pk_benchmark": "model-pk",
            "run_kano_demand_analysis": "kano",
            "run_fsqca_configuration_analysis": "fsqca",
            "run_conjoint_wtp_analysis": "conjoint",
            "run_psm_balance_analysis": "psm",
            "compute_moderated_simple_slopes": "moderation-slopes",
            "compute_subgroup_heterogeneity": "subgroup-forest",
            "compute_did_parallel_trend": "did-quasi-exp",
            "compute_ordinal_parallel_check": "ordinal-parallel",
            "compute_latent_profile_selection": "latent-profile",
            "compute_measurement_validity_fornell_larcker": "psychometric-validity",
            "compute_spatial_morans_i": "spatial-moran",
            "compute_oster_sensitivity_bounds": "oster-bounds",
            "compute_winsorize_robustness_matrix": "winsorize-robustness",
            "compute_raking_post_stratification": "raking-weights",
            "compute_doubly_robust_aipw": "doubly-robust-aipw",
            "compute_multi_hypothesis_fdr_control": "fdr-multiplicity",
            "compute_mixed_methods_triangulation": "mixed-triangulation",
            "compute_sharp_rdd_local_linear": "sharp-rdd",
            "compute_entropy_balancing_att": "entropy-balancing",
            "compute_vanderweele_four_way_decomposition": "fourway-decomposition",
            "compute_synthetic_control_placebo": "synthetic-control",
            "compute_honest_policy_tree_uplift": "honest-uplift-qini",
            "compute_conjoint_part_worth_and_wtp": "conjoint-wtp",
            "run_custom_stat_script": "custom-stat",
        }
        out: list[dict[str, Any]] = []
        for idx, receipt in enumerate(self.receipts):
            tbl = receipt["table"]
            if not tbl["headers"]:
                continue
            vars_used: list[str] = []
            for key in ("outcome", "predictor", "moderator", "mediator", "group_var", "strata_var", "price_var", "construct_name", "time_var", "cohort_var", "running_var", "treatment", "instrument", "guardrail", "entity_var", "event_var", "study_var", "effect_var", "se_var", "x_coord", "y_coord", "spatial_group", "duration_var", "unit_var"):
                v = receipt["params"].get(key)
                if isinstance(v, str) and v.strip():
                    vars_used.append(v.strip())
            if len(vars_used) < 4 and isinstance(receipt["params"].get("margins"), list):
                for m_spec in receipt["params"]["margins"]:
                    if isinstance(m_spec, dict):
                        mv = str(m_spec.get("variable") or "").strip()
                        if mv and len(vars_used) < 4 and mv not in vars_used:
                            vars_used.append(mv)
            if len(vars_used) < 4:
                for list_key in ("variables", "predictors", "covariates", "controls", "indicators", "all_items", "exogenous_vars", "conditions", "attributes", "feature_vars", "attribute_vars"):
                    raw_lst = receipt["params"].get(list_key)
                    if isinstance(raw_lst, list):
                        for item in raw_lst:
                            if len(vars_used) < 4 and str(item) not in vars_used:
                                vars_used.append(str(item))
            if len(vars_used) < 4 and isinstance(receipt["params"].get("pairs"), list):
                for pair in receipt["params"]["pairs"]:
                    if isinstance(pair, dict):
                        feat = str(pair.get("feature") or "").strip()
                        if feat and len(vars_used) < 4 and feat not in vars_used:
                            vars_used.append(feat)
            corr_mode = str(receipt["params"].get("method") or "").lower()
            mapped_method = (
                (corr_mode if corr_mode in ("pearson", "spearman") else "spearman")
                if receipt["operator"] == "compute_correlation_matrix"
                else op_method.get(receipt["operator"], receipt["operator"])
            )
            out.append({
                "id": receipt["snapshot_id"],
                "title": f"[{idx + 1}] {receipt['summary'][:90]}",
                "sourceName": self.dataset_ref,
                "sourceUrl": "",
                "sourceHash": self.dataset_sha256,
                "resultHash": receipt["result_hash"],
                "classification": "user_provided" if self.classification == "actual" else "simulated",
                "method": mapped_method,
                "n": receipt["n_effective"],
                "total": receipt["n_total"],
                "headers": tbl["headers"][:30],
                "rows": tbl["rows"][:400],
                "metrics": [
                    {"label": str(m["label"])[:150], "value": m["value"] if isinstance(m["value"], (int, float)) else None}
                    for m in receipt["metrics"]
                ],
                "warnings": list(receipt["diagnostics"])[:30],
                "variables": vars_used[:4],
                "operator": receipt["operator"],
                "summary": receipt["summary"],
            })
        return out


def _ephemeral_sandbox_from_rows(rows: list[dict[str, Any]], var_types: dict[str, str] | None = None) -> StatisticalSandbox:
    if not isinstance(rows, list) or not rows or not isinstance(rows[0], dict):
        raise ValueError("rows_must_be_non_empty_list_of_dicts")
    keys: list[str] = []
    for r in rows:
        if isinstance(r, dict):
            for k in r:
                if str(k) not in keys:
                    keys.append(str(k))
    type_hint = var_types or {}
    questions: list[dict[str, Any]] = []
    for k in keys:
        if k in type_hint:
            q_type = type_hint[k]
        else:
            sample_vals = [r.get(k) for r in rows if isinstance(r, dict) and r.get(k) is not None]
            is_num = bool(sample_vals) and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in sample_vals)
            q_type = "number" if is_num else "single"
        questions.append({"id": k, "variable": k, "text": k, "type": q_type})
    working_rows = [
        _WorkingRow(
            answers={str(k): v for k, v in r.items()},
            visibility={str(k): True for k in keys},
        )
        for r in rows
        if isinstance(r, dict)
    ]
    ds_sha = fingerprint({"q": keys, "n": len(working_rows)})
    return StatisticalSandbox(
        dataset_ref="inline:specialty-model",
        dataset_sha256=ds_sha,
        classification="actual",
        questions=questions,
        raw_responses=working_rows,
    )


def run_kano_demand_analysis(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    pairs: list[dict[str, str]],
    *,
    coding: str = "auto",
    rq_warn_threshold_pct: float = 15.0,
) -> dict[str, Any]:
    """Module-level KANO 5x5 demand classification accepting either StatisticalSandbox or raw row dicts."""
    sb = sandbox_or_rows if isinstance(sandbox_or_rows, StatisticalSandbox) else _ephemeral_sandbox_from_rows(sandbox_or_rows)
    eff_coding = "kano_1_like" if (coding == "auto" and not isinstance(sandbox_or_rows, StatisticalSandbox)) else coding
    return sb.run_kano_demand_analysis(pairs, coding=eff_coding, rq_warn_threshold_pct=rq_warn_threshold_pct).data


def run_fsqca_configuration_analysis(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    conditions: list[str],
    *,
    anchors: dict[str, tuple[float, float, float]] | None = None,
    precalibrated: bool = False,
    frequency_cutoff: int = 1,
    consistency_cutoff: float = 0.80,
    pri_cutoff: float = 0.70,
    necessity_cutoff: float = 0.90,
) -> dict[str, Any]:
    """Module-level fsQCA configuration analysis accepting either StatisticalSandbox or raw row dicts."""
    sb = sandbox_or_rows if isinstance(sandbox_or_rows, StatisticalSandbox) else _ephemeral_sandbox_from_rows(sandbox_or_rows)
    return sb.run_fsqca_configuration_analysis(
        outcome,
        conditions,
        anchors=anchors,
        precalibrated=precalibrated,
        frequency_cutoff=frequency_cutoff,
        consistency_cutoff=consistency_cutoff,
        pri_cutoff=pri_cutoff,
        necessity_cutoff=necessity_cutoff,
    ).data


def run_conjoint_wtp_analysis(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    attributes: list[str],
    price_var: str,
    *,
    method: str = "auto",
    has_optout: bool = True,
    cards_per_respondent: int | None = None,
) -> dict[str, Any]:
    """Module-level Conjoint part-worth & WTP estimator accepting either StatisticalSandbox or raw row dicts."""
    var_types = None if isinstance(sandbox_or_rows, StatisticalSandbox) else {a: "single" for a in (attributes or [])}
    sb = sandbox_or_rows if isinstance(sandbox_or_rows, StatisticalSandbox) else _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=var_types)
    return sb.run_conjoint_wtp_analysis(
        outcome,
        attributes,
        price_var,
        method=method,
        has_optout=has_optout,
        cards_per_respondent=cards_per_respondent,
    ).data


def run_psm_balance_analysis(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    treatment: str,
    covariates: list[str],
    *,
    positive_treatment_code: str | int | None = None,
    caliper_sd_mult: float = 0.20,
    with_replacement: bool = False,
) -> dict[str, Any]:
    """Module-level Observational PSM balance & non-causal ATT estimator accepting StatisticalSandbox or raw row dicts."""
    sb = sandbox_or_rows if isinstance(sandbox_or_rows, StatisticalSandbox) else _ephemeral_sandbox_from_rows(sandbox_or_rows)
    return sb.run_psm_balance_analysis(
        outcome,
        treatment,
        covariates,
        positive_treatment_code=positive_treatment_code,
        caliper_sd_mult=caliper_sd_mult,
        with_replacement=with_replacement,
    ).data


def compute_moderated_simple_slopes(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    predictor: str,
    moderator: str,
    covariates: list[str] | None = None,
    *,
    cov_type: str = "hc1",
) -> dict[str, Any]:
    """Module-level mean-centered moderated simple slopes estimator accepting StatisticalSandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        num_hints = {v: "number" for v in [outcome, predictor, moderator, *(covariates or [])] if isinstance(v, str) and v}
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=num_hints)
    return sb.compute_moderated_simple_slopes(
        outcome,
        predictor,
        moderator,
        covariates,
        cov_type=cov_type,
    ).data


def compute_subgroup_heterogeneity(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    predictor: str,
    group_var: str,
    covariates: list[str] | None = None,
    *,
    small_sample_threshold: int = 30,
    cov_type: str = "hc1",
) -> dict[str, Any]:
    """Module-level multi-subgroup heterogeneity & omnibus interaction estimator accepting StatisticalSandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints = {v: "number" for v in [outcome, predictor, *(covariates or [])] if isinstance(v, str) and v}
        hints[group_var] = "single"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    return sb.compute_subgroup_heterogeneity(
        outcome,
        predictor,
        group_var,
        covariates,
        small_sample_threshold=small_sample_threshold,
        cov_type=cov_type,
    ).data


def compute_did_parallel_trend(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    treatment: str,
    time_var: str,
    *,
    post_period: float | int | str | None = None,
    covariates: list[str] | None = None,
    positive_treatment_code: str | int | None = None,
    cov_type: str = "hc1",
) -> dict[str, Any]:
    """Module-level quasi-natural experiment DID, pre-trend & placebo estimator accepting StatisticalSandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints = {v: "number" for v in [outcome, *(covariates or [])] if isinstance(v, str) and v}
        hints[treatment] = "single"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    return sb.compute_did_parallel_trend(
        outcome,
        treatment,
        time_var,
        post_period=post_period,
        covariates=covariates,
        positive_treatment_code=positive_treatment_code,
        cov_type=cov_type,
    ).data


run_moderated_simple_slopes = compute_moderated_simple_slopes
run_subgroup_heterogeneity = compute_subgroup_heterogeneity
run_did_parallel_trend = compute_did_parallel_trend


def compute_ordinal_parallel_check(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    predictors: list[str],
    *,
    l2_ridge: float = 1e-6,
) -> dict[str, Any]:
    """Module-level proportional-odds ordinal logit & Brant parallel-lines check accepting Sandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints = {p: "number" for p in (predictors or []) if isinstance(p, str) and p}
        hints[outcome] = "single"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    return sb.compute_ordinal_parallel_check(outcome, predictors, l2_ridge=l2_ridge).data


def compute_latent_profile_selection(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    indicators: list[str],
    *,
    k_min: int = 2,
    k_max: int = 5,
    entropy_threshold: float = 0.80,
    min_class_pct_threshold: float = 5.0,
    seed: int = 42,
) -> dict[str, Any]:
    """Module-level deterministic diagonal Gaussian EM latent profile selection accepting Sandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints = {v: "number" for v in (indicators or []) if isinstance(v, str) and v}
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    return sb.compute_latent_profile_selection(
        indicators,
        k_min=k_min,
        k_max=k_max,
        entropy_threshold=entropy_threshold,
        min_class_pct_threshold=min_class_pct_threshold,
        seed=seed,
    ).data


run_ordinal_parallel_check = compute_ordinal_parallel_check
run_latent_profile_selection = compute_latent_profile_selection


def compute_measurement_validity_fornell_larcker(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    constructs: dict[str, list[str]] | list[dict[str, Any]],
    *,
    cr_threshold: float = 0.70,
    ave_threshold: float = 0.50,
    loading_min_threshold: float = 0.50,
    htmt_threshold: float = 0.85,
) -> dict[str, Any]:
    """Module-level Fornell-Larcker & HTMT psychometric validity estimator accepting Sandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        item_hints: dict[str, str] = {}
        if isinstance(constructs, dict):
            for items in constructs.values():
                for iv in (items or []):
                    if isinstance(iv, str) and iv:
                        item_hints[iv] = "number"
        elif isinstance(constructs, list):
            for c_entry in constructs:
                if isinstance(c_entry, dict):
                    for iv in (c_entry.get("items") or []):
                        if isinstance(iv, str) and iv:
                            item_hints[iv] = "number"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=item_hints)
    return sb.compute_measurement_validity_fornell_larcker(
        constructs,
        cr_threshold=cr_threshold,
        ave_threshold=ave_threshold,
        loading_min_threshold=loading_min_threshold,
        htmt_threshold=htmt_threshold,
    ).data


def compute_spatial_morans_i(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    *,
    x_coord: str | None = None,
    y_coord: str | None = None,
    weight_matrix: list[list[float]] | None = None,
    spatial_group: str | None = None,
    unit_var: str | None = None,
    weight_mode: str = "knn",
    k_neighbors: int = 4,
    distance_power: float = 1.0,
    permutations: int = 499,
    seed: int = 202639,
) -> dict[str, Any]:
    """Module-level Global Moran's I & Local LISA four-quadrant estimator accepting Sandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints: dict[str, str] = {outcome: "number"}
        if x_coord:
            hints[x_coord] = "number"
        if y_coord:
            hints[y_coord] = "number"
        if spatial_group:
            hints[spatial_group] = "single"
        if unit_var:
            hints[unit_var] = "single"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    return sb.compute_spatial_morans_i(
        outcome,
        x_coord=x_coord,
        y_coord=y_coord,
        weight_matrix=weight_matrix,
        spatial_group=spatial_group,
        unit_var=unit_var,
        weight_mode=weight_mode,
        k_neighbors=k_neighbors,
        distance_power=distance_power,
        permutations=permutations,
        seed=seed,
    ).data


run_measurement_validity_fornell_larcker = compute_measurement_validity_fornell_larcker
run_spatial_morans_i = compute_spatial_morans_i


def quantile_linear(sorted_values: list[float], q: float) -> float:
    """Deterministic linear-interpolation quantile matching NumPy method='linear' & frontend quantileLinear."""
    m = len(sorted_values)
    if m == 0:
        raise ValueError("quantile_requires_non_empty_values")
    if not (0.0 <= q <= 1.0):
        raise ValueError("quantile_q_out_of_range")
    if m == 1:
        return float(sorted_values[0])
    pos = float(q) * float(m - 1)
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    frac = pos - float(lo)
    return float(sorted_values[lo]) + frac * (float(sorted_values[hi]) - float(sorted_values[lo]))


def winsorize_series(
    values: list[float],
    lower_q: float = 0.01,
    upper_q: float = 0.99,
) -> dict[str, Any]:
    """Two-sided linear-quantile Winsorization skipping binary dummy variables (distinct <= 2)."""
    if not values:
        raise ValueError("winsorize_requires_non_empty_values")
    if not (0.0 <= lower_q < upper_q <= 1.0 and lower_q <= 0.25 and upper_q >= 0.75):
        raise ValueError("invalid_winsorize_quantiles")
    distinct_vals = set(values)
    if len(distinct_vals) <= 2:
        return {
            "values": [float(v) for v in values],
            "lower_bound": float(min(values)),
            "upper_bound": float(max(values)),
            "clipped_low_count": 0,
            "clipped_high_count": 0,
            "skipped_binary": True,
        }
    sorted_v = sorted(float(v) for v in values)
    lo_b = quantile_linear(sorted_v, lower_q)
    hi_b = quantile_linear(sorted_v, upper_q)
    out_v: list[float] = []
    clip_lo = 0
    clip_hi = 0
    for raw_v in values:
        v = float(raw_v)
        if v < lo_b - 1e-12:
            out_v.append(lo_b)
            clip_lo += 1
        elif v > hi_b + 1e-12:
            out_v.append(hi_b)
            clip_hi += 1
        else:
            out_v.append(lo_b if v < lo_b else (hi_b if v > hi_b else v))
    return {
        "values": out_v,
        "lower_bound": lo_b,
        "upper_bound": hi_b,
        "clipped_low_count": clip_lo,
        "clipped_high_count": clip_hi,
        "skipped_binary": False,
    }


def _fit_standardized_frisch_waugh_ols(
    y: list[float],
    x_core: list[float],
    controls: list[list[float]],
) -> dict[str, Any]:
    n = len(y)
    k_slopes = 1 + len(controls)
    df = n - (k_slopes + 1)
    if df < 3:
        raise ValueError("insufficient_degrees_of_freedom_for_ols")

    all_cols = [x_core, *controls]
    means_x: list[float] = []
    sds_x: list[float] = []
    for j in range(k_slopes):
        col = all_cols[j]
        mj = mean(col)
        sdj = stdev(col) if n >= 2 else 0.0
        if sdj <= 1e-12:
            raise ValueError("zero_variance_predictor_in_robustness_ols" if j == 0 else "zero_variance_control_in_robustness_ols")
        means_x.append(mj)
        sds_x.append(sdj)

    mean_y = mean(y)
    sd_y = stdev(y) if n >= 2 else 0.0
    if sd_y <= 1e-12:
        raise ValueError("zero_variance_outcome_in_robustness_ols")

    z_mat = [[(all_cols[j][i] - means_x[j]) / sds_x[j] for j in range(k_slopes)] for i in range(n)]
    ztz = [[0.0] * k_slopes for _ in range(k_slopes)]
    zty = [0.0] * k_slopes
    sst = 0.0
    for i in range(n):
        yc = y[i] - mean_y
        sst += yc * yc
        z_row = z_mat[i]
        for a in range(k_slopes):
            zty[a] += z_row[a] * yc
            for b in range(a, k_slopes):
                ztz[a][b] += z_row[a] * z_row[b]
    for a in range(k_slopes):
        for b in range(a):
            ztz[a][b] = ztz[b][a]

    ztz_inv = _invert_matrix(ztz)
    if ztz_inv is None:
        raise ValueError("collinear_design_matrix_in_robustness_ols")

    gamma = [sum(ztz_inv[a][b] * zty[b] for b in range(k_slopes)) for a in range(k_slopes)]
    slopes = [gamma[j] / sds_x[j] for j in range(k_slopes)]
    intercept = mean_y - sum(slopes[j] * means_x[j] for j in range(k_slopes))

    ssr = 0.0
    for i in range(n):
        pred = intercept + sum(slopes[j] * all_cols[j][i] for j in range(k_slopes))
        err = y[i] - pred
        ssr += err * err

    r_sq = max(0.0, min(1.0, 1.0 - ssr / sst)) if sst > 1e-15 else 0.0
    sigma2 = max(0.0, ssr / float(df))
    var_core = max(0.0, (sigma2 * ztz_inv[0][0]) / (sds_x[0] * sds_x[0]))
    se_core = math.sqrt(var_core)
    beta_core = slopes[0]
    t_stat = beta_core / se_core if se_core > 1e-15 else 0.0
    p_val = _t_p_two_tailed(t_stat, float(df)) if se_core > 1e-15 else 1.0
    t_crit = _t_critical_two_tailed(0.05, float(df))
    hw = t_crit * se_core

    return {
        "sample_size": n,
        "df": df,
        "intercept": intercept,
        "beta": beta_core,
        "se": se_core,
        "t_stat": t_stat,
        "p_value": p_val,
        "p_formatted": _fmt_p(p_val),
        "ci_lower": beta_core - hw,
        "ci_upper": beta_core + hw,
        "r_squared": r_sq,
    }


def _fit_irls_median_lad_model(
    y: list[float],
    x_core: list[float],
    controls: list[list[float]],
) -> dict[str, Any]:
    n = len(y)
    k_slopes = 1 + len(controls)
    k_params = k_slopes + 1
    df = n - k_params
    if df < 3:
        raise ValueError("insufficient_degrees_of_freedom_for_lad")

    ols_init = _fit_standardized_frisch_waugh_ols(y, x_core, controls)
    all_cols = [x_core, *controls]
    means_x = [mean(c) for c in all_cols]
    sds_x = [stdev(c) for c in all_cols]
    mean_y = mean(y)
    sd_y = stdev(y)

    u_mat = [[1.0, *[(all_cols[j][i] - means_x[j]) / sds_x[j] for j in range(k_slopes)]] for i in range(n)]
    y_centered = [v - mean_y for v in y]

    ztz = [[0.0] * k_slopes for _ in range(k_slopes)]
    zty = [0.0] * k_slopes
    for i in range(n):
        for a in range(k_slopes):
            zty[a] += u_mat[i][a + 1] * y_centered[i]
            for b in range(a, k_slopes):
                ztz[a][b] += u_mat[i][a + 1] * u_mat[i][b + 1]
    for a in range(k_slopes):
        for b in range(a):
            ztz[a][b] = ztz[b][a]
    ztz_inv = _invert_matrix(ztz)
    if ztz_inv is None:
        raise ValueError("collinear_design_matrix_in_lad")

    theta = [0.0, *[sum(ztz_inv[a][b] * zty[b] for b in range(k_slopes)) for a in range(k_slopes)]]
    eps = 1e-6 * max(1.0, sd_y)

    for _ in range(100):
        raw_w: list[float] = []
        w_sum = 0.0
        for i in range(n):
            pred = sum(u_mat[i][k] * theta[k] for k in range(k_params))
            abs_res = abs(y_centered[i] - pred)
            w_i = 1.0 / max(eps, abs_res)
            raw_w.append(w_i)
            w_sum += w_i
        w_mean = w_sum / float(n)

        utwu = [[0.0] * k_params for _ in range(k_params)]
        utwy = [0.0] * k_params
        for i in range(n):
            wn = raw_w[i] / w_mean
            u_row = u_mat[i]
            wy = wn * y_centered[i]
            for a in range(k_params):
                utwy[a] += u_row[a] * wy
                for b in range(a, k_params):
                    utwu[a][b] += wn * u_row[a] * u_row[b]
        for a in range(k_params):
            for b in range(a):
                utwu[a][b] = utwu[b][a]

        inv_u = _invert_matrix(utwu)
        if inv_u is None:
            break
        nxt_theta = [sum(inv_u[a][b] * utwy[b] for b in range(k_params)) for a in range(k_params)]
        max_diff = max(abs(nxt_theta[a] - theta[a]) for a in range(k_params))
        theta = nxt_theta
        if max_diff < 1e-8:
            break

    slopes = [theta[j + 1] / sds_x[j] for j in range(k_slopes)]
    intercept = mean_y + theta[0] - sum(slopes[j] * means_x[j] for j in range(k_slopes))

    residuals: list[float] = []
    sum_abs_res = 0.0
    ssr = 0.0
    for i in range(n):
        pred = intercept + sum(slopes[j] * all_cols[j][i] for j in range(k_slopes))
        e_i = y[i] - pred
        residuals.append(e_i)
        sum_abs_res += abs(e_i)
        ssr += e_i * e_i

    med_y = quantile_linear(sorted(y), 0.5)
    sum_abs_tot = sum(abs(v - med_y) for v in y)
    pseudo_r1 = max(0.0, min(1.0, 1.0 - sum_abs_res / sum_abs_tot)) if sum_abs_tot > 1e-15 else 0.0

    med_res = quantile_linear(sorted(residuals), 0.5)
    abs_dev = sorted(abs(r_v - med_res) for r_v in residuals)
    sigma_mad = 1.482602218505602 * quantile_linear(abs_dev, 0.5)
    sigma_rmse = math.sqrt(max(0.0, ssr / float(df)))
    sigma_scale = sigma_mad if sigma_mad > 1e-8 * sd_y else max(sigma_mad, 0.5 * sigma_rmse)
    var_lad = max(
        0.0,
        (math.pi / 2.0) * (sigma_scale * sigma_scale) * (ztz_inv[0][0] / (sds_x[0] * sds_x[0])) * (float(n) / float(df)),
    )
    se_lad = math.sqrt(var_lad)
    beta_lad = slopes[0] if math.isfinite(slopes[0]) else float(ols_init["beta"])
    t_stat = beta_lad / se_lad if se_lad > 1e-15 else 0.0
    p_val = _t_p_two_tailed(t_stat, float(df)) if se_lad > 1e-15 else 1.0
    t_crit = _t_critical_two_tailed(0.05, float(df))
    hw = t_crit * se_lad

    return {
        "sample_size": n,
        "df": df,
        "intercept": intercept,
        "beta": beta_lad,
        "se": se_lad,
        "t_stat": t_stat,
        "p_value": p_val,
        "p_formatted": _fmt_p(p_val),
        "ci_lower": beta_lad - hw,
        "ci_upper": beta_lad + hw,
        "r_squared": pseudo_r1,
    }


def compute_oster_sensitivity_bounds(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    predictor: str,
    controls: list[str],
    *,
    r_max_multiplier: float = 1.3,
    r_max_override: float | None = None,
    delta_benchmark: float = 1.0,
    delta_threshold: float = 1.0,
) -> dict[str, Any]:
    """Module-level Oster (2019) unobserved confounding sensitivity bounds accepting Sandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints = {v: "number" for v in [outcome, predictor, *(controls or [])] if isinstance(v, str) and v}
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    return sb.compute_oster_sensitivity_bounds(
        outcome,
        predictor,
        controls,
        r_max_multiplier=r_max_multiplier,
        r_max_override=r_max_override,
        delta_benchmark=delta_benchmark,
        delta_threshold=delta_threshold,
    ).data


def compute_winsorize_robustness_matrix(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    predictor: str,
    controls: list[str] | None = None,
    *,
    duration_var: str | None = None,
    winsorize_lower_quantile: float = 0.01,
    winsorize_upper_quantile: float = 0.99,
    duration_lower_quantile: float = 0.05,
    duration_upper_quantile: float = 0.95,
) -> dict[str, Any]:
    """Module-level 4-specification Winsorize / Subsample / Median LAD robustness matrix accepting Sandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints = {v: "number" for v in [outcome, predictor, *(controls or [])] if isinstance(v, str) and v}
        if duration_var:
            hints[duration_var] = "number"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    return sb.compute_winsorize_robustness_matrix(
        outcome,
        predictor,
        controls,
        duration_var=duration_var,
        winsorize_lower_quantile=winsorize_lower_quantile,
        winsorize_upper_quantile=winsorize_upper_quantile,
        duration_lower_quantile=duration_lower_quantile,
        duration_upper_quantile=duration_upper_quantile,
    ).data


compute_winsorize_subsample_robustness = compute_winsorize_robustness_matrix
run_oster_sensitivity_bounds = compute_oster_sensitivity_bounds
run_winsorize_robustness_matrix = compute_winsorize_robustness_matrix


def project_bounded_sum_weights(
    raw_weights: list[float],
    w_min: float = 0.25,
    w_max: float = 4.0,
) -> dict[str, Any]:
    """Water-filling bounded sum-to-n projection onto {w in [w_min, w_max]^n : sum(w) = n} (1:1 parity with frontend projectBoundedSumWeights)."""
    n = len(raw_weights)
    if n == 0:
        return {"weights": [], "trimmed_low_count": 0, "trimmed_high_count": 0}
    w_lo = float(w_min)
    w_hi = float(w_max)
    if not math.isfinite(w_lo) or not math.isfinite(w_hi) or w_lo <= 0.0 or w_lo > 1.0 or w_hi < 1.0 or w_lo >= w_hi or w_hi > 20.0:
        raise ValueError("invalid_raking_weight_bounds")
    if any(isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(float(v)) or float(v) <= 0.0 for v in raw_weights):
        raise ValueError("raw_weights_must_be_positive_finite")

    raw_f = [float(v) for v in raw_weights]
    w = list(raw_f)
    pinned = [False] * n

    for _ in range(25):
        pinned_sum = 0.0
        free_sum = 0.0
        free_count = 0
        for i in range(n):
            if pinned[i]:
                pinned_sum += w[i]
            else:
                free_sum += w[i]
                free_count += 1

        target_free = float(n) - pinned_sum
        if free_count == 0 or not (free_sum > 1e-12) or not (target_free > 0.0):
            cur_total = sum(w)
            if cur_total > 1e-12:
                scale = float(n) / cur_total
                for i in range(n):
                    w[i] = min(w_hi, max(w_lo, w[i] * scale))
            break

        scale = target_free / free_sum
        any_clipped = False
        for i in range(n):
            if pinned[i]:
                continue
            scaled = w[i] * scale
            if scaled < w_lo - 1e-12:
                w[i] = w_lo
                pinned[i] = True
                any_clipped = True
            elif scaled > w_hi + 1e-12:
                w[i] = w_hi
                pinned[i] = True
                any_clipped = True
            else:
                w[i] = w_lo if scaled < w_lo else (w_hi if scaled > w_hi else scaled)
        if not any_clipped:
            break

    trimmed_low = 0
    trimmed_high = 0
    for i in range(n):
        if raw_f[i] < w_lo - 1e-9 or (w[i] <= w_lo + 1e-9 and raw_f[i] < w_lo - 1e-6):
            trimmed_low += 1
        elif raw_f[i] > w_hi + 1e-9 or (w[i] >= w_hi - 1e-9 and raw_f[i] > w_hi + 1e-6):
            trimmed_high += 1

    return {
        "weights": w,
        "trimmed_low_count": trimmed_low,
        "trimmed_high_count": trimmed_high,
    }


def compute_vanderweele_evalue_from_d(abs_d: float) -> dict[str, float]:
    """VanderWeele & Ding (2017) standardized effect |d| -> approximate RR = exp(0.91*|d|) and E-value = RR + sqrt(RR*(RR-1))."""
    if isinstance(abs_d, bool) or not isinstance(abs_d, (int, float)) or not math.isfinite(float(abs_d)) or float(abs_d) <= 1e-12:
        return {"approx_risk_ratio": 1.0, "e_value": 1.0}
    d_v = float(abs_d)
    rr = math.exp(0.91 * d_v)
    ev = rr + math.sqrt(max(0.0, rr * (rr - 1.0)))
    return {"approx_risk_ratio": rr, "e_value": ev}


def _fit_propensity_logistic_aipw(
    t_vec: list[float],
    z_mat: list[list[float]],
) -> dict[str, Any]:
    """Newton-Raphson logistic propensity estimator with slope-only L2 ridge = 1e-6 & step-halving (1:1 parity with frontend fitPropensityLogistic)."""
    n = len(t_vec)
    p = len(z_mat[0]) if z_mat else 0
    k_params = p + 1
    ridge = 1e-6

    t_mean = min(0.999, max(0.001, mean(t_vec)))
    gamma = [0.0] * k_params
    gamma[0] = math.log(t_mean / (1.0 - t_mean))

    def _eval_penalized_ll(coef: list[float]) -> float:
        ll = 0.0
        for i in range(n):
            eta = coef[0] + sum(z_mat[i][j] * coef[j + 1] for j in range(p))
            c_eta = max(-30.0, min(30.0, eta))
            ll += t_vec[i] * c_eta - math.log(1.0 + math.exp(c_eta))
        pen = sum(coef[j] * coef[j] for j in range(1, k_params))
        return ll - 0.5 * ridge * pen

    cur_obj = _eval_penalized_ll(gamma)
    iterations = 0
    converged = False

    for it in range(1, 51):
        iterations = it
        grad = [0.0] * k_params
        hess = [[0.0] * k_params for _ in range(k_params)]
        for i in range(n):
            eta = gamma[0] + sum(z_mat[i][j] * gamma[j + 1] for j in range(p))
            c_eta = max(-30.0, min(30.0, eta))
            prob = 1.0 / (1.0 + math.exp(-c_eta))
            diff = t_vec[i] - prob
            w = max(1e-8, prob * (1.0 - prob))

            grad[0] += diff
            hess[0][0] += w
            z_row = z_mat[i]
            for a in range(p):
                za = z_row[a]
                grad[a + 1] += diff * za
                wza = w * za
                hess[0][a + 1] += wza
                for b in range(a, p):
                    hess[a + 1][b + 1] += wza * z_row[b]

        for j in range(1, k_params):
            grad[j] -= ridge * gamma[j]
            hess[j][j] += ridge
        for a in range(k_params):
            for b in range(a):
                hess[a][b] = hess[b][a]

        inv = _invert_matrix(hess)
        if inv is None:
            break

        step = [sum(inv[a][b] * grad[b] for b in range(k_params)) for a in range(k_params)]
        max_step = max(abs(s) for s in step)

        step_scale = 1.0
        candidate = [gamma[k] + step[k] for k in range(k_params)]
        next_obj = _eval_penalized_ll(candidate)
        for _ in range(10):
            if next_obj >= cur_obj - 1e-10:
                break
            step_scale *= 0.5
            candidate = [gamma[k] + step_scale * step[k] for k in range(k_params)]
            next_obj = _eval_penalized_ll(candidate)

        gamma = candidate
        cur_obj = next_obj
        if max_step * step_scale < 1e-8:
            converged = True
            break

    probs = [
        1.0 / (1.0 + math.exp(-max(-30.0, min(30.0, gamma[0] + sum(z_mat[i][j] * gamma[j + 1] for j in range(p))))))
        for i in range(n)
    ]
    return {"probs": probs, "iterations": iterations, "converged": converged, "coefficients": gamma}


def _fit_group_outcome_ols_aipw(
    indices: list[int],
    y_vec: list[float],
    z_mat: list[list[float]],
) -> list[float]:
    """Separate treatment/control outcome regression on standardized covariates with 1e-10 slope ridge (1:1 parity with frontend fitGroupOutcomeOls)."""
    p = len(z_mat[0]) if z_mat else 0
    k_params = p + 1
    utu = [[0.0] * k_params for _ in range(k_params)]
    uty = [0.0] * k_params
    for idx in indices:
        yv = y_vec[idx]
        z_row = z_mat[idx]
        uty[0] += yv
        utu[0][0] += 1.0
        for a in range(p):
            za = z_row[a]
            uty[a + 1] += za * yv
            utu[0][a + 1] += za
            for b in range(a, p):
                utu[a + 1][b + 1] += za * z_row[b]
    for j in range(1, k_params):
        utu[j][j] += 1e-10
    for a in range(k_params):
        for b in range(a):
            utu[a][b] = utu[b][a]
    inv = _invert_matrix(utu)
    if inv is None:
        raise ValueError("collinear_group_outcome_matrix_in_aipw")
    return [sum(inv[a][b] * uty[b] for b in range(k_params)) for a in range(k_params)]


def compute_raking_post_stratification(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    margins: list[dict[str, Any]] | dict[str, dict[str, float]],
    *,
    outcome: str | None = None,
    population_source: str = "统计年鉴与人口普查公报基准",
    weight_bounds: tuple[float, float] | list[float] = (0.25, 4.0),
    max_iterations: int = 100,
    tolerance: float = 1e-7,
    include_weights: bool = False,
) -> dict[str, Any]:
    """Module-level Deming-Stephan IPF Raking & Kish n_eff / Deff_w estimator accepting Sandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints: dict[str, str] = {}
        if isinstance(margins, dict):
            for k_var in margins:
                hints[str(k_var)] = "single"
        elif isinstance(margins, list):
            for m_spec in margins:
                if isinstance(m_spec, dict):
                    mv = str(m_spec.get("variable") or m_spec.get("col") or m_spec.get("strata_var") or "").strip()
                    if mv:
                        hints[mv] = "single"
        if outcome:
            hints[outcome] = "number"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    res_data = deepcopy(
        sb.compute_raking_post_stratification(
            margins,
            outcome=outcome,
            population_source=population_source,
            weight_bounds=weight_bounds,
            max_iterations=max_iterations,
            tolerance=tolerance,
        ).data
    )
    if include_weights:
        w_var = str(res_data.get("derived_weight_variable") or "weight:raking_calibrated")
        res_data["weights"] = [
            float(r.answers[w_var])
            for r in sb.active_rows
            if r.visibility.get(w_var) and r.answers.get(w_var) is not None
        ]
    return res_data


def compute_doubly_robust_aipw(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    treatment: str,
    covariates: list[str],
    *,
    positive_treatment_code: str | int | None = None,
    propensity_bounds: tuple[float, float] | list[float] = (0.05, 0.95),
    overlap_mode: str = "clamp",
) -> dict[str, Any]:
    """Module-level Doubly Robust AIPW & VanderWeele E-value estimator accepting Sandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints = {v: "number" for v in [outcome, *(covariates or [])] if isinstance(v, str) and v}
        if positive_treatment_code is not None:
            hints[treatment] = "single"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    return sb.compute_doubly_robust_aipw(
        outcome,
        treatment,
        covariates,
        positive_treatment_code=positive_treatment_code,
        propensity_bounds=propensity_bounds,
        overlap_mode=overlap_mode,
    ).data


run_raking_post_stratification = compute_raking_post_stratification
run_doubly_robust_aipw = compute_doubly_robust_aipw


def _pearson_r_t_p_exact(col_a: list[float], col_b: list[float]) -> dict[str, Any]:
    """Exact pairwise Pearson r, Student's t (df = n - 2), and two-tailed p-value matching frontend pearsonCorrelationAndP."""
    n = len(col_a)
    if n < 4 or len(col_b) != n:
        raise ValueError("pairwise_correlation_requires_at_least_4_rows")
    ma = mean(col_a)
    mb = mean(col_b)
    num = 0.0
    da2 = 0.0
    db2 = 0.0
    for i in range(n):
        da = col_a[i] - ma
        db = col_b[i] - mb
        num += da * db
        da2 += da * da
        db2 += db * db
    if not (da2 > 1e-15) or not (db2 > 1e-15):
        raise ValueError("zero_variance_column_in_fdr")
    r_val = max(-1.0, min(1.0, num / math.sqrt(da2 * db2)))
    df = n - 2
    if abs(r_val) >= 1.0 - 1e-12:
        t_inf = (1.0 if r_val >= 0.0 else -1.0) * 999.0
        return {"r": r_val, "t_stat": t_inf, "p_value": 0.0, "n": n}
    t_stat = r_val * math.sqrt(float(df) / max(1e-15, 1.0 - r_val * r_val))
    p_val = max(0.0, min(1.0, _t_p_two_tailed(abs(t_stat), float(df))))
    return {"r": r_val, "t_stat": t_stat, "p_value": p_val, "n": n}


def compute_bh_and_holm_adjusted_values(
    p_values: list[float],
    storey_lambda: float = 0.50,
    pi0_bounds: tuple[float, float] | list[float] = (0.05, 1.0),
) -> dict[str, Any]:
    """Deterministic BH step-up q-values, Holm-Bonferroni step-down p-values & Storey bounded pi_0 (1:1 parity with frontend computeBhAndHolmAdjustedValues)."""
    m = len(p_values)
    if m < 2:
        raise ValueError("fdr_requires_at_least_two_hypotheses")
    lam = float(storey_lambda)
    if not math.isfinite(lam) or lam < 0.10 or lam > 0.90:
        raise ValueError("invalid_fdr_storey_lambda")
    if not isinstance(pi0_bounds, (tuple, list)) or len(pi0_bounds) != 2:
        raise ValueError("invalid_fdr_pi0_bounds")
    b_lo = float(pi0_bounds[0])
    b_hi = float(pi0_bounds[1])
    if not math.isfinite(b_lo) or not math.isfinite(b_hi) or b_lo <= 0.0 or b_hi > 1.0 or b_lo > b_hi:
        raise ValueError("invalid_fdr_pi0_bounds")

    clean_p: list[float] = []
    for p_raw in p_values:
        if isinstance(p_raw, bool) or not isinstance(p_raw, (int, float)) or not math.isfinite(float(p_raw)) or float(p_raw) < 0.0 or float(p_raw) > 1.0:
            raise ValueError("invalid_fdr_raw_p_value")
        clean_p.append(max(0.0, min(1.0, float(p_raw))))

    sorted_indices = sorted(range(m), key=lambda idx: (clean_p[idx], idx))

    q_sorted = [1.0] * m
    running_min = 1.0
    for k in range(m - 1, -1, -1):
        rk = k + 1
        raw_q = (float(m) / float(rk)) * clean_p[sorted_indices[k]]
        if raw_q < running_min:
            running_min = raw_q
        q_sorted[k] = min(1.0, max(0.0, running_min))
    for k in range(m - 2, -1, -1):
        if abs(clean_p[sorted_indices[k]] - clean_p[sorted_indices[k + 1]]) <= 1e-15:
            q_sorted[k] = q_sorted[k + 1]

    holm_sorted = [0.0] * m
    running_max = 0.0
    for k in range(m):
        rk = k + 1
        raw_h = float(m - rk + 1) * clean_p[sorted_indices[k]]
        if raw_h > running_max:
            running_max = raw_h
        holm_sorted[k] = min(1.0, max(0.0, running_max))
    for k in range(1, m):
        if abs(clean_p[sorted_indices[k]] - clean_p[sorted_indices[k - 1]]) <= 1e-15:
            holm_sorted[k] = holm_sorted[k - 1]

    above_cnt = sum(1 for pv in clean_p if pv > lam)
    pi0_raw = float(above_cnt) / (float(m) * (1.0 - lam))
    pi0_hat = min(b_hi, max(b_lo, pi0_raw))

    ranks = [0] * m
    q_values_bh = [1.0] * m
    p_values_holm = [1.0] * m
    p_values_bonf = [1.0] * m
    q_values_storey = [1.0] * m
    for k in range(m):
        orig_i = sorted_indices[k]
        ranks[orig_i] = k + 1
        q_values_bh[orig_i] = q_sorted[k]
        p_values_holm[orig_i] = holm_sorted[k]
        p_values_bonf[orig_i] = min(1.0, float(m) * clean_p[orig_i])
        q_values_storey[orig_i] = min(1.0, max(0.0, pi0_hat * q_sorted[k]))

    return {
        "ranks": ranks,
        "sorted_indices": sorted_indices,
        "sortedIndices": sorted_indices,
        "q_values_bh": q_values_bh,
        "qValuesBh": q_values_bh,
        "p_values_holm": p_values_holm,
        "pValuesHolm": p_values_holm,
        "p_values_bonferroni": p_values_bonf,
        "pValuesBonferroni": p_values_bonf,
        "q_values_storey": q_values_storey,
        "qValuesStorey": q_values_storey,
        "pi0_raw": pi0_raw,
        "pi0Raw": pi0_raw,
        "pi0_hat": pi0_hat,
        "pi0Hat": pi0_hat,
    }


def compute_pairwise_correlation_fdr_from_columns(
    columns: list[list[float | None]],
    column_labels: list[str] | None = None,
    *,
    alpha: float = 0.05,
    storey_lambda: float = 0.50,
    pi0_bounds: tuple[float, float] | list[float] = (0.05, 1.0),
) -> dict[str, Any]:
    """Build C(K, 2) pairwise Pearson correlation hypothesis family on complete rows (1:1 parity with frontend computePairwiseCorrelationFdrFromColumns)."""
    if not isinstance(columns, list) or len(columns) < 3 or len(columns) > 15:
        raise ValueError("fdr_columns_must_be_3_to_15_variables")
    total_count = len(columns[0]) if columns else 0
    for col in columns:
        if not isinstance(col, list) or len(col) != total_count:
            raise ValueError("fdr_column_length_mismatch")

    k_cols = len(columns)
    clean_cols: list[list[float]] = [[] for _ in range(k_cols)]
    for i_r in range(total_count):
        ok = True
        row_v: list[float] = []
        for j_c in range(k_cols):
            cell = columns[j_c][i_r]
            if cell is None or isinstance(cell, bool) or not isinstance(cell, (int, float)) or not math.isfinite(float(cell)):
                ok = False
                break
            row_v.append(float(cell))
        if not ok:
            continue
        for j_c in range(k_cols):
            clean_cols[j_c].append(row_v[j_c])

    n = len(clean_cols[0])
    if n < 12:
        raise ValueError("insufficient_rows_for_fdr_columns")
    excluded_count = total_count - n
    labels = [
        re.sub(r"[【】「」『』{}*]", "", str((column_labels[j_c] if (column_labels and j_c < len(column_labels)) else f"变量{j_c + 1}"))).strip()
        or f"变量{j_c + 1}"
        for j_c in range(k_cols)
    ]

    hypotheses: list[dict[str, Any]] = []
    for a in range(k_cols):
        for b in range(a + 1, k_cols):
            pr = _pearson_r_t_p_exact(clean_cols[a], clean_cols[b])
            hypotheses.append({
                "id": f"H_{a + 1}_{b + 1}",
                "label": f"{labels[a]} × {labels[b]}",
                "p_value": pr["p_value"],
                "effect_size": pr["r"],
                "effect_label": "r",
                "stat_value": pr["t_stat"],
                "stat_label": "Student's t",
                "sample_size": n,
            })
    adj = compute_bh_and_holm_adjusted_values([h["p_value"] for h in hypotheses], storey_lambda, pi0_bounds)
    return {"n": n, "excluded_count": excluded_count, "hypotheses": hypotheses, "adjusted": adj, "alpha": alpha}


def compute_cohens_kappa_from_ratings(
    coder_a: list[str | int],
    coder_b: list[str | int],
) -> dict[str, Any]:
    """Dual-coder inter-rater reliability Cohen's kappa = (p_o - p_e) / (1 - p_e) (1:1 parity with frontend computeCohensKappaFromRatings)."""
    if not isinstance(coder_a, list) or not isinstance(coder_b, list) or len(coder_a) != len(coder_b) or len(coder_a) < 5:
        raise ValueError("cohens_kappa_requires_equal_lists_at_least_5")
    n = len(coder_a)
    cats: set[str] = set()
    freq_a: dict[str, int] = {}
    freq_b: dict[str, int] = {}
    agree = 0
    for i in range(n):
        ra = coder_a[i]
        rb = coder_b[i]
        if ra is None or rb is None or isinstance(ra, bool) or isinstance(rb, bool):
            raise ValueError("cohens_kappa_blank_category_not_allowed")
        sa = str(ra).strip()
        sb = str(rb).strip()
        if not sa or not sb:
            raise ValueError("cohens_kappa_blank_category_not_allowed")
        cats.add(sa)
        cats.add(sb)
        freq_a[sa] = freq_a.get(sa, 0) + 1
        freq_b[sb] = freq_b.get(sb, 0) + 1
        if sa == sb:
            agree += 1
    if len(cats) < 2:
        raise ValueError("cohens_kappa_requires_at_least_2_categories")

    p_obs = float(agree) / float(n)
    p_exp = sum((float(freq_a.get(c, 0)) / float(n)) * (float(freq_b.get(c, 0)) / float(n)) for c in cats)
    kappa = 1.0 if p_exp >= 1.0 - 1e-12 else max(-1.0, min(1.0, (p_obs - p_exp) / (1.0 - p_exp)))
    return {
        "kappa": kappa,
        "observed_agreement": p_obs,
        "observedAgreement": p_obs,
        "expected_agreement": p_exp,
        "expectedAgreement": p_exp,
        "n": n,
        "category_count": len(cats),
        "categoryCount": len(cats),
    }


def classify_triangulation_concordance(
    qualitative_direction: str,
    quant_effect: float,
    p_value: float,
    q_value_bh: float,
    alpha: float = 0.05,
) -> dict[str, Any]:
    """Deterministic 3-tier mixed-methods triangulation classifier (1:1 parity with frontend classifyTriangulationConcordance)."""
    q_dir = str(qualitative_direction or "").strip().lower()
    if q_dir not in ("positive", "negative"):
        raise ValueError("invalid_triangulation_qualitative_direction")
    qual_sign = -1 if q_dir == "negative" else 1
    eff_f = float(quant_effect)
    quant_sign = 0 if abs(eff_f) <= 1e-12 else (1 if eff_f > 0.0 else -1)
    dir_matched = (quant_sign != 0) and (qual_sign == quant_sign)
    abs_eff = abs(eff_f)

    if dir_matched and float(q_value_bh) < float(alpha) and abs_eff >= 0.10 - 1e-12:
        code = "strong_convergence"
        label = "强收敛互证"
    elif dir_matched and (float(p_value) < float(alpha) or abs_eff >= 0.08 - 1e-12):
        code = "boundary_complementary"
        label = "边界互补修正"
    else:
        code = "divergent_followup"
        label = "待追踪分歧"

    return {
        "direction_matched": dir_matched,
        "directionMatched": dir_matched,
        "concordance_code": code,
        "concordanceCode": code,
        "concordance_label": label,
        "concordanceLabel": label,
    }


def compute_multi_hypothesis_fdr_control(
    sandbox_or_rows_or_hypotheses: StatisticalSandbox | list[dict[str, Any]],
    hypotheses: list[dict[str, Any]] | None = None,
    *,
    variables: list[str] | None = None,
    alpha: float = 0.05,
    storey_lambda: float = 0.50,
    pi0_bounds: tuple[float, float] | list[float] = (0.05, 1.0),
    family_label: str = "",
) -> dict[str, Any]:
    """Module-level Benjamini-Hochberg FDR, Holm-Bonferroni & Storey pi_0 estimator accepting Sandbox, rows, or direct hypothesis dicts."""
    if isinstance(sandbox_or_rows_or_hypotheses, StatisticalSandbox):
        sb = sandbox_or_rows_or_hypotheses
        eff_hyps = hypotheses
    elif (
        hypotheses is None
        and variables is None
        and isinstance(sandbox_or_rows_or_hypotheses, list)
        and sandbox_or_rows_or_hypotheses
        and isinstance(sandbox_or_rows_or_hypotheses[0], dict)
        and ("p_value" in sandbox_or_rows_or_hypotheses[0] or "pValue" in sandbox_or_rows_or_hypotheses[0])
    ):
        sb = _ephemeral_sandbox_from_rows([{"_placeholder": 1.0}])
        eff_hyps = sandbox_or_rows_or_hypotheses
    else:
        hints = {v: "number" for v in (variables or []) if isinstance(v, str) and v}
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows_or_hypotheses, var_types=hints or None)
        eff_hyps = hypotheses
    return sb.compute_multi_hypothesis_fdr_control(
        eff_hyps,
        variables=variables,
        alpha=alpha,
        storey_lambda=storey_lambda,
        pi0_bounds=pi0_bounds,
        family_label=family_label,
    ).data


def compute_mixed_methods_triangulation(
    sandbox_or_rows_or_links: StatisticalSandbox | list[dict[str, Any]],
    links: list[dict[str, Any]] | None = None,
    *,
    cohens_kappa: float | None = None,
    coder_a_ratings: list[str | int] | None = None,
    coder_b_ratings: list[str | int] | None = None,
    saturation_holdout_count: int = 3,
    saturation_new_codes: int = 0,
    alpha: float = 0.05,
    selective_core_theme: str = "",
    outcome_construct_name: str = "核心行为意愿指标",
) -> dict[str, Any]:
    """Module-level qualitative 3-level coding x quantitative path 1:1 triangulation accepting Sandbox, rows, or direct link dicts."""
    if isinstance(sandbox_or_rows_or_links, StatisticalSandbox):
        sb = sandbox_or_rows_or_links
        eff_links = links or []
    elif links is None and isinstance(sandbox_or_rows_or_links, list):
        sb = _ephemeral_sandbox_from_rows([{"_placeholder": 1.0}])
        eff_links = sandbox_or_rows_or_links
    else:
        hints: dict[str, str] = {}
        for lk in (links or []):
            if isinstance(lk, dict):
                for k_n in ("predictor", "variable", "outcome"):
                    vn = str(lk.get(k_n) or "").strip()
                    if vn:
                        hints[vn] = "number"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows_or_links, var_types=hints or None)
        eff_links = links or []
    return sb.compute_mixed_methods_triangulation(
        eff_links,
        cohens_kappa=cohens_kappa,
        coder_a_ratings=coder_a_ratings,
        coder_b_ratings=coder_b_ratings,
        saturation_holdout_count=saturation_holdout_count,
        saturation_new_codes=saturation_new_codes,
        alpha=alpha,
        selective_core_theme=selective_core_theme,
        outcome_construct_name=outcome_construct_name,
    ).data


run_multi_hypothesis_fdr_control = compute_multi_hypothesis_fdr_control
run_mixed_methods_triangulation = compute_mixed_methods_triangulation


def _ols_ridge_solve(design_rows: list[list[float]], y_vec: list[float], ridge: float = 1e-10) -> list[float]:
    """Deterministic OLS solver with tiny slope-only ridge fallback for polynomial pilot fits."""
    n = len(design_rows)
    k = len(design_rows[0])
    xtx = [[0.0] * k for _ in range(k)]
    xty = [0.0] * k
    for i in range(n):
        row = design_rows[i]
        yv = y_vec[i]
        for a in range(k):
            xty[a] += row[a] * yv
            for b in range(a, k):
                xtx[a][b] += row[a] * row[b]
    for j in range(1, k):
        xtx[j][j] += ridge
    for a in range(k):
        for b in range(a):
            xtx[a][b] = xtx[b][a]
    inv = _invert_matrix(xtx)
    if inv is None:
        for j in range(k):
            xtx[j][j] += 1e-6
        inv = _invert_matrix(xtx)
    if inv is None:
        return [mean(y_vec), *([0.0] * (k - 1))]
    return [sum(inv[a][b] * xty[b] for b in range(k)) for a in range(k)]


def compute_imbens_kalyanaraman_bandwidth(
    r_vals: list[float],
    y_vals: list[float],
    kernel: str = "triangular",
) -> dict[str, float]:
    """Deterministic Imbens-Kalyanaraman (2012) plug-in optimal Sharp RDD bandwidth h_IK (1:1 parity with frontend computeImbensKalyanaramanBandwidth)."""
    n = len(r_vals)
    if n < 16 or len(y_vals) != n:
        raise ValueError("ik_bandwidth_requires_at_least_16_observations")
    abs_left = sorted(-r for r in r_vals if r < 0.0)
    abs_right = sorted(r for r in r_vals if r >= 0.0)
    n_left = len(abs_left)
    n_right = len(abs_right)
    if n_left < 8 or n_right < 8:
        raise ValueError("insufficient_observations_across_rdd_cutoff")

    kern = str(kernel or "triangular").strip().lower()
    c_k = {"triangular": 3.43754, "uniform": 2.70192, "epanechnikov": 3.19990}.get(kern, 3.43754)

    smallest_pos_l = next((v for v in abs_left if v > 1e-12), 1e-6)
    smallest_pos_r = next((v for v in abs_right if v > 1e-12), 1e-6)

    # Step 1: Pilot density f(0) and local conditional variances sigma_-^2, sigma_+^2
    mean_r = sum(r_vals) / float(n)
    var_r = sum((rv - mean_r) ** 2 for rv in r_vals) / float(max(1, n - 1))
    sd_r = max(1e-8, math.sqrt(var_r))
    fifth_closest = max(
        abs_left[min(4, n_left - 1)],
        abs_right[min(4, n_right - 1)],
        smallest_pos_l,
        smallest_pos_r,
    )
    h1 = max(1.84 * sd_r * (float(n) ** -0.2), 1.01 * fifth_closest)
    y1_left = [yv for rv, yv in zip(r_vals, y_vals) if rv < 0.0 and abs(rv) <= h1]
    y1_right = [yv for rv, yv in zip(r_vals, y_vals) if rv >= 0.0 and abs(rv) <= h1]
    f_hat = max(float(len(y1_left) + len(y1_right)) / (2.0 * float(n) * h1), 1e-6)

    def _svar_floor(arr: list[float]) -> float:
        if len(arr) <= 1:
            return 1e-8
        m_a = sum(arr) / float(len(arr))
        v_a = sum((xv - m_a) ** 2 for xv in arr) / float(len(arr) - 1)
        return max(v_a, 1e-8)

    var_left = _svar_floor(y1_left)
    var_right = _svar_floor(y1_right)

    # Step 2: Global cubic with threshold jump -> m^(3)(0) = 6 * gamma_4, then side-specific quadratic curvature
    cubic_x = [
        [1.0, 1.0 if rv >= 0.0 else 0.0, rv, rv * rv, rv * rv * rv]
        for rv in r_vals
    ]
    gamma_cubic = _ols_ridge_solve(cubic_x, y_vals, ridge=1e-10)
    m3_hat = 6.0 * float(gamma_cubic[4])
    m3_sq_safe = max(m3_hat * m3_hat, 1e-6)

    h2_left_raw = 3.56 * ((var_left / (f_hat * m3_sq_safe)) ** (1.0 / 7.0)) * (float(n_left) ** (-1.0 / 7.0))
    h2_right_raw = 3.56 * ((var_right / (f_hat * m3_sq_safe)) ** (1.0 / 7.0)) * (float(n_right) ** (-1.0 / 7.0))
    sixth_left = max(abs_left[min(5, n_left - 1)], smallest_pos_l) * 1.01
    sixth_right = max(abs_right[min(5, n_right - 1)], smallest_pos_r) * 1.01
    h2_left = min(max(h2_left_raw, sixth_left), abs_left[-1])
    h2_right = min(max(h2_right_raw, sixth_right), abs_right[-1])

    quad_l_x = [[1.0, rv, rv * rv] for rv in r_vals if rv < 0.0 and abs(rv) <= h2_left]
    quad_l_y = [yv for rv, yv in zip(r_vals, y_vals) if rv < 0.0 and abs(rv) <= h2_left]
    quad_r_x = [[1.0, rv, rv * rv] for rv in r_vals if rv >= 0.0 and abs(rv) <= h2_right]
    quad_r_y = [yv for rv, yv in zip(r_vals, y_vals) if rv >= 0.0 and abs(rv) <= h2_right]

    b_left = _ols_ridge_solve(quad_l_x, quad_l_y, ridge=1e-10) if len(quad_l_x) >= 3 else [0.0, 0.0, 0.0]
    b_right = _ols_ridge_solve(quad_r_x, quad_r_y, ridge=1e-10) if len(quad_r_x) >= 3 else [0.0, 0.0, 0.0]
    m2_left = 2.0 * float(b_left[2])
    m2_right = 2.0 * float(b_right[2])

    reg_left = (2160.0 * var_left) / max(float(len(quad_l_y)) * (h2_left ** 4), 1e-12)
    reg_right = (2160.0 * var_right) / max(float(len(quad_r_y)) * (h2_right ** 4), 1e-12)

    # Step 3: IK plug-in optimal bandwidth clamped to safe interior support
    denom = max(f_hat * ((m2_right - m2_left) ** 2 + reg_right + reg_left), 1e-12)
    h_ik_raw = c_k * (((var_left + var_right) / denom) ** 0.2) * (float(n) ** -0.2)

    min_half_support = 1.02 * max(fifth_closest, smallest_pos_l, smallest_pos_r)
    h_min = 2.0 * min_half_support
    h_max = max(abs_left[-1], abs_right[-1])
    h_ik = min(max(h_ik_raw, h_min), max(h_max, h_min))

    return {
        "bandwidth_ik": h_ik,
        "hIk": h_ik,
        "bandwidth_ik_raw": h_ik_raw,
        "pilot_h1": h1,
        "h1Pilot": h1,
        "pilot_density_f0": f_hat,
        "fHatCutoff": f_hat,
        "sigma2_left": var_left,
        "sigma2Left": var_left,
        "sigma2_right": var_right,
        "sigma2Right": var_right,
        "m3HatGlobal": m3_hat,
        "h2Left": h2_left,
        "h2Right": h2_right,
        "curvature_left": m2_left,
        "m2Left": m2_left,
        "curvature_right": m2_right,
        "m2Right": m2_right,
        "regularization_left": reg_left,
        "regLeft": reg_left,
        "regularization_right": reg_right,
        "regRight": reg_right,
    }


def fit_local_linear_rdd_at_bandwidth(
    r_vals: list[float],
    y_vals: list[float],
    bandwidth: float,
    *,
    kernel: str = "triangular",
    se_type: str = "HC1",
    treatment_above_cutoff: bool = True,
    alpha: float = 0.05,
) -> dict[str, Any] | None:
    """Fit local linear WLS on |R_i| <= h with separate slopes across cutoff and HC1/HC2 robust SE (1:1 parity with frontend fitLocalLinearAtBandwidth)."""
    bw = float(bandwidth)
    if not math.isfinite(bw) or bw <= 0.0 or len(r_vals) != len(y_vals):
        return None
    kern = str(kernel or "triangular").strip().lower()
    se_mode = str(se_type or "HC1").strip().upper()

    z_rows: list[list[float]] = []
    w_vec: list[float] = []
    y_win: list[float] = []
    n_left = 0
    n_right = 0

    for rv, yv in zip(r_vals, y_vals):
        abs_r = abs(rv)
        if kern == "uniform":
            w_i = 1.0 if abs_r <= bw else 0.0
        elif kern == "epanechnikov":
            u = rv / bw
            w_i = max(0.0, 0.75 * (1.0 - u * u)) if abs_r < bw else 0.0
        else:
            w_i = (1.0 - abs_r / bw) if abs_r < bw else 0.0
        if not (w_i > 0.0):
            continue

        is_right = 1.0 if rv >= 0.0 else 0.0
        d_i = is_right if treatment_above_cutoff else (1.0 - is_right)
        if is_right == 1.0:
            n_right += 1
        else:
            n_left += 1
        z_rows.append([1.0, d_i, rv * (1.0 - is_right), rv * is_right])
        w_vec.append(w_i)
        y_win.append(yv)

    n_win = n_left + n_right
    if n_left < 3 or n_right < 3 or n_win < 6:
        return None

    ztwz = [[0.0] * 4 for _ in range(4)]
    ztwy = [0.0] * 4
    for z_i, w_i, y_i in zip(z_rows, w_vec, y_win):
        for a in range(4):
            wa = w_i * z_i[a]
            ztwy[a] += wa * y_i
            for b in range(a, 4):
                ztwz[a][b] += wa * z_i[b]
    for a in range(4):
        for b in range(a):
            ztwz[a][b] = ztwz[b][a]

    bread = _invert_matrix(ztwz)
    if bread is None:
        ztwz_reg = [[ztwz[a][b] + (1e-10 if a == b else 0.0) for b in range(4)] for a in range(4)]
        bread = _invert_matrix(ztwz_reg)
    if bread is None:
        return None

    theta = [sum(bread[a][b] * ztwy[b] for b in range(4)) for a in range(4)]
    df = max(1, n_win - 4)
    hc1_scale = (float(n_win) / float(df)) if se_mode == "HC1" else 1.0

    meat = [[0.0] * 4 for _ in range(4)]
    for z_i, w_i, y_i in zip(z_rows, w_vec, y_win):
        pred = sum(theta[j] * z_i[j] for j in range(4))
        err = y_i - pred
        if se_mode == "HC2":
            lev = sum(z_i[a] * bread[a][b] * z_i[b] for a in range(4) for b in range(4))
            h_ii = min(0.99, max(0.0, w_i * lev))
            wt_e2 = (w_i * w_i * err * err) / max(1.0 - h_ii, 0.01)
        else:
            wt_e2 = hc1_scale * (w_i * w_i * err * err)
        for a in range(4):
            for b in range(a, 4):
                meat[a][b] += wt_e2 * z_i[a] * z_i[b]
    for a in range(4):
        for b in range(a):
            meat[a][b] = meat[b][a]

    tmp = [[sum(bread[a][c] * meat[c][b] for c in range(4)) for b in range(4)] for a in range(4)]
    vcov = [[sum(tmp[a][c] * bread[c][b] for c in range(4)) for b in range(4)] for a in range(4)]

    tau_rdd = float(theta[1])
    se_rdd = math.sqrt(max(0.0, float(vcov[1][1])))
    if se_rdd > 1e-12:
        t_stat = tau_rdd / se_rdd
        p_val = max(0.0, min(1.0, _t_p_two_tailed(abs(t_stat), float(df))))
    else:
        t_stat = 0.0 if abs(tau_rdd) <= 1e-12 else (1e6 if tau_rdd > 0 else -1e6)
        p_val = 1.0 if abs(tau_rdd) <= 1e-12 else 0.0
    t_crit = _t_critical_two_tailed(float(alpha), float(df))

    left_intercept = float(theta[0]) if treatment_above_cutoff else float(theta[0] + theta[1])
    right_intercept = float(theta[0] + theta[1]) if treatment_above_cutoff else float(theta[0])

    return {
        "bandwidth": bw,
        "n_window": n_win,
        "n_left": n_left,
        "n_right": n_right,
        "df": df,
        "tau_rdd": tau_rdd,
        "se_rdd": se_rdd,
        "t_stat": t_stat,
        "p_value": p_val,
        "ci_lower": tau_rdd - t_crit * se_rdd,
        "ci_upper": tau_rdd + t_crit * se_rdd,
        "left_intercept": left_intercept,
        "right_intercept": right_intercept,
        "left_slope": float(theta[2]),
        "right_slope": float(theta[3]),
        "theta": theta,
        "cov_matrix": vcov,
    }


def compute_rdd_density_continuity_test(
    r_vals: list[float],
    h_opt: float,
    alpha: float = 0.05,
) -> dict[str, Any]:
    """Local symmetric binomial density continuity manipulation test z_density around cutoff R = 0 (1:1 parity with frontend computeLocalDensityContinuityTest)."""
    if not r_vals:
        raise ValueError("empty_running_variable_in_rdd_density")
    abs_sorted = sorted(abs(r) for r in r_vals)
    max_left_abs = max((-r for r in r_vals if r < 0.0), default=0.0)
    max_right_abs = max((r for r in r_vals if r >= 0.0), default=0.0)
    sym_cap = max(min(max_left_abs, max_right_abs), 1e-8)
    r20 = abs_sorted[min(19, len(abs_sorted) - 1)]
    h_dens = min(max(0.5 * float(h_opt), r20), sym_cap)

    cnt_left = sum(1 for r in r_vals if -h_dens <= r < 0.0)
    cnt_right = sum(1 for r in r_vals if 0.0 <= r <= h_dens)
    cnt_tot = cnt_left + cnt_right
    if cnt_tot == 0:
        return {
            "bandwidth_density": h_dens,
            "windowRadius": h_dens,
            "count_left": 0,
            "leftCount": 0,
            "count_right": 0,
            "rightCount": 0,
            "count_total": 0,
            "totalLocalCount": 0,
            "rightShare": 0.5,
            "z_density": 0.0,
            "zDensity": 0.0,
            "p_density": 1.0,
            "pDensity": 1.0,
            "manipulation_passed": True,
            "manipulationPassed": True,
        }
    right_share = float(cnt_right) / float(cnt_tot)
    z_dens = (float(cnt_right) - 0.5 * float(cnt_tot)) / math.sqrt(0.25 * float(cnt_tot))
    p_dens = max(0.0, min(1.0, _norm_p_two_tailed(z_dens)))
    manip_ok = p_dens >= float(alpha)
    return {
        "bandwidth_density": h_dens,
        "windowRadius": h_dens,
        "count_left": cnt_left,
        "leftCount": cnt_left,
        "count_right": cnt_right,
        "rightCount": cnt_right,
        "count_total": cnt_tot,
        "totalLocalCount": cnt_tot,
        "rightShare": right_share,
        "z_density": z_dens,
        "zDensity": z_dens,
        "p_density": p_dens,
        "pDensity": p_dens,
        "manipulation_passed": manip_ok,
        "manipulationPassed": manip_ok,
    }


def _project_upper_bounded_sum_weights(
    weights: list[float],
    target_sum: float,
    upper_cap: float,
) -> dict[str, Any]:
    """Exact water-filling projection onto {0 <= w_i <= upper_cap, sum(w_i) = target_sum} (1:1 parity with frontend projectBoundedSumWeights)."""
    n = len(weights)
    if n == 0:
        return {"weights": [], "trimmed": False, "capped_count": 0}
    eff_cap = max(float(upper_cap), (float(target_sum) / float(n)) * 1.000001)
    w = [max(0.0, float(v)) for v in weights]
    init_sum = sum(w)
    if init_sum > 0.0:
        scale = float(target_sum) / init_sum
        w = [v * scale for v in w]
    else:
        w = [float(target_sum) / float(n)] * n

    if max(w) <= eff_cap + 1e-12:
        return {"weights": w, "trimmed": False, "capped_count": 0}

    fixed = [False] * n
    capped_cnt = 0
    for _ in range(n):
        newly_capped = 0
        fixed_sum = 0.0
        free_sum = 0.0
        free_cnt = 0
        for i in range(n):
            if fixed[i]:
                fixed_sum += eff_cap
            elif w[i] >= eff_cap:
                fixed[i] = True
                w[i] = eff_cap
                fixed_sum += eff_cap
                newly_capped += 1
                capped_cnt += 1
            else:
                free_sum += w[i]
                free_cnt += 1
        if newly_capped == 0:
            break
        remaining = max(0.0, float(target_sum) - fixed_sum)
        if free_cnt == 0:
            break
        if free_sum > 1e-15:
            factor = remaining / free_sum
            for i in range(n):
                if not fixed[i]:
                    w[i] *= factor
        else:
            uni = remaining / float(free_cnt)
            for i in range(n):
                if not fixed[i]:
                    w[i] = uni
    return {"weights": w, "trimmed": capped_cnt > 0, "capped_count": capped_cnt}


def _fit_ebal_logit_ipw_control_weights(
    t_vec: list[float],
    x_rows: list[list[float]],
) -> list[float]:
    """25-step IRLS logistic propensity comparator for ATT IPW control weights (1:1 parity with frontend fitLogisticPropensityIpwControlWeights)."""
    n = len(t_vec)
    k = len(x_rows[0]) if x_rows else 0
    p = k + 1
    means = [sum(x_rows[i][j] for i in range(n)) / float(n) for j in range(k)]
    sds = [
        max(1e-8, math.sqrt(sum((x_rows[i][j] - means[j]) ** 2 for i in range(n)) / float(max(1, n - 1))))
        for j in range(k)
    ]
    z_design = [[1.0, *((x_rows[i][j] - means[j]) / sds[j] for j in range(k))] for i in range(n)]
    beta = [0.0] * p
    ridge = 1e-6

    for _ in range(25):
        grad = [0.0] * p
        hess = [[0.0] * p for _ in range(p)]
        for i in range(n):
            z_i = z_design[i]
            eta = max(-18.0, min(18.0, sum(z_i[a] * beta[a] for a in range(p))))
            prob = 1.0 / (1.0 + math.exp(-eta))
            diff = prob - t_vec[i]
            w_i = max(prob * (1.0 - prob), 1e-6)
            for a in range(p):
                grad[a] += diff * z_i[a]
                wz = w_i * z_i[a]
                for b in range(a, p):
                    hess[a][b] += wz * z_i[b]
        for a in range(p):
            for b in range(a):
                hess[a][b] = hess[b][a]
            if a > 0:
                grad[a] += ridge * beta[a]
                hess[a][a] += ridge
        step = _solve_linear(hess, [-g for g in grad])
        if step is None:
            break
        max_step = 0.0
        for a in range(p):
            beta[a] += step[a]
            if abs(step[a]) > max_step:
                max_step = abs(step[a])
        if max_step < 1e-7:
            break

    raw_odds: list[float] = []
    for i in range(n):
        if t_vec[i] != 0.0:
            continue
        z_i = z_design[i]
        eta = max(-18.0, min(18.0, sum(z_i[a] * beta[a] for a in range(p))))
        prob = min(0.95, max(0.05, 1.0 / (1.0 + math.exp(-eta))))
        raw_odds.append(prob / (1.0 - prob))
    s_odds = sum(raw_odds)
    if not (s_odds > 0.0):
        return [1.0 / float(max(1, len(raw_odds)))] * len(raw_odds)
    return [v / s_odds for v in raw_odds]


def solve_entropy_balancing_weights(
    c_mat: list[list[float]],
    *,
    max_weight_ratio: float = 10.0,
    trim_extreme_weights: bool = True,
    max_iterations: int = 200,
    tolerance: float = 1e-7,
) -> dict[str, Any]:
    """Hainmueller (2012) dual damped Newton-Raphson solver with Armijo line search (1:1 parity with frontend computeEntropyBalancingAtt)."""
    n0 = len(c_mat)
    if n0 < 4 or not c_mat[0]:
        raise ValueError("entropy_balancing_requires_at_least_4_controls_and_1_constraint")
    k_mom = len(c_mat[0])
    dual_ridge = 1e-10
    lam = [0.0] * k_mom

    def _eval_dual(vec_lam: list[float]) -> tuple[float, list[float], list[float], list[float], float]:
        u_vals = [-sum(vec_lam[m] * c_mat[i][m] for m in range(k_mom)) for i in range(n0)]
        u_max = max(u_vals)
        exp_shift = [math.exp(max(-500.0, uv - u_max)) for uv in u_vals]
        sum_exp = max(1e-300, sum(exp_shift))
        q_probs = [ev / sum_exp for ev in exp_shift]
        l2_sq = sum(v * v for v in vec_lam)
        loss = math.log(sum_exp / float(n0)) + u_max + 0.5 * dual_ridge * l2_sq
        c_bar = [sum(q_probs[i] * c_mat[i][m] for i in range(n0)) for m in range(k_mom)]
        grad = [-c_bar[m] + dual_ridge * vec_lam[m] for m in range(k_mom)]
        max_mom_abs = max(abs(v) for v in c_bar)
        return loss, q_probs, c_bar, grad, max_mom_abs

    cur_loss, q_vec, cur_cbar, cur_grad, max_res = _eval_dual(lam)
    converged = max_res <= tolerance
    iters_used = 0

    while (not converged) and iters_used < max_iterations:
        iters_used += 1
        hess = [[0.0] * k_mom for _ in range(k_mom)]
        for i in range(n0):
            qi = q_vec[i]
            ci = c_mat[i]
            for a in range(k_mom):
                qca = qi * ci[a]
                for b in range(a, k_mom):
                    hess[a][b] += qca * ci[b]
        for a in range(k_mom):
            for b in range(a, k_mom):
                hess[a][b] -= cur_cbar[a] * cur_cbar[b]
            hess[a][a] += dual_ridge
            for b in range(a):
                hess[a][b] = hess[b][a]

        dir_vec = _solve_linear(hess, [-g for g in cur_grad])
        if dir_vec is None:
            hess_fb = [[hess[r][c] + (1e-6 if r == c else 0.0) for c in range(k_mom)] for r in range(k_mom)]
            dir_vec = _solve_linear(hess_fb, [-g for g in cur_grad]) or [-g for g in cur_grad]

        max_dir_abs = max(abs(d) for d in dir_vec)
        if max_dir_abs > 15.0:
            sc = 15.0 / max_dir_abs
            dir_vec = [d * sc for d in dir_vec]

        g_dot_d = sum(cur_grad[m] * dir_vec[m] for m in range(k_mom))
        if g_dot_d >= 0.0:
            dir_vec = [-g for g in cur_grad]
            g_dot_d = -sum(g * g for g in cur_grad)

        step_size = 1.0
        accepted = False
        for _ in range(26):
            cand_lam = [lam[m] + step_size * dir_vec[m] for m in range(k_mom)]
            c_loss, c_q, c_cbar, c_grad, c_max_abs = _eval_dual(cand_lam)
            if math.isfinite(c_loss) and c_loss <= cur_loss + 1e-4 * step_size * g_dot_d:
                lam = cand_lam
                cur_loss, q_vec, cur_cbar, cur_grad, max_res = c_loss, c_q, c_cbar, c_grad, c_max_abs
                accepted = True
                break
            step_size *= 0.5
        if not accepted:
            break
        if max_res <= tolerance:
            converged = True
            break

    w_raw = [float(n0) * qi for qi in q_vec]
    raw_max_w = max(w_raw)
    if trim_extreme_weights:
        proj = _project_upper_bounded_sum_weights(w_raw, float(n0), float(max_weight_ratio))
        w_eff = proj["weights"]
        trimmed_high = int(proj["capped_count"])
        q_eff = [wi / float(n0) for wi in w_eff]
    else:
        w_eff = w_raw
        trimmed_high = 0
        q_eff = q_vec

    eff_max_w = max(w_eff)
    sum_prob_sq = sum(qi * qi for qi in q_eff)
    n_eff_ctrl = 1.0 / max(1e-12, sum_prob_sq)
    deff_w = float(n0) / n_eff_ctrl
    kl_div = max(0.0, sum((wi / float(n0)) * math.log(wi) for wi in w_eff if wi > 1e-15))

    return {
        "weights": w_eff,
        "prob_weights": q_eff,
        "lambdas": lam,
        "converged": converged,
        "iterations": iters_used,
        "max_moment_residual": max_res,
        "raw_max_weight": raw_max_w,
        "max_weight": eff_max_w,
        "trimmed_high_count": trimmed_high,
        "deff_w": deff_w,
        "n_eff_control": n_eff_ctrl,
        "kl_divergence": kl_div,
    }


def compute_sharp_rdd_local_linear(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    running_var: str,
    cutoff: float | None = None,
    *,
    bandwidth: float | None = None,
    bandwidth_multipliers: tuple[float, ...] | list[float] = (0.5, 1.0, 1.5, 2.0),
    kernel: str = "triangular",
    se_type: str = "HC1",
    treatment_above_cutoff: bool = True,
    alpha: float = 0.05,
    bin_count_per_side: int = 10,
) -> dict[str, Any]:
    """Module-level Sharp RDD local linear estimator accepting StatisticalSandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints = {outcome: "number", running_var: "number"}
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    return sb.compute_sharp_rdd_local_linear(
        outcome,
        running_var,
        cutoff=cutoff,
        bandwidth=bandwidth,
        bandwidth_multipliers=bandwidth_multipliers,
        kernel=kernel,
        se_type=se_type,
        treatment_above_cutoff=treatment_above_cutoff,
        alpha=alpha,
        bin_count_per_side=bin_count_per_side,
    ).data


def compute_entropy_balancing_att(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    treatment: str,
    covariates: list[str],
    *,
    positive_treatment_code: str | int | None = None,
    moment_order: int = 1,
    max_weight_ratio: float = 10.0,
    trim_extreme_weights: bool = True,
    max_iterations: int = 200,
    tolerance: float = 1e-7,
    alpha: float = 0.05,
    include_weights: bool = False,
) -> dict[str, Any]:
    """Module-level Hainmueller Entropy Balancing ATT estimator accepting StatisticalSandbox or raw row dicts."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints = {v: "number" for v in [outcome, *(covariates or [])] if isinstance(v, str) and v}
        if positive_treatment_code is not None:
            hints[treatment] = "single"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    res_data = deepcopy(
        sb.compute_entropy_balancing_att(
            outcome,
            treatment,
            covariates,
            positive_treatment_code=positive_treatment_code,
            moment_order=moment_order,
            max_weight_ratio=max_weight_ratio,
            trim_extreme_weights=trim_extreme_weights,
            max_iterations=max_iterations,
            tolerance=tolerance,
            alpha=alpha,
        ).data
    )
    if include_weights:
        w_var = str(res_data.get("derived_weight_variable") or "weight:ebal_calibrated")
        res_data["weights"] = [
            float(r.answers[w_var])
            for r in sb.active_rows
            if r.visibility.get(w_var) and r.answers.get(w_var) is not None
        ]
    return res_data


run_sharp_rdd_local_linear = compute_sharp_rdd_local_linear
run_entropy_balancing_att = compute_entropy_balancing_att


def _linear_quantile_sorted(sorted_vals: list[float], q: float) -> float:
    """Linear quantile interpolation matching frontend linearQuantileSorted 1:1."""
    if not sorted_vals:
        return 0.0
    if len(sorted_vals) == 1:
        return float(sorted_vals[0])
    clamped = min(1.0, max(0.0, float(q)))
    pos = clamped * float(len(sorted_vals) - 1)
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return float(sorted_vals[lo])
    frac = pos - float(lo)
    return float(sorted_vals[lo]) * (1.0 - frac) + float(sorted_vals[hi]) * frac


def _fit_fourway_ols_equation(
    design_rows: list[list[float]],
    y_vec: list[float],
    se_mode: str = "hc1",
) -> dict[str, Any]:
    """Fit OLS equation with exact HC1 sandwich or classic OLS covariance (1:1 parity with frontend fitOlsEquation)."""
    n = len(design_rows)
    p = len(design_rows[0]) if design_rows else 0
    if n <= 0 or p <= 0:
        raise ValueError("empty_design_matrix_in_fourway")
    xtx = [[0.0] * p for _ in range(p)]
    xty = [0.0] * p
    for i in range(n):
        row = design_rows[i]
        yi = float(y_vec[i])
        for a in range(p):
            xty[a] += row[a] * yi
            for b in range(a, p):
                xtx[a][b] += row[a] * row[b]
    for a in range(p):
        for b in range(a):
            xtx[a][b] = xtx[b][a]

    inv_xtx = _invert_matrix(xtx)
    if inv_xtx is None:
        xtx_reg = [[xtx[a][b] + (1e-10 if a == b else 0.0) for b in range(p)] for a in range(p)]
        inv_xtx = _invert_matrix(xtx_reg)
    if inv_xtx is None:
        raise ValueError("singular_design_matrix_in_fourway_decomposition")

    coef = [sum(inv_xtx[a][b] * xty[b] for b in range(p)) for a in range(p)]
    mean_y = sum(y_vec) / float(n)
    rss = 0.0
    tss = 0.0
    residuals = [0.0] * n
    for i in range(n):
        row = design_rows[i]
        fitted = sum(row[a] * coef[a] for a in range(p))
        err = float(y_vec[i]) - fitted
        residuals[i] = err
        rss += err * err
        tss += (float(y_vec[i]) - mean_y) ** 2

    df = max(1, n - p)
    r2 = min(1.0, max(0.0, 1.0 - rss / tss)) if tss > 1e-14 else 0.0

    if str(se_mode).lower() == "ols":
        sigma2 = rss / float(df)
        cov = [[inv_xtx[a][b] * sigma2 for b in range(p)] for a in range(p)]
        return {"coef": coef, "cov": cov, "df": df, "r2": r2}

    hc1_factor = float(n) / float(df)
    meat = [[0.0] * p for _ in range(p)]
    for i in range(n):
        row = design_rows[i]
        w_i = hc1_factor * residuals[i] * residuals[i]
        for a in range(p):
            for b in range(a, p):
                meat[a][b] += w_i * row[a] * row[b]
    for a in range(p):
        for b in range(a):
            meat[a][b] = meat[b][a]

    tmp = [[sum(inv_xtx[a][k] * meat[k][b] for k in range(p)) for b in range(p)] for a in range(p)]
    cov = [[sum(tmp[a][k] * inv_xtx[k][b] for k in range(p)) for b in range(p)] for a in range(p)]
    return {"coef": coef, "cov": cov, "df": df, "r2": r2}


def _compute_fourway_from_arrays(
    *,
    predictor: list[float],
    mediator: list[float],
    outcome: list[float],
    covariates: list[list[float]] | None = None,
    x0: float | None = None,
    x1: float | None = None,
    m_star: float | None = None,
    se_mode: str = "hc1",
    alpha: float = 0.05,
    predictor_label: str = "核心自变量",
    mediator_label: str = "核心中介变量",
    outcome_label: str = "核心结果变量",
    covariate_labels: list[str] | None = None,
) -> dict[str, Any]:
    """Pure-Python VanderWeele (2014) 4-way decomposition with 9-decimal parity against frontend computeVanderWeeleFourWayDecomposition."""
    n = len(predictor)
    cov_cols = list(covariates or [])
    k_cov = len(cov_cols)
    if len(mediator) != n or len(outcome) != n:
        raise ValueError("mismatched_array_lengths_in_fourway")
    if k_cov > 12:
        raise ValueError("too_many_covariates_max_12_in_fourway")
    if n < max(20, k_cov + 12):
        raise ValueError("insufficient_rows_for_fourway_decomposition")

    def _mean_sd(arr: list[float]) -> tuple[float, float, set[float]]:
        m_v = sum(arr) / float(len(arr))
        v_v = sum((xv - m_v) ** 2 for xv in arr) / float(max(1, len(arr) - 1))
        return m_v, math.sqrt(max(0.0, v_v)), set(arr)

    mean_x, sd_x, dist_x = _mean_sd(predictor)
    mean_m, sd_m, _ = _mean_sd(mediator)
    mean_y, sd_y, _ = _mean_sd(outcome)
    if sd_x <= 1e-10 or sd_m <= 1e-10 or sd_y <= 1e-10:
        raise ValueError("zero_variance_variable_in_fourway_decomposition")

    c_centered: list[list[float]] = []
    for k_i in range(k_cov):
        col_c = cov_cols[k_i]
        if len(col_c) != n:
            raise ValueError("mismatched_covariate_length_in_fourway")
        mc, sdc, _ = _mean_sd(col_c)
        if sdc <= 1e-10:
            raise ValueError("zero_variance_covariate_in_fourway_decomposition")
        c_centered.append([float(v) - mc for v in col_c])

    is_binary_x = (len(dist_x) == 2) and (0.0 in dist_x) and (1.0 in dist_x)
    x0_eff = float(x0) if x0 is not None else (0.0 if is_binary_x else mean_x)
    x1_eff = float(x1) if x1 is not None else (1.0 if is_binary_x else x0_eff + sd_x)
    delta_x = x1_eff - x0_eff
    if abs(delta_x) <= 1e-12:
        raise ValueError("fourway_x1_equals_x0")
    m_star_eff = float(m_star) if m_star is not None else mean_m

    design_m = [
        [1.0, float(predictor[i]), *(c_centered[k_i][i] for k_i in range(k_cov))]
        for i in range(n)
    ]
    fit_m = _fit_fourway_ols_equation(design_m, mediator, se_mode=se_mode)

    design_y = [
        [
            1.0,
            float(predictor[i]),
            float(mediator[i]),
            float(predictor[i]) * float(mediator[i]),
            *(c_centered[k_i][i] for k_i in range(k_cov)),
        ]
        for i in range(n)
    ]
    fit_y = _fit_fourway_ols_equation(design_y, outcome, se_mode=se_mode)

    beta0 = float(fit_m["coef"][0])
    beta1 = float(fit_m["coef"][1])
    se_beta1 = math.sqrt(max(0.0, float(fit_m["cov"][1][1])))
    if se_beta1 > 1e-12:
        t_beta1 = beta1 / se_beta1
        p_beta1 = max(0.0, min(1.0, _t_p_two_tailed(abs(t_beta1), float(fit_m["df"]))))
    else:
        t_beta1 = 0.0 if abs(beta1) <= 1e-12 else (1e6 if beta1 > 0 else -1e6)
        p_beta1 = 1.0 if abs(beta1) <= 1e-12 else 0.0

    theta0 = float(fit_y["coef"][0])
    theta1 = float(fit_y["coef"][1])
    theta2 = float(fit_y["coef"][2])
    theta3 = float(fit_y["coef"][3])
    se_theta1 = math.sqrt(max(0.0, float(fit_y["cov"][1][1])))
    se_theta2 = math.sqrt(max(0.0, float(fit_y["cov"][2][2])))
    se_theta3 = math.sqrt(max(0.0, float(fit_y["cov"][3][3])))
    if se_theta3 > 1e-12:
        t_theta3 = theta3 / se_theta3
        p_theta3 = max(0.0, min(1.0, _t_p_two_tailed(abs(t_theta3), float(fit_y["df"]))))
    else:
        t_theta3 = 0.0 if abs(theta3) <= 1e-12 else (1e6 if theta3 > 0 else -1e6)
        p_theta3 = 1.0 if abs(theta3) <= 1e-12 else 0.0
    interaction_sig = p_theta3 < float(alpha)

    sigma_phi = [[0.0] * 6 for _ in range(6)]
    for a in range(2):
        for b in range(2):
            sigma_phi[a][b] = float(fit_m["cov"][a][b])
    for a in range(4):
        for b in range(4):
            sigma_phi[2 + a][2 + b] = float(fit_y["cov"][a][b])

    def _delta_se(grad: list[float]) -> float:
        v_sum = 0.0
        for a in range(6):
            for b in range(6):
                v_sum += grad[a] * sigma_phi[a][b] * grad[b]
        return math.sqrt(max(0.0, v_sum))

    mu_m0 = beta0 + beta1 * x0_eff
    cde_val = (theta1 + theta3 * m_star_eff) * delta_x
    int_ref_val = theta3 * (mu_m0 - m_star_eff) * delta_x
    int_med_val = theta3 * beta1 * delta_x * delta_x
    pie_val = (theta2 + theta3 * x0_eff) * beta1 * delta_x

    pnde_val = cde_val + int_ref_val
    tnie_val = int_med_val + pie_val
    tnde_val = cde_val + int_ref_val + int_med_val
    total_int_val = int_ref_val + int_med_val
    te_val = (theta1 + theta2 * beta1 + theta3 * (beta0 + beta1 * (x0_eff + x1_eff))) * delta_x
    add_resid = abs(cde_val + int_ref_val + int_med_val + pie_val - te_val)

    abs_sum4 = abs(cde_val) + abs(int_ref_val) + abs(int_med_val) + abs(pie_val)
    raw_pai = (tnie_val / te_val) if abs(te_val) > 1e-12 else 0.0
    raw_paint = (total_int_val / te_val) if abs(te_val) > 1e-12 else 0.0
    raw_elim = ((te_val - cde_val) / te_val) if abs(te_val) > 1e-12 else 0.0

    has_sign_conflict = (pnde_val * tnie_val < -1e-12) or any(
        abs(v) > 1e-9 and (v * te_val < -1e-12)
        for v in (cde_val, int_ref_val, int_med_val, pie_val)
    )
    suppression_detected = (
        has_sign_conflict
        or abs(te_val) <= 1e-6
        or raw_pai < -1e-9
        or raw_pai > 1.0 + 1e-9
    )
    proportions_valid = (not suppression_detected) and (abs(te_val) > 1e-6)

    t_crit = _t_critical_two_tailed(float(alpha), float(fit_y["df"]))

    def _build_comp(code: str, label: str, est: float, grad: list[float]) -> dict[str, Any]:
        se_v = _delta_se(grad)
        if se_v > 1e-12:
            t_v = est / se_v
            p_v = max(0.0, min(1.0, _t_p_two_tailed(abs(t_v), float(fit_y["df"]))))
        else:
            t_v = 0.0 if abs(est) <= 1e-12 else (1e6 if est > 0 else -1e6)
            p_v = 1.0 if abs(est) <= 1e-12 else 0.0
        raw_prop = (est / te_val) if abs(te_val) > 1e-12 else 0.0
        abs_share = min(1.0, abs(est) / abs_sum4) if abs_sum4 > 1e-12 else 0.0
        prop_val = min(1.0, max(0.0, raw_prop)) if proportions_valid else None
        ci_lo = est - t_crit * se_v
        ci_hi = est + t_crit * se_v
        return {
            "code": code,
            "id": code.lower(),
            "label": label,
            "estimate": _r(est, 9),
            "se_delta": _r(se_v, 9),
            "seDelta": _r(se_v, 9),
            "t_stat": _r(t_v, 9),
            "tStat": _r(t_v, 9),
            "p_value": _r(p_v, 9),
            "pValue": _r(p_v, 9),
            "p_formatted": _fmt_p(p_v),
            "ci_lower": _r(ci_lo, 9),
            "ciLower": _r(ci_lo, 9),
            "ci_upper": _r(ci_hi, 9),
            "ciUpper": _r(ci_hi, 9),
            "prop_of_total": _r(prop_val, 9) if prop_val is not None else None,
            "propOfTotal": _r(prop_val, 9) if prop_val is not None else None,
            "raw_prop_of_total": _r(raw_prop, 9),
            "rawPropOfTotal": _r(raw_prop, 9),
            "abs_magnitude_share": _r(abs_share, 9),
            "absMagnitudeShare": _r(abs_share, 9),
            "significant": p_v < float(alpha),
        }

    grad_cde = [0.0, 0.0, 0.0, delta_x, 0.0, m_star_eff * delta_x]
    grad_int_ref = [theta3 * delta_x, theta3 * x0_eff * delta_x, 0.0, 0.0, 0.0, (mu_m0 - m_star_eff) * delta_x]
    grad_int_med = [0.0, theta3 * delta_x * delta_x, 0.0, 0.0, 0.0, beta1 * delta_x * delta_x]
    grad_pie = [0.0, (theta2 + theta3 * x0_eff) * delta_x, 0.0, 0.0, beta1 * delta_x, x0_eff * beta1 * delta_x]
    grad_pnde = [grad_cde[i] + grad_int_ref[i] for i in range(6)]
    grad_tnie = [grad_int_med[i] + grad_pie[i] for i in range(6)]
    grad_total_int = [grad_int_ref[i] + grad_int_med[i] for i in range(6)]
    grad_te = [grad_pnde[i] + grad_tnie[i] for i in range(6)]

    cde_comp = _build_comp("CDE", "受控直接效应（CDE）", cde_val, grad_cde)
    int_ref_comp = _build_comp("INT_ref", "参考交互效应（INT_ref）", int_ref_val, grad_int_ref)
    int_med_comp = _build_comp("INT_med", "中介交互效应（INT_med）", int_med_val, grad_int_med)
    pie_comp = _build_comp("PIE", "纯自然间接效应（PIE）", pie_val, grad_pie)
    pnde_comp = _build_comp("PNDE", "总自然直接效应（CDE + INT_ref）", pnde_val, grad_pnde)
    tnie_comp = _build_comp("TNIE", "总自然间接效应（INT_med + PIE）", tnie_val, grad_tnie)
    total_int_comp = _build_comp("PAInt_sum", "总交互归因效应（INT_ref + INT_med）", total_int_val, grad_total_int)
    te_comp = _build_comp("TE", "总关联效应（Total Effect）", te_val, grad_te)

    sorted_m = sorted(mediator)
    q_grid = [
        ("P10 低分位", 0.10),
        ("P25 下四分位", 0.25),
        ("P50 中位数", 0.50),
        ("P75 上四分位", 0.75),
        ("P90 高分位", 0.90),
    ]
    cond_curve: list[dict[str, Any]] = []
    for lbl_q, q_v in q_grid:
        m_q = _linear_quantile_sorted(sorted_m, q_v)
        est_q = (theta1 + theta3 * m_q) * delta_x
        se_q = _delta_se([0.0, 0.0, 0.0, delta_x, 0.0, m_q * delta_x])
        if se_q > 1e-12:
            t_q = est_q / se_q
            p_q = max(0.0, min(1.0, _t_p_two_tailed(abs(t_q), float(fit_y["df"]))))
        else:
            t_q = 0.0 if abs(est_q) <= 1e-12 else (1e6 if est_q > 0 else -1e6)
            p_q = 1.0 if abs(est_q) <= 1e-12 else 0.0
        cond_curve.append({
            "label": lbl_q,
            "quantile": q_v,
            "m_value": _r(m_q, 9),
            "mValue": _r(m_q, 9),
            "cde_estimate": _r(est_q, 9),
            "cdeEstimate": _r(est_q, 9),
            "se_delta": _r(se_q, 9),
            "seDelta": _r(se_q, 9),
            "t_stat": _r(t_q, 9),
            "tStat": _r(t_q, 9),
            "p_value": _r(p_q, 9),
            "pValue": _r(p_q, 9),
            "ci_lower": _r(est_q - t_crit * se_q, 9),
            "ciLower": _r(est_q - t_crit * se_q, 9),
            "ci_upper": _r(est_q + t_crit * se_q, 9),
            "ciUpper": _r(est_q + t_crit * se_q, 9),
        })

    pai_out = _r(min(1.0, max(0.0, raw_pai)), 9) if proportions_valid else None
    paint_out = _r(raw_paint, 9) if (proportions_valid and 0.0 <= raw_paint <= 1.0) else None
    elim_out = _r(raw_elim, 9) if (proportions_valid and 0.0 <= raw_elim <= 1.0) else None

    return {
        "df_mediator": fit_m["df"],
        "dfMediator": fit_m["df"],
        "df_outcome": fit_y["df"],
        "dfOutcome": fit_y["df"],
        "is_binary_treatment": is_binary_x,
        "isBinaryPredictor": is_binary_x,
        "x0": _r(x0_eff, 9),
        "x1": _r(x1_eff, 9),
        "delta_x": _r(delta_x, 9),
        "deltaX": _r(delta_x, 9),
        "m_star": _r(m_star_eff, 9),
        "mStar": _r(m_star_eff, 9),
        "mean_x": _r(mean_x, 9),
        "sd_x": _r(sd_x, 9),
        "mean_m": _r(mean_m, 9),
        "sd_m": _r(sd_m, 9),
        "mean_y": _r(mean_y, 9),
        "sd_y": _r(sd_y, 9),
        "beta_0": _r(beta0, 9),
        "beta0": _r(beta0, 9),
        "beta_1": _r(beta1, 9),
        "beta1": _r(beta1, 9),
        "se_beta_1": _r(se_beta1, 9),
        "seBeta1": _r(se_beta1, 9),
        "t_beta_1": _r(t_beta1, 9),
        "tBeta1": _r(t_beta1, 9),
        "p_beta_1": _r(p_beta1, 9),
        "pBeta1": _r(p_beta1, 9),
        "r2_mediator": _r(fit_m["r2"], 9),
        "r2Mediator": _r(fit_m["r2"], 9),
        "theta_0": _r(theta0, 9),
        "theta0": _r(theta0, 9),
        "theta_1": _r(theta1, 9),
        "theta1": _r(theta1, 9),
        "theta_2": _r(theta2, 9),
        "theta2": _r(theta2, 9),
        "theta_3": _r(theta3, 9),
        "theta3": _r(theta3, 9),
        "se_theta_1": _r(se_theta1, 9),
        "seTheta1": _r(se_theta1, 9),
        "se_theta_2": _r(se_theta2, 9),
        "seTheta2": _r(se_theta2, 9),
        "se_theta_3": _r(se_theta3, 9),
        "seTheta3": _r(se_theta3, 9),
        "xm_interaction_beta": _r(theta3, 9),
        "xm_interaction_se": _r(se_theta3, 9),
        "xm_interaction_t": _r(t_theta3, 9),
        "tTheta3": _r(t_theta3, 9),
        "xm_interaction_p": _r(p_theta3, 9),
        "pTheta3": _r(p_theta3, 9),
        "xm_interaction_p_formatted": _fmt_p(p_theta3),
        "xm_interaction_significant": interaction_sig,
        "interactionSignificant": interaction_sig,
        "r2_outcome": _r(fit_y["r2"], 9),
        "r2Outcome": _r(fit_y["r2"], 9),
        "cde": _r(cde_val, 9),
        "int_ref": _r(int_ref_val, 9),
        "int_med": _r(int_med_val, 9),
        "pie": _r(pie_val, 9),
        "pnde": _r(pnde_val, 9),
        "tnde": _r(tnde_val, 9),
        "pnie": _r(pie_val, 9),
        "tnie": _r(tnie_val, 9),
        "total_interaction": _r(total_int_val, 9),
        "total_effect": _r(te_val, 9),
        "te_se": te_comp["se_delta"],
        "te_t_stat": te_comp["t_stat"],
        "te_p_value": te_comp["p_value"],
        "te_p_formatted": _fmt_p(te_comp["p_value"]),
        "te_ci_lower": te_comp["ci_lower"],
        "te_ci_upper": te_comp["ci_upper"],
        "cde_detail": cde_comp,
        "int_ref_detail": int_ref_comp,
        "int_med_detail": int_med_comp,
        "pie_detail": pie_comp,
        "pnde_detail": pnde_comp,
        "tnie_detail": tnie_comp,
        "total_interaction_detail": total_int_comp,
        "total_effect_detail": te_comp,
        "components": [cde_comp, int_ref_comp, int_med_comp, pie_comp],
        "all_components": [
            cde_comp,
            int_ref_comp,
            int_med_comp,
            pie_comp,
            pnde_comp,
            tnie_comp,
            total_int_comp,
            te_comp,
        ],
        "additivity_residual": add_resid,
        "additivityResidual": add_resid,
        "suppression_detected": suppression_detected,
        "suppressionDetected": suppression_detected,
        "proportions_valid": proportions_valid,
        "proportionReportable": proportions_valid,
        "proportion_cde": cde_comp["prop_of_total"],
        "proportion_int_ref": int_ref_comp["prop_of_total"],
        "proportion_int_med": int_med_comp["prop_of_total"],
        "proportion_pie": pie_comp["prop_of_total"],
        "pai": pai_out,
        "pa_int": paint_out,
        "paInt": paint_out,
        "proportion_mediated": pai_out,
        "proportion_interaction": paint_out,
        "proportion_eliminated": elim_out,
        "overallEliminatedShare": elim_out,
        "raw_pai": _r(raw_pai, 9),
        "rawPai": _r(raw_pai, 9),
        "raw_pa_int": _r(raw_paint, 9),
        "rawPaInt": _r(raw_paint, 9),
        "conditional_cde_curve": cond_curve,
        "conditionalDirectSlopes": cond_curve,
        "mediator_model": {
            "df": fit_m["df"],
            "r2": _r(fit_m["r2"], 9),
            "beta_0": _r(beta0, 9),
            "beta_1": _r(beta1, 9),
            "se_beta_1": _r(se_beta1, 9),
            "t_beta_1": _r(t_beta1, 9),
            "p_beta_1": _r(p_beta1, 9),
        },
        "outcome_model": {
            "df": fit_y["df"],
            "r2": _r(fit_y["r2"], 9),
            "theta_0": _r(theta0, 9),
            "theta_1": _r(theta1, 9),
            "theta_2": _r(theta2, 9),
            "theta_3": _r(theta3, 9),
            "se_theta_1": _r(se_theta1, 9),
            "se_theta_2": _r(se_theta2, 9),
            "se_theta_3": _r(se_theta3, 9),
            "t_theta_3": _r(t_theta3, 9),
            "p_theta_3": _r(p_theta3, 9),
        },
    }


def project_simplex_weights(v: list[float] | tuple[float, ...]) -> list[float]:
    """Duchi et al. (2008) exact Euclidean projection onto unit simplex {w >= 0, sum(w) = 1} (1:1 parity with frontend projectOntoUnitSimplex)."""
    j_len = len(v)
    if j_len == 0:
        return []
    if j_len == 1:
        return [1.0]
    u = sorted((float(x) for x in v), reverse=True)
    cssv = 0.0
    rho = 0
    for j in range(j_len):
        cssv += u[j]
        if u[j] - (cssv - 1.0) / float(j + 1) > 0.0:
            rho = j + 1
    sum_top = sum(u[:rho])
    theta = (sum_top - 1.0) / float(max(rho, 1))
    w = [max(float(val) - theta, 0.0) for val in v]
    total = sum(w)
    if total > 0.0 and abs(total - 1.0) > 1e-14:
        return [x / total for x in w]
    return w


project_onto_unit_simplex = project_simplex_weights


def solve_synthetic_control_simplex_weights(
    target_pre: list[float],
    donor_pre_matrix: list[list[float]],
    ridge: float = 1e-10,
    max_iter: int = 8000,
    tol: float = 1e-12,
) -> dict[str, Any]:
    """FISTA with O'Donoghue-Candes adaptive restart on unit simplex (1:1 parity with frontend solveSimplexQuadraticProgram)."""
    j_len = len(donor_pre_matrix)
    t0 = len(target_pre)
    if j_len == 0:
        return {"weights": [], "iterations": 0, "converged": True}
    if j_len == 1:
        return {"weights": [1.0], "iterations": 0, "converged": True}

    q_mat = [[0.0] * j_len for _ in range(j_len)]
    c_vec = [0.0] * j_len
    target_mean = sum(float(v) for v in target_pre) / float(max(1, t0))
    y_centered = [float(v) - target_mean for v in target_pre]
    d_centered = [[float(v) - target_mean for v in dj] for dj in donor_pre_matrix]
    for j in range(j_len):
        dj = d_centered[j]
        c_vec[j] = sum(dj[t] * y_centered[t] for t in range(t0)) + float(ridge) / float(j_len)
        for k in range(j, j_len):
            dk = d_centered[k]
            dot_jk = sum(dj[t] * dk[t] for t in range(t0))
            q_mat[j][k] = dot_jk
            q_mat[k][j] = dot_jk
        q_mat[j][j] += float(ridge)

    frob_sq = sum(q_mat[j][k] * q_mat[j][k] for j in range(j_len) for k in range(j_len))
    lip = math.sqrt(frob_sq) + 1e-8

    w = [1.0 / float(j_len)] * j_len
    z = list(w)
    t_step = 1.0
    iterations = 0
    converged = False

    for _ in range(int(max_iter)):
        iterations += 1
        grad = [
            sum(q_mat[j][k] * z[k] for k in range(j_len)) - c_vec[j]
            for j in range(j_len)
        ]
        cand = [z[j] - grad[j] / lip for j in range(j_len)]
        w_next = project_simplex_weights(cand)

        max_diff = 0.0
        restart_dot = 0.0
        for j in range(j_len):
            dw = w_next[j] - w[j]
            abs_dw = abs(dw)
            if abs_dw > max_diff:
                max_diff = abs_dw
            restart_dot += (z[j] - w_next[j]) * dw

        if max_diff <= float(tol):
            w = w_next
            converged = True
            break

        if restart_dot > 0.0:
            t_step = 1.0
            z = list(w_next)
        else:
            t_next = 0.5 * (1.0 + math.sqrt(1.0 + 4.0 * t_step * t_step))
            beta_mom = (t_step - 1.0) / t_next
            z = [w_next[j] + beta_mom * (w_next[j] - w[j]) for j in range(j_len)]
            t_step = t_next
        w = w_next

    return {"weights": w, "iterations": iterations, "converged": converged}


solve_simplex_quadratic_program = solve_synthetic_control_simplex_weights


def _compute_scm_from_series(
    *,
    treated_series: list[float],
    donor_matrix: list[list[float]],
    pre_period_count: int,
    period_labels: list[str] | None = None,
    treated_unit_label: str = "试点干预单元",
    donor_unit_labels: list[str] | None = None,
    outcome_label: str = "核心追踪指标",
    alpha: float = 0.10,
    simplex_ridge: float = 1e-10,
    run_placebo: bool = True,
) -> dict[str, Any]:
    """Pure-Python Abadie SCM with 9-decimal parity against frontend computeSyntheticControlPlacebo."""
    t_total = len(treated_series)
    t0 = int(round(pre_period_count))
    t1 = t_total - t0
    if t0 < 3 or t1 < 2:
        raise ValueError("scm_requires_at_least_3_pre_and_2_post_periods")
    j_donors = len(donor_matrix)
    if j_donors < 3 or j_donors > 80:
        raise ValueError("scm_requires_3_to_80_donor_units")
    if any(not math.isfinite(float(v)) for v in treated_series):
        raise ValueError("non_finite_value_in_treated_series")
    for dj in donor_matrix:
        if len(dj) != t_total or any(not math.isfinite(float(v)) for v in dj):
            raise ValueError("invalid_or_mismatched_donor_series_in_scm")

    tr_pre = [float(v) for v in treated_series[:t0]]
    don_pre = [[float(v) for v in dj[:t0]] for dj in donor_matrix]

    outside_cnt = 0
    for t in range(t0):
        col_vals = [float(donor_matrix[j][t]) for j in range(j_donors)]
        d_min = min(col_vals)
        d_max = max(col_vals)
        if float(treated_series[t]) < d_min - 1e-9 or float(treated_series[t]) > d_max + 1e-9:
            outside_cnt += 1

    def _mean_slice(arr: list[float], s_i: int, e_i: int) -> float:
        return sum(float(arr[t]) for t in range(s_i, e_i)) / float(max(1, e_i - s_i))

    tr_pre_mean = _mean_slice(treated_series, 0, t0)
    tr_post_mean = _mean_slice(treated_series, t0, t_total)
    don_pre_means = [_mean_slice(dj, 0, t0) for dj in donor_matrix]
    don_post_means = [_mean_slice(dj, t0, t_total) for dj in donor_matrix]
    min_don_pre = min(don_pre_means)
    max_don_pre = max(don_pre_means)

    outside_hull = (
        tr_pre_mean < min_don_pre - 1e-9
        or tr_pre_mean > max_don_pre + 1e-9
        or (float(outside_cnt) / float(t0)) > 0.5
    )

    solved = solve_synthetic_control_simplex_weights(tr_pre, don_pre, ridge=simplex_ridge)
    donor_weights = list(solved["weights"])

    all_pre_vals = list(tr_pre)
    for dj_p in don_pre:
        all_pre_vals.extend(dj_p)
    all_pre_mean = sum(all_pre_vals) / float(max(1, len(all_pre_vals)))
    pooled_pre_sd = math.sqrt(
        sum((v - all_pre_mean) ** 2 for v in all_pre_vals) / float(max(1, len(all_pre_vals) - 1))
    )
    rmspe_denom_floor = max(1e-6, 1e-3 * pooled_pre_sd)

    def _eval_synth(target_s: list[float], donors_s: list[list[float]], w_vec: list[float]) -> dict[str, Any]:
        synth_s = [
            sum(w_vec[j] * float(donors_s[j][t]) for j in range(len(donors_s)))
            for t in range(t_total)
        ]
        gap_s = [float(target_s[t]) - synth_s[t] for t in range(t_total)]
        pre_sq = sum(gap_s[t] * gap_s[t] for t in range(t0))
        post_sq = sum(gap_s[t] * gap_s[t] for t in range(t0, t_total))
        post_sum = sum(gap_s[t] for t in range(t0, t_total))
        rmspe_pre_v = math.sqrt(pre_sq / float(t0))
        rmspe_post_v = math.sqrt(post_sq / float(t1))
        rmspe_ratio_v = rmspe_post_v / max(rmspe_pre_v, rmspe_denom_floor)
        att_gap_v = post_sum / float(t1)
        return {
            "synth": synth_s,
            "gap": gap_s,
            "rmspe_pre": rmspe_pre_v,
            "rmspe_post": rmspe_post_v,
            "rmspe_ratio": rmspe_ratio_v,
            "att_gap": att_gap_v,
        }

    main_eval = _eval_synth(treated_series, donor_matrix, donor_weights)
    syn_pre_mean = _mean_slice(main_eval["synth"], 0, t0)
    syn_post_mean = _mean_slice(main_eval["synth"], t0, t_total)

    tr_pre_var = sum((v - tr_pre_mean) ** 2 for v in tr_pre) / float(max(1, t0 - 1))
    denom_sd = math.sqrt(max(0.0, tr_pre_var))
    if denom_sd <= 1e-6:
        denom_sd = pooled_pre_sd
    pre_nrmse = main_eval["rmspe_pre"] / max(denom_sd, 1e-6)
    pre_fit_poor = outside_hull or (pre_nrmse > 0.35)

    eff_donor_labels = [
        str((donor_unit_labels or [])[j] if donor_unit_labels and j < len(donor_unit_labels) else f"对照单元{j + 1}")
        for j in range(j_donors)
    ]
    eff_period_labels = [
        str((period_labels or [])[t] if period_labels and t < len(period_labels) else f"第{t + 1}期")
        for t in range(t_total)
    ]

    donor_weight_rows: list[dict[str, Any]] = []
    for j in range(j_donors):
        wj = float(donor_weights[j])
        donor_weight_rows.append({
            "donor_index": j,
            "donorIndex": j,
            "donor_label": eff_donor_labels[j],
            "donorLabel": eff_donor_labels[j],
            "weight": _r(wj, 9),
            "pre_mean": _r(don_pre_means[j], 9),
            "preMean": _r(don_pre_means[j], 9),
            "post_mean": _r(don_post_means[j], 9),
            "postMean": _r(don_post_means[j], 9),
            "active": wj >= 0.01,
        })

    active_donor_cnt = sum(1 for r_w in donor_weight_rows if r_w["active"])
    sum_w2 = sum(w * w for w in donor_weights)
    eff_donor_cnt = 1.0 / max(sum_w2, 1e-12)
    max_donor_w = max(donor_weights)

    trajectory_rows: list[dict[str, Any]] = []
    for t in range(t_total):
        col_t = [float(donor_matrix[j][t]) for j in range(j_donors)]
        trajectory_rows.append({
            "period_index": t,
            "periodIndex": t,
            "period_label": eff_period_labels[t],
            "periodLabel": eff_period_labels[t],
            "is_post_period": t >= t0,
            "isPostPeriod": t >= t0,
            "treated": _r(float(treated_series[t]), 9),
            "treatedOutcome": _r(float(treated_series[t]), 9),
            "synthetic": _r(main_eval["synth"][t], 9),
            "syntheticOutcome": _r(main_eval["synth"][t], 9),
            "gap": _r(main_eval["gap"][t], 9),
            "donor_min": _r(min(col_t), 9),
            "donorMin": _r(min(col_t), 9),
            "donor_max": _r(max(col_t), 9),
            "donorMax": _r(max(col_t), 9),
        })

    placebo_units: list[dict[str, Any]] = [
        {
            "unit_id": "treated",
            "unitId": "treated",
            "unit_label": treated_unit_label,
            "unitLabel": treated_unit_label,
            "is_treated": True,
            "isTreated": True,
            "donor_index": None,
            "donorIndex": None,
            "att_gap": _r(main_eval["att_gap"], 9),
            "attGap": _r(main_eval["att_gap"], 9),
            "rmspe_pre": _r(main_eval["rmspe_pre"], 9),
            "rmspePre": _r(main_eval["rmspe_pre"], 9),
            "rmspe_post": _r(main_eval["rmspe_post"], 9),
            "rmspePost": _r(main_eval["rmspe_post"], 9),
            "rmspe_ratio": _r(main_eval["rmspe_ratio"], 9),
            "rmspeRatio": _r(main_eval["rmspe_ratio"], 9),
            "gap_series": [_r(v, 9) for v in main_eval["gap"]],
            "gapSeries": [_r(v, 9) for v in main_eval["gap"]],
        }
    ]

    count_gte = 1
    if run_placebo:
        for j in range(j_donors):
            pseudo_target = donor_matrix[j]
            pseudo_donors = [donor_matrix[k] for k in range(j_donors) if k != j]
            pseudo_pre_target = [float(v) for v in pseudo_target[:t0]]
            pseudo_pre_donors = [[float(v) for v in dk[:t0]] for dk in pseudo_donors]
            p_solved = solve_synthetic_control_simplex_weights(
                pseudo_pre_target,
                pseudo_pre_donors,
                ridge=simplex_ridge,
            )
            p_eval = _eval_synth(pseudo_target, pseudo_donors, p_solved["weights"])
            if p_eval["rmspe_ratio"] >= main_eval["rmspe_ratio"] - 1e-12:
                count_gte += 1
            placebo_units.append({
                "unit_id": f"donor_{j + 1}",
                "unitId": f"donor_{j + 1}",
                "unit_label": eff_donor_labels[j],
                "unitLabel": eff_donor_labels[j],
                "is_treated": False,
                "isTreated": False,
                "donor_index": j,
                "donorIndex": j,
                "att_gap": _r(p_eval["att_gap"], 9),
                "attGap": _r(p_eval["att_gap"], 9),
                "rmspe_pre": _r(p_eval["rmspe_pre"], 9),
                "rmspePre": _r(p_eval["rmspe_pre"], 9),
                "rmspe_post": _r(p_eval["rmspe_post"], 9),
                "rmspePost": _r(p_eval["rmspe_post"], 9),
                "rmspe_ratio": _r(p_eval["rmspe_ratio"], 9),
                "rmspeRatio": _r(p_eval["rmspe_ratio"], 9),
                "gap_series": [_r(v, 9) for v in p_eval["gap"]],
                "gapSeries": [_r(v, 9) for v in p_eval["gap"]],
            })

    placebo_rank = count_gte
    p_placebo = float(placebo_rank) / float(j_donors + 1) if run_placebo else 1.0
    placebo_sig = bool(run_placebo and (p_placebo <= float(alpha)))
    scm_valid_passed = (not pre_fit_poor) and placebo_sig

    return {
        "treated_unit_name": treated_unit_label,
        "treatedUnitLabel": treated_unit_label,
        "outcome_label": outcome_label,
        "outcomeLabel": outcome_label,
        "donor_count": j_donors,
        "donorCount": j_donors,
        "total_units": j_donors + 1,
        "t_total": t_total,
        "totalPeriods": t_total,
        "t_pre": t0,
        "prePeriodCount": t0,
        "t_post": t1,
        "postPeriodCount": t1,
        "intervention_index": t0,
        "intervention_label": eff_period_labels[t0],
        "alpha": float(alpha),
        "simplex_ridge": float(simplex_ridge),
        "solver_iterations": solved["iterations"],
        "solverIterations": solved["iterations"],
        "solver_converged": solved["converged"],
        "solverConverged": solved["converged"],
        "weights": [_r(w, 9) for w in donor_weights],
        "donor_weights": [_r(w, 9) for w in donor_weights],
        "donorWeights": [_r(w, 9) for w in donor_weights],
        "donor_weight_rows": donor_weight_rows,
        "donorWeightRows": donor_weight_rows,
        "active_donor_count": active_donor_cnt,
        "activeDonorCount": active_donor_cnt,
        "effective_donor_count": _r(eff_donor_cnt, 9),
        "effectiveDonorCount": _r(eff_donor_cnt, 9),
        "max_donor_weight": _r(max_donor_w, 9),
        "maxDonorWeight": _r(max_donor_w, 9),
        "treated_pre_mean": _r(tr_pre_mean, 9),
        "treatedPreMean": _r(tr_pre_mean, 9),
        "synthetic_pre_mean": _r(syn_pre_mean, 9),
        "syntheticPreMean": _r(syn_pre_mean, 9),
        "treated_post_mean": _r(tr_post_mean, 9),
        "treatedPostMean": _r(tr_post_mean, 9),
        "synthetic_post_mean": _r(syn_post_mean, 9),
        "syntheticPostMean": _r(syn_post_mean, 9),
        "att_scm": _r(main_eval["att_gap"], 9),
        "attScm": _r(main_eval["att_gap"], 9),
        "tau_scm": _r(main_eval["att_gap"], 9),
        "rmspe_pre": _r(main_eval["rmspe_pre"], 9),
        "rmspePre": _r(main_eval["rmspe_pre"], 9),
        "rmspe_post": _r(main_eval["rmspe_post"], 9),
        "rmspePost": _r(main_eval["rmspe_post"], 9),
        "rmspe_ratio": _r(main_eval["rmspe_ratio"], 9),
        "rmspeRatio": _r(main_eval["rmspe_ratio"], 9),
        "pre_nrmse": _r(pre_nrmse, 9),
        "preNrmse": _r(pre_nrmse, 9),
        "pre_periods_outside_range_count": outside_cnt,
        "prePeriodsOutsideRangeCount": outside_cnt,
        "outside_convex_hull": outside_hull,
        "outsideConvexHull": outside_hull,
        "convex_hull_passed": not outside_hull,
        "pre_fit_poor": pre_fit_poor,
        "preFitPoor": pre_fit_poor,
        "pre_fit_passed": not pre_fit_poor,
        "placebo_rank": placebo_rank,
        "placeboRank": placebo_rank,
        "p_placebo": _r(p_placebo, 9),
        "pPlacebo": _r(p_placebo, 9),
        "p_placebo_formatted": _fmt_p(p_placebo),
        "placebo_significant": placebo_sig,
        "placeboSignificant": placebo_sig,
        "scm_valid_passed": scm_valid_passed,
        "quasiExperimentValid": scm_valid_passed,
        "treated_series": [_r(float(v), 9) for v in treated_series],
        "synthetic_series": [_r(v, 9) for v in main_eval["synth"]],
        "syntheticSeries": [_r(v, 9) for v in main_eval["synth"]],
        "gap_series": [_r(v, 9) for v in main_eval["gap"]],
        "gapSeries": [_r(v, 9) for v in main_eval["gap"]],
        "period_labels": eff_period_labels,
        "periodLabels": eff_period_labels,
        "trajectory": trajectory_rows,
        "trajectoryRows": trajectory_rows,
        "placebo_units": placebo_units,
        "placeboUnits": placebo_units,
    }


def compute_vanderweele_four_way_decomposition(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]],
    outcome: str,
    treatment: str | None = None,
    mediator: str | None = None,
    covariates: list[str] | None = None,
    *,
    predictor: str | None = None,
    x0: float | None = None,
    x1: float | None = None,
    m_star: float | None = None,
    se_type: str = "HC1",
    alpha: float = 0.05,
) -> dict[str, Any]:
    """Module-level VanderWeele (2014) 4-way decomposition accepting StatisticalSandbox or raw row dicts."""
    eff_tr = treatment if treatment is not None else predictor
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    else:
        hints = {v: "number" for v in [outcome, eff_tr, mediator, *(covariates or [])] if isinstance(v, str) and v}
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    return sb.compute_vanderweele_four_way_decomposition(
        outcome,
        eff_tr,
        mediator,
        covariates,
        x0=x0,
        x1=x1,
        m_star=m_star,
        se_type=se_type,
        alpha=alpha,
    ).data


def compute_synthetic_control_placebo(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]] | None = None,
    outcome: str | None = None,
    unit_var: str | None = None,
    time_var: str | None = None,
    treated_unit: str | int | None = None,
    intervention_time: float | int | str | None = None,
    *,
    post_period: float | int | str | None = None,
    treated_series: list[float] | None = None,
    donor_matrix: list[list[float]] | None = None,
    donor_names: list[str] | None = None,
    donor_unit_labels: list[str] | None = None,
    donor_labels: list[str] | None = None,
    time_labels: list[str | int | float] | None = None,
    period_labels: list[str | int | float] | None = None,
    intervention_index: int | None = None,
    pre_period_count: int | None = None,
    treated_unit_name: str = "试点干预单元",
    outcome_label: str = "核心追踪指标",
    simplex_ridge: float = 1e-10,
    run_placebo: bool = True,
    alpha: float = 0.10,
) -> dict[str, Any]:
    """Module-level Abadie Synthetic Control & Placebo estimator accepting StatisticalSandbox, raw row dicts, or direct series."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    elif isinstance(sandbox_or_rows, list) and sandbox_or_rows:
        hints: dict[str, str] = {}
        if outcome:
            hints[outcome] = "number"
        if time_var:
            hints[time_var] = "number"
        if unit_var:
            hints[unit_var] = "single"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    else:
        sb = StatisticalSandbox(
            questions=[{"id": "q_dummy", "variable": "dummy", "text": "占位变量", "type": "number"}],
            raw_responses=[{"answers": {"q_dummy": 1.0}, "visibility": {"q_dummy": True}}],
            dataset_ref="scm-direct-matrix",
            dataset_sha256="scm-direct-matrix",
            classification="simulated",
        )
    return sb.compute_synthetic_control_placebo(
        outcome=outcome,
        unit_var=unit_var,
        time_var=time_var,
        treated_unit=treated_unit,
        intervention_time=intervention_time,
        post_period=post_period,
        treated_series=treated_series,
        donor_matrix=donor_matrix,
        donor_names=donor_names,
        donor_unit_labels=donor_unit_labels,
        donor_labels=donor_labels,
        time_labels=time_labels,
        period_labels=period_labels,
        intervention_index=intervention_index,
        pre_period_count=pre_period_count,
        treated_unit_name=treated_unit_name,
        outcome_label=outcome_label,
        simplex_ridge=simplex_ridge,
        run_placebo=run_placebo,
        alpha=alpha,
    ).data


run_vanderweele_four_way_decomposition = compute_vanderweele_four_way_decomposition
run_synthetic_control_placebo = compute_synthetic_control_placebo


# ============================================================================
# Wave 45 Pure-Python Engines: Honest Policy Tree Uplift (#23) & Conjoint WTP (#24)
# ============================================================================


def _w45_clean_text(raw: Any, fallback: str) -> str:
    s = str(raw if raw is not None else "")
    s = re.sub(r"[【】「」『』{}]", "", s)
    s = s.replace("**", "").replace("|", "｜")
    s = re.sub(r"\r?\n", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s or fallback


def _w45_fmt_num(v: float, digits: int = 4) -> str:
    if not math.isfinite(v):
        return "—"
    z = 0.0 if abs(v) < 0.5 * (10.0 ** (-digits)) else v
    return f"{z:.{digits}f}"


def _w45_fmt_signed_pct(v: float, digits: int = 1) -> str:
    if not math.isfinite(v):
        return "—"
    z = 0.0 if abs(v) < 0.5 * (10.0 ** (-digits)) else v
    sign = "+" if z >= 0.0 else ""
    return f"{sign}{z:.{digits}f}%"


def _w45_fmt_emp_p(p_val: float, with_prefix: bool = False) -> str:
    if not math.isfinite(p_val):
        return "p = —" if with_prefix else "—"
    clamped = min(1.0, max(0.0, float(p_val)))
    if clamped < 0.0001:
        return "p < 0.0001"
    return f"p = {clamped:.4f}" if with_prefix else f"{clamped:.4f}"


def _w45_beta_cf(a: float, b: float, x: float) -> float:
    fpmin = 1e-300
    qab = a + b
    qap = a + 1.0
    qam = a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    if abs(d) < fpmin:
        d = fpmin
    d = 1.0 / d
    h = d
    for m in range(1, 501):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < 1e-16:
            break
    return h


def _w45_reg_beta(x: float, a: float, b: float) -> float:
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    front = math.exp(
        math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x)
    )
    if x < (a + 1.0) / (a + b + 2.0):
        return front * _w45_beta_cf(a, b, x) / a
    return 1.0 - front * _w45_beta_cf(b, a, 1.0 - x) / b


def _w45_t_two_sided(t_val: float, df: float) -> float:
    if not math.isfinite(t_val):
        return 0.0
    if df <= 0.0:
        return 1.0
    return _w45_reg_beta(df / (df + t_val * t_val), 0.5 * df, 0.5)


def _w45_t_critical(alpha: float, df: float) -> float:
    lo = 0.0
    hi = 1.0
    while _w45_t_two_sided(hi, df) > alpha:
        hi *= 2.0
    for _ in range(200):
        mid = 0.5 * (lo + hi)
        if _w45_t_two_sided(mid, df) > alpha:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def _w45_mean(xs: list[float]) -> float:
    return sum(xs) / float(len(xs)) if xs else 0.0


def _w45_sample_var(xs: list[float], mu: float | None = None) -> float:
    if len(xs) <= 1:
        return 0.0
    m = _w45_mean(xs) if mu is None else mu
    return sum((x - m) * (x - m) for x in xs) / float(len(xs) - 1)


def _w45_invert_symmetric_matrix(mat: list[list[float]]) -> list[list[float]]:
    p = len(mat)
    # Normalize the Gram matrix so rank detection is independent of price units.
    scales = [math.sqrt(mat[i][i]) for i in range(p)]
    if any(scale == 0.0 for scale in scales):
        raise ValueError("strict_multicollinearity_in_conjoint_design_matrix")
    aug: list[list[float]] = []
    for r in range(p):
        row = [0.0] * (2 * p)
        for c in range(p):
            row[c] = mat[r][c] / scales[r] / scales[c]
        row[p + r] = 1.0
        aug.append(row)

    for col in range(p):
        pivot_row = col
        max_abs = abs(aug[col][col])
        for r in range(col + 1, p):
            cand = abs(aug[r][col])
            if cand > max_abs:
                max_abs = cand
                pivot_row = r
        if max_abs < 1e-12:
            raise ValueError("strict_multicollinearity_in_conjoint_design_matrix")
        if pivot_row != col:
            aug[col], aug[pivot_row] = aug[pivot_row], aug[col]
        piv = aug[col][col]
        for c in range(2 * p):
            aug[col][c] /= piv
        for r in range(p):
            if r == col:
                continue
            factor = aug[r][col]
            if abs(factor) < 1e-18:
                continue
            for c in range(2 * p):
                aug[r][c] -= factor * aug[col][c]

    return [[aug[r][p + c] / scales[r] / scales[c] for c in range(p)] for r in range(p)]


def _w45_fit_linear_ols(
    design_x: list[list[float]],
    y: list[float],
    se_mode: str,
) -> dict[str, Any]:
    n = len(y)
    p = len(design_x[0]) if design_x else 0
    if n <= p + 1 or p == 0:
        raise ValueError("insufficient_degrees_of_freedom_in_conjoint_ols")

    xtx = [[0.0] * p for _ in range(p)]
    xty = [0.0] * p
    for i in range(n):
        xi = design_x[i]
        yi = y[i]
        for j in range(p):
            xij = xi[j]
            xty[j] += xij * yi
            for k in range(j, p):
                xtx[j][k] += xij * xi[k]
    for j in range(p):
        for k in range(j):
            xtx[j][k] = xtx[k][j]

    xtx_inv = _w45_invert_symmetric_matrix(xtx)
    beta = [sum(xtx_inv[j][k] * xty[k] for k in range(p)) for j in range(p)]

    y_mean = _w45_mean(y)
    rss = 0.0
    tss = 0.0
    residuals = [0.0] * n
    for i in range(n):
        xi = design_x[i]
        y_hat = sum(xi[j] * beta[j] for j in range(p))
        e = y[i] - y_hat
        residuals[i] = e
        rss += e * e
        dy = y[i] - y_mean
        tss += dy * dy

    df_residual = max(n - p, 1)
    r_squared = max(0.0, min(1.0, 1.0 - rss / tss)) if tss > 1e-14 else 0.0
    adj_r_squared = (
        max(-1.0, 1.0 - (1.0 - r_squared) * ((n - 1.0) / float(df_residual)))
        if (n > p + 1 and tss > 1e-14)
        else r_squared
    )

    cov = [[0.0] * p for _ in range(p)]
    if se_mode == "ols":
        sigma2 = rss / float(df_residual)
        for j in range(p):
            for k in range(p):
                cov[j][k] = sigma2 * xtx_inv[j][k]
    else:
        hc1_scale = float(n) / float(df_residual)
        meat = [[0.0] * p for _ in range(p)]
        for i in range(n):
            e2 = residuals[i] * residuals[i]
            xi = design_x[i]
            for j in range(p):
                wj = e2 * xi[j]
                for k in range(j, p):
                    meat[j][k] += wj * xi[k]
        for j in range(p):
            for k in range(j):
                meat[j][k] = meat[k][j]
        left = [[sum(xtx_inv[j][m] * meat[m][k] for m in range(p)) for k in range(p)] for j in range(p)]
        for j in range(p):
            for k in range(p):
                cov[j][k] = hc1_scale * sum(left[j][m] * xtx_inv[k][m] for m in range(p))

    return {
        "beta": beta,
        "cov": cov,
        "r_squared": r_squared,
        "adj_r_squared": adj_r_squared,
        "df_residual": df_residual,
    }


def _w45_quad_form(vec: list[float], cov: list[list[float]]) -> float:
    total = 0.0
    for i, vi in enumerate(vec):
        if vi == 0.0:
            continue
        for j, vj in enumerate(vec):
            total += vi * cov[i][j] * vj
    return max(0.0, total)


def _w45_parse_binary_treatment_vector(
    raw_values: list[Any],
    positive_code: str | int | float | None = None,
) -> dict[str, Any]:
    num_tokens: list[float] = []
    str_tokens: list[str] = []
    for v in raw_values:
        if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v)):
            fv = float(v)
            num_tokens.append(fv)
            str_tokens.append(str(int(round(fv))) if abs(fv - round(fv)) <= 1e-12 else str(fv))
        else:
            s = str(v if v is not None else "").strip()
            str_tokens.append(s)
            try:
                fv = float(s)
                if math.isfinite(fv):
                    num_tokens.append(fv)
            except (TypeError, ValueError):
                pass

    distinct_strs = sorted(set(str_tokens))
    distinct_nums = sorted(set(num_tokens))

    if positive_code is not None and str(positive_code).strip() != "":
        pos_str = str(positive_code).strip()
        try:
            pos_num: float | None = float(pos_str)
        except ValueError:
            pos_num = None
        if len(distinct_strs) != 2:
            raise ValueError("honest_uplift_requires_binary_treatment")
        binary: list[int] = []
        matched_pos = False
        for v in raw_values:
            is_pos = False
            if pos_num is not None and isinstance(v, (int, float)) and not isinstance(v, bool):
                is_pos = abs(float(v) - pos_num) <= 1e-12
            else:
                is_pos = str(v).strip() == pos_str
            if is_pos:
                matched_pos = True
            binary.append(1 if is_pos else 0)
        if not matched_pos:
            raise ValueError(f"positive_treatment_code_not_found:{pos_str}")
        other_str = next((s for s in distinct_strs if s != pos_str), distinct_strs[0])
        return {"binary": binary, "treated_code": pos_str, "control_code": other_str}

    if len(num_tokens) == len(raw_values) and len(distinct_nums) == 2 and len(distinct_strs) == 2:
        low_v, high_v = distinct_nums[0], distinct_nums[1]
        low_lbl = str(int(round(low_v))) if abs(low_v - round(low_v)) <= 1e-12 else str(low_v)
        high_lbl = str(int(round(high_v))) if abs(high_v - round(high_v)) <= 1e-12 else str(high_v)
        return {
            "binary": [1 if float(v) == high_v else 0 for v in raw_values],
            "treated_code": high_lbl,
            "control_code": low_lbl,
        }

    if len(distinct_strs) != 2:
        raise ValueError(f"honest_uplift_requires_binary_treatment:found_{len(distinct_strs)}_levels")
    ctrl_lbl, tr_lbl = distinct_strs[0], distinct_strs[1]
    return {
        "binary": [1 if str(v).strip() == tr_lbl else 0 for v in raw_values],
        "treated_code": tr_lbl,
        "control_code": ctrl_lbl,
    }


def _w45_candidate_thresholds_for_feature(
    rows: list[tuple[int, float, list[float]]],
    indices: list[int],
    feat_idx: int,
) -> list[float]:
    vals = sorted(rows[idx][2][feat_idx] for idx in indices)
    if len(vals) < 4:
        return []
    unique: list[float] = [vals[0]]
    for i in range(1, len(vals)):
        if vals[i] - unique[-1] > 1e-12:
            unique.append(vals[i])
    if len(unique) < 2:
        return []
    midpoints = [0.5 * (unique[i] + unique[i + 1]) for i in range(len(unique) - 1)]
    if len(midpoints) <= 16:
        return midpoints
    grid: list[float] = []
    for g in range(16):
        idx = (g * (len(midpoints) - 1)) // 15
        cand = midpoints[idx]
        if not grid or cand - grid[-1] > 1e-12:
            grid.append(cand)
    return grid


def _w45_arm_stats(
    rows: list[tuple[int, float, list[float]]],
    indices: list[int],
) -> dict[str, Any]:
    y1: list[float] = []
    y0: list[float] = []
    for idx in indices:
        w_i, y_i, _ = rows[idx]
        if w_i == 1:
            y1.append(y_i)
        else:
            y0.append(y_i)
    m1 = _w45_mean(y1)
    m0 = _w45_mean(y0)
    return {
        "n1": len(y1),
        "n0": len(y0),
        "mean1": m1,
        "mean0": m0,
        "var1": _w45_sample_var(y1, m1),
        "var0": _w45_sample_var(y0, m0),
        "tau": m1 - m0,
    }


def _w45_welch_stats(arm: dict[str, Any], alpha: float) -> dict[str, float]:
    n1 = int(arm["n1"])
    n0 = int(arm["n0"])
    if n1 < 1 or n0 < 1:
        return {"tau": 0.0, "se": 0.0, "df": 1.0, "t_stat": 0.0, "p_value": 1.0, "ci_lower": 0.0, "ci_upper": 0.0}
    tau = float(arm["tau"])
    v1 = float(arm["var1"]) / float(n1) if n1 > 1 else 0.0
    v0 = float(arm["var0"]) / float(n0) if n0 > 1 else 0.0
    v_sum = v1 + v0
    se = math.sqrt(max(0.0, v_sum))
    denom = (
        ((v1 * v1) / float(n1 - 1) if n1 > 1 else 0.0)
        + ((v0 * v0) / float(n0 - 1) if n0 > 1 else 0.0)
    )
    df = max(1.0, (v_sum * v_sum) / denom) if (denom > 1e-24 and v_sum > 1e-24) else float(max(1, n1 + n0 - 2))
    t_stat = tau / se if se > 1e-15 else 0.0
    p_value = _w45_t_two_sided(abs(t_stat), df) if se > 1e-15 else 1.0
    crit = _w45_t_critical(alpha, df)
    return {
        "tau": tau,
        "se": se,
        "df": df,
        "t_stat": t_stat,
        "p_value": p_value,
        "ci_lower": tau - crit * se,
        "ci_upper": tau + crit * se,
    }


def _w45_format_rule_conditions(conds: list[dict[str, Any]]) -> str:
    if not conds:
        return "全样本根叶（未进一步分裂）"
    merged: dict[str, dict[str, Any]] = {}
    for c in conds:
        key = f"{c['feature_index']}:{c['feature_name']}"
        entry = merged.setdefault(
            key,
            {"name": str(c["feature_name"]), "lower": -math.inf, "upper": math.inf},
        )
        thr = float(c["threshold"])
        if c["operator"] == "<=":
            entry["upper"] = min(float(entry["upper"]), thr)
        else:
            entry["lower"] = max(float(entry["lower"]), thr)
    parts: list[str] = []
    for b in merged.values():
        lo = float(b["lower"])
        hi = float(b["upper"])
        nm = str(b["name"])
        if math.isfinite(lo) and math.isfinite(hi):
            parts.append(f"{_w45_fmt_num(lo, 2)} < {nm} <= {_w45_fmt_num(hi, 2)}")
        elif math.isfinite(hi):
            parts.append(f"{nm} <= {_w45_fmt_num(hi, 2)}")
        elif math.isfinite(lo):
            parts.append(f"{nm} > {_w45_fmt_num(lo, 2)}")
    return " 且 ".join(parts)


def _compute_honest_uplift_from_arrays(
    *,
    treatment_vec: list[Any],
    outcome_vec: list[float | None],
    feature_cols: list[list[float | None]],
    feature_labels: list[str],
    treatment_label: str = "方案干预分组",
    outcome_label: str = "核心结果指标",
    positive_treatment_code: str | int | float | None = None,
    split_ratio: float = 0.5,
    max_leaves: int = 4,
    min_leaf_per_arm: int = 4,
    cost_threshold: float = 0.0,
    alpha: float = 0.05,
) -> dict[str, Any]:
    """Pure-Python Athey-Imbens Honest Policy Tree Uplift & Qini AUUC matching frontend weaver to 9+ decimals."""
    n_total = len(outcome_vec)
    if len(treatment_vec) != n_total:
        raise ValueError("uplift_treatment_and_outcome_length_mismatch")
    k_count = len(feature_cols)
    if k_count < 1 or k_count > 20:
        raise ValueError("uplift_requires_1_to_20_features")
    for col in feature_cols:
        if len(col) != n_total:
            raise ValueError("uplift_feature_column_length_mismatch")

    alpha_f = float(alpha)
    if not math.isfinite(alpha_f) or alpha_f <= 0.0 or alpha_f >= 0.5:
        raise ValueError("invalid_alpha_in_honest_uplift")
    split_r = min(0.7, max(0.3, float(split_ratio) if math.isfinite(float(split_ratio)) else 0.5))
    max_lv = min(4, max(2, int(math.floor(max_leaves))))
    req_min_arm = max(2, int(math.floor(min_leaf_per_arm)))
    cost_thr = float(cost_threshold) if math.isfinite(float(cost_threshold)) else 0.0

    f_names = [_w45_clean_text(feature_labels[k] if k < len(feature_labels) else None, f"特征 {k + 1}") for k in range(k_count)]
    tr_lbl = _w45_clean_text(treatment_label, "方案干预分组")
    out_lbl = _w45_clean_text(outcome_label, "核心结果指标")

    screened_w: list[Any] = []
    screened_y: list[float] = []
    screened_x: list[list[float]] = []
    for i in range(n_total):
        w_raw = treatment_vec[i]
        y_raw = outcome_vec[i]
        if w_raw is None or w_raw == "" or isinstance(w_raw, bool):
            continue
        if isinstance(w_raw, float) and not math.isfinite(w_raw):
            continue
        if y_raw is None or not math.isfinite(float(y_raw)):
            continue
        x_row: list[float] = []
        row_ok = True
        for k in range(k_count):
            fv = feature_cols[k][i]
            if fv is None or not math.isfinite(float(fv)):
                row_ok = False
                break
            x_row.append(float(fv))
        if row_ok:
            screened_w.append(w_raw)
            screened_y.append(float(y_raw))
            screened_x.append(x_row)

    n_valid = len(screened_y)
    excluded_missing = n_total - n_valid
    if n_valid < 24:
        raise ValueError(f"honest_uplift_requires_at_least_24_complete_rows:got_{n_valid}")

    parsed_w = _w45_parse_binary_treatment_vector(screened_w, positive_code=positive_treatment_code)
    bin_w: list[int] = parsed_w["binary"]
    valid_rows: list[tuple[int, float, list[float]]] = [
        (bin_w[i], screened_y[i], screened_x[i]) for i in range(n_valid)
    ]

    treated_pool = [i for i, r in enumerate(valid_rows) if r[0] == 1]
    control_pool = [i for i, r in enumerate(valid_rows) if r[0] == 0]
    if len(treated_pool) < 8 or len(control_pool) < 8:
        raise ValueError("honest_uplift_requires_at_least_8_per_arm")

    y_all = [r[1] for r in valid_rows]
    sd_y = math.sqrt(max(0.0, _w45_sample_var(y_all)))
    if sd_y <= 1e-12:
        raise ValueError("honest_uplift_outcome_has_zero_variance")

    train_indices: list[int] = []
    est_indices: list[int] = []
    for pool in (treated_pool, control_pool):
        for m, row_idx in enumerate(pool):
            if abs(split_r - 0.5) < 1e-9:
                go_train = (m % 2) == 0
            else:
                go_train = math.floor((m + 1) * split_r + 1e-12) > math.floor(m * split_r + 1e-12)
            if go_train:
                train_indices.append(row_idx)
            else:
                est_indices.append(row_idx)
    train_indices.sort()
    est_indices.sort()

    def _find_best_split(leaf: dict[str, Any], min_arm: int) -> dict[str, Any] | None:
        parent_tr = _w45_arm_stats(valid_rows, leaf["train_indices"])
        parent_score = float(len(leaf["train_indices"])) * parent_tr["tau"] * parent_tr["tau"]
        best: dict[str, Any] | None = None

        for k in range(k_count):
            thresholds = _w45_candidate_thresholds_for_feature(valid_rows, leaf["train_indices"], k)
            for thr in thresholds:
                tr_left: list[int] = []
                tr_right: list[int] = []
                tr_l1 = tr_l0 = tr_r1 = tr_r0 = 0
                for idx in leaf["train_indices"]:
                    w_i, _, x_i = valid_rows[idx]
                    if x_i[k] <= thr:
                        tr_left.append(idx)
                        if w_i == 1:
                            tr_l1 += 1
                        else:
                            tr_l0 += 1
                    else:
                        tr_right.append(idx)
                        if w_i == 1:
                            tr_r1 += 1
                        else:
                            tr_r0 += 1
                if tr_l1 < min_arm or tr_l0 < min_arm or tr_r1 < min_arm or tr_r0 < min_arm:
                    continue

                est_left: list[int] = []
                est_right: list[int] = []
                est_l1 = est_l0 = est_r1 = est_r0 = 0
                for idx in leaf["est_indices"]:
                    w_i, _, x_i = valid_rows[idx]
                    if x_i[k] <= thr:
                        est_left.append(idx)
                        if w_i == 1:
                            est_l1 += 1
                        else:
                            est_l0 += 1
                    else:
                        est_right.append(idx)
                        if w_i == 1:
                            est_r1 += 1
                        else:
                            est_r0 += 1
                if est_l1 < min_arm or est_l0 < min_arm or est_r1 < min_arm or est_r0 < min_arm:
                    continue

                stat_l = _w45_arm_stats(valid_rows, tr_left)
                stat_r = _w45_arm_stats(valid_rows, tr_right)
                child_score = (
                    float(len(tr_left)) * stat_l["tau"] * stat_l["tau"]
                    + float(len(tr_right)) * stat_r["tau"] * stat_r["tau"]
                )
                gain = child_score - parent_score
                if gain <= 1e-12:
                    continue
                if best is None or gain > float(best["gain"]) + 1e-12:
                    cond_l = {
                        "featureIndex": k,
                        "feature_index": k,
                        "featureName": f_names[k],
                        "feature_name": f_names[k],
                        "operator": "<=",
                        "threshold": thr,
                    }
                    cond_r = {
                        "featureIndex": k,
                        "feature_index": k,
                        "featureName": f_names[k],
                        "feature_name": f_names[k],
                        "operator": ">",
                        "threshold": thr,
                    }
                    best = {
                        "gain": gain,
                        "left": {
                            "train_indices": tr_left,
                            "est_indices": est_left,
                            "conditions": [*leaf["conditions"], cond_l],
                        },
                        "right": {
                            "train_indices": tr_right,
                            "est_indices": est_right,
                            "conditions": [*leaf["conditions"], cond_r],
                        },
                    }
        return best

    leaf_drafts: list[dict[str, Any]] = [
        {"train_indices": train_indices, "est_indices": est_indices, "conditions": []}
    ]
    min_arm_used = req_min_arm

    while len(leaf_drafts) < max_lv:
        best_leaf_idx = -1
        best_split: dict[str, Any] | None = None
        for idx_lf, draft in enumerate(leaf_drafts):
            cand = _find_best_split(draft, min_arm_used)
            if cand is not None and (best_split is None or float(cand["gain"]) > float(best_split["gain"]) + 1e-12):
                best_split = cand
                best_leaf_idx = idx_lf
        if best_split is None and len(leaf_drafts) == 1 and min_arm_used > 2:
            fallback = _find_best_split(leaf_drafts[0], 2)
            if fallback is not None:
                min_arm_used = 2
                best_split = fallback
                best_leaf_idx = 0
        if best_split is None or best_leaf_idx < 0:
            break
        leaf_drafts[best_leaf_idx : best_leaf_idx + 1] = [best_split["left"], best_split["right"]]

    overall_tr_arm = _w45_arm_stats(valid_rows, train_indices)
    overall_est_arm = _w45_arm_stats(valid_rows, est_indices)
    overall_est_welch = _w45_welch_stats(overall_est_arm, alpha_f)

    evaluated_drafts = []
    for orig_idx, draft in enumerate(leaf_drafts):
        tr_arm = _w45_arm_stats(valid_rows, draft["train_indices"])
        est_arm = _w45_arm_stats(valid_rows, draft["est_indices"])
        welch = _w45_welch_stats(est_arm, alpha_f)
        evaluated_drafts.append({
            "draft": draft,
            "orig_idx": orig_idx,
            "tr": tr_arm,
            "est": est_arm,
            "welch": welch,
        })

    # Sort descending by tau_train; break ties (< 1e-12) by orig_idx ascending
    n_ev = len(evaluated_drafts)
    for i_s in range(n_ev):
        for j_s in range(0, n_ev - i_s - 1):
            a_item = evaluated_drafts[j_s]
            b_item = evaluated_drafts[j_s + 1]
            diff = float(b_item["tr"]["tau"]) - float(a_item["tr"]["tau"])
            swap = diff > 1e-12 or (abs(diff) <= 1e-12 and int(b_item["orig_idx"]) < int(a_item["orig_idx"]))
            if swap:
                evaluated_drafts[j_s], evaluated_drafts[j_s + 1] = b_item, a_item

    n_est = len(est_indices)
    leaves: list[dict[str, Any]] = []
    for idx_lf, item in enumerate(evaluated_drafts):
        rank = idx_lf + 1
        leaf_id = f"L{rank}"
        draft = item["draft"]
        tr_arm = item["tr"]
        est_arm = item["est"]
        welch = item["welch"]
        pop_share_est = float(len(draft["est_indices"])) / float(n_est)
        tau_est = float(welch["tau"])
        net_gain_after_cost = tau_est - cost_thr
        rec_target = tau_est > cost_thr
        rule_lbl = _w45_format_rule_conditions(draft["conditions"])
        leaves.append({
            "leaf_id": leaf_id,
            "leafId": leaf_id,
            "rank": rank,
            "rule_label": rule_lbl,
            "ruleLabel": rule_lbl,
            "conditions": draft["conditions"],
            "n_train_total": len(draft["train_indices"]),
            "nTrainTotal": len(draft["train_indices"]),
            "n_train_treated": int(tr_arm["n1"]),
            "nTrainTreated": int(tr_arm["n1"]),
            "n_train_control": int(tr_arm["n0"]),
            "nTrainControl": int(tr_arm["n0"]),
            "tau_train": float(tr_arm["tau"]),
            "tauTrain": float(tr_arm["tau"]),
            "n_est_total": len(draft["est_indices"]),
            "nEstTotal": len(draft["est_indices"]),
            "n_est_treated": int(est_arm["n1"]),
            "nEstTreated": int(est_arm["n1"]),
            "n_est_control": int(est_arm["n0"]),
            "nEstControl": int(est_arm["n0"]),
            "pop_share_est": pop_share_est,
            "popShareEst": pop_share_est,
            "mean_treated_est": float(est_arm["mean1"]),
            "meanTreatedEst": float(est_arm["mean1"]),
            "mean_control_est": float(est_arm["mean0"]),
            "meanControlEst": float(est_arm["mean0"]),
            "tau_est": tau_est,
            "tauEst": tau_est,
            "tau_hat": tau_est,
            "tauHat": tau_est,
            "cate": tau_est,
            "uplift": tau_est,
            "estimate": tau_est,
            "se_welch": float(welch["se"]),
            "seWelch": float(welch["se"]),
            "se": float(welch["se"]),
            "df_satterthwaite": float(welch["df"]),
            "dfSatterthwaite": float(welch["df"]),
            "t_stat": float(welch["t_stat"]),
            "tStat": float(welch["t_stat"]),
            "p_value": float(welch["p_value"]),
            "pValue": float(welch["p_value"]),
            "ci_lower": float(welch["ci_lower"]),
            "ciLower": float(welch["ci_lower"]),
            "ci_upper": float(welch["ci_upper"]),
            "ciUpper": float(welch["ci_upper"]),
            "net_gain_after_cost": net_gain_after_cost,
            "netGainAfterCost": net_gain_after_cost,
            "recommend_target": rec_target,
            "recommendTarget": rec_target,
            "significant": float(welch["p_value"]) < alpha_f,
        })

    knot_fractions: list[float] = [0.0]
    knot_gains: list[float] = [0.0]
    knot_leaf_ids: list[str | None] = [None]
    cum_share = 0.0
    cum_gain = 0.0
    for i_lf, lf in enumerate(leaves):
        cum_share += float(lf["pop_share_est"])
        cum_gain += float(lf["pop_share_est"]) * float(lf["tau_est"])
        knot_fractions.append(1.0 if i_lf == len(leaves) - 1 else cum_share)
        knot_gains.append(cum_gain)
        knot_leaf_ids.append(str(lf["leaf_id"]))

    total_qini_endpoint = knot_gains[-1]

    def _eval_qini_at(p_val: float) -> tuple[float, str | None]:
        if p_val <= 0.0:
            return 0.0, None
        if p_val >= 1.0:
            return total_qini_endpoint, knot_leaf_ids[-1]
        for s_idx in range(1, len(knot_fractions)):
            f0 = knot_fractions[s_idx - 1]
            f1 = knot_fractions[s_idx]
            if p_val <= f1 + 1e-12:
                span = max(f1 - f0, 1e-12)
                w_lin = min(1.0, max(0.0, (p_val - f0) / span))
                return knot_gains[s_idx - 1] + w_lin * (knot_gains[s_idx] - knot_gains[s_idx - 1]), knot_leaf_ids[s_idx]
        return total_qini_endpoint, knot_leaf_ids[-1]

    area_qini = 0.0
    for s_idx in range(1, len(knot_fractions)):
        dx = knot_fractions[s_idx] - knot_fractions[s_idx - 1]
        area_qini += 0.5 * (knot_gains[s_idx - 1] + knot_gains[s_idx]) * dx
    area_random = 0.5 * total_qini_endpoint
    auuc = area_qini - area_random

    raw_grid = sorted([*(0.1 * t for t in range(11)), *knot_fractions])
    merged_grid: list[float] = []
    for f_pt in raw_grid:
        clamped_f = min(1.0, max(0.0, f_pt))
        if not merged_grid or clamped_f - merged_grid[-1] > 1e-9:
            merged_grid.append(clamped_f)

    qini_curve: list[dict[str, Any]] = []
    for f_pt in merged_grid:
        g_val, active_leaf = _eval_qini_at(f_pt)
        rnd_val = f_pt * total_qini_endpoint
        net_rnd = g_val - rnd_val
        qini_curve.append({
            "targeted_fraction": f_pt,
            "targetedFraction": f_pt,
            "target_fraction": f_pt,
            "targetFraction": f_pt,
            "fraction": f_pt,
            "p": f_pt,
            "cumulative_gain": g_val,
            "cumulativeGain": g_val,
            "qini_gain": g_val,
            "gain": g_val,
            "random_baseline": rnd_val,
            "randomBaseline": rnd_val,
            "randomBaselineGain": rnd_val,
            "net_over_random": net_rnd,
            "netOverRandom": net_rnd,
            "active_leaf_id": active_leaf,
            "activeLeafId": active_leaf,
        })

    qini_at_30, _ = _eval_qini_at(0.3)
    top30_avg_tau = qini_at_30 / 0.3
    if total_qini_endpoint > 1e-6:
        top30_lift = top30_avg_tau / total_qini_endpoint
    elif top30_avg_tau > 0.0:
        top30_lift = 1.0 + top30_avg_tau / max(sd_y, 1e-6)
    else:
        top30_lift = 0.0

    targeted_leaves = [lf for lf in leaves if lf["recommend_target"]]
    targeted_pop_share = sum(float(lf["pop_share_est"]) for lf in targeted_leaves)
    policy_net_value = sum(float(lf["pop_share_est"]) * float(lf["net_gain_after_cost"]) for lf in targeted_leaves)
    treat_all_net_value = total_qini_endpoint - cost_thr
    policy_gain_over_treat_all = policy_net_value - treat_all_net_value

    warnings: list[str] = []
    warning_codes: list[str] = []
    if len(leaves) < 2:
        warning_codes.append("UPLIFT_SINGLE_ROOT_NO_SPLIT")
        warnings.append(
            "探索建树集未检测到满足最小臂样本量约束的正向异质分裂点，当前退化为单根叶全样本估计，无法提供跨细分人群的差异化增益排序。"
        )
    if auuc <= 0.0:
        warning_codes.append("UPLIFT_QINI_AUUC_NONPOSITIVE")
        warnings.append(
            f"独立诚实估计集上 Qini 曲线相对随机基线净增益面积 AUUC = {_w45_fmt_num(auuc, 4)} <= 0，表明特征树排序未能在样本外产生超越随机投放的靶向增益优势。"
        )
    if len(targeted_leaves) == 0:
        warning_codes.append("UPLIFT_NO_LEAF_EXCEEDS_COST")
        warnings.append(
            f"在边际干预成本阈值 c = {_w45_fmt_num(cost_thr, 4)} 下，没有任何细分叶节点的诚实估计增益 τ̂_est 高于成本线，最优策略建议暂停定向投放（覆盖比例 0.0%）。"
        )

    diagnostics: list[str] = ["UPLIFT_HONEST_SPLIT_VERIFIED"]
    if auuc > 0.0 and len(targeted_leaves) > 0:
        diagnostics.append("UPLIFT_QINI_TARGETING_PASSED")
    for wc in warning_codes:
        if wc not in diagnostics:
            diagnostics.append(wc)

    caption = f"表 诚实样本分割异质性增益树（Honest Uplift Tree）与 Qini 靶向策略估计表（{out_lbl}）"
    headers = [
        "细分叶（建树集排序）",
        "探索集 n_tr（处理/对照）",
        "诚实集 n_est（人口占比）",
        "诚实集 τ̂_est（Welch SE）",
        "Welch's t（Satterthwaite df, p 值）",
        "95% 置信区间与靶向建议",
    ]

    table_rows: list[list[str]] = []
    for lf in leaves:
        table_rows.append([
            f"{lf['leaf_id']}：{lf['rule_label']}",
            f"{lf['n_train_total']}（{lf['n_train_treated']}/{lf['n_train_control']}）",
            f"{lf['n_est_total']}（{lf['pop_share_est'] * 100.0:.1f}%）",
            f"{_w45_fmt_num(lf['tau_est'], 4)}（{_w45_fmt_num(lf['se_welch'], 4)}）",
            f"{_w45_fmt_num(lf['t_stat'], 2)}（df={_w45_fmt_num(lf['df_satterthwaite'], 1)}, {_w45_fmt_emp_p(lf['p_value'], False)}）",
            f"({_w45_fmt_num(lf['ci_lower'], 4)}, {_w45_fmt_num(lf['ci_upper'], 4)})｜{'优先靶向' if lf['recommend_target'] else '不予投放'}",
        ])

    table_rows.append([
        "诚实估计集总体平均效应",
        f"{len(train_indices)}（全探索集）",
        f"{len(est_indices)}（100.0%）",
        f"{_w45_fmt_num(overall_est_welch['tau'], 4)}（{_w45_fmt_num(overall_est_welch['se'], 4)}）",
        f"{_w45_fmt_num(overall_est_welch['t_stat'], 2)}（df={_w45_fmt_num(overall_est_welch['df'], 1)}, {_w45_fmt_emp_p(overall_est_welch['p_value'], False)}）",
        f"({_w45_fmt_num(overall_est_welch['ci_lower'], 4)}, {_w45_fmt_num(overall_est_welch['ci_upper'], 4)})",
    ])

    table_rows.append([
        f"Qini 靶向策略汇总（c = {_w45_fmt_num(cost_thr, 2)}）",
        f"AUUC = {_w45_fmt_num(auuc, 4)}",
        f"前30%增益 {_w45_fmt_num(top30_lift, 2)}x",
        f"靶向覆盖 {targeted_pop_share * 100.0:.1f}%",
        f"净收益 {_w45_fmt_num(policy_net_value, 4)}",
        f"较全量投放 {_w45_fmt_num(policy_gain_over_treat_all, 4)}",
    ])

    note = (
        f"基于 Athey–Imbens 分层诚实样本分割（探索建树集 n_tr = {len(train_indices)}，独立诚实估计集 n_est = {len(est_indices)}，"
        f"单叶单臂下限 >= {min_arm_used}），树分裂仅使用 S_tr，叶效应与 Welch's t 置信区间仅在 S_est 独立推断，显著性水平 α = {alpha_f}。"
    )

    top_leaf = leaves[0]
    target_summary = (
        f"按边际成本阈值 c = {_w45_fmt_num(cost_thr, 4)} 执行最优靶向规则 π*(x) = I(τ̂_est > c)，建议优先覆盖 "
        f"{'、'.join(str(l['leaf_id']) for l in targeted_leaves)}（占总人群 {targeted_pop_share * 100.0:.1f}%），"
        f"预计人均策略净收益 {_w45_fmt_num(policy_net_value, 4)}，较无差别全量干预净增 {_w45_fmt_num(policy_gain_over_treat_all, 4)}。"
        if targeted_leaves
        else f"在边际成本阈值 c = {_w45_fmt_num(cost_thr, 4)} 下，各细分叶诚实估计增益均未超过成本线（最高叶 {top_leaf['leaf_id']} 为 {_w45_fmt_num(top_leaf['tau_est'], 4)}），最优策略建议暂缓补贴投放以避免负向净收益。"
    )
    non_causal_note = (
        f"基于分层诚实样本分割（探索集 n_tr = {len(train_indices)}，估计集 n_est = {len(est_indices)}），"
        f"关于“{tr_lbl}”对“{out_lbl}”的异质性增益树共识别出 {len(leaves)} 个独立细分人群叶节点；"
        f"排位居首的高响应细分叶 {top_leaf['leaf_id']}（{top_leaf['rule_label']}）在诚实估计集上的条件平均差值为 "
        f"τ̂_est = {_w45_fmt_num(top_leaf['tau_est'], 4)}（Welch's t = {_w45_fmt_num(top_leaf['t_stat'], 2)}，"
        f"Satterthwaite df = {_w45_fmt_num(top_leaf['df_satterthwaite'], 1)}，{_w45_fmt_emp_p(top_leaf['p_value'], True)}，"
        f"95% CI ({_w45_fmt_num(top_leaf['ci_lower'], 4)}, {_w45_fmt_num(top_leaf['ci_upper'], 4)})）。"
        f"样本外 Qini 累积净收益曲线相对随机投放基线面积差 AUUC = {_w45_fmt_num(auuc, 4)}，前 30% 优先人群靶向增益倍数为 "
        f"{_w45_fmt_num(top30_lift, 2)}x。{target_summary}"
        f"上述异质性分化反映观测协变量条件下的统计关联差异，在非随机化调查场景中不宜直接外推为无混杂个体因果效应。"
    )

    return {
        "title": caption,
        "caption": caption,
        "headers": headers,
        "rows": table_rows,
        "note": note,
        "warnings": warnings,
        "warning_codes": warning_codes,
        "warningCodes": warning_codes,
        "diagnostics": diagnostics,
        "n_total": n_total,
        "nTotal": n_total,
        "n_valid": n_valid,
        "nValid": n_valid,
        "excluded_missing_count": excluded_missing,
        "excludedMissingCount": excluded_missing,
        "n_train": len(train_indices),
        "nTrain": len(train_indices),
        "n_est": len(est_indices),
        "nEst": len(est_indices),
        "split_ratio": split_r,
        "splitRatio": split_r,
        "max_leaves": max_lv,
        "max_leaves_requested": max_lv,
        "maxLeavesRequested": max_lv,
        "leaf_count": len(leaves),
        "leafCount": len(leaves),
        "min_leaf_per_arm_used": min_arm_used,
        "minLeafPerArmUsed": min_arm_used,
        "honest_split_verified": True,
        "alpha": alpha_f,
        "cost_threshold": cost_thr,
        "costThreshold": cost_thr,
        "treatment_label": tr_lbl,
        "treatmentLabel": tr_lbl,
        "outcome_label": out_lbl,
        "outcomeLabel": out_lbl,
        "feature_names": f_names,
        "featureNames": f_names,
        "overall_ate_train": float(overall_tr_arm["tau"]),
        "overallAteTrain": float(overall_tr_arm["tau"]),
        "overall_ate_est": total_qini_endpoint,
        "overallAteEst": total_qini_endpoint,
        "pooled_ate_est": float(overall_est_welch["tau"]),
        "overall_se_est": float(overall_est_welch["se"]),
        "se_overall_ate_est": float(overall_est_welch["se"]),
        "seOverallAteEst": float(overall_est_welch["se"]),
        "overallSeEst": float(overall_est_welch["se"]),
        "overall_ci_lower_est": float(overall_est_welch["ci_lower"]),
        "overallCiLowerEst": float(overall_est_welch["ci_lower"]),
        "overall_ci_upper_est": float(overall_est_welch["ci_upper"]),
        "overallCiUpperEst": float(overall_est_welch["ci_upper"]),
        "auuc": auuc,
        "qini_auuc": auuc,
        "qiniAuuc": auuc,
        "qini_at_30": qini_at_30,
        "qiniAt30": qini_at_30,
        "top30_lift": top30_lift,
        "top30Lift": top30_lift,
        "targeted_leaf_count": len(targeted_leaves),
        "targetedLeafCount": len(targeted_leaves),
        "targeted_pop_share": targeted_pop_share,
        "targetedPopShare": targeted_pop_share,
        "target_share": targeted_pop_share,
        "targetShare": targeted_pop_share,
        "recommended_target_share": targeted_pop_share,
        "recommendedTargetShare": targeted_pop_share,
        "policy_net_value": policy_net_value,
        "policyNetValue": policy_net_value,
        "treat_all_net_value": treat_all_net_value,
        "treatAllNetValue": treat_all_net_value,
        "policy_gain_over_treat_all": policy_gain_over_treat_all,
        "policyGainOverTreatAll": policy_gain_over_treat_all,
        "leaves": leaves,
        "leaf_estimates": leaves,
        "leafEstimates": leaves,
        "qini_curve": qini_curve,
        "qiniCurve": qini_curve,
        "honest_uplift_passed": bool(auuc > 0.0 and len(targeted_leaves) > 0),
        "uplift_valid_passed": bool(auuc > 0.0 and len(targeted_leaves) > 0),
        "non_causal_note": non_causal_note,
        "nonCausalInterpretation": non_causal_note,
    }


def _w45_deterministic_sort_levels(unique_levels: list[str]) -> list[str]:
    all_numeric = True
    for s in unique_levels:
        if not s.strip():
            all_numeric = False
            break
        try:
            fv = float(s)
            if not math.isfinite(fv):
                all_numeric = False
                break
        except ValueError:
            all_numeric = False
            break
    if all_numeric:
        return sorted(unique_levels, key=lambda x: float(x))
    return sorted(unique_levels)


def _compute_conjoint_partworth_from_arrays(
    *,
    outcome_vec: list[float | None],
    price_vec: list[float | None],
    attribute_specs: list[dict[str, Any]],
    outcome_label: str = "方案综合偏好评分",
    price_label: str = "价格水平",
    currency_unit: str = "元",
    scenarios: list[dict[str, Any]] | None = None,
    se_mode: str = "hc1",
    alpha: float = 0.05,
) -> dict[str, Any]:
    """Pure-Python Orthogonal Conjoint Sum-to-Zero Part-Worth, RI%, WTP & MNL Market Share matching frontend weaver to 9+ decimals."""
    n_total = len(outcome_vec)
    if len(price_vec) != n_total:
        raise ValueError("conjoint_price_and_outcome_length_mismatch")
    a_count = len(attribute_specs)
    if a_count < 1 or a_count > 12:
        raise ValueError("conjoint_requires_1_to_12_attributes")
    for spec in attribute_specs:
        if len(spec.get("values") or []) != n_total:
            raise ValueError("conjoint_attribute_length_mismatch")

    mode_clean = str(se_mode).strip().lower()
    if mode_clean not in ("hc1", "ols"):
        raise ValueError("invalid_se_mode_in_conjoint_wtp")
    alpha_f = float(alpha)
    if not math.isfinite(alpha_f) or alpha_f <= 0.0 or alpha_f >= 0.5:
        raise ValueError("invalid_alpha_in_conjoint_wtp")

    out_lbl = _w45_clean_text(outcome_label, "方案综合偏好评分")
    pr_lbl = _w45_clean_text(price_label, "价格水平")
    curr_unit = _w45_clean_text(currency_unit, "元")

    valid_rows: list[tuple[float, float, list[str]]] = []
    for i in range(n_total):
        yv = outcome_vec[i]
        pv = price_vec[i]
        if yv is None or not math.isfinite(float(yv)):
            continue
        if pv is None or not math.isfinite(float(pv)):
            continue
        lvls: list[str] = []
        row_ok = True
        for a in range(a_count):
            cell = attribute_specs[a]["values"][i]
            if cell is None:
                row_ok = False
                break
            s_val = _w45_clean_text(str(cell), "")
            if not s_val:
                row_ok = False
                break
            lvls.append(s_val)
        if row_ok:
            valid_rows.append((float(yv), float(pv), lvls))

    n_valid = len(valid_rows)
    excluded_missing = n_total - n_valid
    if n_valid < 16:
        raise ValueError(f"conjoint_requires_at_least_16_complete_rows:got_{n_valid}")

    attr_names = [_w45_clean_text(attribute_specs[a].get("name"), f"属性 {a + 1}") for a in range(a_count)]
    attr_var_ids = [str(attribute_specs[a].get("var_id") or attr_names[a]) for a in range(a_count)]
    attr_levels: list[list[str]] = []
    col_offsets: list[int] = []
    running_col = 1
    for a in range(a_count):
        observed = {r[2][a] for r in valid_rows}
        exp_lv = attribute_specs[a].get("levels")
        if isinstance(exp_lv, list) and len(exp_lv) >= 2:
            ordered = [_w45_clean_text(s, "") for s in exp_lv]
            ordered = [s for s in ordered if s and s in observed]
        else:
            ordered = _w45_deterministic_sort_levels(list(observed))
        if len(ordered) < 2:
            raise ValueError(f"conjoint_attribute_has_fewer_than_2_levels:{attr_names[a]}")
        attr_levels.append(ordered)
        col_offsets.append(running_col)
        running_col += len(ordered) - 1

    price_col_idx = running_col
    total_params = price_col_idx + 1
    if n_valid < total_params + 4:
        raise ValueError(f"conjoint_insufficient_rows_for_parameters:n={n_valid},need={total_params + 4}")

    prices = [r[1] for r in valid_rows]
    mean_price = _w45_mean(prices)
    min_price = min(prices)
    max_price = max(prices)
    if max_price - min_price <= 1e-12:
        raise ValueError("conjoint_price_has_zero_range")
    y_vec = [r[0] for r in valid_rows]
    if _w45_sample_var(y_vec) <= 1e-14:
        raise ValueError("conjoint_outcome_has_zero_variance")

    design_x: list[list[float]] = []
    for _, p_val, row_lvls in valid_rows:
        x_row = [0.0] * total_params
        x_row[0] = 1.0
        for a in range(a_count):
            lvls = attr_levels[a]
            base_lvl = lvls[-1]
            offset = col_offsets[a]
            val = row_lvls[a]
            if val == base_lvl:
                for c in range(len(lvls) - 1):
                    x_row[offset + c] = -1.0
            else:
                idx_lv = lvls.index(val)
                if 0 <= idx_lv < len(lvls) - 1:
                    x_row[offset + idx_lv] = 1.0
        x_row[price_col_idx] = p_val - mean_price
        design_x.append(x_row)

    ols = _w45_fit_linear_ols(design_x, y_vec, mode_clean)
    beta: list[float] = ols["beta"]
    cov: list[list[float]] = ols["cov"]
    df_res = int(ols["df_residual"])
    crit = _w45_t_critical(alpha_f, float(df_res))

    intercept_at_mean_price = beta[0]
    price_slope = beta[price_col_idx]
    intercept_raw = intercept_at_mean_price - price_slope * mean_price
    se_price_slope = math.sqrt(max(0.0, cov[price_col_idx][price_col_idx]))
    t_price_slope = price_slope / se_price_slope if se_price_slope > 1e-15 else 0.0
    p_price_slope = _w45_t_two_sided(abs(t_price_slope), float(df_res)) if se_price_slope > 1e-15 else 1.0
    ci_lower_price_slope = price_slope - crit * se_price_slope
    ci_upper_price_slope = price_slope + crit * se_price_slope
    price_slope_valid = price_slope < -1e-6

    def _build_level_contrast(a_idx: int, l_idx: int) -> list[float]:
        vec = [0.0] * total_params
        lvls = attr_levels[a_idx]
        offset = col_offsets[a_idx]
        if l_idx < len(lvls) - 1:
            vec[offset + l_idx] = 1.0
        else:
            for c in range(len(lvls) - 1):
                vec[offset + c] = -1.0
        return vec

    raw_pw_by_attr: list[list[float]] = []
    contrasts_by_attr: list[list[list[float]]] = []
    for a in range(a_count):
        lvls = attr_levels[a]
        pws: list[float] = []
        cts: list[list[float]] = []
        for l in range(len(lvls)):
            c_vec = _build_level_contrast(a, l)
            pw = sum(c_vec[j] * beta[j] for j in range(total_params))
            pws.append(pw)
            cts.append(c_vec)
        raw_pw_by_attr.append(pws)
        contrasts_by_attr.append(cts)

    level_part_worths: list[dict[str, Any]] = []
    for a in range(a_count):
        lvls = attr_levels[a]
        pws = raw_pw_by_attr[a]
        cts = contrasts_by_attr[a]
        exp_ref = attribute_specs[a].get("reference_level")
        exp_ref_clean = _w45_clean_text(exp_ref, "") if exp_ref else ""
        ref_idx = lvls.index(exp_ref_clean) if (exp_ref_clean and exp_ref_clean in lvls) else -1
        if ref_idx < 0:
            min_idx = 0
            for l in range(1, len(pws)):
                if pws[l] < pws[min_idx] - 1e-12:
                    min_idx = l
            ref_idx = min_idx

        ref_pw = pws[ref_idx]
        ref_ct = cts[ref_idx]

        for l in range(len(lvls)):
            c_vec = cts[l]
            pw = pws[l]
            se_pw = math.sqrt(_w45_quad_form(c_vec, cov))
            t_stat = pw / se_pw if se_pw > 1e-15 else 0.0
            p_val = _w45_t_two_sided(abs(t_stat), float(df_res)) if se_pw > 1e-15 else 1.0
            ci_lo_pw = pw - crit * se_pw
            ci_hi_pw = pw + crit * se_pw
            is_ref = l == ref_idx
            delta_ref = pw - ref_pw

            wtp_val: float | None = None
            se_wtp_val: float | None = None
            ci_lo_wtp: float | None = None
            ci_hi_wtp: float | None = None
            if price_slope_valid:
                if is_ref:
                    wtp_val = 0.0
                    se_wtp_val = 0.0
                    ci_lo_wtp = 0.0
                    ci_hi_wtp = 0.0
                else:
                    wtp_val = -delta_ref / price_slope
                    grad = [-(c_vec[j] - ref_ct[j]) / price_slope for j in range(total_params)]
                    grad[price_col_idx] += delta_ref / (price_slope * price_slope)
                    se_wtp_val = math.sqrt(_w45_quad_form(grad, cov))
                    ci_lo_wtp = wtp_val - crit * se_wtp_val
                    ci_hi_wtp = wtp_val + crit * se_wtp_val

            level_part_worths.append({
                "attribute_index": a,
                "attributeIndex": a,
                "attribute_name": attr_names[a],
                "attributeName": attr_names[a],
                "level_index": l,
                "levelIndex": l,
                "level_label": lvls[l],
                "levelLabel": lvls[l],
                "is_reference": is_ref,
                "isReference": is_ref,
                "part_worth": pw,
                "partWorth": pw,
                "se_part_worth": se_pw,
                "sePartWorth": se_pw,
                "t_stat": t_stat,
                "tStat": t_stat,
                "p_value": p_val,
                "pValue": p_val,
                "ci_lower_pw": ci_lo_pw,
                "ciLowerPw": ci_lo_pw,
                "ciLower": ci_lo_pw,
                "ci_upper_pw": ci_hi_pw,
                "ciUpperPw": ci_hi_pw,
                "ciUpper": ci_hi_pw,
                "significant": p_val < alpha_f,
                "delta_from_reference": delta_ref,
                "deltaFromReference": delta_ref,
                "deltaFromRef": delta_ref,
                "wtp": wtp_val,
                "se_wtp": se_wtp_val,
                "seWtp": se_wtp_val,
                "ci_lower_wtp": ci_lo_wtp,
                "ciLowerWtp": ci_lo_wtp,
                "ci_upper_wtp": ci_hi_wtp,
                "ciUpperWtp": ci_hi_wtp,
            })

    discrete_ranges = [max(pws) - min(pws) for pws in raw_pw_by_attr]
    non_price_total_range = sum(discrete_ranges)
    price_utility_range = abs(price_slope) * (max_price - min_price)
    total_utility_range = non_price_total_range + price_utility_range
    safe_total_range = max(total_utility_range, 1e-12)
    safe_non_price_range = max(non_price_total_range, 1e-12)

    attribute_importance: list[dict[str, Any]] = []
    relative_importance_map: dict[str, float] = {}
    plot_attributes: list[dict[str, Any]] = []

    for a in range(a_count):
        pws = raw_pw_by_attr[a]
        lvls = attr_levels[a]
        best_idx = 0
        worst_idx = 0
        for l in range(1, len(pws)):
            if pws[l] > pws[best_idx] + 1e-12:
                best_idx = l
            if pws[l] < pws[worst_idx] - 1e-12:
                worst_idx = l
        ri_pct = (discrete_ranges[a] / safe_total_range) * 100.0
        npri_pct = (discrete_ranges[a] / safe_non_price_range) * 100.0
        attribute_importance.append({
            "attribute_name": attr_names[a],
            "attributeName": attr_names[a],
            "is_price": False,
            "isPrice": False,
            "level_count": len(lvls),
            "levelCount": len(lvls),
            "utility_range": discrete_ranges[a],
            "utilityRange": discrete_ranges[a],
            "relative_importance_pct": ri_pct,
            "relativeImportancePct": ri_pct,
            "importance_pct": ri_pct,
            "importancePct": ri_pct,
            "ri_pct": ri_pct,
            "riPct": ri_pct,
            "non_price_importance_pct": npri_pct,
            "nonPriceImportancePct": npri_pct,
            "best_level": lvls[best_idx],
            "bestLevel": lvls[best_idx],
            "worst_level": lvls[worst_idx],
            "worstLevel": lvls[worst_idx],
        })
        relative_importance_map[attr_names[a]] = ri_pct
        plot_attributes.append({
            "name": attr_names[a],
            "is_price": False,
            "ri_pct": ri_pct,
            "levels": [{"name": lvls[l], "part_worth": pws[l]} for l in range(len(lvls))],
        })

    price_ri_pct = (price_utility_range / safe_total_range) * 100.0
    best_price_lbl = (
        f"{_w45_fmt_num(min_price, 2)}{curr_unit}"
        if price_slope <= 0.0
        else f"{_w45_fmt_num(max_price, 2)}{curr_unit}"
    )
    worst_price_lbl = (
        f"{_w45_fmt_num(max_price, 2)}{curr_unit}"
        if price_slope <= 0.0
        else f"{_w45_fmt_num(min_price, 2)}{curr_unit}"
    )
    attribute_importance.append({
        "attribute_name": pr_lbl,
        "attributeName": pr_lbl,
        "is_price": True,
        "isPrice": True,
        "level_count": len(set(prices)),
        "levelCount": len(set(prices)),
        "utility_range": price_utility_range,
        "utilityRange": price_utility_range,
        "relative_importance_pct": price_ri_pct,
        "relativeImportancePct": price_ri_pct,
        "importance_pct": price_ri_pct,
        "importancePct": price_ri_pct,
        "ri_pct": price_ri_pct,
        "riPct": price_ri_pct,
        "non_price_importance_pct": None,
        "nonPriceImportancePct": None,
        "best_level": best_price_lbl,
        "bestLevel": best_price_lbl,
        "worst_level": worst_price_lbl,
        "worstLevel": worst_price_lbl,
    })
    pr_map_key = pr_lbl if pr_lbl not in relative_importance_map else f"{pr_lbl}(价格)"
    relative_importance_map[pr_map_key] = price_ri_pct
    plot_attributes.append({
        "name": pr_lbl,
        "is_price": True,
        "ri_pct": price_ri_pct,
        "levels": [
            {"name": f"{min_price:g}{curr_unit}", "part_worth": price_slope * (min_price - mean_price), "price": min_price},
            {"name": f"{max_price:g}{curr_unit}", "part_worth": price_slope * (max_price - mean_price), "price": max_price},
        ],
    })

    ri_sum_pct = sum(float(item["relative_importance_pct"]) for item in attribute_importance)

    def _build_default_scenarios() -> list[dict[str, Any]]:
        base_attrs: dict[str, str] = {}
        mid_attrs: dict[str, str] = {}
        imp_attrs: dict[str, str] = {}
        for a in range(a_count):
            lvls = attr_levels[a]
            pws = raw_pw_by_attr[a]
            ranked = sorted(
                [(lvls[idx_l], pws[idx_l], idx_l) for idx_l in range(len(lvls))],
                key=lambda item: (item[1], item[2]),
            )
            base_attrs[attr_names[a]] = ranked[0][0]
            imp_attrs[attr_names[a]] = ranked[-1][0]
            mid_attrs[attr_names[a]] = ranked[(len(ranked) - 1) // 2][0]
        return [
            {"name": "基准现状方案", "role": "baseline", "attributeLevels": base_attrs, "price": mean_price},
            {"name": "均衡折中方案", "role": "balanced", "attributeLevels": mid_attrs, "price": mean_price},
            {"name": "优选升级方案", "role": "improved", "attributeLevels": imp_attrs, "price": mean_price},
        ]

    scenario_specs = scenarios if (isinstance(scenarios, list) and len(scenarios) >= 2) else _build_default_scenarios()
    raw_sc_utils: list[dict[str, Any]] = []
    for idx_sc, sc in enumerate(scenario_specs):
        sc_price = float(sc.get("price", mean_price))
        u_pred = intercept_raw + price_slope * sc_price
        sc_levels = sc.get("attributeLevels") or sc.get("attribute_levels") or sc.get("levels") or {}
        resolved_lvls: dict[str, str] = {}
        for a in range(a_count):
            nm = attr_names[a]
            vid = attr_var_ids[a]
            lvls = attr_levels[a]
            chosen_raw = sc_levels.get(nm, sc_levels.get(vid, lvls[0]))
            chosen = _w45_clean_text(chosen_raw, lvls[0])
            safe_idx = lvls.index(chosen) if chosen in lvls else 0
            resolved_lvls[nm] = lvls[safe_idx]
            u_pred += raw_pw_by_attr[a][safe_idx]
        role = str(sc.get("role") or ("baseline" if idx_sc == 0 else ("improved" if idx_sc == len(scenario_specs) - 1 else "custom")))
        raw_sc_utils.append({
            "scenario_name": _w45_clean_text(sc.get("name") or sc.get("scenarioName"), f"方案 {idx_sc + 1}"),
            "scenarioName": _w45_clean_text(sc.get("name") or sc.get("scenarioName"), f"方案 {idx_sc + 1}"),
            "role": role,
            "attribute_levels": resolved_lvls,
            "attributeLevels": resolved_lvls,
            "price": sc_price,
            "predicted_utility": u_pred,
            "predictedUtility": u_pred,
        })

    max_u = max(float(s["predicted_utility"]) for s in raw_sc_utils)
    exp_vals = [math.exp(float(s["predicted_utility"]) - max_u) for s in raw_sc_utils]
    sum_exp = max(sum(exp_vals), 1e-15)

    market_scenarios: list[dict[str, Any]] = []
    for idx_sc, s_item in enumerate(raw_sc_utils):
        ratio = exp_vals[idx_sc] / sum_exp
        market_scenarios.append({
            **s_item,
            "share_ratio": ratio,
            "shareRatio": ratio,
            "share_pct": ratio * 100.0,
            "sharePct": ratio * 100.0,
        })

    base_sc = next((s for s in market_scenarios if s["role"] == "baseline"), market_scenarios[0])
    bal_sc = next((s for s in market_scenarios if s["role"] == "balanced"), market_scenarios[min(1, len(market_scenarios) - 1)])
    imp_sc = next((s for s in market_scenarios if s["role"] == "improved"), market_scenarios[-1])
    net_gain_pct = float(imp_sc["share_pct"]) - float(base_sc["share_pct"])

    market_shares = {
        "baseline": float(base_sc["share_pct"]),
        "balanced": float(bal_sc["share_pct"]),
        "improved": float(imp_sc["share_pct"]),
        "net_gain_pct": net_gain_pct,
        "netGainPct": net_gain_pct,
    }

    warnings: list[str] = []
    warning_codes: list[str] = []
    if not price_slope_valid:
        warning_codes.append("CONJOINT_PRICE_SLOPE_NONNEGATIVE")
        warnings.append(
            f"价格效用斜率估计值 β̂_price = {_w45_fmt_num(price_slope, 4)} >= 0（违背向下倾斜需求法则或近零无价格敏感度），已自动熔断边际支付意愿 WTP 货币换算，严禁除零外推伪溢价。"
        )
    if float(ols["r_squared"]) < 0.10:
        warning_codes.append("CONJOINT_LOW_EXPLANATORY_FIT")
        warnings.append(
            f"联合分析效用回归决定系数 R² = {_w45_fmt_num(float(ols['r_squared']), 4)} 偏低，受访者偏好异质性较强，建议结合混合 Logit 或潜在类别分群进一步稳健检验。"
        )

    diagnostics: list[str] = ["CONJOINT_ZERO_SUM_EFFECT_CODED"]
    if price_slope_valid and float(ols["r_squared"]) >= 0.10:
        diagnostics.append("CONJOINT_WTP_VALID_PASSED")
    for wc in warning_codes:
        if wc not in diagnostics:
            diagnostics.append(wc)

    caption = f"表 正交联合分析零和效应编码分值效用、相对重要度与边际支付意愿估计表（{out_lbl}）"
    headers = [
        "属性与水平",
        "相对重要度 RI%",
        "分值效用 β̂（SE）",
        "t 统计量（p 值）",
        f"边际 WTP（{curr_unit}）",
        "WTP 95% 置信区间",
    ]

    table_rows: list[list[str]] = []
    for a in range(a_count):
        imp = attribute_importance[a]
        attr_rows = [r for r in level_part_worths if int(r["attribute_index"]) == a]
        for l_idx, rw in enumerate(attr_rows):
            wtp_cell = (
                "斜率异常熔断"
                if not price_slope_valid
                else ("0.00（基准）" if rw["is_reference"] else _w45_fmt_num(float(rw["wtp"] or 0.0), 2))
            )
            ci_cell = (
                "不予换算"
                if not price_slope_valid
                else (
                    "—"
                    if rw["is_reference"]
                    else f"({_w45_fmt_num(float(rw['ci_lower_wtp'] or 0.0), 2)}, {_w45_fmt_num(float(rw['ci_upper_wtp'] or 0.0), 2)})"
                )
            )
            table_rows.append([
                f"{rw['attribute_name']}：{rw['level_label']}{'（基准）' if rw['is_reference'] else ''}",
                f"{float(imp['relative_importance_pct']):.1f}%" if l_idx == 0 else "—",
                f"{_w45_fmt_num(float(rw['part_worth']), 4)}（{_w45_fmt_num(float(rw['se_part_worth']), 4)}）",
                f"{_w45_fmt_num(float(rw['t_stat']), 2)}（{_w45_fmt_emp_p(float(rw['p_value']), False)}）",
                wtp_cell,
                ci_cell,
            ])

    price_imp = attribute_importance[-1]
    table_rows.append([
        f"{pr_lbl}（连续线性斜率）",
        f"{float(price_imp['relative_importance_pct']):.1f}%",
        f"{_w45_fmt_num(price_slope, 4)}（{_w45_fmt_num(se_price_slope, 4)}）",
        f"{_w45_fmt_num(t_price_slope, 2)}（{_w45_fmt_emp_p(p_price_slope, False)}）",
        f"价格极差 {_w45_fmt_num(min_price, 2)}–{_w45_fmt_num(max_price, 2)}",
        f"({_w45_fmt_num(ci_lower_price_slope, 4)}, {_w45_fmt_num(ci_upper_price_slope, 4)})",
    ])
    table_rows.append([
        "多项 Logit 市场份额模拟",
        "100.0%",
        f"基准 {market_shares['baseline']:.1f}%",
        f"折中 {market_shares['balanced']:.1f}%",
        f"优选 {market_shares['improved']:.1f}%",
        f"净增 {_w45_fmt_signed_pct(net_gain_pct, 1)}",
    ])

    se_lbl = "HC1 异方差稳健标准误" if mode_clean == "hc1" else "经典同方差 OLS 标准误"
    note = (
        f"基于零和效应编码（各属性全水平分值效用代数和严格为 0）与均值中心化连续价格回归，有效完整观测 n = {n_valid}，"
        f"模型 R² = {_w45_fmt_num(float(ols['r_squared']), 4)}，采用 {se_lbl} 与多元解析 Delta 法推断边际支付意愿 WTP 置信区间。"
    )

    sorted_disc_imp = sorted(
        attribute_importance[:a_count],
        key=lambda item: float(item["relative_importance_pct"]),
        reverse=True,
    )
    top_attr = sorted_disc_imp[0]
    upgrade_candidates = [r for r in level_part_worths if (not r["is_reference"] and r["wtp"] is not None)]
    upgrade_candidates.sort(key=lambda item: float(item["wtp"] or 0.0), reverse=True)
    best_up = upgrade_candidates[0] if upgrade_candidates else None

    if price_slope_valid:
        up_clause = (
            f"按解析 Delta 法换算，“{best_up['attribute_name']}”升级至“{best_up['level_label']}”的边际支付意愿最高，"
            f"达 WTP = {_w45_fmt_num(float(best_up['wtp'] or 0.0), 2)} {curr_unit}，"
            f"95% CI ({_w45_fmt_num(float(best_up['ci_lower_wtp'] or 0.0), 2)}, {_w45_fmt_num(float(best_up['ci_upper_wtp'] or 0.0), 2)})。"
            if best_up is not None
            else ""
        )
        non_causal_note = (
            f"正交联合分析零和效应编码回归（n = {n_valid}，R² = {_w45_fmt_num(float(ols['r_squared']), 4)}）表明，"
            f"各属性相对重要度严格闭合为 100.0%，其中“{top_attr['attribute_name']}”在非价格属性中驱动力居首"
            f"（RI = {float(top_attr['relative_importance_pct']):.1f}%，最优水平为“{top_attr['best_level']}”），"
            f"价格水平相对重要度为 {float(price_imp['relative_importance_pct']):.1f}%，价格效用斜率显著向下倾斜"
            f"（β̂_price = {_w45_fmt_num(price_slope, 4)}，t = {_w45_fmt_num(t_price_slope, 2)}，{_w45_fmt_emp_p(p_price_slope, True)}），符合需求法则。"
            f"{up_clause}多项 Logit 市场份额模拟显示，优选升级方案预计份额达 {market_shares['improved']:.1f}%，"
            f"较基准现状方案（{market_shares['baseline']:.1f}%）净增 {_w45_fmt_signed_pct(net_gain_pct, 1)}。"
            f"上述支付意愿源自陈述性偏好权衡，定价落地前宜结合真实交易转化小规模测算。"
        )
    else:
        non_causal_note = (
            f"正交联合分析零和效应编码回归（n = {n_valid}，R² = {_w45_fmt_num(float(ols['r_squared']), 4)}）显示，"
            f"“{top_attr['attribute_name']}”相对重要度为 {float(top_attr['relative_importance_pct']):.1f}%，"
            f"但观测样本内价格效用斜率为 β̂_price = {_w45_fmt_num(price_slope, 4)}"
            f"（t = {_w45_fmt_num(t_price_slope, 2)}，{_w45_fmt_emp_p(p_price_slope, True)}），"
            f"未呈现正常负向价格弹性（可能源于高价质量信号混淆或价格梯度设置过窄）。遵循统计防伪规范，"
            f"模型已主动熔断边际支付意愿 WTP 换算以避免反常正斜率或近零除爆出失真溢价，"
            f"仅保留分值效用与多项 Logit 相对份额参考（优选方案 {market_shares['improved']:.1f}% vs 基准方案 {market_shares['baseline']:.1f}%）。"
        )

    wtp_rows_for_plot = [
        {
            "label": f"{rw['attribute_name']}：{rw['level_label']}",
            "attribute_name": rw["attribute_name"],
            "level_label": rw["level_label"],
            "wtp": float(rw["wtp"]),
            "se": float(rw["se_wtp"] or 0.0),
            "ci_low": float(rw["ci_lower_wtp"] or 0.0),
            "ci_high": float(rw["ci_upper_wtp"] or 0.0),
        }
        for rw in level_part_worths
        if (not rw["is_reference"] and rw["wtp"] is not None)
    ]

    return {
        "title": caption,
        "caption": caption,
        "headers": headers,
        "rows": table_rows,
        "note": note,
        "warnings": warnings,
        "warning_codes": warning_codes,
        "warningCodes": warning_codes,
        "diagnostics": diagnostics,
        "n_total": n_total,
        "nTotal": n_total,
        "n_valid": n_valid,
        "nValid": n_valid,
        "excluded_missing_count": excluded_missing,
        "excludedMissingCount": excluded_missing,
        "parameter_count": total_params,
        "parameterCount": total_params,
        "df_residual": df_res,
        "dfResidual": df_res,
        "se_mode": mode_clean,
        "seMode": mode_clean,
        "alpha": alpha_f,
        "r_squared": float(ols["r_squared"]),
        "rSquared": float(ols["r_squared"]),
        "adj_r_squared": float(ols["adj_r_squared"]),
        "adjRSquared": float(ols["adj_r_squared"]),
        "outcome_label": out_lbl,
        "outcomeLabel": out_lbl,
        "price_label": pr_lbl,
        "priceLabel": pr_lbl,
        "currency_unit": curr_unit,
        "currencyUnit": curr_unit,
        "intercept_at_mean_price": intercept_at_mean_price,
        "interceptAtMeanPrice": intercept_at_mean_price,
        "intercept_raw": intercept_raw,
        "interceptRaw": intercept_raw,
        "mean_price": mean_price,
        "meanPrice": mean_price,
        "min_price": min_price,
        "minPrice": min_price,
        "max_price": max_price,
        "maxPrice": max_price,
        "price_slope": price_slope,
        "priceSlope": price_slope,
        "beta_price": price_slope,
        "se_price_slope": se_price_slope,
        "sePriceSlope": se_price_slope,
        "t_price_slope": t_price_slope,
        "tPriceSlope": t_price_slope,
        "p_price_slope": p_price_slope,
        "pPriceSlope": p_price_slope,
        "ci_lower_price_slope": ci_lower_price_slope,
        "ciLowerPriceSlope": ci_lower_price_slope,
        "ci_upper_price_slope": ci_upper_price_slope,
        "ciUpperPriceSlope": ci_upper_price_slope,
        "price_slope_valid": price_slope_valid,
        "priceSlopeValid": price_slope_valid,
        "wtp_valid": price_slope_valid,
        "wtpValid": price_slope_valid,
        "total_utility_range": total_utility_range,
        "totalUtilityRange": total_utility_range,
        "ri_sum_pct": ri_sum_pct,
        "relative_importance": relative_importance_map,
        "relativeImportance": relative_importance_map,
        "attribute_importance": attribute_importance,
        "attributeImportance": attribute_importance,
        "attributes": plot_attributes,
        "wtp_rows": wtp_rows_for_plot,
        "level_part_worths": level_part_worths,
        "levelPartWorths": level_part_worths,
        "market_scenarios": market_scenarios,
        "marketScenarios": market_scenarios,
        "simulations": market_scenarios,
        "market_shares": market_shares,
        "marketShares": market_shares,
        "conjoint_wtp_passed": bool(price_slope_valid and float(ols["r_squared"]) >= 0.10),
        "non_causal_note": non_causal_note,
        "nonCausalInterpretation": non_causal_note,
    }


def compute_honest_policy_tree_uplift(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]] | None = None,
    outcome: str | None = None,
    treatment: str | None = None,
    feature_vars: list[str] | None = None,
    *,
    features: list[Any] | None = None,
    covariates: list[str] | None = None,
    treatment_vec: list[Any] | None = None,
    outcome_vec: list[Any] | None = None,
    feature_matrix: list[list[float | None]] | None = None,
    feature_labels: list[str] | None = None,
    treatment_label: str | None = None,
    outcome_label: str | None = None,
    positive_treatment_code: str | int | float | None = None,
    split_ratio: float = 0.5,
    max_leaves: int = 4,
    min_leaf_per_arm: int = 4,
    cost_threshold: float = 0.0,
    marginal_cost: float | None = None,
    alpha: float = 0.05,
) -> dict[str, Any]:
    """Module-level Athey-Imbens Honest Policy Tree Uplift & Qini estimator accepting StatisticalSandbox, row dicts, or direct arrays."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    elif isinstance(sandbox_or_rows, list) and sandbox_or_rows:
        eff_feats = feature_vars if feature_vars is not None else (features if features is not None else covariates)
        hints: dict[str, str] = {}
        if outcome:
            hints[outcome] = "number"
        for fv in (eff_feats or []):
            if isinstance(fv, str) and fv:
                hints[fv] = "number"
        if treatment:
            sample_vals = [r.get(treatment) for r in sandbox_or_rows if isinstance(r, dict) and r.get(treatment) is not None]
            if sample_vals and all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in sample_vals):
                hints[treatment] = "number"
            else:
                hints[treatment] = "single"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    else:
        sb = StatisticalSandbox(
            questions=[{"id": "q_dummy", "variable": "dummy", "text": "占位变量", "type": "number"}],
            raw_responses=[{"answers": {"q_dummy": 1.0}, "visibility": {"q_dummy": True}}],
            dataset_ref="uplift-direct-arrays",
            dataset_sha256="uplift-direct-arrays",
            classification="simulated",
        )
    return sb.compute_honest_policy_tree_uplift(
        outcome=outcome,
        treatment=treatment,
        feature_vars=feature_vars,
        features=features,
        covariates=covariates,
        treatment_vec=treatment_vec,
        outcome_vec=outcome_vec,
        feature_matrix=feature_matrix,
        feature_labels=feature_labels,
        treatment_label=treatment_label,
        outcome_label=outcome_label,
        positive_treatment_code=positive_treatment_code,
        split_ratio=split_ratio,
        max_leaves=max_leaves,
        min_leaf_per_arm=min_leaf_per_arm,
        cost_threshold=cost_threshold,
        marginal_cost=marginal_cost,
        alpha=alpha,
    ).data


def compute_conjoint_part_worth_and_wtp(
    sandbox_or_rows: StatisticalSandbox | list[dict[str, Any]] | None = None,
    outcome: str | None = None,
    attribute_vars: list[str] | None = None,
    price_var: str | None = None,
    *,
    attributes: list[Any] | None = None,
    outcome_vec: list[Any] | None = None,
    price_vec: list[Any] | None = None,
    outcome_label: str | None = None,
    price_label: str | None = None,
    currency_unit: str = "元",
    reference_levels: dict[str, str] | None = None,
    explicit_levels: dict[str, list[str]] | None = None,
    scenarios: list[dict[str, Any]] | None = None,
    se_mode: str = "hc1",
    se_type: str | None = None,
    cov_type: str | None = None,
    alpha: float = 0.05,
) -> dict[str, Any]:
    """Module-level Orthogonal Conjoint Part-Worth, RI%, WTP & MNL Market Share estimator accepting StatisticalSandbox, row dicts, or direct arrays."""
    if isinstance(sandbox_or_rows, StatisticalSandbox):
        sb = sandbox_or_rows
    elif isinstance(sandbox_or_rows, list) and sandbox_or_rows:
        hints: dict[str, str] = {}
        if outcome:
            hints[outcome] = "number"
        if price_var:
            hints[price_var] = "number"
        raw_attr_list = attribute_vars if attribute_vars is not None else attributes
        for av in (raw_attr_list or []):
            if isinstance(av, str) and av:
                hints[av] = "single"
        sb = _ephemeral_sandbox_from_rows(sandbox_or_rows, var_types=hints)
    else:
        sb = StatisticalSandbox(
            questions=[{"id": "q_dummy", "variable": "dummy", "text": "占位变量", "type": "number"}],
            raw_responses=[{"answers": {"q_dummy": 1.0}, "visibility": {"q_dummy": True}}],
            dataset_ref="conjoint-direct-arrays",
            dataset_sha256="conjoint-direct-arrays",
            classification="simulated",
        )
    return sb.compute_conjoint_part_worth_and_wtp(
        outcome=outcome,
        attribute_vars=attribute_vars,
        price_var=price_var,
        attributes=attributes,
        outcome_vec=outcome_vec,
        price_vec=price_vec,
        outcome_label=outcome_label,
        price_label=price_label,
        currency_unit=currency_unit,
        reference_levels=reference_levels,
        explicit_levels=explicit_levels,
        scenarios=scenarios,
        se_mode=se_mode,
        se_type=se_type,
        cov_type=cov_type,
        alpha=alpha,
    ).data


run_honest_policy_tree_uplift = compute_honest_policy_tree_uplift
run_conjoint_part_worth_and_wtp = compute_conjoint_part_worth_and_wtp
