"""Zero-GPU Offline Hybrid Retrieval Engine for EVI-X National-Award Corpus & Questionnaires.

Top-level pure-stdlib (+ optional numpy) module under `multi_agent` with zero cross-role imports.
Consumes Stage 1 / Stage 1B-MAX offline artifacts produced on Colab A100/H100:
- `evix_corpus_index_max.sqlite` (or `evix_corpus_index.sqlite`) with SQLite FTS5 index
- optional `evix_embeddings_max_fp16.npz` (or `evix_embeddings_fp16.npz`) for dense cosine RRF

Enforces EVI-X provenance and reuse-safety boundaries (`README.md` / `AGENTS.md`):
- Separates national-award methodological co-occurrence patterns from verbatim text reuse.
- Every retrieved hit explicitly carries `docId`, `sourceType`, `reuseSafety`, and
  `verbatimCopyForbidden=True` so downstream agents learn structure without copying prose.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import sqlite3
from typing import Any

try:
    import numpy as _np
except Exception:  # pragma: no cover
    _np = None

AWARD_RAG_SCHEMA_VERSION: str = "EvixAwardCorpusRAG/v1"
DEFAULT_RRF_K: int = 60
_CJK_TERM_RE = re.compile(r"[\u4e00-\u9fa5]{2,4}|[A-Za-z0-9_-]{2,24}")


@dataclass(frozen=True)
class CorpusHit:
    chunk_id: str
    source_type: str
    doc_id: str
    title: str
    sector: str
    year_hint: str
    award_hint: str
    methods: tuple[str, ...]
    jury_score: float | None
    preflight_score: float | None
    reuse_safety: str
    content: str
    score: float

    def to_dict(self) -> dict[str, Any]:
        return {
            "chunkId": self.chunk_id,
            "sourceType": self.source_type,
            "docId": self.doc_id,
            "title": self.title,
            "sector": self.sector,
            "yearHint": self.year_hint,
            "awardHint": self.award_hint,
            "methods": list(self.methods),
            "juryScore": self.jury_score,
            "preflightScore": self.preflight_score,
            "reuseSafety": self.reuse_safety,
            "verbatimCopyForbidden": True,
            "score": round(float(self.score), 5),
            "excerpt": self.content[:420],
        }


def resolve_default_index_paths(base_dir: str | Path | None = None) -> tuple[Path | None, Path | None]:
    """Locate the highest-resolution offline SQLite + optional fp16 embedding NPZ index."""
    candidates: list[Path] = []
    if base_dir is not None:
        candidates.append(Path(base_dir))
    env_dir = os.getenv("EVIX_AWARD_RAG_DIR", "").strip()
    if env_dir:
        candidates.append(Path(env_dir))
    candidates.extend([
        Path(__file__).resolve().parents[4] / "corpus-source" / "award-rag",
        Path.home() / "evix-a100-studio" / "deliverables" / "stage1_corpus_rag",
    ])
    for root in candidates:
        for db_name, emb_name in (
            ("evix_corpus_index_max.sqlite", "evix_embeddings_max_fp16.npz"),
            ("evix_corpus_index.sqlite", "evix_embeddings_fp16.npz"),
        ):
            db_p = root / db_name
            if db_p.is_file():
                emb_p = root / emb_name
                return db_p, (emb_p if emb_p.is_file() else None)
    return None, None


def _extract_query_terms(query: str, max_terms: int = 12) -> list[str]:
    seen: set[str] = set()
    terms: list[str] = []
    for raw in _CJK_TERM_RE.findall(query or ""):
        if raw not in seen:
            seen.add(raw)
            terms.append(raw)
            if len(terms) >= max_terms:
                break
        # Add Chinese bigrams for higher FTS5 recall on compound phrases
        if len(raw) >= 3 and "\u4e00" <= raw[0] <= "\u9fff":
            for i in range(len(raw) - 1):
                bg = raw[i : i + 2]
                if bg not in seen:
                    seen.add(bg)
                    terms.append(bg)
                    if len(terms) >= max_terms:
                        break
        if len(terms) >= max_terms:
            break
    return terms


class AwardCorpusRetriever:
    """Fast zero-GPU hybrid (SQLite FTS5 BM25 + optional fp16 cosine RRF) retriever."""

    def __init__(self, db_path: str | Path, embeddings_npz: str | Path | None = None) -> None:
        self.db_path = Path(db_path)
        if not self.db_path.is_file():
            raise FileNotFoundError(f"Award corpus index not found: {self.db_path}")
        self.embeddings_path = Path(embeddings_npz) if embeddings_npz else None
        self._chunk_ids: list[str] | None = None
        self._embeddings: Any = None
        self._chunk_id_to_row: dict[str, int] | None = None

    def metadata(self) -> dict[str, str]:
        with sqlite3.connect(str(self.db_path)) as conn:
            rows = conn.execute("SELECT key, value FROM metadata").fetchall()
        return {str(k): str(v) for k, v in rows}

    def _ensure_embeddings(self) -> bool:
        if self._embeddings is not None:
            return True
        if _np is None or self.embeddings_path is None or not self.embeddings_path.is_file():
            return False
        data = _np.load(str(self.embeddings_path), allow_pickle=False)
        self._chunk_ids = [str(x) for x in data["chunk_ids"].tolist()]
        self._embeddings = data["embeddings"].astype(_np.float32)
        self._chunk_id_to_row = {cid: i for i, cid in enumerate(self._chunk_ids)}
        return True

    def _fetch_chunks_by_ids(self, chunk_ids: list[str]) -> dict[str, tuple[Any, ...]]:
        if not chunk_ids:
            return {}
        placeholders = ",".join("?" for _ in chunk_ids)
        with sqlite3.connect(str(self.db_path)) as conn:
            rows = conn.execute(
                f"""
                SELECT chunk_id, source_type, doc_id, title, sector, year_hint, award_hint,
                       methods_json, jury_score, preflight_score, reuse_safety, content
                FROM chunks WHERE chunk_id IN ({placeholders})
                """,
                chunk_ids,
            ).fetchall()
        return {str(r[0]): r for r in rows}

    def _lexical_rank(
        self,
        query: str,
        *,
        source_prefix: str | None = None,
        sector: str | None = None,
        limit: int = 30,
    ) -> list[str]:
        terms = _extract_query_terms(query)
        if not terms:
            return []
        fts_query = " OR ".join(f'"{t.replace(chr(34), "")}"' for t in terms if t.strip())
        clauses = ["chunks_fts MATCH ?"]
        params: list[Any] = [fts_query]
        if source_prefix:
            clauses.append("c.source_type LIKE ?")
            params.append(f"{source_prefix}%")
        if sector:
            clauses.append("c.sector LIKE ?")
            params.append(f"%{sector}%")
        params.append(limit)
        sql = f"""
            SELECT c.chunk_id
            FROM chunks_fts f
            JOIN chunks c ON f.chunk_id = c.chunk_id
            WHERE {' AND '.join(clauses)}
            ORDER BY bm25(chunks_fts)
            LIMIT ?
        """
        with sqlite3.connect(str(self.db_path)) as conn:
            try:
                rows = conn.execute(sql, params).fetchall()
            except sqlite3.OperationalError:
                return []
        return [str(r[0]) for r in rows]

    def _dense_rank(self, query_embedding: Any, limit: int = 30) -> list[str]:
        if query_embedding is None or not self._ensure_embeddings() or _np is None:
            return []
        q = _np.asarray(query_embedding, dtype=_np.float32).reshape(-1)
        if q.shape[0] != self._embeddings.shape[1]:
            return []
        norm = float(_np.linalg.norm(q))
        if norm > 0:
            q = q / norm
        sims = self._embeddings @ q
        top_idx = _np.argsort(-sims)[:limit]
        return [self._chunk_ids[int(i)] for i in top_idx]  # type: ignore[index]

    def search(
        self,
        query: str,
        *,
        source_prefix: str | None = None,
        sector: str | None = None,
        query_embedding: Any = None,
        top_k: int = 5,
    ) -> list[CorpusHit]:
        top_k = max(1, min(25, int(top_k)))
        lex_ids = self._lexical_rank(query, source_prefix=source_prefix, sector=sector, limit=max(25, top_k * 5))
        dense_ids = self._dense_rank(query_embedding, limit=max(25, top_k * 5))

        rrf_scores: dict[str, float] = {}
        for rank, cid in enumerate(lex_ids, 1):
            rrf_scores[cid] = rrf_scores.get(cid, 0.0) + 1.0 / (DEFAULT_RRF_K + rank)
        for rank, cid in enumerate(dense_ids, 1):
            rrf_scores[cid] = rrf_scores.get(cid, 0.0) + 1.25 / (DEFAULT_RRF_K + rank)

        if not rrf_scores:
            # Graceful fallback: return highest-scored blueprints matching filter
            clauses, params = [], []
            if source_prefix:
                clauses.append("source_type LIKE ?")
                params.append(f"{source_prefix}%")
            if sector:
                clauses.append("sector LIKE ?")
                params.append(f"%{sector}%")
            where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
            with sqlite3.connect(str(self.db_path)) as conn:
                rows = conn.execute(
                    f"SELECT chunk_id FROM chunks {where} ORDER BY COALESCE(jury_score, 0) DESC LIMIT ?",
                    [*params, top_k],
                ).fetchall()
            for rank, (cid,) in enumerate(rows, 1):
                rrf_scores[str(cid)] = 0.001 / rank

        ranked_ids = [cid for cid, _ in sorted(rrf_scores.items(), key=lambda kv: -kv[1])[: top_k * 3]]
        fetched = self._fetch_chunks_by_ids(ranked_ids)
        hits: list[CorpusHit] = []
        for cid in ranked_ids:
            row = fetched.get(cid)
            if not row:
                continue
            if source_prefix and not str(row[1]).startswith(source_prefix):
                continue
            if sector and sector not in str(row[4] or ""):
                continue
            try:
                methods = tuple(str(x) for x in json.loads(row[7] or "[]") if str(x).strip())
            except Exception:
                methods = ()
            hits.append(
                CorpusHit(
                    chunk_id=str(row[0]),
                    source_type=str(row[1]),
                    doc_id=str(row[2]),
                    title=str(row[3]),
                    sector=str(row[4] or ""),
                    year_hint=str(row[5] or ""),
                    award_hint=str(row[6] or ""),
                    methods=methods,
                    jury_score=float(row[8]) if row[8] is not None else None,
                    preflight_score=float(row[9]) if row[9] is not None else None,
                    reuse_safety=str(row[10]),
                    content=str(row[11]),
                    score=rrf_scores.get(cid, 0.0),
                )
            )
            if len(hits) >= top_k:
                break
        return hits

    def summarize_method_cooccurrence(self, *, sector: str | None = None, top_n: int = 12) -> dict[str, Any]:
        """Compute empirical methodological co-occurrence ledger across indexed National-Award blueprints."""
        clauses = ["source_type = 'award_report_blueprint'"]
        params: list[Any] = []
        if sector:
            clauses.append("sector LIKE ?")
            params.append(f"%{sector}%")
        with sqlite3.connect(str(self.db_path)) as conn:
            rows = conn.execute(
                f"SELECT methods_json FROM chunks WHERE {' AND '.join(clauses)}",
                params,
            ).fetchall()
        method_counts: Counter[str] = Counter()
        pair_counts: Counter[str] = Counter()
        for (m_json,) in rows:
            try:
                methods = [str(m).strip() for m in json.loads(m_json or "[]") if str(m).strip()]
            except Exception:
                methods = []
            unique_m = sorted(set(methods))
            method_counts.update(unique_m)
            for i in range(len(unique_m)):
                for j in range(i + 1, len(unique_m)):
                    pair_counts[f"{unique_m[i]} + {unique_m[j]}"] += 1
        return {
            "schema": AWARD_RAG_SCHEMA_VERSION,
            "sectorFilter": sector or "all",
            "evidenceBaseReports": len(rows),
            "reuseSafetyNotice": "Co-occurrence reflects historical award sample frequency only; select methods strictly by research question and sampling validity.",
            "topMethods": [{"method": k, "count": v} for k, v in method_counts.most_common(top_n)],
            "topMethodPairs": [{"pair": k, "count": v} for k, v in pair_counts.most_common(top_n)],
        }


def format_rag_context_for_prompt(hits: list[CorpusHit], max_chars: int = 1800) -> str:
    """Format retrieved award blueprints into a safe, non-plagiarism methodology reference block."""
    if not hits:
        return ""
    lines = ["【国奖方法论参考（仅借鉴结构与统计链路，严禁照抄原文与数据）】"]
    used = len(lines[0])
    for idx, h in enumerate(hits, 1):
        m_str = " → ".join(h.methods[:6]) if h.methods else "无"
        block = (
            f"{idx}. [{h.source_type}｜{h.doc_id}｜{h.award_hint or '国奖'} {h.year_hint}] "
            f"《{h.title[:36]}》\n   方法链：{m_str}\n   结构要点：{h.content[:260].replace(chr(10), ' ')}"
        )
        if used + len(block) > max_chars:
            break
        lines.append(block)
        used += len(block)
    return "\n".join(lines)
