export type Role = 'tech' | 'admin';
export type ReqStatus = '신규' | '접수완료' | '출동중' | '완료';   // 신규 → (기사 접수) 접수완료 → (작업 전 체크) 출동중 → (작업 후 체크 + 리포트) 완료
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
  assignee_id: string | null;
  assignee_name: string | null;
  submitted_at: string;
  created_by: string | null;
  deleted_at: string | null;
  updated_at: string;
  report_url: string | null;  // 완료 시 구글 드라이브 리포트 폴더 링크
  record: RecordData | null;  // 시공 완료 결과값 (관리자 수정·PDF 재생성용)
  completed_at: string | null; // 처음 완료된 시각 (DB 트리거가 찍고 이후 고정)
}

/** 접수 불가일 한 줄 (v15). kind: holiday = 공휴일 표, closed = 관리자 접수 중지일 */
export interface ClosedDay { day: string; reason: string; kind: 'holiday' | 'closed' }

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
  memo: string;
  pdf_url: string | null;
}

/** 평형·가격 한 줄 — 신청 페이지에는 sizeLabel() 형식 "25평형(300,000원)" 으로 표시·저장 */
export interface SizeOption { size: string; price: number }
export const sizeLabel = (o: SizeOption) => `${o.size}(${Number(o.price || 0).toLocaleString('ko-KR')}원)`;

/** 단지(아파트) — 신청 페이지 목록 + 단지별 평형·가격 */
/** 단지 기본 정보(설정 탭에서 입력) — address·households·built_year·heating 은 현황 탭 단지 카드에 표시, ad_cost 는 누적 광고비(원) */
export interface ApartmentInfo { address: string; households: number | null; built_year: number | null; heating: string; ad_cost: number }
export const HEATINGS = ['개별난방', '지역난방', '중앙난방'];
export const EMPTY_APT_INFO: ApartmentInfo = { address: '', households: null, built_year: null, heating: '', ad_cost: 0 };
export interface Apartment extends ApartmentInfo { id: string; name: string; active: boolean; sort: number; sizes: SizeOption[]; created_at: string }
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
  memo: string;
}

/** 신청 페이지 시간대 현황 — 서버 함수 public_slot_status. closed 가 있으면 그 날은 접수 불가(주말·공휴일) */
export interface SlotStatus {
  closed: string | null;
  capacity: number;
  slots: Record<string, number>;   // "9:00~11:00": 현재 접수 건수
}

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
  listRequests(): Promise<Request[]>;
  subscribeRequests(cb: () => void): () => void;
  setRequestStatus(id: string, status: ReqStatus, assignee?: { id: string | null; name: string | null }): Promise<void>;   // 접수완료·출동중이면 assignee 지정, 신규면 해제
  saveChecklist(id: string, kind: 'pre' | 'post', done: ChecklistDone): Promise<void>;   // 체크리스트 완료 기록 저장(기존 기록과 병합)
  completeRequest(id: string, reportUrl: string | null, record: RecordData): Promise<void>;
  /** 관리자: 완료 기록 결과값 수정 (구글 시트·PDF 갱신은 lib/google.updateReport 로 별도) */
  updateRecord(id: string, record: RecordData): Promise<void>;
  createRequest(input: RequestInput): Promise<Request>;
  /** 로그인 없는 신청 페이지(#/apply) — 서버 함수 submit_public_request 호출, 신청 id 반환 */
  submitPublicRequest(input: RequestInput): Promise<string>;
  /** 신청 페이지: 날짜별 접수 가능 여부·시간대별 건수 */
  getSlotStatus(day: string): Promise<SlotStatus>;
  updateRequest(id: string, input: Partial<RequestInput> & { status?: ReqStatus; assignee_name?: string | null; assignee_id?: string | null }): Promise<void>;
  deleteRequest(id: string): Promise<void>;

  // 단지 목록
  listApartments(): Promise<ApartmentPublic[]>;        // 사용 중인 단지 + 평형·가격 (로그인 없이)
  listHolidays(): Promise<Record<string, string>>;      // 공휴일 { 'YYYY-MM-DD': 이름 } — 승인 사용자(v13). 신청 목록 격자에서 공휴일 행 숨김
  // 접수 중지일 (v15, 22차) — 관리자가 하루씩 잠금. 격자에는 행이 남고 "접수 중지" 표시
  listClosedDays(): Promise<ClosedDay[]>;               // 승인 사용자: 전체(지난 날짜 포함, 화면에서 오늘 이후만 표시)
  addClosedDay(day: string, reason: string): Promise<void>;   // 관리자 (같은 날짜면 사유 덮어씀)
  removeClosedDay(day: string): Promise<void>;          // 관리자
  publicClosedDays(): Promise<ClosedDay[]>;             // 로그인 없이: 오늘부터 60일의 공휴일+접수 중지일 (신청 페이지 날짜 칩 회색)
  adminListApartments(): Promise<Apartment[]>;
  addApartment(name: string, info?: Partial<ApartmentInfo> & { sizes?: SizeOption[] }): Promise<void>;   // 단지 추가 시 정보·평형·가격을 한 번에
  setApartment(id: string, patch: Partial<ApartmentInfo> & { name?: string; active?: boolean; sort?: number; sizes?: SizeOption[] }): Promise<void>;
  deleteApartment(id: string): Promise<void>;   // 접수 중지 상태에서만 (화면에서 막음)

  // admin
  listProfiles(): Promise<Profile[]>;
  setProfile(id: string, patch: { approved?: boolean; role?: Role; name?: string; phone?: string }): Promise<void>;
  /** 관리자: 기사 계정의 이메일·비밀번호 변경 (서버 함수 admin_update_user) */
  adminUpdateAuth(id: string, patch: { email?: string; password?: string }): Promise<void>;
}
