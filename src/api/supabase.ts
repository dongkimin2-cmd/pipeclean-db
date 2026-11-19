import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { teamPatchFor, type Apartment, type ApartmentPublic, type Api, type AutoAssignResult, type ClosedDay, type Profile, type Request, type SlotStatus, type TeamRow, type TechRef, type Vacation, type WeeklyOff } from '../lib/types';
import { authStorage } from '../lib/authStorage';

export function createSupabaseApi(): Api {
  const sb: SupabaseClient = createClient(
    import.meta.env.VITE_SUPABASE_URL as string,
    import.meta.env.VITE_SUPABASE_ANON_KEY as string,
    { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: authStorage } },   // 28차: 로그인 유지 on → localStorage, off → sessionStorage
  );

  /** 48차: 정·부 기사가 바뀌는 patch 에 팀 정보 보정 — 두 사람이 팀 구성과 똑같으면 그 팀을 team_id 로, 아니면 null · 팀이 바뀌거나 없어지면 auto_assigned_at 지움(카드 "n팀 · 자동" 정리) */
  async function withTeamFix<T extends Partial<Request>>(id: string, input: T): Promise<T> {
    if (!('assignee_id' in input || 'assignee2_id' in input)) return input;
    const [{ data: cur }, { data: tl }] = await Promise.all([sb.from('requests').select('team_id').eq('id', id).maybeSingle(), sb.from('teams').select('*')]);
    if (!tl) return input;
    return { ...input, ...teamPatchFor(input, (cur as { team_id?: string | null } | null)?.team_id, tl as TeamRow[]) };
  }

  async function loadProfile(): Promise<Profile | null> {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return null;
    const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (error) throw error;
    // 트리거가 아직 프로필을 만들기 전이면 잠시 후 재시도
    if (!data) { await new Promise(r => setTimeout(r, 600)); return loadProfile(); }
    return data as Profile;
  }
  const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

  return {
    /* ---------- auth ---------- */
    async getSession() {
      const { data: { session } } = await sb.auth.getSession();
      return session ? loadProfile() : null;
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_ev, session) => {
        // 콜백 안에서 직접 await 하면 교착이 생길 수 있어 다음 틱으로
        setTimeout(() => { session ? loadProfile().then(cb).catch(() => cb(null)) : cb(null); }, 0);
      });
      return () => data.subscription.unsubscribe();
    },
    async signInWithGoogle() {
      // 구글 로그인 → Supabase 콜백 → 이 앱 주소로 복귀. 같은 이메일의 기존 계정이 있으면 자동으로 합쳐짐
      const { error } = await sb.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin + window.location.pathname, queryParams: { prompt: 'select_account' } },
      });
      fail(error);
    },
    async signIn(email, password) {
      const { error } = await sb.auth.signInWithPassword({ email, password }); fail(error);
    },
    async signUp(email, password, name, phone) {
      const { error } = await sb.auth.signUp({ email, password, options: { data: { name, phone } } }); fail(error);
    },
    async signOut() { await sb.auth.signOut(); },
    refreshProfile: loadProfile,
    async updateMyAccount(patch) {
      const attrs: { email?: string; password?: string } = {};
      if (patch.email) attrs.email = patch.email;
      if (patch.password) attrs.password = patch.password;
      if (!Object.keys(attrs).length) return;
      const { error } = await sb.auth.updateUser(attrs); fail(error);
      if (patch.email) { const { data: { user } } = await sb.auth.getUser(); if (user) await sb.from('profiles').update({ email: patch.email }).eq('id', user.id); }
    },
    async updateMyProfile(patch) {
      const { data: { user } } = await sb.auth.getUser();
      if (!user) throw new Error('로그인이 필요합니다');
      const { error } = await sb.from('profiles').update(patch).eq('id', user.id); fail(error);
    },

    /* ---------- requests ---------- */
    async listRequests() {
      const { data, error } = await sb.from('requests').select('*').is('deleted_at', null).order('submitted_at', { ascending: false });
      fail(error); return (data ?? []) as Request[];
    },
    subscribeRequests(cb) {
      const ch = sb.channel('requests-live').on('postgres_changes', { event: '*', schema: 'public', table: 'requests' }, () => cb()).subscribe();
      return () => { sb.removeChannel(ch); };
    },
    async setRequestStatus(id, status, team) {
      if (status === '신규') {
        // v21(41차): 되돌리기(보류)는 서버 함수 release_request 로 — 기사는 되돌린 뒤의 행(담당 없음)을 볼 수 없어 직접 UPDATE 가 RLS 에 막힘.
        //  v21 SQL 실행 전이면 함수가 없음(PGRST202·42883) → 예전처럼 직접 UPDATE
        const rel = await sb.rpc('release_request', { rid: id });
        if (!rel.error) return;
        if (!/PGRST202|42883/.test(rel.error.code ?? '') && !/release_request/.test(rel.error.message ?? '')) fail(rel.error);
      }
      const patch: Partial<Request> = { status };
      if ((status === '접수완료' || status === '출동중') && team) {
        patch.assignee_id = team.lead.id; patch.assignee_name = team.lead.name;
        patch.assignee2_id = team.sub?.id ?? null; patch.assignee2_name = team.sub?.name ?? null;
      }
      if (status === '신규') { patch.assignee_id = null; patch.assignee_name = null; patch.assignee2_id = null; patch.assignee2_name = null; }
      const { error } = await sb.from('requests').update(await withTeamFix(id, patch)).eq('id', id); fail(error);
    },
    async saveChecklist(id, kind, done) {
      const { data, error: e1 } = await sb.from('requests').select('checklist').eq('id', id).single(); fail(e1);
      const cur = (data?.checklist ?? {}) as Record<string, unknown>;
      const { error } = await sb.from('requests').update({ checklist: { ...cur, [kind]: done } }).eq('id', id); fail(error);
    },
    async completeRequest(id, reportUrl, record) {
      const { error } = await sb.from('requests').update({ status: '완료', report_url: reportUrl, record }).eq('id', id); fail(error);
    },
    async createDoneRecord(input, record, team) {
      // 한 번의 insert 로 바로 '완료' — completed_at 은 update 트리거가 찍는 값이라 여기서는 직접 넣음. RLS: insert 는 관리자만
      const { data: { user } } = await sb.auth.getUser();
      const { data, error } = await sb.from('requests').insert({ ...input, source: 'manual', status: '완료', record, completed_at: new Date().toISOString(), created_by: user?.id,
        assignee_id: team?.lead.id ?? null, assignee_name: team?.lead.name ?? null, assignee2_id: team?.sub?.id ?? null, assignee2_name: team?.sub?.name ?? null }).select().single();
      fail(error); return data as Request;
    },
    async updateRecord(id, record) {
      const { error } = await sb.from('requests').update({ record }).eq('id', id); fail(error);
    },
    async createRequest(input, assign) {
      const { data: { user } } = await sb.auth.getUser();
      // 52차: 상태·정·부를 한 번의 insert 로(기사가 추가하는 건은 본인이 정·부여야 RLS v28 통과 + 바로 자기 일정에 보임). 팀 정보(team_id)는 48차 규칙대로 같이 계산
      let extra: Record<string, unknown> = {};
      if (assign) {
        const { data: tl } = await sb.from('teams').select('*');
        extra = { ...assign, ...(tl ? teamPatchFor(assign, null, tl as TeamRow[]) : {}) };
      }
      const { data, error } = await sb.from('requests').insert({ ...input, source: 'manual', created_by: user?.id, ...extra }).select().single();
      if (error && /42501|row-level security/i.test(error.code + ' ' + error.message)) throw new Error(assign && (assign.assignee_id || assign.assignee2_id) ? '신청을 추가할 권한이 없습니다 — 기사는 본인이 정 또는 부로 들어간 신청만 추가할 수 있습니다 (Supabase 에서 migration-v28 SQL 을 먼저 실행해야 합니다)' : '신청을 추가할 권한이 없습니다 — 기사는 본인을 정 또는 부로 지정해야 합니다');
      fail(error); return data as Request;
    },
    async submitPublicRequest(input) {
      const { data, error } = await sb.rpc('submit_public_request', { payload: input }); fail(error); return data as string;
    },
    async getSlotStatus(day, apt) {
      const { data, error } = await sb.rpc('public_slot_status', { day, apt: apt?.trim() || null }); fail(error); return data as SlotStatus;
    },
    async updateRequest(id, input) {
      const { error } = await sb.from('requests').update(await withTeamFix(id, input)).eq('id', id); fail(error);
    },
    async listTechs() {
      const { data, error } = await sb.rpc('list_techs'); fail(error); return (data ?? []) as TechRef[];
    },
    async deleteRequest(id) {
      const { error } = await sb.from('requests').update({ deleted_at: new Date().toISOString() }).eq('id', id); fail(error);
    },

    /* ---------- 단지 ---------- */
    async listApartments() {
      const { data, error } = await sb.rpc('public_apartments'); fail(error); return (data ?? []) as ApartmentPublic[];
    },
    async listHolidays() {
      const { data, error } = await sb.from('holidays').select('day,name'); fail(error);
      return Object.fromEntries(((data ?? []) as { day: string; name: string }[]).map(h => [h.day, h.name]));
    },
    async listClosedDays() {
      // v22: slot 열('' = 하루 전체). v22 SQL 실행 전이면 slot 열이 없어 실패(42703) → v20 모양(apt 만) → 그것도 없으면 v15 모양으로 다시 읽음
      type Row = { day: string; reason: string; apt?: string; slot?: string };
      const q = (cols: string) => sb.from('closed_days').select(cols).order('day') as unknown as Promise<{ data: Row[] | null; error: { code?: string; message: string } | null }>;
      let cur = await q('day,reason,apt,slot');
      if (cur.error?.code === '42703') cur = await q('day,reason,apt');
      if (cur.error?.code === '42703') cur = await q('day,reason');
      fail(cur.error);
      return (cur.data ?? []).map(c => ({ day: c.day, reason: c.reason, apt: c.apt ?? '', slot: c.slot ?? '', kind: 'closed' as const }));
    },
    async addClosedDay(day, reason, apt = '', slot = '') {
      const { error } = await sb.from('closed_days').upsert({ day, reason, apt, slot }, { onConflict: 'day,apt,slot' });
      if (error && /slot|apt|42703|PGRST204|42P10/.test(error.code + ' ' + error.message)) throw new Error('단지별·시간대별 접수 중지는 Supabase 에서 migration-v22 SQL 을 먼저 실행해야 합니다');
      fail(error);
    },
    async removeClosedDay(day, apt = '', slot = '') {
      let { error } = await sb.from('closed_days').delete().eq('day', day).eq('apt', apt).eq('slot', slot);
      if (error?.code === '42703' && !slot) ({ error } = await sb.from('closed_days').delete().eq('day', day).eq('apt', apt));   // v22 SQL 실행 전(slot 열 없음)
      if (error?.code === '42703' && !apt && !slot) ({ error } = await sb.from('closed_days').delete().eq('day', day));   // v20 SQL 실행 전
      fail(error);
    },
    async publicClosedDays(apt) {
      const { data, error } = await sb.rpc('public_closed_days', { apt: apt?.trim() || null }); fail(error); return (data ?? []) as ClosedDay[];
    },
    async listVacations() {
      // 지난달 1일 이후에 끝나는 휴가(시작일순) — 지난 기록은 화면에서 쓰지 않음
      const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
      const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
      const { data, error } = await sb.from('tech_vacations').select('*').gte('end_day', from).order('start_day'); fail(error); return (data ?? []) as Vacation[];
    },
    async addVacation(v) { const { error } = await sb.from('tech_vacations').insert(v); fail(error); },
    async removeVacation(id) { const { error } = await sb.from('tech_vacations').delete().eq('id', id); fail(error); },
    /* ---------- 기사별 요일 휴무 (v25, 47차) ---------- */
    async listWeeklyOff() {
      const { data, error } = await sb.from('tech_weekly_off').select('*').order('dow').order('slot');
      if (error && /42P01/.test(error.code ?? '')) return [];   // v25 SQL 실행 전
      fail(error); return (data ?? []) as WeeklyOff[];
    },
    async addWeeklyOff(w) {
      const { error } = await sb.from('tech_weekly_off').insert(w);
      if (error && /42P01/.test(error.code ?? '')) throw new Error('요일 휴무는 Supabase 에서 migration-v25 SQL 을 먼저 실행해야 합니다');
      if (error && /23505/.test(error.code ?? '')) throw new Error('이미 등록된 요일 휴무입니다');
      fail(error);
    },
    async removeWeeklyOff(id) { const { error } = await sb.from('tech_weekly_off').delete().eq('id', id); fail(error); },
    async adminListApartments() {
      const { data, error } = await sb.from('apartments').select('*').order('sort').order('name'); fail(error); return (data ?? []) as Apartment[];
    },
    async addApartment(name, info) { const { error } = await sb.from('apartments').insert({ name, ...(info ?? {}) }); fail(error); },
    async setApartment(id, patch) {
      const { error } = await sb.from('apartments').update(patch).eq('id', id);
      if (error && patch.team_exclude && /team_exclude|42703|PGRST204/.test(error.code + ' ' + error.message)) throw new Error('배정 제외 팀 저장은 Supabase 에서 migration-v27 SQL 을 먼저 실행해야 합니다');
      if (error && patch.team_priority && /team_priority|42703|PGRST204/.test(error.code + ' ' + error.message)) throw new Error('팀 우선순위 저장은 Supabase 에서 migration-v24 SQL 을 먼저 실행해야 합니다');
      fail(error);
    },
    async deleteApartment(id) { const { error } = await sb.from('apartments').delete().eq('id', id).eq('active', false); fail(error); },

    /* ---------- 출동 팀 (45차, v24) ---------- */
    async listTeams() {
      const { data, error } = await sb.from('teams').select('*').order('sort').order('name');
      if (error && /42P01|teams/.test(error.code + ' ' + error.message)) return [];   // v24 SQL 실행 전 — 팀 없음으로 동작
      fail(error); return (data ?? []) as TeamRow[];
    },
    async addTeam(t) {
      const { error } = await sb.from('teams').insert(t);
      if (error && /42P01/.test(error.code ?? '')) throw new Error('출동 팀은 Supabase 에서 migration-v24 SQL 을 먼저 실행해야 합니다');
      fail(error);
    },
    async setTeam(id, patch) { const { error } = await sb.from('teams').update(patch).eq('id', id); fail(error); },
    async deleteTeam(id) { const { error } = await sb.from('teams').delete().eq('id', id); fail(error); },
    async autoAssign(id) {
      const { data, error } = await sb.rpc('admin_auto_assign', { rid: id });
      if (error && /PGRST202|42883/.test(error.code ?? '')) throw new Error('자동 배정은 Supabase 에서 migration-v24 SQL 을 먼저 실행해야 합니다');
      fail(error); return data as AutoAssignResult;
    },

    /* ---------- admin ---------- */
    async listProfiles() {
      const { data, error } = await sb.from('profiles').select('*').order('created_at', { ascending: false }); fail(error); return (data ?? []) as Profile[];
    },
    async setProfile(id, patch) {
      const { error } = await sb.from('profiles').update(patch).eq('id', id); fail(error);
    },
    async adminDeleteUser(id) {
      const { error } = await sb.rpc('admin_delete_user', { uid: id });
      if (error && /PGRST202|42883/.test(error.code ?? '')) throw new Error('계정 삭제는 Supabase 에서 migration-v23 SQL 을 먼저 실행해야 합니다');
      fail(error);
    },
    async adminUpdateAuth(id, patch) {
      const { error } = await sb.rpc('admin_update_user', { uid: id, new_email: patch.email ?? null, new_password: patch.password ?? null }); fail(error);
    },
  };
}
