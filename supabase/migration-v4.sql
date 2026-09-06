-- =====================================================================
--  v4 마이그레이션 — 시공 기록을 구글 워크스페이스(드라이브·시트)로 이전 (2026-09-04)
--  이미 운영 중인 Supabase 프로젝트의 SQL Editor 에서 한 번 실행하세요.
--  이 파일은 데이터를 지우지 않습니다. (records 테이블·사진 버킷 삭제는 migration-v4-drop-records.sql)
--  (신규 설치는 이 파일이 필요 없습니다 — schema.sql 이 이미 v4 구조입니다)
-- =====================================================================

-- 1. 완료된 신청에 드라이브 리포트 폴더 링크 저장
alter table public.requests add column if not exists report_url text;

-- 2. Google 로그인 가입자의 이름 채우기 (구글은 이름을 full_name/name 메타데이터로 줌)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, phone)
  values (new.id, new.email,
          coalesce(nullif(new.raw_user_meta_data->>'name', ''),
                   nullif(new.raw_user_meta_data->>'full_name', ''),
                   split_part(new.email,'@',1)),
          coalesce(new.raw_user_meta_data->>'phone', ''))
  on conflict (id) do nothing;
  return new;
end $$;

select 'v4 마이그레이션 완료' as result;
