'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  filterCommandPaletteItems,
  type CommandPaletteItem,
} from '@/lib/ide/ide-commands';
import styles from './IdeWorkbench.module.css';

type Props = {
  initialQuery: string;
  items: readonly CommandPaletteItem[];
  onClose: () => void;
  onSelect: (item: CommandPaletteItem) => void;
};

export default function IdeCommandPalette({
  initialQuery,
  items,
  onClose,
  onSelect,
}: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  const filtered = useMemo(
    () => filterCommandPaletteItems(items, query),
    [items, query],
  );
  const safeIdx = filtered.length ? Math.min(activeIndex, filtered.length - 1) : 0;

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown' && filtered.length) {
      event.preventDefault();
      setActiveIndex(i => (i + 1) % filtered.length);
      return;
    }
    if (event.key === 'ArrowUp' && filtered.length) {
      event.preventDefault();
      setActiveIndex(i => (i - 1 + filtered.length) % filtered.length);
      return;
    }
    if (event.key === 'Enter' && filtered[safeIdx]) {
      event.preventDefault();
      onSelect(filtered[safeIdx]);
      onClose();
    }
  };

  return (
    <div
      className={styles.paletteBackdrop}
      onMouseDown={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={styles.paletteModal}
        role="dialog"
        aria-modal="true"
        aria-label="快速打开文件与命令面板"
      >
        <input
          ref={inputRef}
          className={styles.paletteInput}
          aria-label="搜索项目文件、章节或以大于号开头搜索命令"
          autoFocus
          value={query}
          placeholder="输入文件名或章节跳转，输入 > 执行工作台命令…"
          onChange={e => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
        />

        <div className={styles.paletteList} role="listbox" aria-label="匹配结果">
          {filtered.length === 0 ? (
            <div style={{ padding: '14px 12px', fontSize: 12, color: 'var(--ide-text-soft)' }}>
              未找到匹配的文件或命令。
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === safeIdx}
                className={`${styles.paletteOption} ${idx === safeIdx ? styles.paletteOptionActive : ''}`}
                onClick={() => {
                  onSelect(item);
                  onClose();
                }}
              >
                <span className={styles.paletteLabelWrap}>
                  <span className={styles.paletteLabel}>
                    {item.mode === 'command' ? `> ${item.label}` : item.label}
                  </span>
                  <span className={styles.paletteDetail}>{item.detail}</span>
                </span>
                {item.shortcut && <kbd className={styles.kbd}>{item.shortcut}</kbd>}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
