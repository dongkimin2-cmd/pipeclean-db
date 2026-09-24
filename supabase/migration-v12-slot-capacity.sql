-- =====================================================================
--  v12: 시간대별 접수 정원 2건 → 1건 (앱 신청 페이지 #/apply · 구글 폼 접수 모두 slot_capacity() 로 검사)
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v11 다음에 실행
--  되돌리려면 select 1 을 select 2 로 바꿔 다시 실행
-- =====================================================================
create or replace function public.slot_capacity() returns int language sql immutable as $$ select 1 $$;
