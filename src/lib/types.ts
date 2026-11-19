export type Role = 'tech' | 'admin';
export type ReqStatus = '신규' | '접수완료' | '출동중' | '완료';   // 신규 → (41차: 관리자가 기사 지정) 접수완료 → (작업 전 체크) 출동중 → (작업 후 체크 + 리포트) 완료
/** 작업 전/후 체크리스트 완료 기록 — items 는 확인 당시의 항목 문구(나중에 목록이 바뀌어도 기록 보존) */
export interface ChecklistDone { done_at: string; by: string; items: string[] }
export interface Checklist { pre?: ChecklistDone; post?: ChecklistDone }

export interface Profile {
  id: string;
  email: string | null;
  name: string;
  phone: string;              // 기사 연락처 (가입 시 필수)
  role: Role;
  approved: boolean;
  created_at: string;
}

export interface Request {
  id: string;
  source: 'form' | 'manual' | 'web';   // web = 앱 신청 페이지(#/apply, 로그인 없음)
  external_id: string | null;
  name: string;
  phone: string;
  addr: string;
  wish: string;
  extras: string;
  status: ReqStatus;
  checklist?: Checklist | null;   // 작업 전/후 체크리스트 완료 기록 (v11)
  assignee_id: string | null;      // 정(대표) 기사 — v18 부터 2인 1조: 부 기사는 assignee2_*
  assignee_name: string | null;
  assignee2_id?: string | null;    // 부(동행) 기사 (v18)
  assignee2_name?: string | null;
  submitted_at: string;
  created_by: string | null;
  deleted_at: string | null;
  updated_at: string;
  report_url: string | null;  // 완료 시 구글 드라이브 리포트 폴더 링크
  record: RecordData | null;  // 시공 완료 결과값 (관리자 수정·PDF 재생성용)
  completed_at: string | null; // 처음 완료된 시각 (DB 트리거가 찍고 이후 고정)
  team_id?: string | null;         // 45차(v24): 자동 배정된 출동 팀(teams.id) — 수동 지정은 null(앱이 정·부로 팀을 알아냄)
  auto_assigned_at?: string | null; // 45차(v24): 자동 배정 시각(수동 지정은 null)
}

/** 2인 1조 팀 (v18): lead = 정, sub = 부(선택) */
export interface TechRef { id: string; name: string; phone: string; email: string | null; role: string }
export interface Team { lead: { id: string | null; name: string | null }; sub?: { id: string | null; name: string | null } | null }
/** 담당 표시 "정 김성동 · 부 민동기" (부 없으면 이름만) */
export const teamLabel = (r: { assignee_name: string | null; assignee2_name?: string | null }) =>
  r.assignee_name ? (r.assignee2_name ? `정 ${r.assignee_name} · 부 ${r.assignee2_name}` : r.assignee_name) : '';

/** 출동 팀 (45차, v24) — 기사 관리 탭에서 2인씩(정 lead_id · 부 sub_id, 부는 선택) 묶음. 한 기사는 한 팀에만.
 *  단지별 우선순위(Apartment.team_priority)에 따라 신청 페이지 접수가 자동 배정됨 */
export interface TeamRow { id: string; name: string; lead_id: string | null; sub_id: string | null; sort: number; created_at: string }
/** 신청 건의 팀 — 자동 배정은 team_id, 수동 지정은 정 기사(또는 부)가 들어 있는 팀. 없으면 null */
export const teamOfRequest = (r: { team_id?: string | null; assignee_id: string | null; assignee2_id?: string | null }, teams: TeamRow[]) =>
  // 48차: 지정된 정·부 기사 **두 사람이 팀 구성과 똑같을 때만** 그 팀(정·부 순서는 바뀌어도 됨, 부 없는 팀은 부가 없어야 함) — team_id(자동 배정 때 적힌 팀)는 기사가 없을 때만 봄.
  //  한 사람만 팀 소속이거나 팀 밖 사람으로 바꾸면 팀 표시가 없어짐(예전엔 한 명만 맞아도 그 팀으로 보였음)
  ((r.assignee_id || r.assignee2_id) && teams.find(t => sameCrew(t, r)))
  || (!r.assignee_id && !r.assignee2_id && r.team_id && teams.find(t => t.id === r.team_id)) || null;
/** 팀의 정·부와 건의 정·부가 같은 두 사람인지(순서 무관) */
export const sameCrew = (t: { lead_id: string | null; sub_id: string | null }, r: { assignee_id: string | null; assignee2_id?: string | null }) => {
  const a = [t.lead_id, t.sub_id ?? null], b = [r.assignee_id ?? null, r.assignee2_id ?? null];
  return !!t.lead_id && ((a[0] === b[0] && a[1] === b[1]) || (a[0] === b[1] && a[1] === b[0]));
};
/** 카드의 "· 자동" 표시 — 자동 배정된 그 팀이 아직 그대로일 때만(기사를 바꾸면 사라짐) */
export const isAutoTeam = (r: { team_id?: string | null; auto_assigned_at?: string | null }, team: TeamRow | null | undefined) => !!team && !!r.auto_assigned_at && r.team_id === team.id;
/** 기사 변경 patch 에 팀 정보 보정(48차): 새 정·부 기사가 속한 팀을 team_id 로, 팀이 바뀌었거나 없으면 auto_assigned_at 지움 */
export const teamPatchFor = (patch: { assignee_id?: string | null; assignee2_id?: string | null }, prevTeamId: string | null | undefined, teams: TeamRow[]) => {
  const t = teamOfRequest({ team_id: null, assignee_id: patch.assignee_id ?? null, assignee2_id: patch.assignee2_id ?? null }, teams);
  return { team_id: t?.id ?? null, ...(t && t.id === (prevTeamId ?? null) ? {} : { auto_assigned_at: null }) };
};
/** 단지의 팀 순서 — team_priority 에 있는 팀 먼저(그 순서), 나머지는 sort 순 (서버 auto_assign_request 와 같은 순서) */
export const teamOrderFor = (teams: TeamRow[], priority: string[] | null | undefined) => {
  const p = priority ?? [];
  return [...teams].sort((a, b) => { const ia = p.indexOf(a.id), ib = p.indexOf(b.id); const ka = ia < 0 ? 1e9 : ia, kb = ib < 0 ? 1e9 : ib; return ka - kb || a.sort - b.sort || a.name.localeCompare(b.name, 'ko'); });
};
/** 단지에서 자동 배정이 제외된 팀인지 (50차, v27) */
export const teamExcludedFor = (apt: { team_exclude?: string[] | null } | null | undefined, teamId: string) => (apt?.team_exclude ?? []).includes(teamId);
/** 자동 배정 결과 (서버 admin_auto_assign / mock) */
export interface AutoAssignResult { assigned: boolean; team_id?: string; team_name?: string; lead?: string | null; sub?: string | null; reason?: string }

/** 접수 불가일 한 줄 (v15). kind: holiday = 공휴일 표, closed = 관리자 접수 중지일, staff = 출동 가능 기사 부족(휴가 — v21 부터 단지 구분 없이 전체 기사 기준, 신청 페이지용) */
/** apt (v20, 40차): 접수 중지 범위 — '' (또는 없음) = 전체 단지, 단지명 = 그 단지만. 관리자 목록(listClosedDays)에만 들어 있음 */
/** slot (v22, 43차): '' (또는 없음) = 하루 전체, '12:00~14:00' 같은 시간대 = 그 시간대만 접수 중지 */
export interface ClosedDay { day: string; reason: string; kind: 'holiday' | 'closed' | 'staff'; apt?: string; slot?: string }

/** 기사 휴가 (v19, 32차) — 기간(start_day~end_day, 하루면 같은 날). 기사 본인(내 정보)·관리자(기사 관리)가 입력 */
export interface Vacation { id: string; tech_id: string; start_day: string; end_day: string; note: string; created_at: string }
/** 그 날 휴가인지 */
export const onVacation = (vs: Vacation[], techId: string, day: string) => vs.some(v => v.tech_id === techId && v.start_day <= day && day <= v.end_day);
/** 기사별 요일 휴무 (v25, 47차) — 휴가(기간)와 별개로 매주 같은 요일(dow 1 월 … 5 금)의 하루 전체(slot '') 또는 시간대 하나를 상시 휴무로.
 *  휴가와 똑같이 취급: 출동 가능 기사 계산(crewShort)·팀 자동 배정(그 팀은 건너뜀)·기사 지정 목록에서 숨김 */
export interface WeeklyOff { id: string; tech_id: string; dow: number; slot: string; note: string; created_at: string }
export const DOW_LABELS: Record<number, string> = { 1: '월', 2: '화', 3: '수', 4: '목', 5: '금', 6: '토', 7: '일' };
/** YYYY-MM-DD → ISO 요일(1 월 … 7 일, 로컬) */
export const isoDow = (ymd: string) => { const d = new Date(ymd + 'T00:00:00').getDay(); return d === 0 ? 7 : d; };
/** "매주 금 15~17시" / "매주 수 하루 전체" */
export const fmtWeeklyOff = (w: { dow: number; slot: string }) => `매주 ${DOW_LABELS[w.dow]}${w.slot ? ' ' + w.slot.replace(/^(\d{1,2}):00~(\d{1,2}):00$/, '$1~$2시') : ' 하루 전체'}`;
/** 그 날(그 시간대) 요일 휴무인지 — slot 을 주지 않으면 하루 전체 휴무만 봄(서버 tech_off 와 같음) */
export const weeklyOffOn = (ws: WeeklyOff[], techId: string, day: string, slot?: string) => { const dw = isoDow(day); return ws.some(w => w.tech_id === techId && w.dow === dw && (w.slot === '' || (!!slot && w.slot === slot))); };
/** 휴가 또는 요일 휴무로 출동할 수 없는지 */
export const techOff = (vs: Vacation[], ws: WeeklyOff[], techId: string, day: string, slot?: string) => onVacation(vs, techId, day) || weeklyOffOn(ws, techId, day, slot);
/** 2인 1조 — 출동 가능한 기사가 이 수보다 적은 날은 신청 페이지에서 접수 불가 */
export const MIN_CREW = 2;
/** 그 날 출동 가능한 기사가 모자라는지 (41차, v21) — 서버 crew_short 와 같은 규칙. **단지 구분 없이 전체 기사 기준**(단지별 담당 기사 지정은 41차에 없앰).
 *  crewIds = 승인된 계정 전부(기사 + 관리자 — 관리자도 출동함, list_techs 와 같은 범위). 휴가가 아닌 사람이 2명 미만이면 그 날은 모든 단지 접수 불가.
 *  승인된 계정이 1명뿐이면 그 1명이 휴가인 날 */
export function crewShort(crewIds: string[], day: string, vs: Vacation[], ws: WeeklyOff[] = [], slot?: string) {   // 47차: 요일 휴무(하루 전체 + slot 을 주면 그 시간대)도 셈 — 서버 crew_short / crew_short_slot
  const ok = crewIds.filter(id => !techOff(vs, ws, id, day, slot)).length;
  return crewIds.length >= 1 && ok < Math.min(MIN_CREW, crewIds.length);
}

/** 시공 완료 결과값 — 리포트 저장 때 requests.record 에 보관 (사진 제외) */
export interface RecordData {
  work_date: string;
  completion_year: number | null;
  pipe_material: string;
  worker_name: string;
  worker_phone: string;
  client_phone: string;
  s_dirty: number | null; s_clean: number | null;
  h_dirty: number | null; h_clean: number | null;
  systems?: ('s' | 'h')[];     // 21차: 시공한 계통(수도 s·난방 h) — 탁도가 선택이 되어 값만으로는 알 수 없음. 옛 기록엔 없음
  price?: number | null;       // 29차: 실제 받은 금액(원) — 할인 등으로 평형 가격과 다를 때 기사가 입력. 없으면 신청의 평형 가격
  memo: string;
  pdf_url: string | null;
}
/** 통계에서 빼는 건인지 (39차) — **등록되지 않은 단지를 수동으로 추가한 건**: source 'manual'(관리자 신청 추가·완료 기록 추가) 이고 주소가 등록 단지명으로 시작하지 않음.
 *  등록 단지의 건은 수동 추가·수정해도 통계에 반영, 앱·구글 폼으로 들어온 건은 항상 반영. 현황(지표·그래프·기사 실적·단지 카드)·신청 목록 카드·완료 기록 매출 합계에서 제외.
 *  aptNames = 설정 탭 단지 이름 전부(접수 중지 포함). 아직 못 읽었으면(null) 제외하지 않음 */
export const isOffBooks = (r: { source: string; addr: string }, aptNames: string[] | null) =>
  !!aptNames && r.source === 'manual' && !aptNames.some(n => r.addr === n || r.addr.startsWith(n + ' '));

/** 평형·가격 한 줄 — price = 수도+난방배관 통합 가격, price_heat = 난방배관만 가격(선택, 25차).
 *  신청 페이지·extras 에는 라벨 문자열로 저장: 난방만 가격이 없으면 "25평형(300,000원)" 하나(예전 형식 그대로),
 *  있으면 "25평형 난방배관만(200,000원)" · "25평형 수도+난방배관(300,000원)" 두 개. 서버 size_label/size_labels(v16) 와 같은 형식 */
export interface SizeOption { size: string; price: number; price_heat?: number | null }
const won = (n: number | null | undefined) => `${Number(n || 0).toLocaleString('ko-KR')}원`;
export const hasHeat = (o: SizeOption) => o.price_heat !== null && o.price_heat !== undefined && Number(o.price_heat) > 0;
/** 통합(수도+난방) 라벨 */
export const sizeLabel = (o: SizeOption) => hasHeat(o) ? `${o.size} 수도+난방배관(${won(o.price)})` : `${o.size}(${won(o.price)})`;
/** 신청 페이지에 보이는 라벨 전부 (난방만 → 통합 순) */
export const sizeLabels = (o: SizeOption) => hasHeat(o) ? [`${o.size} 난방배관만(${won(o.price_heat)})`, sizeLabel(o)] : [sizeLabel(o)];

/** 단지(아파트) — 신청 페이지 목록 + 단지별 평형·가격 */
/** 단지 기본 정보(설정 탭에서 입력) — address·households·built_year·heating 은 현황 탭 단지 카드에 표시, ad_cost 는 누적 광고비(원) */
export interface ApartmentInfo { address: string; households: number | null; built_year: number | null; heating: string; ad_cost: number }
export const HEATINGS = ['개별난방', '지역난방', '중앙난방'];
export const EMPTY_APT_INFO: ApartmentInfo = { address: '', households: null, built_year: null, heating: '', ad_cost: 0 };
export interface Apartment extends ApartmentInfo { id: string; name: string; active: boolean; sort: number; sizes: SizeOption[]; created_at: string; team_priority?: string[] | null; team_exclude?: string[] | null }   // 50차(v27): team_exclude = 이 단지에 자동 배정하지 않을 팀(teams.id) — 관리자 수동 지정은 가능 · 41차: 단지별 담당 기사(tech_ids, v18)는 쓰지 않음 — DB 열은 남아 있지만 앱은 읽지도 쓰지도 않음. 45차(v24): team_priority = 자동 배정 팀 우선순위(teams.id, 앞이 우선)
export interface ApartmentPublic { name: string; sizes: SizeOption[] }

/** 사진 슬롯: 계통(s=수도, h=난방) × 녹물(dirty)/깨끗한 물(clean) */
export type PhotoSlot = 's_dirty' | 's_clean' | 'h_dirty' | 'h_clean';
export const PHOTO_SLOTS: PhotoSlot[] = ['s_dirty', 's_clean', 'h_dirty', 'h_clean'];

/** 시공 결과 입력값 — 구글(드라이브·시트)로 전송되며 앱 DB 에는 저장하지 않음 */
export interface RecordInput {
  request_id: string | null;
  work_date: string;          // YYYY-MM-DD
  addr: string;
  completion_year: number | null;
  pipe_material: string;
  worker_name: string;
  client_name: string;
  client_phone: string;
  s_dirty: number | null;      // 수도: 청소 중 녹물 탁도 (NTU)
  s_clean: number | null;      // 수도: 세정 후 탁도
  h_dirty: number | null;      // 난방
  h_clean: number | null;
  systems: ('s' | 'h')[];      // 21차: 시공한 계통 — 탁도·사진은 선택이라 여기로 리포트에 계통을 표시
  price: number | null;        // 29차: 실제 받은 금액(원)
  memo: string;
}
/** 신청 항목의 평형 가격 — "평형·가격: 25평형(300,000원)" → 300000, 없으면 0 */
export const extrasPrice = (extras: string) => { const m = /(\d[\d,]*)\s*원\)/.exec(extras); return m ? Number(m[1].replace(/,/g, '')) : 0; };
/** 매출 집계용 금액: 기사가 적은 실제 금액(record.price) 이 있으면 그것, 없으면 평형 가격 */
export const priceOfRequest = (r: { extras: string; record?: RecordData | null }) => (r.record?.price ?? null) !== null ? Number(r.record!.price) : extrasPrice(r.extras);

/** 신청 페이지 시간대 현황 — 서버 함수 public_slot_status. closed 가 있으면 그 날은 접수 불가(주말·공휴일) */
export interface SlotStatus {
  closed: string | null;
  capacity: number;
  slots: Record<string, number>;   // "9:00~11:00": 현재 접수 건수
  short_staff?: boolean;           // v19: 출동 가능 기사 부족(휴가)으로 마감 — 고객 문구는 "마감", 관리자 폼에서만 사유 표시 (v21: 전체 기사 기준)
  same_day?: boolean;              // v21(41차): 당일(오늘) — 신청 페이지는 당일 접수를 받지 않음
  closed_slots?: Record<string, string>;   // v22(43차): 접수 중지된 시간대 { "12:00~14:00": 사유 } — 그 시간대만 선택 불가
  no_team?: string[];              // v24(45차): 배정할 출동 팀이 없는 시간대(팀이 등록된 경우만) — 고객 화면 "마감"
  no_team_day?: boolean;           // v24(45차): 세 시간대 모두 팀이 없어 하루 마감(closed 문구는 "마감")
}

/** 수동 추가 때 같이 넣는 상태·담당 (52차) */
export interface RequestAssign { status: ReqStatus; assignee_id: string | null; assignee_name: string | null; assignee2_id: string | null; assignee2_name: string | null }
export interface RequestInput {
  name: string;
  phone: string;
  addr: string;
  wish: string;
  extras: string;
}

/** 데이터 접근 계층 — Supabase 구현과 목업 구현이 같은 모양을 가짐 */
export interface Api {
  // auth
  getSession(): Promise<Profile | null>;
  onAuthChange(cb: (p: Profile | null) => void): () => void;
  signInWithGoogle(): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, name: string, phone: string): Promise<void>;
  signOut(): Promise<void>;
  refreshProfile(): Promise<Profile | null>;
  updateMyProfile(patch: { phone?: string; name?: string }): Promise<void>;
  /** 내 로그인 정보(이메일·비밀번호) 변경 */
  updateMyAccount(patch: { email?: string; password?: string }): Promise<void>;

  // requests
  listRequests(): Promise<Request[]>;   // 41차(v21): 관리자는 전부, 기사는 자기가 정·부로 지정된 건만(신청 목록은 관리자만 봄)
  subscribeRequests(cb: () => void): () => void;
  setRequestStatus(id: string, status: ReqStatus, team?: Team): Promise<void>;   // 접수완료·출동중에 team 을 주면 정·부 지정(안 주면 유지), 신규면 해제. 41차: 기사 지정(신규 → 접수완료)은 관리자만, 기사는 자기 건의 출동·반납(신규)만
  listTechs(): Promise<TechRef[]>;   // 승인된 기사·관리자(동행 기사 선택용, v18 list_techs) — 승인 사용자 누구나
  saveChecklist(id: string, kind: 'pre' | 'post', done: ChecklistDone): Promise<void>;   // 체크리스트 완료 기록 저장(기존 기록과 병합)
  completeRequest(id: string, reportUrl: string | null, record: RecordData): Promise<void>;
  /** 관리자: 완료 기록 결과값 수정 (구글 시트·PDF 갱신은 lib/google.updateReport 로 별도) */
  updateRecord(id: string, record: RecordData): Promise<void>;
  /** 관리자: 완료 기록을 직접 추가(38차) — 신청·리포트 없이 바로 '완료' 로 저장(source 'manual'). 구글 시트·드라이브에는 아무것도 만들지 않음. 통계 반영 여부는 isOffBooks(주소가 등록 단지인지) */
  createDoneRecord(input: RequestInput, record: RecordData, team?: Team): Promise<Request>;
  /** 신청 수동 추가. 52차: `assign` 을 주면 한 번의 insert 로 상태·정·부까지 — 기사가 추가할 때는 본인이 정 또는 부여야 함(서버 RLS v28 · 자기 건만 보이므로 insert 뒤 update 가 안 됨) */
  createRequest(input: RequestInput, assign?: RequestAssign): Promise<Request>;
  /** 로그인 없는 신청 페이지(#/apply) — 서버 함수 submit_public_request 호출, 신청 id 반환 */
  submitPublicRequest(input: RequestInput): Promise<string>;
  /** 신청 페이지: 날짜별 접수 가능 여부·시간대별 건수 */
  getSlotStatus(day: string, apt?: string): Promise<SlotStatus>;   // apt 를 주면 그 단지 건만 세어 시간대 정원 판단(v18) — 다른 단지끼리는 같은 시간대도 가능
  updateRequest(id: string, input: Partial<RequestInput> & { status?: ReqStatus; assignee_name?: string | null; assignee_id?: string | null; assignee2_name?: string | null; assignee2_id?: string | null }): Promise<void>;
  deleteRequest(id: string): Promise<void>;

  // 단지 목록
  listApartments(): Promise<ApartmentPublic[]>;        // 사용 중인 단지 + 평형·가격 (로그인 없이)
  listHolidays(): Promise<Record<string, string>>;      // 공휴일 { 'YYYY-MM-DD': 이름 } — 승인 사용자(v13). 신청 목록 격자에서 공휴일 행 숨김
  // 접수 중지일 (v15, 22차) — 관리자가 하루씩 잠금. 격자에는 행이 남고 "접수 중지" 표시
  listClosedDays(): Promise<ClosedDay[]>;               // 승인 사용자: 전체(지난 날짜 포함, 화면에서 오늘 이후만 표시)
  addClosedDay(day: string, reason: string, apt?: string, slot?: string): Promise<void>;   // 관리자 (같은 날짜·같은 범위면 사유 덮어씀). apt '' = 전체 단지, 단지명 = 그 단지만(v20). slot '' = 하루 전체, 시간대 = 그 시간대만(v22)
  removeClosedDay(day: string, apt?: string, slot?: string): Promise<void>;                // 관리자 — 그 날짜·범위·시간대 한 줄만 지움
  publicClosedDays(apt?: string): Promise<ClosedDay[]>; // 로그인 없이: 오늘부터 60일의 공휴일+접수 중지일+기사 부족일(kind 'staff', v21 부터 단지와 무관) — 신청 페이지 날짜 칩 회색. apt 를 주면 그 단지만 막은 중지일도 포함
  // 기사 휴가 (v19, 32차) — 승인 사용자는 전체 읽기, 쓰기는 본인 것 또는 관리자
  listVacations(): Promise<Vacation[]>;                  // 지난달 1일 이후에 끝나는 휴가 전부(시작일순)
  addVacation(v: { tech_id: string; start_day: string; end_day: string; note: string }): Promise<void>;
  removeVacation(id: string): Promise<void>;
  // 기사별 요일 휴무 (v25, 47차) — 읽기 승인 사용자 전체, 쓰기 본인 또는 관리자
  listWeeklyOff(): Promise<WeeklyOff[]>;
  addWeeklyOff(w: { tech_id: string; dow: number; slot: string; note: string }): Promise<void>;
  removeWeeklyOff(id: string): Promise<void>;
  adminListApartments(): Promise<Apartment[]>;
  addApartment(name: string, info?: Partial<ApartmentInfo> & { sizes?: SizeOption[] }): Promise<void>;   // 단지 추가 시 정보·평형·가격을 한 번에
  setApartment(id: string, patch: Partial<ApartmentInfo> & { name?: string; active?: boolean; sort?: number; sizes?: SizeOption[]; team_priority?: string[]; team_exclude?: string[] }): Promise<void>;
  deleteApartment(id: string): Promise<void>;   // 접수 중지 상태에서만 (화면에서 막음)

  // 출동 팀 (45차, v24) — 읽기는 승인 사용자, 쓰기는 관리자
  listTeams(): Promise<TeamRow[]>;
  addTeam(t: { name: string; lead_id: string; sub_id: string | null }): Promise<void>;
  setTeam(id: string, patch: { name?: string; lead_id?: string; sub_id?: string | null; sort?: number }): Promise<void>;
  deleteTeam(id: string): Promise<void>;   // 배정된 신청의 team_id 는 풀리지만 정·부 기사 지정은 그대로
  /** 관리자: 신규 건 하나를 단지 우선순위 순으로 팀에 자동 배정(서버 admin_auto_assign). 안 되면 assigned false + reason */
  autoAssign(id: string): Promise<AutoAssignResult>;

  // admin
  listProfiles(): Promise<Profile[]>;
  setProfile(id: string, patch: { approved?: boolean; role?: Role; name?: string; phone?: string }): Promise<void>;
  /** 관리자: 기사 계정의 이메일·비밀번호 변경 (서버 함수 admin_update_user) */
  adminUpdateAuth(id: string, patch: { email?: string; password?: string }): Promise<void>;
  /** 관리자: 기사 계정 삭제(44차, 서버 함수 admin_delete_user) — 본인·다른 관리자·출동 중인 기사는 불가. 기록의 기사 이름은 남음 */
  adminDeleteUser(id: string): Promise<void>;
}
