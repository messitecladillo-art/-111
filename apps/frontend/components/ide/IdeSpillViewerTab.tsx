'use client';

import { useEffect, useState } from 'react';
import { fetchSpillPage, type IdeSpillPage } from '@/lib/ide/browser-spill-store';
import styles from './IdeWorkbench.module.css';

type Props = {
  spillUri: string;
  fallbackTitle?: string;
};

const DEFAULT_PAGE_LIMIT = 25;

export default function IdeSpillViewerTab({ spillUri, fallbackTitle }: Props) {
  const [queryState, setQueryState] = useState<{
    uri: string;
    filter: string;
    offset: number;
  }>({
    uri: spillUri,
    filter: '',
    offset: 0,
  });

  const filterQuery = queryState.uri === spillUri ? queryState.filter : '';
  const rowOffset = queryState.uri === spillUri ? queryState.offset : 0;
  const requestKey = `${spillUri}::${rowOffset}::${filterQuery}`;

  const [fetchState, setFetchState] = useState<{
    key: string;
    page: IdeSpillPage | null;
    error: string | null;
  }>({
    key: '',
    page: null,
    error: null,
  });

  useEffect(() => {
    let alive = true;
    void fetchSpillPage(spillUri, {
      rowOffset,
      rowLimit: DEFAULT_PAGE_LIMIT,
      filterQuery,
    })
      .then(result => {
        if (!alive) return;
        setFetchState({
          key: requestKey,
          page: result,
          error: null,
        });
      })
      .catch(err => {
        if (!alive) return;
        setFetchState({
          key: requestKey,
          page: null,
          error: err instanceof Error ? err.message : '未能读取归档详表数据。',
        });
      });
    return () => {
      alive = false;
    };
  }, [spillUri, rowOffset, filterQuery, requestKey]);

  const loading = fetchState.key !== requestKey;
  const page = fetchState.page;
  const error = fetchState.key === requestKey ? fetchState.error : null;

  const totalRows = page?.totalRows ?? 0;
  const shownCount = page?.rows.length ?? 0;
  const startRow = totalRows === 0 || shownCount === 0 ? 0 : rowOffset + 1;
  const endRow = totalRows === 0 || shownCount === 0 ? 0 : rowOffset + shownCount;
  const displayTitle = page?.title || fallbackTitle || '长表无损归档详表';

  return (
    <div className={styles.spillViewerWrap} data-testid="ide-spill-viewer">
      <header className={styles.spillHeader}>
        <div className={styles.spillTitleRow}>
          <h2 className={styles.spillTitle}>{displayTitle}</h2>
          <code className={styles.spillUriCode}>{spillUri}</code>
          {page?.snapshotId && (
            <span className={styles.fileBadge}>快照 {page.snapshotId}</span>
          )}
          <span className={styles.fileBadge}>共 {totalRows} 行</span>
        </div>

        <div className={styles.spillControls}>
          <input
            type="search"
            className={styles.spillSearchInput}
            aria-label="筛选归档表格行"
            placeholder="输入变量名或数值筛选…"
            value={filterQuery}
            onChange={e => {
              setQueryState({
                uri: spillUri,
                filter: e.target.value,
                offset: 0,
              });
            }}
          />

          <div className={styles.spillPager}>
            <span>
              {totalRows > 0
                ? `第 ${startRow}–${endRow} / ${totalRows} 行`
                : '第 0 / 0 行'}
            </span>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={loading || rowOffset <= 0}
              onClick={() =>
                setQueryState({
                  uri: spillUri,
                  filter: filterQuery,
                  offset: Math.max(0, rowOffset - DEFAULT_PAGE_LIMIT),
                })
              }
            >
              上一页
            </button>
            <button
              type="button"
              className={styles.btnSecondary}
              disabled={loading || !page?.hasMore}
              onClick={() =>
                setQueryState({
                  uri: spillUri,
                  filter: filterQuery,
                  offset: rowOffset + DEFAULT_PAGE_LIMIT,
                })
              }
            >
              下一页
            </button>
          </div>
        </div>
      </header>

      {(page?.summary || error) && (
        <div className={styles.spillSummaryBar} role={error ? 'alert' : 'status'}>
          {error ? error : page?.summary}
        </div>
      )}

      <div className={styles.spillTableWrap}>
        {loading && !page ? (
          <p role="status" className={styles.paneInnerPad}>
            正在读取长表无损归档数据…
          </p>
        ) : page && page.headers.length > 0 ? (
          <table className={styles.spillTable}>
            <thead>
              <tr>
                {page.headers.map((header, idx) => (
                  <th key={`${header}-${idx}`} scope="col">
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.rows.length === 0 ? (
                <tr>
                  <td colSpan={page.headers.length}>
                    未匹配到符合筛选条件的归档行记录。
                  </td>
                </tr>
              ) : (
                page.rows.map((row, rIdx) => (
                  <tr key={`r-${rowOffset + rIdx}`}>
                    {page.headers.map((_, cIdx) => {
                      const cell = row[cIdx];
                      const display =
                        cell === null || cell === undefined || cell === ''
                          ? '—'
                          : String(cell);
                      return <td key={`c-${cIdx}`}>{display}</td>;
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        ) : (
          <p className={styles.paneInnerPad}>
            当前归档详表暂无可展示的结构化字段。
          </p>
        )}
      </div>
    </div>
  );
}
