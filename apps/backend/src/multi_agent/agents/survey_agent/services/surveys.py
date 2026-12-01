"""Frozen questionnaires and bounded, version-bound collection. No model calls or scoring."""
import csv
import io
import math
import re
from datetime import timezone


from shared.errors import ApiError
from shared.contracts import canonical, fingerprint, object_fields, text
from shared.questionnaire import questionnaire
from infrastructure.database.models import now

MAX_RESPONSES = 5000
DEFAULT_PER_IP_LIMIT = 10
MAX_DURATION_MS = 86_400_000
SPEEDER_THRESHOLD_MS = 15_000
MAX_QUOTA_RULES = 40
FIELDWORK_TELEMETRY_SCHEMA = "SurveyFieldworkTelemetry/v1"
MAX_ANSWER_BYTES = 2 * 1024 * 1024
MAX_REQUEST_BYTES = 64 * 1024
MAX_DATASET_BYTES = 16 * 1024 * 1024
PUBLIC_QUESTION_FIELDS = ("id", "text", "type", "required", "choices", "min", "max", "minLabel", "maxLabel", "condition")
_FORBIDDEN_BRACKET_RE = re.compile(r"[【】「」『』{}]")
_ATTENTION_DIRECTIVE_RE = re.compile(r"(?:本题|此题|质控题|注意力检验|请直接)\s*请?\s*选择\s*[“\"']?([^”\"'，,。；;\s]{1,32})[”\"']?")


def iso(value):
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def publishable_design(value):
    design = questionnaire(value)

    def require(condition):
        if not condition:
            raise ApiError(422, "invalid_survey", "请补全问卷标题、调查说明，并修正题目与跳题配置后发布。")

    require(design["title"].strip() and design["introduction"].strip() and design["questions"])
    variables, previous = set(), {}
    for q in design["questions"]:
        require(q["text"].strip() and re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,31}", q["variable"]))
        require(q["variable"].lower() not in variables)
        variables.add(q["variable"].lower())
        if q["type"] in ("single", "multi"):
            codes = [c["code"] for c in q["choices"]]
            labels = [c["label"].strip() for c in q["choices"]]
            require(len(codes) >= 2 and all(re.fullmatch(r"[A-Za-z0-9_-]{1,16}", c) for c in codes))
            require(len(set(codes)) == len(codes) and all(labels) and len(set(labels)) == len(labels))
        if q["type"] == "likert":
            require(type(q["min"]) in (int, float) and type(q["max"]) in (int, float))
            require(float(q["min"]).is_integer() and float(q["max"]).is_integer() and 1 <= q["max"] - q["min"] <= 14)
            require(q["minLabel"].strip() and q["maxLabel"].strip())
        else:
            require(not q["reverse"])
        if q["type"] == "number" and q["min"] is not None and q["max"] is not None:
            require(q["min"] <= q["max"])
        condition = q["condition"]
        if condition:
            parent = previous.get(condition["questionId"])
            require(parent is not None and parent["type"] == "single")
            codes = condition["codes"]
            require(codes and len(set(codes)) == len(codes) and set(codes) <= {c["code"] for c in parent["choices"]})
        previous[q["id"]] = q
    return design


def public_design(design):
    return {"title": design["title"], "introduction": design["introduction"],
            "questions": [{k: q[k] for k in PUBLIC_QUESTION_FIELDS} for q in design["questions"]]}


def validate_answers(design, raw):
    questions = design["questions"]
    if not isinstance(raw, dict) or set(raw) - {q["id"] for q in questions}:
        raise ApiError(422, "invalid_answers", "答卷包含未知题目。")
    answers, visibility = {}, {}
    for q in questions:
        qid, condition, value = q["id"], q["condition"], raw.get(q["id"])
        shown = condition is None or (visibility.get(condition["questionId"], False)
                                     and answers.get(condition["questionId"]) in condition["codes"])
        visibility[qid] = shown
        if value == "" or value == []:
            value = None
        if not shown:
            if value is not None:
                raise ApiError(422, "hidden_answer", "隐藏题目不能包含答案，请检查前面的选择。")
            answers[qid] = None
            continue
        if value is None:
            if q["required"]:
                raise ApiError(422, "required_answer", "请完成所有必答题。")
            answers[qid] = None
            continue
        valid = True
        codes = [c["code"] for c in q["choices"]]
        if q["type"] == "single":
            valid = isinstance(value, str) and value in codes
        elif q["type"] == "multi":
            valid = isinstance(value, list) and all(isinstance(v, str) and v in codes for v in value)
            valid = valid and len(set(value)) == len(value)
            if valid:
                value = [code for code in codes if code in value]
        elif q["type"] in ("number", "likert"):
            valid = type(value) in (int, float) and abs(value) <= 1e9 and math.isfinite(value)
            valid = valid and (q["min"] is None or value >= q["min"]) and (q["max"] is None or value <= q["max"])
            if valid and q["type"] == "likert":
                valid = float(value).is_integer()
            if valid and value == 0:
                value = 0
        else:
            try:
                text(value, 2000)
                valid = not q["required"] or bool(value.strip())
            except ApiError:
                valid = False
        if not valid:
            raise ApiError(422, "invalid_answer", "答案不符合题型、选项或数值范围。")
        answers[qid] = value
    return answers, visibility


def release_view(row):
    return {"id": row.id, "projectId": row.project_id, "versionId": row.version_id,
            "questionnaireRevision": row.questionnaire_revision, "revision": row.revision,
            "status": row.status, "token": row.token, "title": row.public_design["title"],
            "classification": row.classification, "responseCount": row.response_count,
            "responseBytes": row.response_bytes, "limits": {"responses": MAX_RESPONSES, "answerBytes": MAX_ANSWER_BYTES},
            "createdAt": iso(row.created_at), "closedAt": iso(row.closed_at) if row.closed_at else None}


def receipt(row, release):
    return {"id": row.id, "releaseId": release.id, "submittedAt": iso(row.created_at), "classification": release.classification}


def safe_spreadsheet_cell(value):
    # CSV for analysis remains lossless. The separately downloadable CSV escapes
    # spreadsheet formula prefixes without changing numeric answers or codes.
    stripped = value.lstrip()
    if stripped and stripped[0] in "=+-@" and not re.fullmatch(r"[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?", stripped):
        return "'" + value
    if value.startswith(("\t", "\r", "\n")):
        return "'" + value
    return value


def dataset_view(release, design, responses):
    columns = [{"column": "__response_id", "questionId": None, "kind": "metadata"},
               {"column": "__submitted_at", "questionId": None, "kind": "metadata"}]
    for q in design["questions"]:
        columns.extend([{"column": q["variable"], "questionId": q["id"], "kind": "answer"},
                        {"column": "__shown_" + q["id"], "questionId": q["id"], "kind": "visibility"}])
    rows = []
    for response in responses:
        row = [response.id, iso(response.created_at)]
        for q in design["questions"]:
            value = response.answers[q["id"]]
            encoded = "" if value is None else ";".join(value) if isinstance(value, list) else str(value)
            row.extend([encoded, "1" if response.visibility[q["id"]] else "0"])
        rows.append(row)

    def csv_text(safe=False):
        stream = io.StringIO(newline="")
        writer = csv.writer(stream, lineterminator="\r\n")
        writer.writerow([c["column"] for c in columns])
        writer.writerows(([safe_spreadsheet_cell(cell) for cell in row] if safe else row) for row in rows)
        return stream.getvalue()

    result = {"schema": "survey-dataset/v1", "release": release_view(release), "design": design, "rowCount": len(rows),
              "sha256": fingerprint({"releaseId": release.id, "versionId": release.version_id, "classification": release.classification,
                                     "columns": columns, "rows": rows}),
              "generatedAt": iso(now()), "columns": columns, "csv": csv_text(), "downloadCsv": csv_text(True)}
    if len(canonical(result).encode("utf-8")) > MAX_DATASET_BYTES:
        raise ApiError(413, "dataset_too_large", "答卷导出超过容量，请联系项目管理员。")
    return result


def _clean_display_label(raw_value: str, fallback: str) -> str:
    cleaned = _FORBIDDEN_BRACKET_RE.sub("", str(raw_value or "")).strip()
    cleaned = re.sub(r"[\x00-\x1f\x7f]+", " ", cleaned).strip()
    return cleaned[:120] or fallback


def _bounded_positive_int(raw_value, *, default: int, max_val: int, error_code: str, message: str) -> int:
    if raw_value is None:
        return default
    if type(raw_value) is not int or raw_value < 1 or raw_value > max_val:
        raise ApiError(422, error_code, message)
    return raw_value


def validate_publish_limits(design, *, max_responses=None, per_ip_limit=None, quota_rules=None):
    """Validate optional WeChat fieldwork anti-spam & stratified quota limits before freezing a SurveyRelease."""
    eff_max = _bounded_positive_int(
        max_responses,
        default=MAX_RESPONSES,
        max_val=MAX_RESPONSES,
        error_code="invalid_survey_limits",
        message="问卷最大回收份数须为 1 至 5000 之间的正整数。",
    )
    eff_ip = _bounded_positive_int(
        per_ip_limit,
        default=DEFAULT_PER_IP_LIMIT,
        max_val=MAX_RESPONSES,
        error_code="invalid_survey_limits",
        message="单网络设备提交上限须为 1 至 5000 之间的正整数。",
    )
    if quota_rules is None:
        return eff_max, eff_ip, []
    if not isinstance(quota_rules, list) or len(quota_rules) > MAX_QUOTA_RULES:
        raise ApiError(422, "invalid_quota_rules", "分层配额规则须为不超过 40 条的列表。")

    question_by_id = {q["id"]: q for q in design["questions"]}
    seen_pairs = set()
    normalized_rules = []
    for raw_rule in quota_rules:
        rule = object_fields(raw_rule, ("questionId", "choiceCode", "maxCount"), ("label",))
        qid = rule["questionId"]
        code = rule["choiceCode"]
        max_count = rule["maxCount"]
        if not isinstance(qid, str) or qid not in question_by_id:
            raise ApiError(422, "invalid_quota_rules", "分层配额规则引用了不存在的问卷题目。")
        target_q = question_by_id[qid]
        if target_q["type"] not in ("single", "multi"):
            raise ApiError(422, "invalid_quota_rules", "分层配额仅支持单选题或多选题选项。")
        valid_codes = {c["code"] for c in target_q["choices"]}
        if not isinstance(code, str) or code not in valid_codes:
            raise ApiError(422, "invalid_quota_rules", "分层配额规则包含无效的选项编码。")
        if (qid, code) in seen_pairs:
            raise ApiError(422, "invalid_quota_rules", "同一题目选项不能重复配置分层配额。")
        if type(max_count) is not int or max_count < 1 or max_count > MAX_RESPONSES:
            raise ApiError(422, "invalid_quota_rules", "分层配额名额上限须为 1 至 5000 之间的正整数。")
        seen_pairs.add((qid, code))
        normalized_rules.append({
            "questionId": qid,
            "choiceCode": code,
            "maxCount": max_count,
        })
    return eff_max, eff_ip, normalized_rules


def validate_duration_ms(raw_duration):
    """Validate optional client-reported completion duration in milliseconds (0..86_400_000)."""
    if raw_duration is None:
        return None
    if type(raw_duration) is not int or raw_duration < 0 or raw_duration > MAX_DURATION_MS:
        raise ApiError(422, "invalid_duration", "作答时长数值无效，须为 0 至 86400000 毫秒之间的整数。")
    return raw_duration


def answer_matches_quota_rule(answers: dict, visibility: dict, rule: dict) -> bool:
    qid = rule.get("questionId")
    code = rule.get("choiceCode")
    if not qid or not visibility.get(qid, False):
        return False
    val = answers.get(qid)
    if isinstance(val, str):
        return val == code
    if isinstance(val, list):
        return code in val
    return False


def matching_quota_rules(public_design_obj: dict, quota_rules: list, answers: dict, visibility: dict) -> list[dict]:
    if not quota_rules:
        return []
    q_map = {q["id"]: q for q in public_design_obj.get("questions", [])}
    matched = []
    for rule in quota_rules:
        if answer_matches_quota_rule(answers, visibility, rule):
            qid = rule["questionId"]
            code = rule["choiceCode"]
            q_obj = q_map.get(qid) or {}
            choice_lbl = next(
                (c["label"] for c in q_obj.get("choices", []) if c["code"] == code),
                f"{qid}:{code}",
            )
            matched.append({
                "questionId": qid,
                "choiceCode": code,
                "maxCount": int(rule["maxCount"]),
                "label": _clean_display_label(choice_lbl, f"{qid}:{code}"),
            })
    return matched


def detect_attention_passed(public_design_obj: dict, answers: dict, visibility: dict) -> bool | None:
    """Evaluate explicit attention-check questions when present; return None if none exist."""
    checks = []
    for q in public_design_obj.get("questions", []):
        qid = q["id"]
        if not visibility.get(qid, False):
            continue
        m = _ATTENTION_DIRECTIVE_RE.search(str(q.get("text") or ""))
        if not m:
            continue
        target_token = m.group(1).strip()
        ans = answers.get(qid)
        if q["type"] == "single":
            matched_choice = next(
                (c["code"] for c in q.get("choices", []) if c["label"].strip() == target_token or c["code"] == target_token),
                None,
            )
            if matched_choice is not None:
                checks.append(ans == matched_choice)
        elif q["type"] in ("likert", "number"):
            try:
                target_num = float(target_token)
                checks.append(ans is not None and float(ans) == target_num)
            except ValueError:
                pass
    if not checks:
        return None
    return all(checks)


def telemetry_view(release, responses) -> dict:
    """Build WeChat fieldwork anti-spam, speeder (<15s), and stratified quota progress summary."""
    response_count = int(release.response_count)
    max_responses = int(getattr(release, "max_responses", None) or MAX_RESPONSES)
    per_ip_limit = int(getattr(release, "per_ip_limit", None) or DEFAULT_PER_IP_LIMIT)
    quota_rules = list(getattr(release, "quota_rules", None) or [])

    unique_ips = {
        str(getattr(r, "ip_hmac", "") or "")
        for r in responses
        if getattr(r, "ip_hmac", None)
    }
    unique_ip_count = len(unique_ips)

    durations_ms = sorted(
        int(r.duration_ms)
        for r in responses
        if getattr(r, "duration_ms", None) is not None and int(r.duration_ms) >= 0
    )
    if durations_ms:
        n_dur = len(durations_ms)
        med_ms = (
            float(durations_ms[n_dur // 2])
            if n_dur % 2 == 1
            else 0.5 * float(durations_ms[n_dur // 2 - 1] + durations_ms[n_dur // 2])
        )
        median_duration_seconds: float | None = round(med_ms / 1000.0, 1)
    else:
        median_duration_seconds = None

    speeder_count = sum(
        1
        for r in responses
        if getattr(r, "duration_ms", None) is not None and 0 <= int(r.duration_ms) < SPEEDER_THRESHOLD_MS
    )
    speeder_rate_pct = round((speeder_count / response_count) * 100.0, 1) if response_count > 0 else 0.0
    attention_failed_count = sum(
        1 for r in responses if getattr(r, "attention_passed", None) is False
    )

    q_map = {q["id"]: q for q in (release.public_design or {}).get("questions", [])}
    quota_progress = []
    for rule in quota_rules:
        qid = str(rule["questionId"])
        code = str(rule["choiceCode"])
        max_cnt = int(rule["maxCount"])
        q_obj = q_map.get(qid) or {}
        q_title = _clean_display_label(q_obj.get("text") or qid, qid)
        choice_lbl = next(
            (_clean_display_label(c["label"], code) for c in q_obj.get("choices", []) if c["code"] == code),
            code,
        )
        display_lbl = _clean_display_label(f"{q_title} · {choice_lbl}", f"{qid} · {code}")
        cur_cnt = sum(
            1
            for r in responses
            if answer_matches_quota_rule(r.answers or {}, r.visibility or {}, rule)
        )
        rem_cnt = max(0, max_cnt - cur_cnt)
        fill_ratio = min(1.0, round(cur_cnt / float(max_cnt), 4)) if max_cnt > 0 else 1.0
        is_full = cur_cnt >= max_cnt
        quota_progress.append({
            "questionId": qid,
            "choiceCode": code,
            "label": display_lbl,
            "currentCount": cur_cnt,
            "maxCount": max_cnt,
            "remainingCount": rem_cnt,
            "fillRatio": fill_ratio,
            "full": is_full,
        })

    return {
        "schema": FIELDWORK_TELEMETRY_SCHEMA,
        "releaseId": release.id,
        "responseCount": response_count,
        "maxResponses": max_responses,
        "perIpLimit": per_ip_limit,
        "uniqueIpCount": unique_ip_count,
        "medianDurationSeconds": median_duration_seconds,
        "speederCount": speeder_count,
        "speederRatePct": speeder_rate_pct,
        "attentionFailedCount": attention_failed_count,
        "quotaProgress": quota_progress,
        "anyQuotaFull": any(item["full"] for item in quota_progress),
    }
