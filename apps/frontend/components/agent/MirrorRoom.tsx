'use client';

import CaliperSeal from '../motion/CaliperSeal';
import styles from './MirrorRoom.module.css';

const STAGES = ['选题', '问卷', '抽样', '检验', '成文'] as const;

export default function MirrorRoom({ compact = false }: { compact?: boolean }) {
  return (
    <div className={styles.room} data-compact={compact || undefined} aria-hidden="true">
      <span className={styles.dotMat} />
      <span className={styles.hairlineFrame} />
      <span className={styles.axisH} />
      <span className={styles.axisV} />
      <span className={styles.tickTL}>01 · 证见括印</span>
      <span className={styles.tickTR}>EVI-X · ARCHIVAL</span>
      <span className={styles.cornerA} />
      <span className={styles.cornerB} />
      <span className={styles.cornerC} />
      <span className={styles.cornerD} />
      <div className={styles.stage}>
        <CaliperSeal mode={compact ? 'spine' : 'orbit'} compact={compact} items={STAGES} />
      </div>
      <span className={styles.tickBL}>〔 Q → D → I → A 〕</span>
      <span className={styles.tickBR}>05 / 05</span>
    </div>
  );
}
