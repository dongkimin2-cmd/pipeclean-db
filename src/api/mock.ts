/**
 * 목업 API — 서버 없이 화면을 띄우기 위한 가짜 구현 (VITE_MOCK=1)
 *  - 이메일에 'admin' 이 들어가면 관리자, 'pending' 이 들어가면 승인 대기 상태로 로그인됨. Google 버튼은 기사(김성동)
 *  - 데이터는 메모리에만 있으며 새로고침하면 초기화됨
 */
import { EMPTY_APT_INFO, crewShort, type Apartment, type Api, type Profile, type Request, type SizeOption, type Vacation } from '../lib/types';

// 목업용 공휴일(실제 모드는 DB 의 holidays 표를 씀)
// 목업 접수 중지일(v15) — 처음엔 없음, 설정 탭에서 추가
let closedDays: { day: string; apt: string; slot: string; reason: string }[] = [];   // v20: apt '' = 전체 단지 · v22: slot '' = 하루 전체, 시간대 = 그 시간대만
/** 그 날 그 단지에 걸리는 하루 전체 중지 한 줄 — 전체 단지 중지가 우선 (서버 day_closed_reason 과 같은 규칙) */
const closedFor = (day: string, apt?: string) => closedDays.filter(c => c.day === day && c.slot === '' && (c.apt === '' || c.apt === (apt ?? '').trim())).sort((a, b) => a.apt.localeCompare(b.apt))[0];
/** 그 날 그 시간대 중지 한 줄 (서버 slot_closed_reason) */
const slotClosedFor = (day: string, slot: string, apt?: string) => closedDays.filter(c => c.day === day && c.slot === slot && (c.apt === '' || c.apt === (apt ?? '').trim())).sort((a, b) => a.apt.localeCompare(b.apt))[0];
const HOLIDAYS: Record<string, string> = { '2026-10-03': '개천절', '2026-10-05': '개천절 대체공휴일', '2026-10-09': '한글날', '2026-12-25': '성탄절', '2027-01-01': '신정' };
const TIMES = ['9:00~11:00', '12:00~14:00', '15:00~17:00'];
const uid = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toISOString();

export function createMockApi(): Api {
  const profiles: Profile[] = [
    { id: 'u-admin', email: 'admin@example.com', name: '관리자', phone: '010-1000-0000', role: 'admin', approved: true, created_at: '2026-08-01T00:00:00Z' },
    { id: 'u-kim', email: 'kim@example.com', name: '김성동', phone: '010-2000-0000', role: 'tech', approved: true, created_at: '2026-08-02T00:00:00Z' },
    { id: 'u-min', email: 'min@example.com', name: '민동기', phone: '010-3000-0000', role: 'tech', approved: true, created_at: '2026-08-02T00:00:00Z' },
    { id: 'u-new', email: 'new@example.com', name: '이준호', phone: '', role: 'tech', approved: false, created_at: '2026-08-31T09:00:00Z' },
  ];
  let requests: Request[] = [
    { id: 'q1', source: 'form', external_id: 'x#1', name: '', phone: '010-1234-5678', addr: '인덕원센트럴자이아파트 712동 1203호', wish: '2026-09-22 9:00~11:00', extras: '평형·가격: 30평형(320,000원)', status: '신규', assignee_id: null, assignee_name: null, submitted_at: '2026-08-30T05:22:00Z', created_by: null, deleted_at: null, updated_at: now(), report_url: null, record: null, completed_at: null },
    { id: 'q2', source: 'form', external_id: 'x#2', name: '', phone: '010-9876-5432', addr: '인덕원센트럴자이아파트 105동 301호', wish: '2026-09-21 12:00~14:00', extras: '', status: '출동중', assignee_id: 'u-kim', assignee_name: '김성동', submitted_at: '2026-08-30T00:05:00Z', created_by: null, deleted_at: null, updated_at: now(), report_url: null, record: null, completed_at: null },
    { id: 'q3', source: 'manual', external_id: null, name: '', phone: '010-5555-1212', addr: '인덕원센트럴자이아파트 203동 1501호', wish: '2026-09-11 15:00~17:00', extras: '평형·가격: 25평형(300,000원) · 메모: 방 2개만 난방이 약함', status: '완료', assignee_id: 'u-kim', assignee_name: '김성동', submitted_at: '2026-08-29T09:40:00Z', created_by: 'u-admin', deleted_at: null, updated_at: now(), report_url: 'https://drive.google.com/drive/folders/mock', record: { work_date: '2026-09-11', completion_year: 2004, pipe_material: '동관', worker_name: '김성동', worker_phone: '010-2000-0000', client_phone: '010-5555-1212', s_dirty: 12.5, s_clean: 0.31, h_dirty: 48, h_clean: 6.2, memo: '방 2개만 난방이 약함', pdf_url: 'https://drive.google.com/file/mock' }, completed_at: '2026-09-11T08:30:00Z' },
  ];
  // 목업 데이터 (실제 모드는 관리자가 설정 탭에서 단지별로 입력 — 기본값 없음)
  const MOCK_SIZES: SizeOption[] = [{ size: '25평형', price: 300000 }, { size: '30평형', price: 320000 }];
  // 주소 앞의 단지명 (목업 단지 목록에서 가장 긴 접두어) — 없으면 ''. 하루 한 단지 규칙(v17) 판정용
  const aptOfAddr = (addr: string) => apartments.filter(a => addr === a.name || addr.startsWith(a.name + ' ')).sort((a, b) => b.name.length - a.name.length)[0]?.name ?? '';
  const apartments: Apartment[] = [{ id: 'a1', name: '인덕원센트럴자이아파트', active: true, sort: 0, sizes: MOCK_SIZES, created_at: '2026-09-01T00:00:00Z', address: '경기 안양시 동안구 관양동', households: 1300, built_year: 2004, heating: '지역난방', ad_cost: 150000 }];
  // 기사 휴가(v19) — 처음엔 없음. 내 정보·기사 관리에서 추가
  let vacations: Vacation[] = [];
  /** 출동 가능 기사가 모자란 날인지 (서버 crew_short(v21) 와 같은 규칙 — 단지와 무관하게 승인된 계정 전체에서 휴가가 아닌 사람이 2명 미만) */
  const shortOn = (day: string) => crewShort(profiles.filter(p => p.approved).map(p => p.id), day, vacations);
  /** 오늘(로컬) YYYY-MM-DD — 당일 접수 불가(v21) 판정용 */
  const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  let me: Profile | null = null;
  const listeners = new Set<(p: Profile | null) => void>();
  const reqListeners = new Set<() => void>();
  const emit = () => listeners.forEach(f => f(me));
  const emitReq = () => reqListeners.forEach(f => f());
  const delay = <T,>(v: T) => new Promise<T>(r => setTimeout(() => r(v), 80));

  // 테스트 자동화용: window.__mockLogin('admin') 등으로 즉시 로그인
  (window as unknown as { __mockLogin: (k: string) => void }).__mockLogin = (k) => {
    me = k === 'admin' ? profiles[0] : k === 'pending' ? profiles[3] : profiles[1]; emit();
  };

  const apiObj: Api = {
    async getSession() { return me; },
    onAuthChange(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    async signInWithGoogle() { me = profiles[1]; emit(); },
    async signIn(email) {
      me = email.includes('admin') ? profiles[0] : email.includes('pending') ? profiles[3] : profiles[1];
      emit();
    },
    async signUp(email, _pw, name, phone) {
      const p: Profile = { id: 'u-' + uid(), email, name, phone, role: 'tech', approved: false, created_at: now() };
      profiles.push(p); me = p; emit();
    },
    async signOut() { me = null; emit(); },
    async refreshProfile() { return me; },
    async updateMyAccount(patch) { if (!me) return; if (patch.email) { const p = profiles.find(x => x.id === me!.id); if (p) p.email = patch.email; me = { ...me, email: patch.email }; emit(); } },
    async updateMyProfile(patch) {
      if (!me) return;
      const p = profiles.find(x => x.id === me!.id); if (p) Object.assign(p, patch);
      me = { ...me, ...patch }; emit();   // 새 객체여야 화면이 갱신됨
    },

    async listRequests() {
      // v21(41차): 기사는 자기가 정·부로 지정된 건만 (서버 RLS can_see_request 와 동일), 관리자는 전부
      const vis = (r: Request) => !r.deleted_at && (!me || me.role === 'admin' || r.assignee_id === me.id || r.assignee2_id === me.id);
      return delay(requests.filter(vis));
    },
    subscribeRequests(cb) { reqListeners.add(cb); return () => { reqListeners.delete(cb); }; },
    async setRequestStatus(id, status, team) {
      // v21(41차): 기사 지정(팀을 주는 접수)은 관리자만 — 기사는 자기 건의 출동(팀 유지)·반납(신규)만 (서버 RLS: 기사는 자기 건만 고칠 수 있고, 신규 건은 보이지 않음)
      const cur = requests.find(r => r.id === id);
      if (me && me.role !== 'admin' && cur && cur.assignee_id !== me.id && cur.assignee2_id !== me.id) throw new Error('관리자가 지정한 건만 처리할 수 있습니다');
      const on = status === '출동중' || status === '접수완료';
      requests = requests.map(r => r.id !== id ? r : {
        ...r, status,
        assignee_id: on ? (team ? team.lead.id : r.assignee_id) : status === '신규' ? null : r.assignee_id,
        assignee_name: on ? (team ? team.lead.name : r.assignee_name) : status === '신규' ? null : r.assignee_name,
        assignee2_id: on ? (team ? team.sub?.id ?? null : r.assignee2_id ?? null) : status === '신규' ? null : r.assignee2_id ?? null,
        assignee2_name: on ? (team ? team.sub?.name ?? null : r.assignee2_name ?? null) : status === '신규' ? null : r.assignee2_name ?? null,
        updated_at: now(),
      });
      emitReq();
    },
    async listTechs() { return delay(profiles.filter(p => p.approved).map(p => ({ id: p.id, name: p.name, phone: p.phone, email: p.email, role: p.role }))); },
    async saveChecklist(id, kind, done) { requests = requests.map(r => r.id === id ? { ...r, checklist: { ...(r.checklist ?? {}), [kind]: done }, updated_at: now() } : r); emitReq(); },
    async completeRequest(id, reportUrl, record) {
      requests = requests.map(r => r.id === id ? { ...r, status: '완료', report_url: reportUrl, record, completed_at: r.completed_at ?? now(), updated_at: now() } : r); emitReq();
    },
    async createDoneRecord(input, record, team) {
      if (!me || me.role !== 'admin') throw new Error('관리자만 추가할 수 있습니다');
      const r: Request = { id: 'q' + uid(), source: 'manual', external_id: null, ...input, status: '완료', assignee_id: team?.lead.id ?? null, assignee_name: team?.lead.name ?? null, assignee2_id: team?.sub?.id ?? null, assignee2_name: team?.sub?.name ?? null,
        submitted_at: now(), created_by: me.id, deleted_at: null, updated_at: now(), report_url: null, record, completed_at: now() };
      requests.unshift(r); emitReq(); return r;
    },
    async updateRecord(id, record) { requests = requests.map(r => r.id === id ? { ...r, record, updated_at: now() } : r); emitReq(); },
    async createRequest(input) {
      const r: Request = { id: 'q' + uid(), source: 'manual', external_id: null, ...input, status: '신규', assignee_id: null, assignee_name: null, submitted_at: now(), created_by: me?.id ?? null, deleted_at: null, updated_at: now(), report_url: null, record: null, completed_at: null };
      requests.unshift(r); emitReq(); return r;
    },
    async submitPublicRequest(input) {
      const st = await this.getSlotStatus(input.wish.slice(0, 10), aptOfAddr(input.addr));
      if (st.same_day || input.wish.slice(0, 10) <= todayYmd()) throw new Error('당일 신청은 받지 않습니다. 내일 이후 날짜를 선택해 주세요');   // v21
      if (st.closed) throw new Error(st.closed);
      if (st.closed_slots?.[input.wish.slice(11)]) throw new Error(input.wish.slice(11) + ' ' + st.closed_slots[input.wish.slice(11)]);   // v22
      if ((st.slots[input.wish.slice(11)] ?? 0) >= st.capacity) throw new Error(input.wish + '는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요');
      const r: Request = { id: 'q' + uid(), source: 'web', external_id: null, ...input, status: '신규', assignee_id: null, assignee_name: null, submitted_at: now(), created_by: null, deleted_at: null, updated_at: now(), report_url: null, record: null, completed_at: null };
      requests.unshift(r); emitReq(); return delay(r.id);
    },
    async getSlotStatus(day, apt) {
      const dow = new Date(day + 'T00:00:00').getDay();
      const closed = dow === 0 || dow === 6 ? '주말에는 접수할 수 없습니다' : HOLIDAYS[day] ? `공휴일(${HOLIDAYS[day]})에는 접수할 수 없습니다`
        : closedFor(day, apt) ? '이 날은 접수를 받지 않습니다' + (closedFor(day, apt).reason ? ` (${closedFor(day, apt).reason})` : '') : null;
      const short = shortOn(day);   // v19 → v21: 출동 가능 기사 부족(휴가, 전체 기사 기준) — 고객에게는 사유 없이 "마감"
      const sameDay = day === todayYmd();   // v21: 당일은 신청 페이지에서 접수 불가(주말·공휴일·중지일 사유가 있으면 그쪽 우선)
      const slots: Record<string, number> = {};
      // v18: apt 를 주면 그 단지 건만 셈 — 다른 단지끼리는 같은 시간대에 겹쳐도 됨
      const closed_slots: Record<string, string> = {};
      for (const t of TIMES) {
        slots[t] = requests.filter(r => !r.deleted_at && r.wish === day + ' ' + t && (!apt || aptOfAddr(r.addr) === apt)).length;
        const sc = slotClosedFor(day, t, apt); if (sc) closed_slots[t] = '이 시간대는 접수를 받지 않습니다' + (sc.reason ? ` (${sc.reason})` : '');   // v22
      }
      return delay({ closed: closed ?? (sameDay ? '당일 신청은 받지 않습니다 — 내일 이후 날짜를 선택해 주세요' : short ? '이 날은 마감되었습니다 — 다른 날짜를 선택해 주세요' : null), capacity: 1, slots, short_staff: short, same_day: sameDay, closed_slots });
    },
    async updateRequest(id, input) { requests = requests.map(r => r.id === id ? { ...r, ...input, updated_at: now() } : r); emitReq(); },
    async deleteRequest(id) { requests = requests.map(r => r.id === id ? { ...r, deleted_at: now() } : r); emitReq(); },

    async listApartments() { return delay(apartments.filter(a => a.active).map(a => ({ name: a.name, sizes: a.sizes }))); },
    async listHolidays() { return delay({ ...HOLIDAYS }); },
    async listClosedDays() { return delay([...closedDays].sort((a, b) => a.day.localeCompare(b.day) || a.apt.localeCompare(b.apt) || a.slot.localeCompare(b.slot)).map(c => ({ ...c, kind: 'closed' as const }))); },
    async addClosedDay(day, reason, apt = '', slot = '') { closedDays = [...closedDays.filter(c => !(c.day === day && c.apt === apt && c.slot === slot)), { day, apt, slot, reason }]; await delay(undefined); },
    async removeClosedDay(day, apt = '', slot = '') { closedDays = closedDays.filter(c => !(c.day === day && c.apt === apt && c.slot === slot)); await delay(undefined); },
    async publicClosedDays(apt) {
      const t = new Date(); t.setHours(0, 0, 0, 0); const end = new Date(t.getTime() + 60 * 86400000);
      const inRange = (d: string) => { const x = new Date(d + 'T00:00:00'); return x >= t && x <= end; };
      // v21: 기사 부족일(평일·공휴일 아님·접수 중지일 아님)은 단지와 무관하게 kind 'staff' 로
      const staff: { day: string; reason: string; kind: 'staff' }[] = [];
      for (let x = new Date(t); x <= end; x = new Date(x.getTime() + 86400000)) {
        const d = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
        if (x.getDay() !== 0 && x.getDay() !== 6 && !HOLIDAYS[d] && !closedFor(d, apt) && shortOn(d)) staff.push({ day: d, reason: '', kind: 'staff' });
      }
      return delay([...Object.entries(HOLIDAYS).filter(([d]) => inRange(d)).map(([day, reason]) => ({ day, reason, kind: 'holiday' as const })),
        ...Array.from(new Set(closedDays.map(c => c.day))).filter(d => inRange(d) && !HOLIDAYS[d] && closedFor(d, apt)).map(day => ({ day, reason: closedFor(day, apt).reason, kind: 'closed' as const })), ...staff].sort((a, b) => a.day.localeCompare(b.day)));
    },
    async listVacations() { return delay([...vacations].sort((a, b) => a.start_day.localeCompare(b.start_day))); },
    async addVacation(v) {
      if (!me || !me.approved || (me.role !== 'admin' && v.tech_id !== me.id)) throw new Error('본인 휴가만 입력할 수 있습니다');
      if (v.end_day < v.start_day) throw new Error('종료일이 시작일보다 빠릅니다');
      vacations = [...vacations, { id: 'v' + uid(), created_at: now(), ...v }]; await delay(undefined);
    },
    async removeVacation(id) { vacations = vacations.filter(v => v.id !== id || !(me && (me.role === 'admin' || v.tech_id === me.id))); await delay(undefined); },
    async adminListApartments() { return delay([...apartments]); },
    async addApartment(name, info) {
      if (apartments.some(a => a.name === name)) throw new Error('이미 있는 단지입니다');
      apartments.push({ id: 'a' + uid(), name, active: true, sort: apartments.length, created_at: now(), ...EMPTY_APT_INFO, sizes: [], ...(info ?? {}) });
    },
    async setApartment(id, patch) { const a = apartments.find(x => x.id === id); if (a) Object.assign(a, patch); },
    async deleteApartment(id) { const i = apartments.findIndex(x => x.id === id && !x.active); if (i >= 0) apartments.splice(i, 1); },
    async listProfiles() { return delay([...profiles]); },
    async setProfile(id, patch) { const p = profiles.find(x => x.id === id); if (p) Object.assign(p, patch); if (me?.id === id) { me = { ...me!, ...patch }; emit(); } },
    async adminDeleteUser(id) {
      if (!me || me.role !== 'admin') throw new Error('관리자만 할 수 있습니다');
      if (id === me.id) throw new Error('내 계정은 삭제할 수 없습니다');
      const p = profiles.find(x => x.id === id); if (!p) throw new Error('계정을 찾을 수 없습니다');
      if (p.role === 'admin') throw new Error('다른 관리자 계정은 삭제할 수 없습니다');
      if (requests.some(r => !r.deleted_at && r.status === '출동중' && (r.assignee_id === id || r.assignee2_id === id))) throw new Error('출동 중인 건이 있어 삭제할 수 없습니다. 완료 후 다시 시도하세요');
      profiles.splice(profiles.indexOf(p), 1); vacations = vacations.filter(v => v.tech_id !== id);
      requests = requests.map(r => ({ ...r, assignee_id: r.assignee_id === id ? null : r.assignee_id, assignee2_id: r.assignee2_id === id ? null : r.assignee2_id }));   // on delete set null — 이름은 남음
      emitReq(); await delay(undefined);
    },
    async adminUpdateAuth(id, patch) { const p = profiles.find(x => x.id === id); if (p && patch.email) p.email = patch.email; },
  };
  (window as unknown as { __mockApi: Api }).__mockApi = apiObj;   // 테스트 자동화용
  return apiObj;
}
