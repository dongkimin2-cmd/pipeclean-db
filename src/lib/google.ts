/** 구글 워크스페이스 연동 (supabase/calendar-script.gs 웹 앱 호출)
 *   · 출동 시작 → 관리자 캘린더 일정 + 기사 초대 (fire-and-forget)
 *   · 시공 완료 → 드라이브(사진·PDF)·시트 저장 + 완료 메일 + 일정 삭제 (응답을 확인하고 실패하면 오류)
 *  환경변수 VITE_CAL_WEBHOOK_URL/VITE_CAL_WEBHOOK_TOKEN 이 없으면 캘린더는 조용히 꺼지고, 리포트 저장은 오류를 냄. */
import { isMock } from '../api';
import type { PhotoSlot, Profile, RecordInput, Request } from './types';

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

/** 출동 시작 → 캘린더 일정 (기사 이메일로 초대). 실패해도 출동 처리에는 영향 없음 */
export async function addDispatchEvent(r: Request, me: Profile): Promise<void> {
  if (!URL) return;
  try {
    await fetch(URL, {
      method: 'POST', mode: 'no-cors',
      body: JSON.stringify({
        type: 'dispatch', token: TOKEN, reqId: r.id, name: r.name, phone: r.phone, addr: r.addr,
        wish: r.wish, extras: r.extras, tech: me.name, techPhone: me.phone, techEmail: me.email ?? '',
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
    photos: enc,
  });
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
}
