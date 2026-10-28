import { api } from '../api';
import { AccountForm, type AccountPatch } from '../components/AccountForm';
import { VacationEditor, WeeklyOffEditor, useVacations } from '../components/Vacations';
import { useAuth } from '../lib/auth';
import { useRequests } from '../lib/data';
import { go } from '../lib/router';
import { useUi } from '../lib/ui';

/** 내 정보 (#/me) — 기사·관리자 본인이 이름·연락처·이메일·비밀번호를 고침. 출동 중인 건(정·부)이 있으면 불가(41차: 관리자도 출동하므로 같은 규칙 — 서버 tech_is_busy) */
export default function Account() {
  const { me, refresh } = useAuth();
  const { toast } = useUi();
  const { requests } = useRequests();
  const vac = useVacations();
  if (!me) return null;
  // 기사: 출동 중인 건이 있으면 계정 정보를 바꿀 수 없음 (리포트에 기사 이름·연락처가 이미 들어감)
  const busy = requests.filter(r => r.status === '출동중' && (r.assignee_id === me.id || r.assignee2_id === me.id || (!r.assignee_id && r.assignee_name === me.name))).length;

  async function save(patch: AccountPatch) {
    if (patch.name !== undefined || patch.phone !== undefined) await api.updateMyProfile({ name: patch.name, phone: patch.phone });
    if (patch.email || patch.password) await api.updateMyAccount({ email: patch.email, password: patch.password });
    await refresh();
    toast(patch.email ? '저장했습니다 — 새 이메일로 확인 메일이 갔다면 확인 후 바뀝니다' : '내 정보를 저장했습니다');
    go(me!.role === 'admin' ? '/requests' : '/work');   // 기사 첫 화면 = 내 일정
  }

  return (
    <section>
      <div className="card">
        <h3 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--deep)' }}>내 정보</h3>
        <p className="note" style={{ margin: '0 0 12px' }}>이름은 시공기사 칸에, 연락처는 완료 리포트에 표시됩니다. 이메일은 로그인에 쓰이고, 비밀번호는 바꿀 때만 입력하세요.</p>
        {busy
          ? <div className="banner edit acct-busy"><div className="bt"><div className="bk">출동 중인 건이 {busy}건 있어 지금은 수정할 수 없습니다</div><div className="bs">출동 중인 건을 완료한 뒤 다시 시도하세요.</div><div className="row" style={{ marginTop: 8 }}><button type="button" className="btn sm ghost" onClick={() => go('/work')}>내 일정으로</button></div></div></div>
          : <AccountForm key={me.id + me.name + me.phone + me.email} p={me} onSave={save} onCancel={() => history.back()} />}
      </div>
      {/* 32차 → 41차: 내 휴가 — 전체 기사(기사 + 관리자) 중 출동 가능한 사람이 2명 미만이 되는 날은 신청 페이지에서 모든 단지 접수가 막힘 */}
      <div className="card vaccard">
        <h3 style={{ margin: '0 0 4px', fontSize: 15, color: 'var(--deep)' }}>내 휴가 · 요일 휴무</h3>
        <p className="note" style={{ margin: '0 0 12px' }}>휴가 기간(또는 매주 같은 요일·시간대의 휴무)을 등록하면 그 날(그 시간대)은 출동 인원에서 빠지고, 관리자가 기사를 지정할 때 목록에 나오지 않으며 팀 자동 배정에서도 빠집니다. 출동할 수 있는 기사가 전체에서 2명 미만이 되는 날(시간대)은 신청 페이지에서 접수를 받지 않습니다(이미 잡힌 신청은 그대로).</p>
        {vac.error && <div className="warn">휴가 목록을 불러오지 못했습니다: {vac.error}</div>}
        <VacationEditor techId={me.id} techName={me.name} vacations={vac.list} offs={vac.offs} onChanged={vac.reload} mine />
        <WeeklyOffEditor techId={me.id} techName={me.name} offs={vac.offs} vacations={vac.list} onChanged={vac.reload} mine />
      </div>
    </section>
  );
}
