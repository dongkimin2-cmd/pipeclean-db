-- =====================================================================
--  배관세정 데이터베이스 — Supabase 스키마
--  Supabase 대시보드 → SQL Editor → New query 에 전체를 붙여넣고 Run.
--  (여러 번 실행해도 안전하도록 작성됨)
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 1. 사용자 프로필 (auth.users 와 1:1)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text,
  name        text not null default '',
  phone       text not null default '',              -- 기사 연락처 (가입 시 필수 입력)
  role        text not null default 'tech' check (role in ('tech','admin')),
  approved    boolean not null default false,
  created_at  timestamptz not null default now()
);

-- 가입 시 프로필 자동 생성 (가입 폼의 name·phone 메타데이터 사용)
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 권한 확인 헬퍼 (RLS 안에서 사용)
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' and approved from public.profiles where id = auth.uid()), false)
$$;
create or replace function public.is_approved()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select approved from public.profiles where id = auth.uid()), false)
$$;

-- ---------------------------------------------------------------------
-- 2. 신청 (구글 폼 웹훅 + 관리자 수동 추가)
-- ---------------------------------------------------------------------
create table if not exists public.requests (
  id            uuid primary key default gen_random_uuid(),
  source        text not null default 'manual' check (source in ('form','manual')),
  external_id   text unique,                       -- 구글 폼 응답 식별자 (중복 수신 방지)
  name          text not null default '',
  phone         text not null default '',
  addr          text not null default '',
  wish          text not null default '',
  extras        text not null default '',          -- 매핑되지 않은 폼 항목 ("문의사항: …")
  status        text not null default '신규' check (status in ('신규','출동중','완료')),
  assignee_id   uuid references public.profiles(id) on delete set null,
  assignee_name text,
  submitted_at  timestamptz not null default now(),
  created_by    uuid references public.profiles(id) on delete set null,
  deleted_at    timestamptz,                       -- 소프트 삭제
  updated_at    timestamptz not null default now()
);
create index if not exists requests_status_idx on public.requests (status, submitted_at desc);

-- ---------------------------------------------------------------------
-- 3. 시공 기록
-- ---------------------------------------------------------------------
create table if not exists public.records (
  id             uuid primary key default gen_random_uuid(),
  request_id     uuid references public.requests(id) on delete set null,
  work_date      date not null,
  addr           text not null,
  completion_year int,                               -- 준공연도 (선택)
  pipe_material  text not null default '',           -- 배관 재질 (선택)
  worker_id      uuid references public.profiles(id) on delete set null,
  worker_name    text not null default '',
  client_name    text not null default '',
  client_phone   text not null default '',
  -- 수도배관(급수) / 난방배관: 청소 중 녹물 탁도, 세척 후 탁도 (NTU)
  s_dirty        numeric(10,3),
  s_clean        numeric(10,3),
  h_dirty        numeric(10,3),
  h_clean        numeric(10,3),
  -- 사진 storage 경로: <record_id>/s_dirty.jpg 등 (계통별 녹물/깨끗한 물 2장)
  photo_s_dirty  text,
  photo_s_clean  text,
  photo_h_dirty  text,
  photo_h_clean  text,
  memo           text not null default '',
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint records_one_system check (
    (s_dirty is not null and s_clean is not null) or
    (h_dirty is not null and h_clean is not null)
  )
);
create index if not exists records_date_idx on public.records (work_date desc, created_at desc);

-- updated_at 자동 갱신
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists requests_touch on public.requests;
create trigger requests_touch before update on public.requests for each row execute function public.touch_updated_at();
drop trigger if exists records_touch on public.records;
create trigger records_touch before update on public.records for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- 4. 앱 설정 (웹훅 비밀키 등) — 관리자만 접근
-- ---------------------------------------------------------------------
create table if not exists public.app_settings (
  key   text primary key,
  value text not null
);
-- 웹훅 비밀키를 처음 한 번 생성 (이미 있으면 유지)
insert into public.app_settings (key, value)
  values ('form_webhook_secret', encode(gen_random_bytes(24), 'hex'))
  on conflict (key) do nothing;

-- ---------------------------------------------------------------------
-- 5. 구글 폼 수신 함수 — Apps Script 가 anon key + 비밀키로 호출
--    POST /rest/v1/rpc/ingest_form_request
-- ---------------------------------------------------------------------
create or replace function public.ingest_form_request(secret text, payload jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  if secret is null or secret <> (select value from public.app_settings where key = 'form_webhook_secret') then
    raise exception 'invalid secret' using errcode = '28000';
  end if;
  insert into public.requests (source, external_id, name, phone, addr, wish, extras, submitted_at)
  values ('form',
          payload->>'external_id',
          coalesce(payload->>'name',''), coalesce(payload->>'phone',''),
          coalesce(payload->>'addr',''), coalesce(payload->>'wish',''),
          coalesce(payload->>'extras',''),
          coalesce((payload->>'submitted_at')::timestamptz, now()))
  on conflict (external_id) do update
    set name = excluded.name, phone = excluded.phone, addr = excluded.addr,
        wish = excluded.wish, extras = excluded.extras
  returning id into rid;
  return rid;
end $$;
revoke all on function public.ingest_form_request(text, jsonb) from public;
grant execute on function public.ingest_form_request(text, jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 6. RLS (행 수준 보안)
-- ---------------------------------------------------------------------
alter table public.profiles     enable row level security;
alter table public.requests     enable row level security;
alter table public.records      enable row level security;
alter table public.app_settings enable row level security;

-- profiles: 본인 읽기/이름 수정, 관리자는 전체 읽기·승인·역할 변경
drop policy if exists "profiles_select_own"  on public.profiles;
drop policy if exists "profiles_select_admin" on public.profiles;
drop policy if exists "profiles_update_own"  on public.profiles;
drop policy if exists "profiles_update_admin" on public.profiles;
create policy "profiles_select_own"   on public.profiles for select using (id = auth.uid());
create policy "profiles_select_admin" on public.profiles for select using (public.is_admin());
create policy "profiles_update_own"   on public.profiles for update using (id = auth.uid())
  with check (id = auth.uid() and role = (select role from public.profiles where id = auth.uid())
              and approved = (select approved from public.profiles where id = auth.uid()));
create policy "profiles_update_admin" on public.profiles for update using (public.is_admin());

-- requests: 승인된 사용자 읽기·상태 변경, 관리자 추가·삭제
drop policy if exists "requests_select" on public.requests;
drop policy if exists "requests_update" on public.requests;
drop policy if exists "requests_insert" on public.requests;
drop policy if exists "requests_delete" on public.requests;
create policy "requests_select" on public.requests for select using (public.is_approved());
create policy "requests_update" on public.requests for update using (public.is_approved());
create policy "requests_insert" on public.requests for insert with check (public.is_admin());
create policy "requests_delete" on public.requests for delete using (public.is_admin());

-- records: 승인된 사용자 추가, 본인 기록 읽기·수정, 관리자 전체
drop policy if exists "records_select" on public.records;
drop policy if exists "records_insert" on public.records;
drop policy if exists "records_update" on public.records;
drop policy if exists "records_delete" on public.records;
create policy "records_select" on public.records for select using (public.is_admin() or created_by = auth.uid());
create policy "records_insert" on public.records for insert with check (public.is_approved() and created_by = auth.uid());
create policy "records_update" on public.records for update using (public.is_admin() or created_by = auth.uid());
create policy "records_delete" on public.records for delete using (public.is_admin());

-- app_settings: 관리자만
drop policy if exists "settings_admin" on public.app_settings;
create policy "settings_admin" on public.app_settings for all using (public.is_admin());

-- ---------------------------------------------------------------------
-- 7. 사진 저장소 (비공개 버킷 photos)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('photos', 'photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set public = false;

drop policy if exists "photos_read"   on storage.objects;
drop policy if exists "photos_insert" on storage.objects;
drop policy if exists "photos_update" on storage.objects;
drop policy if exists "photos_delete" on storage.objects;
create policy "photos_read"   on storage.objects for select using (bucket_id = 'photos' and public.is_approved());
create policy "photos_insert" on storage.objects for insert with check (bucket_id = 'photos' and public.is_approved());
create policy "photos_update" on storage.objects for update using (bucket_id = 'photos' and (public.is_admin() or owner = auth.uid()));
create policy "photos_delete" on storage.objects for delete using (bucket_id = 'photos' and (public.is_admin() or owner = auth.uid()));

-- ---------------------------------------------------------------------
-- 8. 실시간 (신청 목록 자동 갱신)
-- ---------------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.requests;
exception when duplicate_object then null; end $$;

-- =====================================================================
--  최초 관리자 지정: 앱에서 가입한 뒤 아래 한 줄을 이메일만 바꿔 실행
-- =====================================================================
-- update public.profiles set role = 'admin', approved = true where email = 'you@example.com';

-- 웹훅 비밀키 확인 (Apps Script 에 넣을 값)
-- select value from public.app_settings where key = 'form_webhook_secret';
