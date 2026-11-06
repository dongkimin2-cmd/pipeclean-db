import { useState } from 'react';
import { api } from '../api';
import type { Profile, TeamRow } from '../lib/types';
import { useUi } from '../lib/ui';

/** 출동 팀 카드 (45차, v24) — 기사 관리 탭 맨 위. 승인된 기사·관리자를 2인씩(정·부, 부는 선택) 팀으로 묶음. 한 기사는 한 팀에만.
 *  단지별 우선순위(설정 탭 → 단지 정보)에 따라 신청 페이지 접수가 이 팀들에 자동 배정됨 */
export function TeamsCard({ teams, profiles, onChanged }: { teams: TeamRow[]; profiles: Profile[]; onChanged: () => Promise<void> | void }) {
  const { toast, confirm } = useUi();
  const [adding, setAdding] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const approved = profiles.filter(p => p.approved);
  const nameOf = (id: string | null) => approved.find(p => p.id === id)?.name ?? (id ? '(삭제된 기사)' : '');
  const inTeam = (pid: string, except?: string) => teams.find(t => t.id !== except && (t.lead_id === pid || t.sub_id === pid));
  const nextName = () => { let n = teams.length + 1; while (teams.some(t => t.name === `${n}팀`)) n++; return `${n}팀`; };

  async function remove(t: TeamRow) {
    if (!await confirm(`${t.name} 을 삭제할까요?\n이 팀에 자동 배정된 일정의 정·부 기사 지정은 그대로 남고, 팀 표시만 사라집니다. 단지의 팀 우선순위에서도 빠집니다.`, '삭제')) return;
    try { await api.deleteTeam(t.id); toast(`${t.name} 을 삭제했습니다`); await onChanged(); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  async function move(t: TeamRow, d: -1 | 1) {
    const sorted = [...teams].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ko'));
    const i = sorted.indexOf(t), j = i + d; if (j < 0 || j >= sorted.length) return;
    try { await api.setTeam(t.id, { sort: j }); await api.setTeam(sorted[j].id, { sort: i }); await onChanged(); }
    catch (e) { toast('실패: ' + (e as Error).message); }
  }
  const sorted = [...teams].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ko'));

  return (
    <div className="card teamscard">
      <h3 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--deep)' }}>출동 팀</h3>
      <p className="note" style={{ margin: '0 0 10px' }}>기사를 2인씩(정·부) 팀으로 묶습니다 — 혼자 다니는 팀은 부를 비워 두세요. 한 기사는 한 팀에만 들어갑니다. 신청 페이지로 들어온 신청은 <b>설정 탭 → 단지 정보의 팀 우선순위</b> 순으로 자동 배정됩니다(팀원 휴가 · 같은 날 다른 단지 일정 · 같은 시간대 일정이 있는 팀은 건너뜀, 안 되면 신규로 남음). 이미 들어와 있던 신청은 자동 배정하지 않습니다 — 신청 목록에서 "자동 배정" 또는 "기사 지정".</p>
      {!sorted.length && !adding && <div className="empty" style={{ margin: '0 0 10px' }}><b>등록된 팀이 없습니다</b>팀이 없으면 자동 배정이 되지 않고 신청은 신규로 남습니다.</div>}
      <div className="teamlist">
        {sorted.map((t, i) => editId === t.id
          ? <TeamForm key={t.id} team={t} approved={approved} inTeam={pid => inTeam(pid, t.id)} onCancel={() => setEditId(null)} onSaved={async () => { setEditId(null); await onChanged(); }} />
          : (
            <div key={t.id} className="tech teamrow" data-team={t.name}>
              <div className="tinfo">
                <div className="tname">{t.name}</div>
                <div className="note" style={{ marginTop: 2 }}>
                  정 <b>{nameOf(t.lead_id) || <span style={{ color: 'var(--rust)' }}>없음 — 자동 배정에서 제외</span>}</b>
                  {t.sub_id ? <> · 부 <b>{nameOf(t.sub_id)}</b></> : ' · 부 없음(1인)'}
                </div>
              </div>
              <div className="acts">
              <button type="button" className="btn sm ghost" onClick={() => move(t, -1)} disabled={i === 0} aria-label={`${t.name} 위로`}>↑</button>
              <button type="button" className="btn sm ghost" onClick={() => move(t, 1)} disabled={i === sorted.length - 1} aria-label={`${t.name} 아래로`}>↓</button>
              <button type="button" className="btn sm ghost" onClick={() => { setEditId(t.id); setAdding(false); }}>수정</button>
              <button type="button" className="btn sm danger" onClick={() => remove(t)}>삭제</button>
              </div>
            </div>
          ))}
      </div>
      {adding
        ? <TeamForm team={{ id: '', name: nextName(), lead_id: null, sub_id: null, sort: teams.length, created_at: '' }} approved={approved} inTeam={pid => inTeam(pid)} onCancel={() => setAdding(false)} onSaved={async () => { setAdding(false); await onChanged(); }} />
        : <div className="row" style={{ marginTop: 8 }}><button type="button" className="btn sm" onClick={() => { setAdding(true); setEditId(null); }}>＋ 팀 추가</button></div>}
    </div>
  );
}

/** 팀 하나 추가·수정 폼 — 이름 · 정 · 부. 다른 팀에 든 기사는 목록에서 비활성 */
function TeamForm({ team, approved, inTeam, onCancel, onSaved }: { team: TeamRow; approved: Profile[]; inTeam: (pid: string) => TeamRow | undefined; onCancel: () => void; onSaved: () => Promise<void> }) {
  const { toast } = useUi();
  const [name, setName] = useState(team.name);
  const [lead, setLead] = useState(team.lead_id ?? '');
  const [sub, setSub] = useState(team.sub_id ?? '');
  const [busy, setBusy] = useState(false);
  const opt = (p: Profile, except: string) => {
    const other = inTeam(p.id);
    return <option key={p.id} value={p.id} disabled={!!other || p.id === except}>{p.name}{p.role === 'admin' ? ' (관리자)' : ''}{other ? ` · ${other.name}` : ''}</option>;
  };
  async function save() {
    const n = name.trim();
    if (!n) return toast('팀 이름을 입력하세요');
    if (!lead) return toast('정(대표) 기사를 선택하세요');
    if (sub && sub === lead) return toast('정과 부는 다른 기사여야 합니다');
    setBusy(true);
    try {
      if (team.id) await api.setTeam(team.id, { name: n, lead_id: lead, sub_id: sub || null });
      else await api.addTeam({ name: n, lead_id: lead, sub_id: sub || null });
      toast(team.id ? `${n} 을 수정했습니다` : `${n} 을 추가했습니다`); await onSaved();
    } catch (e) { toast('실패: ' + (e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <div className="sizes-editor teamform">
      <div className="teamgrid">
        <label className="field"><span>팀 이름</span><input value={name} onChange={e => setName(e.target.value)} maxLength={20} aria-label="팀 이름" placeholder="예: 1팀" /></label>
        <label className="field"><span>정 (대표 기사)</span>
          <select value={lead} onChange={e => { setLead(e.target.value); if (sub === e.target.value) setSub(''); }} aria-label="팀 정 기사">
            <option value="">선택</option>{approved.map(p => opt(p, sub))}
          </select></label>
        <label className="field"><span>부 (동행, 선택)</span>
          <select value={sub} onChange={e => setSub(e.target.value)} aria-label="팀 부 기사">
            <option value="">없음 (1인)</option>{approved.map(p => opt(p, lead))}
          </select></label>
      </div>
      <div className="acts" style={{ marginTop: 8 }}>
        <button type="button" className="btn sm ghost" onClick={onCancel} disabled={busy}>취소</button>
        <button type="button" className="btn sm" onClick={save} disabled={busy}>{busy ? '저장 중…' : team.id ? '팀 저장' : '팀 추가'}</button>
      </div>
    </div>
  );
}
