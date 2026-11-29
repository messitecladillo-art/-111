'use client';

import type { CSSProperties } from 'react';
import styles from './AgentShell.module.css';

export type ArtifactShelfButtonProps = {
  count: number;
  onClick: () => void;
  open: boolean;
};

const buttonStyle = (open: boolean): CSSProperties => ({
  position: 'relative',
  width: 34,
  height: 34,
  borderRadius: 10,
  border: open ? '1px solid var(--c-accent)' : '1px solid var(--c-line)',
  background: open ? 'var(--c-accent-soft)' : 'var(--c-raise)',
  color: 'var(--c-accent)',
});

const svgStyle: CSSProperties = {
  width: 20,
  height: 20,
};

const badgeStyle: CSSProperties = {
  position: 'absolute',
  top: -4,
  right: -5,
  display: 'grid',
  minWidth: 18,
  height: 18,
  padding: '0 4px',
  placeItems: 'center',
  border: '2px solid var(--c-bg)',
  borderRadius: 10,
  color: 'var(--c-fg)',
  background: 'var(--c-side)',
  fontSize: 10,
  fontWeight: 650,
  lineHeight: 1,
  fontVariantNumeric: 'tabular-nums',
};

/** Standalone top-bar launcher for the artifact shelf without synchronous shelf or stylesheet coupling. */
export default function ArtifactShelfButton({ count, onClick, open }: ArtifactShelfButtonProps) {
  const label = `${open ? '收起' : '打开'}素材架${count > 0 ? `，${count} 项素材` : ''}`;
  return (
    <button
      type="button"
      className={styles.iconButton}
      style={buttonStyle(open)}
      data-open={open}
      aria-expanded={open}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <svg
        viewBox="0 0 20 20"
        width="20"
        height="20"
        style={svgStyle}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
        strokeLinejoin="round"
        focusable="false"
        aria-hidden="true"
      >
        <rect x="6" y="2" width="11" height="13" rx="2" opacity="0.55" />
        <rect x="3" y="5" width="11" height="13" rx="2" fill="var(--c-raise)" />
        <path d="M5.5 9.5h6M5.5 12.5h4.5" />
      </svg>
      {count > 0 && (
        <span style={badgeStyle} aria-hidden="true">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </button>
  );
}

export { ArtifactShelfButton as ArtifactShelfLauncher };
