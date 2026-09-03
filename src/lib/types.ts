export type Role = 'tech' | 'admin';
export type ReqStatus = '신규' | '출동중' | '완료';

export interface Profile {
  id: string;
  email: string | null;
  name: string;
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

export interface Record {
  id: string;
  request_id: string | null;
  work_date: string;          // YYYY-MM-DD
  addr: string;
  worker_id: string | null;
  worker_name: string;
  client_name: string;
  client_phone: string;
  before_ntu: number;
  after_ntu: number;
  q_before: number;
  q_after: number;
  pct: number | null;          // DB 계산 열
  flow_rec: number | null;     // DB 계산 열
  photo_before: string | null; // storage 경로
  photo_after: string | null;
  memo: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

/** 시공 기록 입력값 (서버 계산 열·메타 제외) */
export interface RecordInput {
  request_id: string | null;
  work_date: string;
  addr: string;
  worker_name: string;
  client_name: string;
  client_phone: string;
  before_ntu: number;
  after_ntu: number;
  q_before: number;
  q_after: number;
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
  signUp(email: string, password: string, name: string): Promise<void>;
  signOut(): Promise<void>;
  refreshProfile(): Promise<Profile | null>;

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
  saveRecord(input: RecordInput, photos: { before: Blob | null; after: Blob | null }, editingId?: string): Promise<Record>;
  deleteRecord(id: string): Promise<void>;
  photoUrl(path: string | null): Promise<string | null>;
  photoBlob(path: string): Promise<Blob>;

  // admin
  listProfiles(): Promise<Profile[]>;
  setProfile(id: string, patch: { approved?: boolean; role?: Role }): Promise<void>;
}
