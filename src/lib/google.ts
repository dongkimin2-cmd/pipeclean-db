/** 구글 워크스페이스 연동 (supabase/calendar-script.gs 웹 앱 호출)
 *   · 접수(접수완료) → 관리자 캘린더 일정 + 기사 초대 (fire-and-forget)
 *   · 시공 완료 → 드라이브(사진·PDF)·시트 저장 + 완료 메일 + 일정 삭제 (응답을 확인하고 실패하면 오류)
 *   · 신청 접수/수정/삭제 → '배관세정 신청 목록' 시트 행 추가·갱신 (syncRequests) · 공개 신청은 notify:true 로 신규 신청 메일까지 (스크립트 v17)
 *   · 완료 기록 수정 → 시공 기록 시트 행 갱신 + PDF 재생성 (updateReport)
 *  환경변수 VITE_CAL_WEBHOOK_URL/VITE_CAL_WEBHOOK_TOKEN 이 없으면 캘린더는 조용히 꺼지고, 리포트 저장은 오류를 냄. */
import { isMock } from '../api';
import type { PhotoSlot, Profile, RecordData, RecordInput, Request } from './types';

const URL = import.meta.env.VITE_CAL_WEBHOOK_URL as string | undefined;
const TOKEN = (import.meta.env.VITE_CAL_WEBHOOK_TOKEN as string | undefined) ?? '';

export const googleEnabled = !!URL || isMock;

// Apps Script 웹 앱은 text/plain 본문의 단순 POST 에 CORS 허용 헤더를 주므로 응답을 읽을 수 있음 (리다이렉트 자동 추적)
async function post<T = { ok: boolean; error?: string }>(body: object, timeoutMs = 90_000): Promise<T> {
  if (!URL) throw new Error('구글 연동 주소(VITE_CAL_WEBHOOK_URL)가 설정되지 않았습니다');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(URL, { method: 'POST', body: JSON.stringify({ token: TOKEN, ...body }), signal: ctl.signal });
    const text = await res.text();
    let json: T & { ok?: boolean; error?: string };
    try { json = JSON.parse(text); } catch { throw new Error('구글 연동 응답을 읽을 수 없습니다: ' + text.slice(0, 80)); }
    if (!json.ok) throw new Error(json.error || '구글 연동 실패');
    return json;
  } finally { clearTimeout(t); }
}

/** 기사 접수 → 캘린더 일정 (기사 이메일로 초대). 실패해도 접수 처리에는 영향 없음 */
/** 출동 팀(2인 1조, v18): lead = 정, sub = 부(선택). 스크립트 v19 는 둘 다 캘린더 참석자로 초대 */
export interface DispatchTeam { lead: { name: string; phone: string; email: string }; sub?: { name: string; phone: string; email: string } | null }
export const soloTeam = (me: Profile): DispatchTeam => ({ lead: { name: me.name, phone: me.phone, email: me.email ?? '' } });
export async function addDispatchEvent(r: Request, team: DispatchTeam, replace = false): Promise<void> {   // replace: 일정 변경 — 기존 일정을 지우고 다시 만듦(스크립트 v16)
  if (!URL) return;
  try {
    await fetch(URL, {
      method: 'POST', mode: 'no-cors',
      body: JSON.stringify({
        type: 'dispatch', token: TOKEN, reqId: r.id, name: r.name, phone: r.phone, addr: r.addr,
        wish: r.wish, extras: r.extras, tech: team.lead.name, techPhone: team.lead.phone, techEmail: team.lead.email,
        tech2: team.sub?.name ?? '', techPhone2: team.sub?.phone ?? '', techEmail2: team.sub?.email ?? '',
        submittedAt: r.submitted_at, replace,
      }),
    });
  } catch { /* 무시 */ }
}

export interface ReportResult { ok: true; folderUrl: string; pdfUrl: string; sheetUrl: string; mail?: string; mailError?: string; calendarRemoved?: number; calendarError?: string }

/** 시공 완료 → 구글 드라이브·시트에 리포트 저장. 사진은 압축 JPEG data URL. 실패하면 throw */
export async function submitReport(input: RecordInput, me: Profile, photos: Partial<{ [k in PhotoSlot]: Blob | null }>): Promise<ReportResult> {
  if (isMock) {   // 목업 모드: 전송하지 않고 가짜 링크 반환
    await new Promise(r => setTimeout(r, 400));
    return { ok: true, folderUrl: 'https://drive.google.com/drive/folders/mock', pdfUrl: 'https://drive.google.com/file/mock', sheetUrl: 'https://docs.google.com/spreadsheets/mock', mail: 'sent', calendarRemoved: 1 };
  }
  const enc: Partial<{ [k in PhotoSlot]: string }> = {};
  for (const k of Object.keys(photos) as PhotoSlot[]) {
    const b = photos[k]; if (b) enc[k] = await blobToDataUrl(b);
  }
  return post<ReportResult>({
    type: 'report', reqId: input.request_id, date: input.work_date, addr: input.addr,
    tech: input.worker_name, techPhone: me.phone, clientName: input.client_name, clientPhone: input.client_phone,
    completionYear: input.completion_year, material: input.pipe_material, memo: input.memo,
    s_dirty: input.s_dirty, s_clean: input.s_clean, h_dirty: input.h_dirty, h_clean: input.h_clean,
    systems: input.systems.join(','),   // v18: 시공한 계통 "s,h" — 탁도·사진이 없어도 리포트에 계통 표시
    price: input.price,   // v20: 실제 받은 금액(원) — 시트 '시공 금액' 열 + PDF
    photos: enc,
  });
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
}

/* ───────── 신청 목록 시트 동기화 ───────── */

/** 시트 한 행에 들어갈 값. 앱 신청 페이지(로그인 없음)에서는 Request 객체가 없어 직접 만들어 보냄 */
export interface RequestRow {
  id: string; submitted_at: string; status: string; addr: string; phone: string; wish: string; extras: string;
  assignee?: string | null; source: string; report_url?: string | null; deleted?: boolean;
  notify?: boolean;   // v17: true 면 스크립트가 NOTIFY_EMAIL 로 "[신규 신청]" 메일 (앱 #/apply 첫 접수 때만)
}
export const toRow = (r: Request, deleted = false): RequestRow => ({
  id: r.id, submitted_at: r.submitted_at, status: r.status, addr: r.addr, phone: r.phone, wish: r.wish, extras: r.extras,
  assignee: r.assignee_name ? (r.assignee2_name ? `${r.assignee_name} · ${r.assignee2_name}` : r.assignee_name) : r.assignee_name,   // 시트 '담당 기사' = 정 · 부
  source: r.source, report_url: r.report_url, deleted,
});

/** 신청 행을 '배관세정 신청 목록' 시트에 추가/갱신. wait=false 면 결과를 기다리지 않음(실패해도 앱 동작에는 영향 없음) */
export async function syncRequests(rows: RequestRow[], wait = false): Promise<{ ok: boolean; added?: number; updated?: number; sheetUrl?: string }> {
  if (isMock) { await new Promise(r => setTimeout(r, 200)); return { ok: true, added: rows.length, updated: 0, sheetUrl: 'https://docs.google.com/spreadsheets/mock' }; }
  if (!URL || !rows.length) return { ok: false };
  if (!wait) {
    try { void fetch(URL, { method: 'POST', mode: 'no-cors', body: JSON.stringify({ type: 'request_sync', token: TOKEN, rows }) }); } catch { /* 무시 */ }
    return { ok: true };
  }
  return post<{ ok: boolean; added: number; updated: number; sheetUrl: string }>({ type: 'request_sync', rows }, 120_000);
}

/** 관리자가 완료 기록의 결과값을 수정 → 시공 기록 시트 행 갱신 + 기존 사진으로 PDF 재생성. 실패하면 throw */
export async function updateReport(r: Request, rec: RecordData): Promise<ReportResult> {
  if (isMock) {
    await new Promise(x => setTimeout(x, 300));
    return { ok: true, folderUrl: r.report_url ?? 'https://drive.google.com/drive/folders/mock', pdfUrl: 'https://drive.google.com/file/mock2', sheetUrl: 'https://docs.google.com/spreadsheets/mock' };
  }
  return post<ReportResult>({
    type: 'report_update', reqId: r.id, folderUrl: r.report_url, date: rec.work_date, addr: r.addr,
    tech: rec.worker_name, techPhone: rec.worker_phone, clientPhone: rec.client_phone || r.phone,
    completionYear: rec.completion_year, material: rec.pipe_material, memo: rec.memo,
    s_dirty: rec.s_dirty, s_clean: rec.s_clean, h_dirty: rec.h_dirty, h_clean: rec.h_clean,
    systems: (rec.systems ?? []).join(','), price: rec.price ?? null,
  });
}
