-- =====================================================================
--  v13: 승인된 사용자(관리자·기사)가 공휴일 표를 읽을 수 있게 — 신청 목록 날짜 격자에서 공휴일 행을 숨기기 위해
--  (지금까지는 관리자만 읽을 수 있어 기사 화면에서 공휴일을 알 수 없었음. 쓰기는 여전히 관리자만)
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v12 다음에 실행
-- =====================================================================
drop policy if exists "holidays_read" on public.holidays;
create policy "holidays_read" on public.holidays for select using (public.is_approved());
