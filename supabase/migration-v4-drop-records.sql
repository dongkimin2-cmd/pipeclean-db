-- =====================================================================
--  v4 (선택) — 앱이 더 이상 쓰지 않는 시공 기록 테이블·사진 버킷 정리
--  ⚠️ 되돌릴 수 없습니다. 구글 드라이브·시트로 리포트가 정상 저장되는 것을 확인한 뒤 실행하세요.
--
--  사진 버킷(photos)은 SQL 로 지울 수 없습니다 (Supabase 가 storage 테이블 직접 삭제를 막음).
--  대시보드 → Storage → photos → ⋮ → Empty bucket → Delete bucket 으로 먼저 지운 뒤, 아래를 SQL Editor 에서 실행.
-- =====================================================================

-- 1. 시공 기록 테이블 (사진 경로만 들어 있음)
drop table if exists public.records cascade;

-- 2. 사진 버킷에 붙어 있던 접근 정책 (버킷은 대시보드에서 삭제)
drop policy if exists "photos_read"   on storage.objects;
drop policy if exists "photos_insert" on storage.objects;
drop policy if exists "photos_update" on storage.objects;
drop policy if exists "photos_delete" on storage.objects;

select 'records 테이블 삭제 완료' as result;
