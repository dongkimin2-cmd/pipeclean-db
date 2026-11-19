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

-- 가입 시 프로필 자동 생성 (Google 로그인은 name/full_name 메타데이터, 이메일 가입은 name·phone)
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
  source        text not null default 'manual' check (source in ('form','manual','web')),   -- web = 앱 신청 페이지(#/apply)
  external_id   text unique,                       -- 구글 폼 응답 식별자 (중복 수신 방지)
  name          text not null default '',
  phone         text not null default '',
  addr          text not null default '',
  wish          text not null default '',
  extras        text not null default '',          -- 매핑되지 않은 폼 항목 ("문의사항: …")
  status        text not null default '신규' check (status in ('신규','접수완료','출동중','완료')),   -- 접수완료 = 기사가 접수(v11)
  assignee_id   uuid references public.profiles(id) on delete set null,
  assignee_name text,
  assignee2_id  uuid references public.profiles(id) on delete set null,   -- v18: 부(2인 1조 동행 기사). assignee_* 는 정
  assignee2_name text,
  submitted_at  timestamptz not null default now(),
  created_by    uuid references public.profiles(id) on delete set null,
  deleted_at    timestamptz,                       -- 소프트 삭제
  updated_at    timestamptz not null default now(),
  report_url    text,                              -- 완료 시 구글 드라이브 리포트 폴더 링크
  record        jsonb,                             -- 시공 완료 결과값(관리자 수정·PDF 재생성용, v6)
  completed_at  timestamptz,                       -- 처음 완료된 시각 (v8, 트리거가 고정)
  checklist     jsonb                              -- 작업 전/후 체크리스트 완료 기록 { pre:{done_at,by,items}, post:{…} } (v11)
);
alter table public.requests add column if not exists report_url text;
alter table public.requests add column if not exists record jsonb;
alter table public.requests add column if not exists completed_at timestamptz;
alter table public.requests add column if not exists checklist jsonb;
alter table public.requests drop constraint if exists requests_status_check;
alter table public.requests add constraint requests_status_check check (status in ('신규','접수완료','출동중','완료'));
alter table public.requests drop constraint if exists requests_source_check;
alter table public.requests add constraint requests_source_check check (source in ('form','manual','web'));
create index if not exists requests_status_idx on public.requests (status, submitted_at desc);

-- ---------------------------------------------------------------------
-- 3. 시공 기록 — v4 부터 앱 DB 에 저장하지 않음 (구글 드라이브·시트, supabase/calendar-script.gs 참조)
-- ---------------------------------------------------------------------

-- 상태가 처음 '완료' 가 될 때 completed_at 을 찍고, 그 뒤로는 어떤 수정에도 바뀌지 않음. submitted_at 은 수정 시 항상 원래 값 유지
create or replace function public.requests_guard_times()
returns trigger language plpgsql as $$
begin
  new.submitted_at := old.submitted_at;
  if old.completed_at is not null then new.completed_at := old.completed_at;
  elsif new.status = '완료' then new.completed_at := now();
  end if;
  return new;
end $$;
drop trigger if exists requests_guard_times on public.requests;
create trigger requests_guard_times before update on public.requests for each row execute function public.requests_guard_times();

-- updated_at 자동 갱신
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists requests_touch on public.requests;
create trigger requests_touch before update on public.requests for each row execute function public.touch_updated_at();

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
-- 5-2. 앱 신청 페이지(#/apply) — 공휴일 표 · 시간대 정원(1건, v12) · 접수 함수 (로그인 없는 방문자가 anon key 로 호출)
-- ---------------------------------------------------------------------
-- 공휴일 표 — 이 날짜는 접수 불가. 해마다 아래 insert 에 추가하거나 Table Editor 에서 행을 넣으면 됨 (대체공휴일 포함)
create table if not exists public.holidays (
  day  date primary key,
  name text not null default ''
);
alter table public.holidays enable row level security;
drop policy if exists "holidays_admin" on public.holidays;
create policy "holidays_admin" on public.holidays for all using (public.is_admin());
drop policy if exists "holidays_read" on public.holidays;
create policy "holidays_read" on public.holidays for select using (public.is_approved());   -- v13: 승인 사용자 읽기(신청 목록 격자에서 공휴일 숨김)
insert into public.holidays (day, name) values
  -- 2026
  ('2026-01-01','신정'), ('2026-02-16','설날 연휴'), ('2026-02-17','설날'), ('2026-02-18','설날 연휴'),
  ('2026-03-01','삼일절'), ('2026-03-02','삼일절 대체공휴일'), ('2026-05-05','어린이날'),
  ('2026-05-24','부처님오신날'), ('2026-05-25','부처님오신날 대체공휴일'), ('2026-06-03','지방선거'),
  ('2026-06-06','현충일'), ('2026-08-15','광복절'), ('2026-08-17','광복절 대체공휴일'),
  ('2026-09-24','추석 연휴'), ('2026-09-25','추석'), ('2026-09-26','추석 연휴'),
  ('2026-10-03','개천절'), ('2026-10-05','개천절 대체공휴일'), ('2026-10-09','한글날'), ('2026-12-25','성탄절'),
  -- 2027
  ('2027-01-01','신정'), ('2027-02-06','설날 연휴'), ('2027-02-07','설날'), ('2027-02-08','설날 연휴'), ('2027-02-09','설날 대체공휴일'),
  ('2027-03-01','삼일절'), ('2027-05-05','어린이날'), ('2027-05-13','부처님오신날'), ('2027-06-06','현충일'),
  ('2027-08-15','광복절'), ('2027-08-16','광복절 대체공휴일'),
  ('2027-09-14','추석 연휴'), ('2027-09-15','추석'), ('2027-09-16','추석 연휴'),
  ('2027-10-03','개천절'), ('2027-10-04','개천절 대체공휴일'), ('2027-10-09','한글날'), ('2027-10-11','한글날 대체공휴일'),
  ('2027-12-25','성탄절'), ('2027-12-27','성탄절 대체공휴일')
on conflict (day) do nothing;

-- 접수 중지일 (v15) — 관리자가 설정 탭에서 하루씩 잠금(예: 10-06 "장비 점검"). 주말·공휴일과 같이 접수 불가, 신청 목록 격자에는 행이 남고 "접수 중지" 표시
--  v20: 단지별 중지 — apt '' = 전체 단지, 단지명 = 그 단지만(예: 인덕원은 막고 송파삼성래미안은 열어 둠). 한 날짜에 여러 줄 가능 → 기본 키 (day, apt)
--  v22(43차): 시간대별 중지 — slot '' = 하루 전체, '12:00~14:00' 같은 시간대 = 그 시간대만. 기본 키 (day, apt, slot)
create table if not exists public.closed_days (
  day        date not null,
  apt        text not null default '',
  slot       text not null default '',
  reason     text not null default '',
  created_at timestamptz not null default now(),
  constraint closed_days_pkey primary key (day, apt, slot)
);
alter table public.closed_days add column if not exists apt text not null default '';
alter table public.closed_days add column if not exists slot text not null default '';   -- v22
alter table public.closed_days drop constraint if exists closed_days_pkey;   -- v15 (day) → v20 (day, apt) → v22 (day, apt, slot). 여러 번 실행해도 같은 결과
alter table public.closed_days add constraint closed_days_pkey primary key (day, apt, slot);
alter table public.closed_days enable row level security;
drop policy if exists "closed_days_admin" on public.closed_days;
create policy "closed_days_admin" on public.closed_days for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "closed_days_read" on public.closed_days;
create policy "closed_days_read" on public.closed_days for select using (public.is_approved());

-- 시간대별 최대 접수 건수 (v12: 2건 → 1건)
create or replace function public.slot_capacity() returns int language sql stable as $$ select 1 $$;   -- 자리만 — v26(48차)에서 팀 표 뒤에 "팀 수" 로 다시 정의

-- 날짜가 접수 가능한지 (주말·공휴일·접수 중지일 아님). 불가면 사유 문자열, 가능하면 null
--  v20: p_apt 를 주면 전체 단지 중지('') 또는 그 단지 중지가 있는 날이 불가. 안 주면 전체 단지 중지만 봄
--  (매개변수 이름이 p_apt 인 이유: closed_days.apt 열과 이름이 겹치면 SQL 함수 안에서 열이 우선이라 조건이 항상 참이 됨)
drop function if exists public.day_closed_reason(date);
create or replace function public.day_closed_reason(d date, p_apt text default null)
returns text language sql stable security definer set search_path = public as $$
  select case
    when extract(isodow from d) >= 6 then '주말에는 접수할 수 없습니다'
    when exists (select 1 from public.holidays h where h.day = d) then
      '공휴일(' || (select name from public.holidays h where h.day = d) || ')에는 접수할 수 없습니다'
    else (select '이 날은 접수를 받지 않습니다' || case when c.reason <> '' then ' (' || c.reason || ')' else '' end
            from public.closed_days c
           where c.day = d and c.slot = '' and c.apt in ('', btrim(coalesce(p_apt, '')))   -- v22: 하루 전체 줄만(시간대 줄은 slot_closed_reason)
           order by (c.apt = '') desc limit 1)   -- 전체 단지 중지와 단지 중지가 같이 있으면 전체 쪽 사유
  end
$$;

-- 시간대 하나가 접수 중지인지 (v22, 43차) — 전체 단지 줄 또는 그 단지 줄. 불가면 사유 문자열, 가능하면 null (날짜 전체 중지는 day_closed_reason 이 먼저 봄)
create or replace function public.slot_closed_reason(d date, t text, p_apt text default null)
returns text language sql stable security definer set search_path = public as $$
  select '이 시간대는 접수를 받지 않습니다' || case when c.reason <> '' then ' (' || c.reason || ')' else '' end
    from public.closed_days c
   where c.day = d and c.slot = t and c.apt in ('', btrim(coalesce(p_apt, '')))
   order by (c.apt = '') desc limit 1
$$;


-- slot_count 는 apt_of_addr 뒤(단지 표 다음)에 정의 — v18


-- 1. 단지 목록 — 신청 페이지에서 고르는 아파트. 관리자 "설정" 탭에서 추가·사용 중지
create table if not exists public.apartments (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  active     boolean not null default true,
  sort       int not null default 0,
  sizes      jsonb not null default '[]'::jsonb,   -- 단지별 평형·가격 [{ "size": "17평형", "price": 268000, "price_heat": 200000 }, …] (v7·v16)
  tech_ids   uuid[] not null default '{}',          -- (v18 단지별 담당 기사 — v21 부터 쓰지 않음. 열만 남겨 둠)
  address    text not null default '',   -- 단지 정보(v10): 주소 · 세대 수 · 준공연도 · 난방방식 · 누적 광고비(원) — 현황 탭 단지 카드
  households int,
  built_year int,
  heating    text not null default '',
  ad_cost    bigint not null default 0,
  created_at timestamptz not null default now()
);
alter table public.apartments add column if not exists sizes jsonb not null default '[]'::jsonb;
alter table public.apartments add column if not exists tech_ids uuid[] not null default '{}';   -- v18 담당 기사 (v21 부터 쓰지 않음)
alter table public.requests add column if not exists assignee2_id uuid references public.profiles(id) on delete set null;   -- v18 부 기사
alter table public.requests add column if not exists assignee2_name text;
alter table public.apartments add column if not exists address text not null default '';
alter table public.apartments add column if not exists households int;
alter table public.apartments add column if not exists built_year int;
alter table public.apartments add column if not exists heating text not null default '';
alter table public.apartments add column if not exists ad_cost bigint not null default 0;
alter table public.apartments enable row level security;
drop policy if exists "apartments_admin" on public.apartments;
create policy "apartments_admin" on public.apartments for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "apartments_read" on public.apartments;
create policy "apartments_read" on public.apartments for select using (public.is_approved());
insert into public.apartments (name, sort) values ('인덕원센트럴자이아파트', 0) on conflict (name) do nothing;
-- 평형·가격 기본 목록은 없음 — 관리자 "설정" 탭에서 단지마다 직접 입력 (비어 있으면 그 단지는 접수 불가)

-- 주소 앞의 단지명 (apartments 중 가장 긴 접두어, 사용 중지 단지 포함). 단지를 못 찾으면 null — v17
create or replace function public.apt_of_addr(addr text)
returns text language sql stable security definer set search_path = public as $$
  select a.name from public.apartments a where addr = a.name or addr like a.name || ' %' order by length(a.name) desc limit 1
$$;

-- 시간대별 현재 접수 건수 (삭제된 건 제외, 폼·수동·웹 모두 포함)
drop function if exists public.slot_count(date, text);
create or replace function public.slot_count(d date, t text, apt text default null)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.requests
   where deleted_at is null and wish = to_char(d, 'YYYY-MM-DD') || ' ' || t
$$;

drop function if exists public.day_other_apt(date, text);   -- v17 하루 한 단지 규칙은 v18 에서 해제
drop function if exists public.apt_short_staffed(date, text);   -- v19 단지별 담당 기사 기준은 v21 에서 전체 기사 기준(crew_short)으로 바뀜

-- 기사 휴가 (v19) — 기사 본인(내 정보)·관리자(기사 관리)가 기간으로 입력.
--  v21: 승인된 계정 전체(기사 + 관리자) 가운데 그 날 출동 가능한 사람이 2명 미만이면 그 날은 모든 단지가 신청 페이지에서 접수 불가(주말·공휴일·접수 중지일과 같은 처리)
create table if not exists public.tech_vacations (
  id         uuid primary key default gen_random_uuid(),
  tech_id    uuid not null references public.profiles(id) on delete cascade,
  start_day  date not null,
  end_day    date not null,
  note       text not null default '',
  created_at timestamptz not null default now(),
  constraint tech_vacations_range check (end_day >= start_day)
);
create index if not exists tech_vacations_tech_idx on public.tech_vacations (tech_id, start_day);
alter table public.tech_vacations enable row level security;
drop policy if exists "tech_vacations_read"  on public.tech_vacations;
drop policy if exists "tech_vacations_write" on public.tech_vacations;
-- 읽기: 승인 사용자 전체(동료 휴가를 봐야 팀을 짤 수 있음) · 쓰기: 본인 것 또는 관리자
create policy "tech_vacations_read"  on public.tech_vacations for select using (public.is_approved());
create policy "tech_vacations_write" on public.tech_vacations for all
  using (public.is_approved() and (tech_id = auth.uid() or public.is_admin()))
  with check (public.is_approved() and (tech_id = auth.uid() or public.is_admin()));

-- 기사별 요일 휴무 (v25, 47차) — 휴가(기간)와 별개로 "매주 금요일 15:00~17:00" 처럼 기사 × 요일 × 시간대(또는 하루 전체)를 상시 휴무로. 휴가와 똑같이 취급(출동 가능 기사 계산·팀 배정)
create table if not exists public.tech_weekly_off (
  id         uuid primary key default gen_random_uuid(),
  tech_id    uuid not null references public.profiles(id) on delete cascade,
  dow        smallint not null check (dow between 1 and 7),   -- ISO 요일: 1 월 … 5 금
  slot       text not null default '',    -- '' = 하루 전체, '15:00~17:00' = 그 시간대만
  note       text not null default '',
  created_at timestamptz not null default now(),
  constraint tech_weekly_off_uniq unique (tech_id, dow, slot)
);
alter table public.tech_weekly_off enable row level security;
drop policy if exists "tech_weekly_off_read"  on public.tech_weekly_off;
drop policy if exists "tech_weekly_off_write" on public.tech_weekly_off;
-- 읽기: 승인 사용자 전체(동료 휴무를 봐야 팀을 짤 수 있음) · 쓰기: 본인 것 또는 관리자 (휴가와 같음)
create policy "tech_weekly_off_read"  on public.tech_weekly_off for select using (public.is_approved());
create policy "tech_weekly_off_write" on public.tech_weekly_off for all
  using (public.is_approved() and (tech_id = auth.uid() or public.is_admin()))
  with check (public.is_approved() and (tech_id = auth.uid() or public.is_admin()));

-- 기사가 그 날(그 시간대) 출동할 수 없는지 — 휴가 또는 요일 휴무. t 가 null 이면 하루 전체 휴무만 봄
create or replace function public.tech_off(p_tech uuid, d date, t text default null)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.tech_vacations v where v.tech_id = p_tech and d between v.start_day and v.end_day)
      or exists (select 1 from public.tech_weekly_off w where w.tech_id = p_tech and w.dow = extract(isodow from d) and (w.slot = '' or w.slot = coalesce(t, '')))
$$;
revoke all on function public.tech_off(uuid, date, text) from public, anon;
grant execute on function public.tech_off(uuid, date, text) to authenticated;

-- 그 날 출동할 수 있는 기사가 모자라면 true (v21, 41차) — **단지 구분 없이 전체 기사 기준**
--  (v19 의 apt_short_staffed(d, apt) = 단지별 담당 기사 기준은 v21 에서 없앰 — 단지별 담당 기사 지정(apartments.tech_ids) 자체를 쓰지 않음)
--  출동 인원 = 승인된 계정 전부(기사 + 관리자 — 관리자도 출동함, list_techs 와 같은 범위). 그 날 휴가가 아닌 사람이 2명 미만이면 모든 단지 접수 불가.
--  승인된 계정이 1명뿐이면 그 1명이 휴가인 날. 예: 승인 6명 → 5명 이상 휴가가 겹친 날만 불가
create or replace function public.crew_short(d date)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select x.n_all >= 1 and x.n_ok < least(2, x.n_all)
      from (select count(*) as n_all,
                   count(*) filter (where not public.tech_off(p.id, d, null)) as n_ok
              from public.profiles p
             where p.approved) x
  ), false)
$$;
revoke all on function public.crew_short(date) from public, anon;
grant execute on function public.crew_short(date) to authenticated;   -- 신청 페이지(anon)는 아래 security definer 함수들을 거쳐서만 씀
-- 그 시간대에 출동 가능한 기사 부족(v25, 47차) — 휴가 + 하루 전체 휴무 + 그 시간대 휴무
create or replace function public.crew_short_slot(d date, t text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select x.n_all >= 1 and x.n_ok < least(2, x.n_all)
      from (select count(*) as n_all,
                   count(*) filter (where not public.tech_off(p.id, d, t)) as n_ok
              from public.profiles p
             where p.approved) x
  ), false)
$$;
revoke all on function public.crew_short_slot(date, text) from public, anon;
grant execute on function public.crew_short_slot(date, text) to authenticated;


-- 출동 팀 · 단지별 팀 우선순위 · 자동 배정 (v24, 45차) — 기사 2인 1조(정·부), 신청 페이지 접수가 들어오면 단지의 우선순위 순으로 팀을 배정해 접수완료.
--  건너뛰는 팀: 팀원 휴가 · 그 날 다른 단지 일정 · 같은 시간대 다른 일정 · 정 기사 없음. 어느 팀도 안 되면 신규로 남김(관리자 수동 지정 또는 "자동 배정" 버튼)
-- ① 출동 팀
create table if not exists public.teams (
  id         uuid primary key default gen_random_uuid(),
  name       text not null default '',
  lead_id    uuid references public.profiles(id) on delete set null,   -- 정(대표)
  sub_id     uuid references public.profiles(id) on delete set null,   -- 부(동행, 선택)
  sort       int  not null default 0,
  created_at timestamptz not null default now()
);
alter table public.teams enable row level security;
drop policy if exists "teams_admin" on public.teams;
drop policy if exists "teams_read"  on public.teams;
create policy "teams_admin" on public.teams for all using (public.is_admin()) with check (public.is_admin());
create policy "teams_read"  on public.teams for select using (public.is_approved());

-- 시간대 정원 = 출동 팀 수 (v26, 48차) — 같은 단지든 다른 단지든 한 시간대에 팀 수만큼. 팀이 없으면 1
create or replace function public.slot_capacity()
returns int language sql stable security definer set search_path = public as $$
  select greatest(1, (select count(*) from public.teams))::int
$$;
revoke all on function public.slot_capacity() from public;
grant execute on function public.slot_capacity() to anon, authenticated;


-- 한 기사는 한 팀에만 · 정과 부는 다른 사람 · 팀 이름 중복 불가
create or replace function public.teams_guard() returns trigger language plpgsql as $$
begin
  new.name := btrim(coalesce(new.name, ''));
  if new.name = '' then raise exception '팀 이름을 입력하세요' using errcode = '22023'; end if;
  if tg_op = 'INSERT' and new.lead_id is null then raise exception '정(대표) 기사를 선택하세요' using errcode = '22023'; end if;   -- update 는 허용: 기사 삭제(on delete set null) 가 막히지 않게 — 정이 비면 자동 배정에서 건너뜀
  if new.sub_id is not null and new.sub_id = new.lead_id then raise exception '정과 부는 다른 기사여야 합니다' using errcode = '22023'; end if;
  if exists (select 1 from public.teams t where t.id <> new.id and t.name = new.name) then
    raise exception '"%" 팀 이름이 이미 있습니다', new.name using errcode = '23505';
  end if;
  if exists (select 1 from public.teams t where t.id <> new.id
              and (t.lead_id in (new.lead_id, new.sub_id) or t.sub_id in (new.lead_id, new.sub_id))) then
    raise exception '이미 다른 팀에 들어 있는 기사입니다 (한 기사는 한 팀에만)' using errcode = '23505';
  end if;
  return new;
end $$;
drop trigger if exists teams_guard on public.teams;
create trigger teams_guard before insert or update on public.teams for each row execute function public.teams_guard();

-- ② 단지별 팀 우선순위 · ⑤ 신청의 팀
alter table public.apartments add column if not exists team_priority uuid[] not null default '{}';
alter table public.apartments add column if not exists team_exclude  uuid[] not null default '{}';   -- v27(50차): 이 단지에 자동 배정하지 않을 팀(teams.id). 관리자 수동 지정은 가능
alter table public.requests   add column if not exists team_id uuid references public.teams(id) on delete set null;
alter table public.requests   add column if not exists auto_assigned_at timestamptz;

-- 승인된 사용자가 팀 목록을 읽음 (profiles 는 관리자만 읽으므로 이름은 list_techs 로 맞춤 — 표는 RLS 읽기 정책으로 충분)

-- ③-0 팀 고르기 — 날짜 d · 시간대 t(없으면 null) · 단지 p_apt 에 배정할 수 있는 팀 한 개(단지 우선순위 순). 없으면 team_id null + reason(팀별 건너뛴 사유)
--   p_rid = 지금 배정하려는 신청(그 건 자체는 충돌로 보지 않음). 자동 배정·신청 페이지 현황·접수 거절이 모두 이 함수를 씀
create or replace function public.team_for_slot(d date, t text, p_apt text, p_rid uuid default null)
returns table (team_id uuid, team_name text, lead_id uuid, sub_id uuid, reason text) language plpgsql stable security definer set search_path = public as $$
declare tm record; v_why text[] := '{}'; v_skip text; v_off text; v_wish text := to_char(d, 'YYYY-MM-DD') || coalesce(' ' || t, '');
begin
  if not exists (select 1 from public.teams) then
    return query select null::uuid, null::text, null::uuid, null::uuid, '등록된 출동 팀이 없습니다 — 기사 관리에서 팀을 만드세요'::text; return;
  end if;
  for tm in
    select x.id, x.name, x.lead_id, x.sub_id, (x.id = any(coalesce(a.team_exclude, '{}'))) as excluded
      from public.teams x
      left join public.apartments a on a.name = p_apt
     order by (array_position(coalesce(a.team_priority, '{}'), x.id) is null), array_position(coalesce(a.team_priority, '{}'), x.id), x.sort, x.name
  loop
    v_skip := null;
    if tm.excluded then v_skip := '이 단지 배정 제외';   -- v27(50차): 설정 → 단지 정보에서 제외한 팀
    elsif tm.lead_id is null or not exists (select 1 from public.profiles p where p.id = tm.lead_id and p.approved) then v_skip := '정 기사 없음';
    elsif tm.sub_id is not null and not exists (select 1 from public.profiles p where p.id = tm.sub_id and p.approved) then v_skip := '부 기사 승인 안 됨';
    end if;
    if v_skip is null then   -- 팀원 휴가
      select string_agg(p.name, ', ') into v_off from public.profiles p
       where p.id in (tm.lead_id, tm.sub_id)
         and exists (select 1 from public.tech_vacations v where v.tech_id = p.id and d between v.start_day and v.end_day);
      if v_off is not null then v_skip := '휴가(' || v_off || ')'; end if;
    end if;
    if v_skip is null then   -- v25(47차): 팀원 요일 휴무(하루 전체 또는 이 시간대)
      select string_agg(p.name, ', ') into v_off from public.profiles p
       where p.id in (tm.lead_id, tm.sub_id)
         and exists (select 1 from public.tech_weekly_off w where w.tech_id = p.id and w.dow = extract(isodow from d) and (w.slot = '' or w.slot = coalesce(t, '')));
      if v_off is not null then v_skip := '요일 휴무(' || v_off || ')'; end if;
    end if;
    if v_skip is null then   -- 같은 날 다른 단지 일정(정 또는 부 누구라도) — "그 날 그 팀은 그 단지만"
      select '같은 날 ' || coalesce(public.apt_of_addr(q.addr), q.addr) || ' 일정' into v_skip
        from public.requests q
       where q.deleted_at is null and q.status in ('접수완료', '출동중', '완료') and (p_rid is null or q.id <> p_rid)
         and left(q.wish, 10) = to_char(d, 'YYYY-MM-DD')
         and (q.assignee_id in (tm.lead_id, tm.sub_id) or q.assignee2_id in (tm.lead_id, tm.sub_id))
         and coalesce(public.apt_of_addr(q.addr), q.addr) <> p_apt
       limit 1;
    end if;
    if v_skip is null and t is not null then   -- 같은 시간대 다른 일정
      select '같은 시간대 일정(' || q.addr || ')' into v_skip
        from public.requests q
       where q.deleted_at is null and q.status in ('접수완료', '출동중', '완료') and (p_rid is null or q.id <> p_rid) and q.wish = v_wish
         and (q.assignee_id in (tm.lead_id, tm.sub_id) or q.assignee2_id in (tm.lead_id, tm.sub_id))
       limit 1;
    end if;
    if v_skip is not null then v_why := v_why || (tm.name || ': ' || v_skip); continue; end if;
    return query select tm.id, tm.name, tm.lead_id, tm.sub_id, null::text; return;
  end loop;
  return query select null::uuid, null::text, null::uuid, null::uuid, array_to_string(v_why, ' · ');
end $$;
revoke all on function public.team_for_slot(date, text, text, uuid) from public, anon;
grant execute on function public.team_for_slot(date, text, text, uuid) to authenticated;

-- 팀이 등록돼 있는데 그 시간대에 배정할 팀이 없으면 true (신청 페이지 "마감" · 접수 거절). 팀이 하나도 없으면 false(예전처럼 받고 관리자가 수동 지정)
create or replace function public.slot_no_team(d date, t text, p_apt text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.teams) and (select f.team_id is null from public.team_for_slot(d, t, p_apt) f)
$$;
revoke all on function public.slot_no_team(date, text, text) from public, anon;
grant execute on function public.slot_no_team(date, text, text) to authenticated;

-- ③ 자동 배정 — 신규 건 하나를 그 단지의 팀 우선순위 순으로 배정. 내부용(접수 함수·관리자 함수가 부름)
create or replace function public.auto_assign_request(rid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; f record; v_apt text; v_day date; v_time text; v_lead_name text; v_sub_name text;
begin
  select * into r from public.requests q where q.id = rid and q.deleted_at is null for update;
  if not found then return jsonb_build_object('assigned', false, 'reason', '신청을 찾을 수 없습니다'); end if;
  if r.status <> '신규' then return jsonb_build_object('assigned', false, 'reason', '이미 접수된 건입니다 (' || r.status || ')'); end if;
  if r.wish !~ '^\d{4}-\d{2}-\d{2}' then return jsonb_build_object('assigned', false, 'reason', '시공 날짜가 없는 건은 자동 배정하지 않습니다'); end if;
  v_day := left(r.wish, 10)::date; v_time := nullif(btrim(substr(r.wish, 11)), '');
  v_apt := public.apt_of_addr(r.addr);
  if v_apt is null then return jsonb_build_object('assigned', false, 'reason', '등록 단지가 아닌 주소는 자동 배정하지 않습니다'); end if;
  select * into f from public.team_for_slot(v_day, v_time, v_apt, rid);
  if f.team_id is null then return jsonb_build_object('assigned', false, 'reason', f.reason); end if;
  select name into v_lead_name from public.profiles where id = f.lead_id;
  select name into v_sub_name  from public.profiles where id = f.sub_id;
  update public.requests
     set status = '접수완료', assignee_id = f.lead_id, assignee_name = v_lead_name,
         assignee2_id = f.sub_id, assignee2_name = v_sub_name, team_id = f.team_id, auto_assigned_at = now()
   where id = rid;
  return jsonb_build_object('assigned', true, 'team_id', f.team_id, 'team_name', f.team_name, 'lead', v_lead_name, 'sub', v_sub_name);
end $$;
revoke all on function public.auto_assign_request(uuid) from public, anon, authenticated;   -- 직접 호출 불가 — 접수 함수·admin_auto_assign 만

-- 관리자: 신청 목록 신규 카드의 "자동 배정" 버튼
create or replace function public.admin_auto_assign(rid uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다' using errcode = '42501'; end if;
  return public.auto_assign_request(rid);
end $$;
revoke all on function public.admin_auto_assign(uuid) from public, anon;
grant execute on function public.admin_auto_assign(uuid) to authenticated;

-- 신청 페이지가 날짜를 고르면 호출: { closed, capacity, slots, short_staff, same_day, closed_slots (v22), no_team: [시간대] · no_team_day (v24: 배정할 팀이 없는 시간대/날) }
--  (v14: 시간대 3칸, v18: apt 를 주면 그 단지 건만 셈, v19: 출동 가능 기사가 모자란 날은 closed "마감" + short_staff true,
--   v20: 접수 중지일이 단지별 — apt 를 주면 전체 단지 중지 + 그 단지 중지를 봄,
--   v21: 기사 부족은 단지와 무관하게 전체 기사 기준(crew_short) · **당일(오늘, 서울 기준)은 접수 불가** — closed "당일 신청은 받지 않습니다" + same_day true)
--   v24(45차): **오늘·내일 접수 불가**(2일 후 날짜부터) — closed '접수는 2일 후 날짜부터 가능합니다' + same_day true)
drop function if exists public.public_slot_status(date);
drop function if exists public.public_slot_status(date, text);
create or replace function public.public_slot_status(day date, apt text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text; slots jsonb := '{}'::jsonb; cslots jsonb := '{}'::jsonb; noteam jsonb := '[]'::jsonb; v_noteam_day boolean := false; v_closed text; v_short boolean := false; v_same boolean := false; v_sr text; v_nshort int := 0;
begin
  if day is null then raise exception '날짜가 필요합니다' using errcode = '22023'; end if;
  v_closed := public.day_closed_reason(day, apt);   -- v20: 전체 단지 중지 + 이 단지만 중지
  v_short := public.crew_short(day);                -- v21: 전체 기사 기준(단지와 무관) · v25: 하루 전체 요일 휴무 포함
  v_same := (day <= (now() at time zone 'Asia/Seoul')::date + 1);   -- v24(45차): 오늘·내일 접수 불가 — 2일 후부터
  foreach t in array array['9:00~11:00','12:00~14:00','15:00~17:00'] loop
    slots := slots || jsonb_build_object(t, public.slot_count(day, t, apt));
    v_sr := public.slot_closed_reason(day, t, apt);   -- v22: 시간대별 중지 → closed_slots { 시간대: 사유 }
    if v_sr is null and not v_short and public.crew_short_slot(day, t) then v_sr := '이 시간대는 마감되었습니다 — 다른 시간대를 선택해 주세요'; v_nshort := v_nshort + 1; end if;   -- v25(47차): 그 시간대 기사 부족
    if v_sr is not null then cslots := cslots || jsonb_build_object(t, v_sr); end if;
    -- v24(45차): 배정할 팀이 없는 시간대(팀이 등록된 경우만) → no_team 목록(앱은 "마감" 으로 표시). 이미 닫힌 날·시간대는 셈 안 함
    if v_closed is null and not v_same and not v_short and v_sr is null and apt is not null and public.slot_no_team(day, t, btrim(apt)) then noteam := noteam || to_jsonb(t); end if;
  end loop;
  if v_closed is null and v_same then v_closed := '접수는 2일 후 날짜부터 가능합니다 — 다른 날짜를 선택해 주세요'; end if;
  if v_closed is null and (v_short or v_nshort = 3) then v_closed := '이 날은 마감되었습니다 — 다른 날짜를 선택해 주세요'; v_short := true; end if;   -- 고객에게는 사유 없이 "마감"
  if v_closed is null and jsonb_array_length(noteam) = 3 then v_closed := '이 날은 마감되었습니다 — 다른 날짜를 선택해 주세요'; v_noteam_day := true; end if;   -- v24: 세 시간대 모두 팀 없음 → 하루 마감
  return jsonb_build_object('closed', v_closed, 'capacity', public.slot_capacity(), 'slots', slots, 'short_staff', v_short, 'same_day', v_same, 'closed_slots', cslots, 'no_team', noteam, 'no_team_day', v_noteam_day);
end $$;
revoke all on function public.public_slot_status(date, text) from public;
grant execute on function public.public_slot_status(date, text) to anon, authenticated;

-- 로그인 없는 신청 페이지용 (v15): 오늘부터 60일 안의 접수 불가일 [{ day, reason, kind: 'holiday'|'closed'|'staff' }] — 날짜 칩을 회색으로
--  v19: 출동 가능 기사가 모자란 평일도 kind 'staff'(reason '') 로 포함 (공휴일·접수 중지일과 겹치면 그쪽 우선)
--  v20: 접수 중지일은 전체 단지 중지 + apt 로 준 단지의 중지만(다른 단지만 막은 날은 안 나옴). 함수 안에서는 매개변수를 public_closed_days.apt 로 씀(closed_days.apt 열과 구분)
--  v21: 기사 부족일은 전체 기사 기준(crew_short) — apt 를 주지 않아도 나옴. 당일(오늘)은 이 목록에 넣지 않고 앱이 직접 막음(서버는 public_slot_status·접수 함수에서 거절)
--  v24(45차): apt 를 준 경우 그 단지에 배정할 팀이 세 시간대 모두 없는 날도 'staff'(칩 "마감")
--  v25(47차): 요일 휴무로 세 시간대 모두 출동 가능 기사가 부족한 날도 'staff'
drop function if exists public.public_closed_days();
drop function if exists public.public_closed_days(text);
create or replace function public.public_closed_days(apt text default null)
returns table (day date, reason text, kind text) language sql stable security definer set search_path = public as $$
  with rng as (select (now() at time zone 'Asia/Seoul')::date as d0, (now() at time zone 'Asia/Seoul')::date + 60 as d1)
  select h.day, h.name as reason, 'holiday'::text as kind from public.holidays h, rng where h.day between rng.d0 and rng.d1
  union all
  select x.day, x.reason, 'closed' from (
    select distinct on (c.day) c.day, c.reason from public.closed_days c, rng
     where c.day between rng.d0 and rng.d1 and c.slot = '' and c.apt in ('', btrim(coalesce(public_closed_days.apt, '')))
       and not exists (select 1 from public.holidays h where h.day = c.day)
     order by c.day, (c.apt = '') desc) x
  union all
  select g.d::date, ''::text, 'staff' from rng, generate_series(rng.d0::timestamp, rng.d1::timestamp, interval '1 day') g(d)
   where extract(isodow from g.d) < 6
     and not exists (select 1 from public.holidays h where h.day = g.d::date)
     and not exists (select 1 from public.closed_days c where c.day = g.d::date and c.slot = '' and c.apt in ('', btrim(coalesce(public_closed_days.apt, ''))))
     and (public.crew_short(g.d::date)
          or not exists (select 1 from unnest(array['9:00~11:00','12:00~14:00','15:00~17:00']) s(t) where not public.crew_short_slot(g.d::date, s.t))   -- v25(47차)
          or (public_closed_days.apt is not null and exists (select 1 from public.teams)
              and not exists (select 1 from unnest(array['9:00~11:00','12:00~14:00','15:00~17:00']) s(t) where not public.slot_no_team(g.d::date, s.t, btrim(public_closed_days.apt)))))
  order by 1
$$;
revoke all on function public.public_closed_days(text) from public;
grant execute on function public.public_closed_days(text) to anon, authenticated;

-- 표시용 라벨 (앱 lib/types sizeLabel/sizeLabels 와 동일 형식, v16)
--  price = 수도+난방배관 통합, price_heat = 난방배관만(선택). 난방만 가격이 없으면 "25평형(300,000원)" 하나,
--  있으면 "25평형 난방배관만(200,000원)" · "25평형 수도+난방배관(300,000원)" 두 개
create or replace function public.size_label(o jsonb)
returns text language sql immutable as $$
  select case when coalesce((o->>'price_heat')::numeric, 0) > 0
    then (o->>'size') || ' 수도+난방배관(' || to_char(coalesce((o->>'price')::numeric, 0), 'FM999,999,999') || '원)'
    else (o->>'size') || '(' || to_char(coalesce((o->>'price')::numeric, 0), 'FM999,999,999') || '원)' end
$$;
create or replace function public.size_labels(o jsonb)
returns setof text language sql immutable as $$
  select (o->>'size') || ' 난방배관만(' || to_char((o->>'price_heat')::numeric, 'FM999,999,999') || '원)'
   where coalesce((o->>'price_heat')::numeric, 0) > 0
  union all
  select public.size_label(o)
$$;

-- 로그인 없는 신청 페이지용: 사용 중인 단지 + 평형·가격 목록
drop function if exists public.public_apartments();
create or replace function public.public_apartments()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'sizes', sizes) order by sort, name), '[]'::jsonb)
    from public.apartments where active
$$;
revoke all on function public.public_apartments() from public;
grant execute on function public.public_apartments() to anon, authenticated;


-- 2. 시공 완료 기록 — 리포트 저장 때 결과값을 함께 보관해 관리자가 나중에 수정(시트·PDF 재생성)할 수 있게
alter table public.requests add column if not exists record jsonb;

-- 로그인 없는 방문자(anon key)가 호출하는 접수 함수. 테이블에는 직접 쓸 수 없고(RLS) 이 함수만 허용 — 값 검사·도배 방지·단지 확인·정원 확인 후 저장
create or replace function public.submit_public_request(payload jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name   text := left(btrim(coalesce(payload->>'name', '')), 40);
  v_phone  text := left(btrim(coalesce(payload->>'phone', '')), 20);
  v_digits text := regexp_replace(coalesce(payload->>'phone', ''), '\D', '', 'g');
  v_addr   text := left(btrim(coalesce(payload->>'addr', '')), 120);
  v_wish   text := left(btrim(coalesce(payload->>'wish', '')), 40);
  v_extras text := left(btrim(coalesce(payload->>'extras', '')), 300);
  v_day    date;
  v_time   text;
  v_reason text;
  v_size   text;
  v_sizes  jsonb;
  v_apt    text;
  rid uuid;
begin
  if length(v_digits) < 9 or length(v_digits) > 11 then
    raise exception '연락처(휴대폰 번호)를 확인하세요' using errcode = '22023';
  end if;
  if v_addr = '' or v_addr !~ '\d+\s*동' then
    raise exception '동·호수를 입력하세요' using errcode = '22023';
  end if;
  select a.sizes, a.name into v_sizes, v_apt from public.apartments a where a.active and v_addr like a.name || ' %' order by length(a.name) desc limit 1;
  if v_sizes is null then
    raise exception '신청할 수 있는 단지가 아닙니다' using errcode = '22023';
  end if;
  v_size := btrim(substring(v_extras from '평형·가격:\s*([^·]+)'));
  if jsonb_array_length(v_sizes) = 0 then
    raise exception '이 단지의 평형·가격이 아직 등록되지 않았습니다. 관리자에게 문의해 주세요' using errcode = '22023';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_sizes) o, public.size_labels(o) l where l = v_size) then   -- v16: 난방만/통합 라벨 모두 허용
    raise exception '평형을 다시 선택하세요' using errcode = '22023';
  end if;
  if v_wish !~ '^\d{4}-\d{2}-\d{2} (9:00~11:00|12:00~14:00|15:00~17:00)$' then
    raise exception '받으실 날짜·시간을 확인하세요' using errcode = '22023';
  end if;
  v_day := left(v_wish, 10)::date; v_time := substr(v_wish, 12);
  if v_day <= (now() at time zone 'Asia/Seoul')::date + 1 then   -- v24(45차): 2일 후부터 (v21 은 익일부터)
    raise exception '접수는 2일 후 날짜부터 가능합니다. 다른 날짜를 선택해 주세요' using errcode = '22023';
  end if;
  v_reason := public.day_closed_reason(v_day, v_apt);   -- v20: 전체 단지 중지 + 이 단지만 중지
  if v_reason is not null then raise exception '%', v_reason using errcode = '22023'; end if;
  v_reason := public.slot_closed_reason(v_day, v_time, v_apt);   -- v22: 그 시간대만 중지
  if v_reason is not null then raise exception '% %', v_time, v_reason using errcode = '22023'; end if;
  if public.crew_short(v_day) then   -- v19 → v21: 그 날 출동 가능한 기사가 전체에서 2명 미만(휴가·하루 전체 요일 휴무) — 고객에게는 사유 없이 마감
    raise exception '% 는 마감되었습니다. 다른 날짜를 선택해 주세요', to_char(v_day, 'YYYY-MM-DD') using errcode = '22023';
  end if;
  if public.crew_short_slot(v_day, v_time) then   -- v25(47차): 그 시간대에 출동 가능한 기사가 2명 미만(요일 휴무)
    raise exception '% %는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요', to_char(v_day, 'YYYY-MM-DD'), v_time using errcode = '22023';
  end if;

  if (select count(*) from public.requests where source = 'web' and submitted_at > now() - interval '1 hour') >= 30 then
    raise exception '접수가 몰려 잠시 후 다시 시도해 주세요' using errcode = '22023';
  end if;
  if (select count(*) from public.requests where source = 'web'
        and regexp_replace(phone, '\D', '', 'g') = v_digits and submitted_at > now() - interval '1 day') >= 5 then
    raise exception '같은 연락처로 하루에 접수할 수 있는 횟수를 넘었습니다. 전화로 문의해 주세요' using errcode = '22023';
  end if;
  select id into rid from public.requests
   where source = 'web' and deleted_at is null and addr = v_addr and wish = v_wish
     and regexp_replace(phone, '\D', '', 'g') = v_digits and submitted_at > now() - interval '10 minutes'
   order by submitted_at desc limit 1;
  if rid is not null then return rid; end if;

  perform pg_advisory_xact_lock(hashtext('slot:' || v_wish));   -- v26(48차): 시간대 단위(단지 무관)
  if public.slot_count(v_day, v_time) >= public.slot_capacity() then   -- v26: 시간대 전체 건 수 ≥ 팀 수
    raise exception '% %는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요', to_char(v_day, 'YYYY-MM-DD'), v_time using errcode = '22023';
  end if;
  if public.slot_no_team(v_day, v_time, v_apt) then   -- v24(45차): 배정할 팀이 없는 시간대는 받지 않음(팀이 하나도 없으면 예전처럼 받음)
    raise exception '% %는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요', to_char(v_day, 'YYYY-MM-DD'), v_time using errcode = '22023';
  end if;

  insert into public.requests (source, name, phone, addr, wish, extras)
  values ('web', v_name, v_phone, v_addr, v_wish, v_extras)
  returning id into rid;
  -- v24(45차): 저장 직후 팀 자동 배정(단지 우선순위 순). 팀이 등록돼 있는데 배정이 안 되면(동시 접수 등) 접수 자체를 거절(롤백). 팀이 없으면 신규로 남음
  if exists (select 1 from public.teams) and not coalesce((public.auto_assign_request(rid)->>'assigned')::boolean, false) then
    raise exception '% %는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요', to_char(v_day, 'YYYY-MM-DD'), v_time using errcode = '22023';
  end if;
  return rid;
end $$;
revoke all on function public.submit_public_request(jsonb) from public;
grant execute on function public.submit_public_request(jsonb) to anon, authenticated;

-- ---------------------------------------------------------------------
-- 5-3. 관리자가 기사 계정의 이메일·비밀번호 변경 (v9) — auth.users 직접 갱신, 관리자만
-- ---------------------------------------------------------------------
-- 출동 중인 건이 있는 기사는 계정 정보(이름·연락처·이메일)를 바꿀 수 없음 — 본인·관리자 모두
create or replace function public.tech_is_busy(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.requests r where (r.assignee_id = uid or r.assignee2_id = uid) and r.status = '출동중' and r.deleted_at is null);   -- v18: 부 기사도
$$;
create or replace function public.profiles_guard_busy() returns trigger language plpgsql as $$
begin
  if (new.name is distinct from old.name or new.phone is distinct from old.phone or new.email is distinct from old.email) and public.tech_is_busy(old.id) then
    raise exception '출동 중인 건이 있어 계정 정보를 바꿀 수 없습니다. 완료 후 다시 시도하세요' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_busy on public.profiles;
create trigger profiles_guard_busy before update on public.profiles for each row execute function public.profiles_guard_busy();

create or replace function public.admin_update_user(uid uuid, new_email text default null, new_password text default null)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
declare v_email text := lower(btrim(coalesce(new_email, '')));
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다' using errcode = '42501'; end if;
  if uid <> auth.uid() and exists (select 1 from public.profiles p where p.id = uid and p.role = 'admin') then
    raise exception '다른 관리자 계정은 바꿀 수 없습니다' using errcode = '42501';
  end if;
  if public.tech_is_busy(uid) then raise exception '출동 중인 건이 있어 계정 정보를 바꿀 수 없습니다. 완료 후 다시 시도하세요' using errcode = '42501'; end if;
  if v_email <> '' then
    if v_email !~ '^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$' then raise exception '이메일 형식을 확인하세요' using errcode = '22023'; end if;
    if exists (select 1 from auth.users u where lower(u.email) = v_email and u.id <> uid) then raise exception '이미 쓰고 있는 이메일입니다' using errcode = '23505'; end if;
    update auth.users set email = v_email, raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('email', v_email), updated_at = now() where id = uid;
    update public.profiles set email = v_email where id = uid;
  end if;
  if coalesce(new_password, '') <> '' then
    if length(new_password) < 6 then raise exception '비밀번호는 6자 이상이어야 합니다' using errcode = '22023'; end if;
    update auth.users set encrypted_password = extensions.crypt(new_password, extensions.gen_salt('bf')), updated_at = now() where id = uid;
  end if;
end $$;
revoke all on function public.admin_update_user(uuid, text, text) from public;
grant execute on function public.admin_update_user(uuid, text, text) to authenticated;

-- 관리자가 기사 계정을 삭제 (v23, 44차) — 예전 "차단"(approved=false → 승인 대기로 되돌아감) 대신 auth.users 에서 지움(profiles 는 cascade).
--  조건: 관리자만 · 본인 불가 · 다른 관리자 불가 · 출동 중인 건이 있으면 불가. 승인 대기 계정도 삭제 가능(가입 거절).
--  기록은 남음: requests.assignee_id/assignee2_id/created_by 는 on delete set null 이지만 이름(assignee_name 등)은 글자로 남아 완료 기록·현황에 그대로 보임.
--  휴가(tech_vacations)는 cascade 로 함께 지워짐
create or replace function public.admin_delete_user(uid uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다' using errcode = '42501'; end if;
  if uid = auth.uid() then raise exception '내 계정은 삭제할 수 없습니다' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles p where p.id = uid and p.role = 'admin') then
    raise exception '다른 관리자 계정은 삭제할 수 없습니다' using errcode = '42501';
  end if;
  if public.tech_is_busy(uid) then raise exception '출동 중인 건이 있어 삭제할 수 없습니다. 완료 후 다시 시도하세요' using errcode = '42501'; end if;
  delete from auth.users where id = uid;
  if not found then raise exception '계정을 찾을 수 없습니다' using errcode = '42501'; end if;
end $$;
revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 6. RLS (행 수준 보안)
-- ---------------------------------------------------------------------
alter table public.profiles     enable row level security;
alter table public.requests     enable row level security;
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

-- requests: 승인된 사용자 읽기·상태 변경, 관리자 추가·삭제(v28: 기사는 본인이 정·부인 수동 추가 가능)
drop policy if exists "requests_select" on public.requests;
drop policy if exists "requests_update" on public.requests;
drop policy if exists "requests_insert" on public.requests;
drop policy if exists "requests_delete" on public.requests;
-- v21(41차): **신청 목록은 관리자만** — 기사는 자기가 정 또는 부로 지정된 건만 읽고 고침(지정 전의 신규 건은 기사에게 보이지 않음).
--  (v18 의 "담당 단지(apartments.tech_ids)의 건도 봄" 은 없앰 — 기사 지정은 관리자가 신청 목록에서 건마다)
create or replace function public.can_see_request(p_addr text, p_assignee uuid, p_assignee2 uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin() or p_assignee = auth.uid() or p_assignee2 = auth.uid()
$$;
create policy "requests_select" on public.requests for select using (public.is_approved() and public.can_see_request(addr, assignee_id, assignee2_id));
create policy "requests_update" on public.requests for update using (public.is_approved() and public.can_see_request(addr, assignee_id, assignee2_id));

-- v21: 지정된 건을 관리자에게 되돌림(보류) — 신규로 바꾸고 담당 해제. 되돌리면 그 기사에게는 행이 보이지 않게 되므로(RLS) 직접 UPDATE 로는 할 수 없어 함수로.
--  지정된 정·부 본인 또는 관리자만, 접수완료·출동중 건만
create or replace function public.release_request(rid uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_approved() then raise exception '승인된 계정만 할 수 있습니다' using errcode = '42501'; end if;
  update public.requests
     set status = '신규', assignee_id = null, assignee_name = null, assignee2_id = null, assignee2_name = null
   where id = rid and deleted_at is null and status in ('접수완료', '출동중')
     and (public.is_admin() or assignee_id = auth.uid() or assignee2_id = auth.uid());
  if not found then raise exception '되돌릴 수 있는 건이 아닙니다 (이미 완료되었거나 내게 지정된 건이 아닙니다)' using errcode = '42501'; end if;
end $$;
revoke all on function public.release_request(uuid) from public, anon;
grant execute on function public.release_request(uuid) to authenticated;

-- v18: 승인된 사용자가 동행 기사(정·부)를 고를 수 있게 — 승인된 기사·관리자 목록(이름·연락처·이메일만). profiles 표는 관리자만 읽으므로 함수로
create or replace function public.list_techs()
returns table (id uuid, name text, phone text, email text, role text) language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.phone, p.email, p.role from public.profiles p
   where public.is_approved() and p.approved order by p.role desc, p.name
$$;
revoke all on function public.list_techs() from public;
grant execute on function public.list_techs() to authenticated;
-- v28(52차): 기사도 수동 추가 — 승인된 사용자가 source 'manual' 로 본인을 정 또는 부로 넣어 insert 하면 허용(자기 건만 보이므로 정·부를 insert 때 같이 넣어야 함)
create policy "requests_insert" on public.requests for insert
  with check (public.is_admin()
           or (public.is_approved() and source = 'manual' and (assignee_id = auth.uid() or assignee2_id = auth.uid())));
create policy "requests_delete" on public.requests for delete using (public.is_admin());

-- app_settings: 관리자만
drop policy if exists "settings_admin" on public.app_settings;
create policy "settings_admin" on public.app_settings for all using (public.is_admin());

-- ---------------------------------------------------------------------
-- 7. 실시간 (신청 목록 자동 갱신)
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
