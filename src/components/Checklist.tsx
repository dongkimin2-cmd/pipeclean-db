/** 작업 전/후 체크리스트 모달 — 항목을 모두 확인해야 다음 단계 버튼이 활성화됨. 기사 화면(진행 중 탭)에서 씀 */
import { useState } from 'react';
import { CHECKLISTS, type ChecklistKind } from '../lib/checklist';
import { CheckIcon } from './Logo';

export default function Checklist({ kind, addr, busy, onDone, onCancel }: { kind: ChecklistKind; addr: string; busy?: boolean; onDone: (items: string[]) => void; onCancel: () => void }) {
  const def = CHECKLISTS[kind];
  const [on, setOn] = useState<boolean[]>(() => def.items.map(() => false));
  const n = on.filter(Boolean).length; const all = n === def.items.length;
  const toggle = (i: number) => setOn(on.map((v, j) => j === i ? !v : v));
  return (
    <div className="modal chk-modal" onClick={e => { if (e.target === e.currentTarget) onCancel(); }} onKeyDown={e => { if (e.key === 'Escape') onCancel(); }}>
      <div className={'sheet chk-sheet chk-' + kind} role="dialog" aria-modal="true" aria-label={def.title}>
        <div className="chk-head">
          <div><b>{def.title}</b><small>{addr}</small></div>
          <span className={'chk-count' + (all ? ' ok' : '')}>{n}/{def.items.length}</span>
        </div>
        <p className="note" style={{ margin: '0 0 8px' }}>위 순서대로 점검하고 항목을 눌러 확인 표시하세요. 모두 확인해야 다음으로 넘어갑니다.</p>
        <ol className="chk-list">
          {def.items.map((t, i) => (
            <li key={i}>
              <button type="button" className={'chk-item' + (on[i] ? ' on' : '')} onClick={() => toggle(i)} aria-pressed={on[i]}>
                <span className="chk-box">{on[i] && <CheckIcon size={16} stroke="#fff" />}</span>
                <span className="chk-no">{i + 1}</span>
                <span className="chk-txt">{t}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="row chk-foot">
          <button type="button" className="btn ghost" onClick={onCancel} disabled={busy}>나중에</button>
          <button type="button" className="btn" onClick={() => onDone(def.items)} disabled={!all || busy}>{busy ? '저장 중…' : all ? def.done : `${def.items.length - n}개 남음`}</button>
        </div>
      </div>
    </div>
  );
}
