/** 출동 시작 → 구글 캘린더 등록 · 작업 완료 → 이메일 알림 (supabase/calendar-script.gs 웹 앱 호출)
 *  환경변수 VITE_CAL_WEBHOOK_URL 이 없으면 기능 꺼짐. 실패해도 앱 동작에는 영향 없음. */
import { systemResults } from './domain';
import type { RecordInput, Request } from './types';

const URL = import.meta.env.VITE_CAL_WEBHOOK_URL as string | undefined;
const TOKEN = (import.meta.env.VITE_CAL_WEBHOOK_TOKEN as string | undefined) ?? '';

export const calendarEnabled = !!URL;

export async function addDispatchEvent(r: Request, techName: string): Promise<void> {
  if (!URL) return;
  try {
    // no-cors + 기본 Content-Type(text/plain) → 브라우저 CORS 차단 없이 Apps Script 로 전달됨
    await fetch(URL, {
      method: 'POST',
      mode: 'no-cors',
      body: JSON.stringify({
        type: 'dispatch', token: TOKEN, name: r.name, phone: r.phone, addr: r.addr,
        wish: r.wish, extras: r.extras, tech: techName,
      }),
    });
  } catch { /* 캘린더 등록 실패는 무시 — 출동 처리에 영향 없음 */ }
}

/** 작업 완료(기록 저장) → 지정 이메일로 알림 */
export async function notifyComplete(input: RecordInput): Promise<void> {
  if (!URL) return;
  const summary = systemResults(input).map(res =>
    `${res.name}: ${res.dirty} → ${res.clean} NTU · ${res.tag}`);
  try {
    await fetch(URL, {
      method: 'POST',
      mode: 'no-cors',
      body: JSON.stringify({
        type: 'complete', token: TOKEN, date: input.work_date, addr: input.addr, tech: input.worker_name,
        client: [input.client_name, input.client_phone].filter(Boolean).join(' · '), summary,
      }),
    });
  } catch { /* 알림 실패는 무시 */ }
}
