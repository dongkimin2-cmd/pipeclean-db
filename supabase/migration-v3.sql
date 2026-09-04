-- =====================================================================
--  v3 마이그레이션 — 기사 연락처 (2026-09-04)
--  이미 운영 중인 Supabase 프로젝트의 SQL Editor 에서 한 번 실행하세요.
--  기존 데이터는 그대로 두고 profiles 에 phone 컬럼만 추가합니다.
--  (신규 설치는 이 파일이 필요 없습니다 — schema.sql 이 이미 v3 구조입니다)
-- =====================================================================

alter table public.profiles add column if not exists phone text not null default '';

-- 가입 시 프로필 자동 생성: 가입 폼의 name·phone 메타데이터 사용
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, phone)
  values (new.id, new.email,
          coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)),
          coalesce(new.raw_user_meta_data->>'phone', ''))
  on conflict (id) do nothing;
  return new;
end $$;

-- 이미 가입한 기사의 연락처는 아래처럼 이메일별로 채워 넣으세요 (선택)
-- update public.profiles set phone = '010-0000-0000' where email = 'tech@example.com';

select 'v3 마이그레이션 완료' as result;
