-- =====================================================================
--  v4 (선택) — 앱이 더 이상 쓰지 않는 시공 기록 테이블·사진 버킷 삭제
--  ⚠️ 되돌릴 수 없습니다. 구글 드라이브·시트로 리포트가 정상 저장되는 것을 확인한 뒤 실행하세요.
--  Supabase SQL Editor 에서 실행.
-- =====================================================================

-- 1. 시공 기록 테이블 (사진 경로만 들어 있음)
drop table if exists public.records cascade;

-- 2. 사진 버킷 정책 → 파일 → 버킷 순서로 삭제
drop policy if exists "photos_read"   on storage.objects;
drop policy if exists "photos_insert" on storage.objects;
drop policy if exists "photos_update" on storage.objects;
drop policy if exists "photos_delete" on storage.objects;
delete from storage.objects where bucket_id = 'photos';
delete from storage.buckets where id = 'photos';

select 'records 테이블·photos 버킷 삭제 완료' as result;
