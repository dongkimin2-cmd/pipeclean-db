-- =====================================================================
--  v11: 기사 작업 흐름 확장 — 상태 '접수완료' 추가 + 작업 전/후 체크리스트 기록(requests.checklist)
--  흐름: 신규 → (기사 접수) 접수완료 → (작업 전 체크리스트 13개 모두 확인) 출동중 → (작업 후 체크리스트 15개 모두 확인 → 작업 리포트) 완료
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v10 다음에 실행
-- =====================================================================
alter table public.requests drop constraint if exists requests_status_check;
alter table public.requests add constraint requests_status_check check (status in ('신규','접수완료','출동중','완료'));
-- { "pre": { "done_at": "…", "by": "기사명", "items": ["작업안내판 설치", …] }, "post": { … } }
alter table public.requests add column if not exists checklist jsonb;
