export type Role = 'tech' | 'admin';
export type ReqStatus = '신규' | '출동중' | '완료';

export interface Profile {
  id: string;
  email: string | null;
  name: string;
  phone: string;              // 기사 연락처 (v3 이전 가입자는 '')
  role: Role;
  approved: boolean;
  created_at: string;
}

export interface Request {
  id: string;
  source: 'form' | 'manual';
  external_id: string | null;
  name: string;
  phone: string;
  addr: string;
  wish: string;
  extras: string;
  status: ReqStatus;
  assignee_id: string | null;
  assignee_name: string | null;
  submitted_at: string;
  created_by: string | null;
  deleted_at: string | null;
  updated_at: string;
}

/** 사진 슬롯: 계통(s=수도, h=난방) × 녹물(dirty)/깨끗한 물(clean) */
export type PhotoSlot = 's_dirty' | 's_clean' | 'h_dirty' | 'h_clean';
export const PHOTO_SLOTS: PhotoSlot[] = ['s_dirty', 's_clean', 'h_dirty', 'h_clean'];

export interface Record {
  id: string;
  request_id: string | null;
  work_date: string;          // YYYY-MM-DD
  addr: string;
  completion_year: number | null;
  pipe_material: string;
  worker_id: string | null;
  worker_name: string;
  client_name: string;
  client_phone: string;
  s_dirty: number | null;      // 수도: 청소 중 녹물 탁도 (NTU)
  s_clean: number | null;      // 수도: 세척 후 탁도
  h_dirty: number | null;      // 난방
  h_clean: number | null;
  photo_s_dirty: string | null; // storage 경로
  photo_s_clean: string | null;
  photo_h_dirty: string | null;
  photo_h_clean: string | null;
  memo: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** 시공 기록 입력값 (메타 제외) */
export interface RecordInput {
  request_id: string | null;
  work_date: string;
  addr: string;
  completion_year: number | null;
  pipe_material: string;
  worker_name: string;
  client_name: string;
  client_phone: string;
  s_dirty: number | null;
  s_clean: number | null;
  h_dirty: number | null;
  h_clean: number | null;
  memo: string;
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
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string, name: string, phone: string): Promise<void>;
  signOut(): Promise<void>;
  refreshProfile(): Promise<Profile | null>;
  updateMyProfile(patch: { phone?: string; name?: string }): Promise<void>;

  // requests
  listRequests(): Promise<Request[]>;
  subscribeRequests(cb: () => void): () => void;
  setRequestStatus(id: string, status: ReqStatus, assignee?: { id: string | null; name: string | null }): Promise<void>;
  createRequest(input: RequestInput): Promise<Request>;
  updateRequest(id: string, input: Partial<RequestInput> & { status?: ReqStatus; assignee_name?: string | null; assignee_id?: string | null }): Promise<void>;
  deleteRequest(id: string): Promise<void>;

  // records
  listRecords(): Promise<Record[]>;
  getRecord(id: string): Promise<Record | null>;
  saveRecord(input: RecordInput, photos: Partial<{ [k in PhotoSlot]: Blob | null }>, editingId?: string): Promise<Record>;
  deleteRecord(id: string): Promise<void>;
  photoUrl(path: string | null): Promise<string | null>;
  photoBlob(path: string): Promise<Blob>;

  // admin
  listProfiles(): Promise<Profile[]>;
  setProfile(id: string, patch: { approved?: boolean; role?: Role }): Promise<void>;
}
