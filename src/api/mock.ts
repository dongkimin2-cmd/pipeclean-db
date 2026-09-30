/**
 * 목업 API — 서버 없이 화면을 띄우기 위한 가짜 구현 (VITE_MOCK=1)
 *  - 이메일에 'admin' 이 들어가면 관리자, 'pending' 이 들어가면 승인 대기 상태로 로그인됨. Google 버튼은 기사(김성동)
 *  - 데이터는 메모리에만 있으며 새로고침하면 초기화됨
 */
import { EMPTY_APT_INFO, type Apartment, type Api, type Profile, type Request, type SizeOption } from '../lib/types';

// 목업용 공휴일(실제 모드는 DB 의 holidays 표를 씀)
// 목업 접수 중지일(v15) — 처음엔 없음, 설정 탭에서 추가
const closedDays: Record<string, string> = {};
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

    async listRequests() { return delay(requests.filter(r => !r.deleted_at)); },
    subscribeRequests(cb) { reqListeners.add(cb); return () => { reqListeners.delete(cb); }; },
    async setRequestStatus(id, status, assignee) {
      requests = requests.map(r => r.id !== id ? r : {
        ...r, status,
        assignee_id: (status === '출동중' || status === '접수완료') ? (assignee?.id ?? r.assignee_id) : status === '신규' ? null : r.assignee_id,
        assignee_name: (status === '출동중' || status === '접수완료') ? (assignee?.name ?? r.assignee_name) : status === '신규' ? null : r.assignee_name,
        updated_at: now(),
      });
      emitReq();
    },
    async saveChecklist(id, kind, done) { requests = requests.map(r => r.id === id ? { ...r, checklist: { ...(r.checklist ?? {}), [kind]: done }, updated_at: now() } : r); emitReq(); },
    async completeRequest(id, reportUrl, record) {
      requests = requests.map(r => r.id === id ? { ...r, status: '완료', report_url: reportUrl, record, completed_at: r.completed_at ?? now(), updated_at: now() } : r); emitReq();
    },
    async updateRecord(id, record) { requests = requests.map(r => r.id === id ? { ...r, record, updated_at: now() } : r); emitReq(); },
    async createRequest(input) {
      const r: Request = { id: 'q' + uid(), source: 'manual', external_id: null, ...input, status: '신규', assignee_id: null, assignee_name: null, submitted_at: now(), created_by: me?.id ?? null, deleted_at: null, updated_at: now(), report_url: null, record: null, completed_at: null };
      requests.unshift(r); emitReq(); return r;
    },
    async submitPublicRequest(input) {
      const st = await this.getSlotStatus(input.wish.slice(0, 10), aptOfAddr(input.addr));
      if (st.closed) throw new Error(st.closed);
      if ((st.slots[input.wish.slice(11)] ?? 0) >= st.capacity) throw new Error(input.wish + '는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요');
      const r: Request = { id: 'q' + uid(), source: 'web', external_id: null, ...input, status: '신규', assignee_id: null, assignee_name: null, submitted_at: now(), created_by: null, deleted_at: null, updated_at: now(), report_url: null, record: null, completed_at: null };
      requests.unshift(r); emitReq(); return delay(r.id);
    },
    async getSlotStatus(day, apt) {
      const dow = new Date(day + 'T00:00:00').getDay();
      // 하루 한 단지(v17): 그 날 미삭제 신청 중 다른 단지 건이 있으면 막음 (주소 앞 단지명으로 판정)
      const other = apt ? requests.find(r => !r.deleted_at && r.wish.startsWith(day) && aptOfAddr(r.addr) && aptOfAddr(r.addr) !== apt) : undefined;
      const otherApt = other ? aptOfAddr(other.addr) : null;
      const closed = dow === 0 || dow === 6 ? '주말에는 접수할 수 없습니다' : HOLIDAYS[day] ? `공휴일(${HOLIDAYS[day]})에는 접수할 수 없습니다`
        : day in closedDays ? '이 날은 접수를 받지 않습니다' + (closedDays[day] ? ` (${closedDays[day]})` : '')
        : otherApt ? '이 날은 마감되었습니다 — 다른 날짜를 선택해 주세요' : null;
      const slots: Record<string, number> = {};
      for (const t of TIMES) slots[t] = requests.filter(r => !r.deleted_at && r.wish === day + ' ' + t).length;
      return delay({ closed, capacity: 1, slots, other_apt: otherApt });
    },
    async updateRequest(id, input) { requests = requests.map(r => r.id === id ? { ...r, ...input, updated_at: now() } : r); emitReq(); },
    async deleteRequest(id) { requests = requests.map(r => r.id === id ? { ...r, deleted_at: now() } : r); emitReq(); },

    async listApartments() { return delay(apartments.filter(a => a.active).map(a => ({ name: a.name, sizes: a.sizes }))); },
    async listHolidays() { return delay({ ...HOLIDAYS }); },
    async listClosedDays() { return delay(Object.entries(closedDays).sort().map(([day, reason]) => ({ day, reason, kind: 'closed' as const }))); },
    async addClosedDay(day, reason) { closedDays[day] = reason; await delay(undefined); },
    async removeClosedDay(day) { delete closedDays[day]; await delay(undefined); },
    async publicClosedDays(apt) {
      const t = new Date(); t.setHours(0, 0, 0, 0); const end = new Date(t.getTime() + 60 * 86400000);
      const inRange = (d: string) => { const x = new Date(d + 'T00:00:00'); return x >= t && x <= end; };
      const base = [...Object.entries(HOLIDAYS).filter(([d]) => inRange(d)).map(([day, reason]) => ({ day, reason, kind: 'holiday' as const })),
        ...Object.entries(closedDays).filter(([d]) => inRange(d) && !HOLIDAYS[d]).map(([day, reason]) => ({ day, reason, kind: 'closed' as const }))];
      // v17: 다른 단지 건이 잡힌 날 (하루 한 단지)
      const other: { day: string; reason: string; kind: 'other' }[] = [];
      if (apt) for (const r of [...requests].sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))) {
        const d = r.wish.slice(0, 10), o = aptOfAddr(r.addr);
        if (r.deleted_at || !/^\d{4}-\d{2}-\d{2}/.test(r.wish) || !inRange(d) || !o || o === apt) continue;
        if (base.some(b => b.day === d) || other.some(b => b.day === d)) continue;
        other.push({ day: d, reason: o, kind: 'other' });
      }
      return delay([...base, ...other].sort((a, b) => a.day.localeCompare(b.day)));
    },
    async adminListApartments() { return delay([...apartments]); },
    async addApartment(name, info) {
      if (apartments.some(a => a.name === name)) throw new Error('이미 있는 단지입니다');
      apartments.push({ id: 'a' + uid(), name, active: true, sort: apartments.length, created_at: now(), ...EMPTY_APT_INFO, sizes: [], ...(info ?? {}) });
    },
    async setApartment(id, patch) { const a = apartments.find(x => x.id === id); if (a) Object.assign(a, patch); },
    async deleteApartment(id) { const i = apartments.findIndex(x => x.id === id && !x.active); if (i >= 0) apartments.splice(i, 1); },
    async listProfiles() { return delay([...profiles]); },
    async setProfile(id, patch) { const p = profiles.find(x => x.id === id); if (p) Object.assign(p, patch); if (me?.id === id) { me = { ...me!, ...patch }; emit(); } },
    async adminUpdateAuth(id, patch) { const p = profiles.find(x => x.id === id); if (p && patch.email) p.email = patch.email; },
  };
  (window as unknown as { __mockApi: Api }).__mockApi = apiObj;   // 테스트 자동화용
  return apiObj;
}
