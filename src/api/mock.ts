/**
 * 목업 API — 서버 없이 화면을 띄우기 위한 가짜 구현 (VITE_MOCK=1)
 *  - 이메일에 'admin' 이 들어가면 관리자, 'pending' 이 들어가면 승인 대기 상태로 로그인됨
 *  - 데이터는 메모리에만 있으며 새로고침하면 초기화됨
 */
import type { Api, Profile, Record, Request } from '../lib/types';

const PNG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const uid = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toISOString();

export function createMockApi(): Api {
  const profiles: Profile[] = [
    { id: 'u-admin', email: 'admin@example.com', name: '관리자', role: 'admin', approved: true, created_at: '2026-08-01T00:00:00Z' },
    { id: 'u-kim', email: 'kim@example.com', name: '김성동', role: 'tech', approved: true, created_at: '2026-08-02T00:00:00Z' },
    { id: 'u-min', email: 'min@example.com', name: '민동기', role: 'tech', approved: true, created_at: '2026-08-02T00:00:00Z' },
    { id: 'u-new', email: 'new@example.com', name: '이준호', role: 'tech', approved: false, created_at: '2026-08-31T09:00:00Z' },
  ];
  let requests: Request[] = [
    { id: 'q1', source: 'form', external_id: 'x#1', name: '박지은', phone: '010-1234-5678', addr: '서울 노원구 상계주공 7단지 712동 1203호', wish: '9월 2일 오전', extras: '문의사항: 온수 온도가 잘 안 올라요', status: '신규', assignee_id: null, assignee_name: null, submitted_at: '2026-08-30T05:22:00Z', created_by: null, deleted_at: null, updated_at: now() },
    { id: 'q2', source: 'form', external_id: 'x#2', name: '이도현', phone: '010-9876-5432', addr: '서울 도봉구 창동 주공 19단지 1905동 301호', wish: '9월 3일', extras: '', status: '출동중', assignee_id: 'u-kim', assignee_name: '김성동', submitted_at: '2026-08-30T00:05:00Z', created_by: null, deleted_at: null, updated_at: now() },
    { id: 'q3', source: 'manual', external_id: null, name: '최민서', phone: '010-5555-1212', addr: '경기 남양주시 별내동 우미린 203동 1501호', wish: '평일 오후', extras: '메모: 방 2개만 난방이 약함', status: '완료', assignee_id: 'u-kim', assignee_name: '김성동', submitted_at: '2026-08-29T09:40:00Z', created_by: 'u-admin', deleted_at: null, updated_at: now() },
  ];
  const mk = (o: Partial<Record> & Pick<Record, 'id' | 'work_date' | 'addr' | 'before_ntu' | 'after_ntu' | 'q_before' | 'q_after'>): Record => ({
    request_id: null, worker_id: 'u-kim', worker_name: '김성동', client_name: '', client_phone: '', photo_before: 'p', photo_after: 'p', memo: '',
    created_by: 'u-kim', created_at: o.work_date + 'T09:12:00Z', updated_at: now(),
    pct: Math.max(0, (o.before_ntu - o.after_ntu) / o.before_ntu * 100), flow_rec: o.q_after / o.q_before * 100, ...o,
  });
  let records: Record[] = [
    mk({ id: 'h1', work_date: '2026-08-28', addr: '서울 노원구 상계주공 7단지 712동 1203호', before_ntu: 48.2, after_ntu: 3.1, q_before: 4.2, q_after: 9.8, client_name: '박지은', client_phone: '010-1234-5678', request_id: 'q1' }),
    mk({ id: 'h2', work_date: '2026-08-27', addr: '서울 강북구 미아동 SK북한산시티 105동 804호', before_ntu: 31.5, after_ntu: 2.4, q_before: 5.1, q_after: 8.9, worker_name: '민동기', worker_id: 'u-min', created_by: 'u-min' }),
    mk({ id: 'h3', work_date: '2026-08-25', addr: '경기 의정부시 호원동 신도아파트 3동 502호', before_ntu: 62, after_ntu: 4.8, q_before: 3.6, q_after: 9.2, memo: '분배기 밸브 교체 권고' }),
  ];
  const blobs: { [path: string]: string } = {};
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

  return {
    async getSession() { return me; },
    onAuthChange(cb) { listeners.add(cb); return () => { listeners.delete(cb); }; },
    async signIn(email) {
      me = email.includes('admin') ? profiles[0] : email.includes('pending') ? profiles[3] : profiles[1];
      emit();
    },
    async signUp(email, _pw, name) {
      const p: Profile = { id: 'u-' + uid(), email, name, role: 'tech', approved: false, created_at: now() };
      profiles.push(p); me = p; emit();
    },
    async signOut() { me = null; emit(); },
    async refreshProfile() { return me; },

    async listRequests() { return delay(requests.filter(r => !r.deleted_at)); },
    subscribeRequests(cb) { reqListeners.add(cb); return () => { reqListeners.delete(cb); }; },
    async setRequestStatus(id, status, assignee) {
      requests = requests.map(r => r.id !== id ? r : {
        ...r, status,
        assignee_id: status === '출동중' ? (assignee?.id ?? r.assignee_id) : status === '신규' ? null : r.assignee_id,
        assignee_name: status === '출동중' ? (assignee?.name ?? r.assignee_name) : status === '신규' ? null : r.assignee_name,
        updated_at: now(),
      });
      emitReq();
    },
    async createRequest(input) {
      const r: Request = { id: 'q' + uid(), source: 'manual', external_id: null, ...input, status: '신규', assignee_id: null, assignee_name: null, submitted_at: now(), created_by: me?.id ?? null, deleted_at: null, updated_at: now() };
      requests.unshift(r); emitReq(); return r;
    },
    async updateRequest(id, input) { requests = requests.map(r => r.id === id ? { ...r, ...input, updated_at: now() } : r); emitReq(); },
    async deleteRequest(id) { requests = requests.map(r => r.id === id ? { ...r, deleted_at: now() } : r); emitReq(); },

    async listRecords() {
      const L = me?.role === 'admin' ? records : records.filter(r => r.created_by === me?.id);
      return delay([...L].sort((a, b) => b.work_date.localeCompare(a.work_date) || b.created_at.localeCompare(a.created_at)));
    },
    async getRecord(id) { return records.find(r => r.id === id) ?? null; },
    async saveRecord(input, photos, editingId) {
      const id = editingId ?? 'h' + uid();
      const prev = records.find(r => r.id === id);
      const rec = mk({ ...(prev ?? {}), ...input, id, worker_id: prev?.worker_id ?? me?.id ?? null, created_by: prev?.created_by ?? me?.id ?? null, created_at: prev?.created_at ?? now(), photo_before: prev?.photo_before ?? null, photo_after: prev?.photo_after ?? null });
      for (const [k, b] of [['before', photos.before], ['after', photos.after]] as const) {
        if (!b) continue;
        const path = `${id}/${k}.jpg`; blobs[path] = URL.createObjectURL(b);
        if (k === 'before') rec.photo_before = path; else rec.photo_after = path;
      }
      records = prev ? records.map(r => r.id === id ? rec : r) : [rec, ...records];
      return rec;
    },
    async deleteRecord(id) { records = records.filter(r => r.id !== id); },
    async photoUrl(path) { return path ? (blobs[path] ?? PNG) : null; },
    async photoBlob(path) { return fetch(blobs[path] ?? PNG).then(r => r.blob()); },

    async listProfiles() { return delay([...profiles]); },
    async setProfile(id, patch) { const p = profiles.find(x => x.id === id); if (p) Object.assign(p, patch); if (me?.id === id) emit(); },
  };
}
