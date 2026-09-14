-- =====================================================================
--  v5: 앱 내 공개 신청 페이지(#/apply) — 로그인 없이 신청 접수
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전)
--  접수 규칙: 주말·공휴일 제외 · 시간대(9~11/11~13/13~15/15~17)별 최대 2건
-- =====================================================================

-- 신청 출처에 'web'(앱 신청 페이지) 추가
alter table public.requests drop constraint if exists requests_source_check;
alter table public.requests add constraint requests_source_check check (source in ('form','manual','web'));

-- 공휴일 표 — 이 날짜는 접수 불가. 해마다 아래 insert 에 추가하거나 Table Editor 에서 행을 넣으면 됨 (대체공휴일 포함)
create table if not exists public.holidays (
  day  date primary key,
  name text not null default ''
);
alter table public.holidays enable row level security;
drop policy if exists "holidays_admin" on public.holidays;
create policy "holidays_admin" on public.holidays for all using (public.is_admin());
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

-- 시간대별 최대 접수 건수
create or replace function public.slot_capacity() returns int language sql immutable as $$ select 2 $$;

-- 날짜가 접수 가능한지 (주말·공휴일 아님). 불가면 사유 문자열, 가능하면 null
create or replace function public.day_closed_reason(d date)
returns text language sql stable security definer set search_path = public as $$
  select case
    when extract(isodow from d) >= 6 then '주말에는 접수할 수 없습니다'
    when exists (select 1 from public.holidays h where h.day = d) then
      '공휴일(' || (select name from public.holidays h where h.day = d) || ')에는 접수할 수 없습니다'
    else null end
$$;

-- 시간대별 현재 접수 건수 (삭제된 건 제외, 폼·수동·웹 모두 포함)
create or replace function public.slot_count(d date, t text)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.requests
   where deleted_at is null and wish = to_char(d, 'YYYY-MM-DD') || ' ' || t
$$;

-- 신청 페이지가 날짜를 고르면 호출: { closed: 사유|null, capacity: 2, slots: { "9:00~11:00": 1, ... } }
create or replace function public.public_slot_status(day date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text; slots jsonb := '{}'::jsonb;
begin
  if day is null then raise exception '날짜가 필요합니다' using errcode = '22023'; end if;
  foreach t in array array['9:00~11:00','11:00~13:00','13:00~15:00','15:00~17:00'] loop
    slots := slots || jsonb_build_object(t, public.slot_count(day, t));
  end loop;
  return jsonb_build_object('closed', public.day_closed_reason(day), 'capacity', public.slot_capacity(), 'slots', slots);
end $$;
revoke all on function public.public_slot_status(date) from public;
grant execute on function public.public_slot_status(date) to anon, authenticated;

-- 로그인 없는 방문자(anon key)가 호출하는 접수 함수.
-- 테이블에는 직접 쓸 수 없고(RLS) 이 함수만 허용 — 안에서 값 검사·도배 방지를 한 뒤 저장한다.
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
  rid uuid;
begin
  if length(v_digits) < 9 or length(v_digits) > 11 then
    raise exception '연락처(휴대폰 번호)를 확인하세요' using errcode = '22023';
  end if;
  if v_addr = '' or v_addr !~ '\d+\s*동' then
    raise exception '동·호수를 입력하세요' using errcode = '22023';
  end if;
  if v_wish !~ '^\d{4}-\d{2}-\d{2} (9:00~11:00|11:00~13:00|13:00~15:00|15:00~17:00)$' then
    raise exception '받으실 날짜·시간을 확인하세요' using errcode = '22023';
  end if;
  v_day := left(v_wish, 10)::date; v_time := substr(v_wish, 12);
  if v_day < (now() at time zone 'Asia/Seoul')::date then
    raise exception '오늘 이후 날짜를 선택하세요' using errcode = '22023';
  end if;
  v_reason := public.day_closed_reason(v_day);
  if v_reason is not null then raise exception '%', v_reason using errcode = '22023'; end if;

  -- 도배 방지: 전체 1시간 30건, 같은 연락처 하루 5건
  if (select count(*) from public.requests where source = 'web' and submitted_at > now() - interval '1 hour') >= 30 then
    raise exception '접수가 몰려 잠시 후 다시 시도해 주세요' using errcode = '22023';
  end if;
  if (select count(*) from public.requests where source = 'web'
        and regexp_replace(phone, '\D', '', 'g') = v_digits and submitted_at > now() - interval '1 day') >= 5 then
    raise exception '같은 연락처로 하루에 접수할 수 있는 횟수를 넘었습니다. 전화로 문의해 주세요' using errcode = '22023';
  end if;
  -- 같은 내용을 10분 안에 두 번 보내면(중복 클릭) 새로 만들지 않고 기존 건을 돌려줌
  select id into rid from public.requests
   where source = 'web' and deleted_at is null and addr = v_addr and wish = v_wish
     and regexp_replace(phone, '\D', '', 'g') = v_digits and submitted_at > now() - interval '10 minutes'
   order by submitted_at desc limit 1;
  if rid is not null then return rid; end if;

  -- 시간대 정원: 같은 시간대 동시 접수가 겹쳐도 정원을 넘지 않도록 잠금 후 세기
  perform pg_advisory_xact_lock(hashtext('slot:' || v_wish));
  if public.slot_count(v_day, v_time) >= public.slot_capacity() then
    raise exception '% %는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요', to_char(v_day, 'YYYY-MM-DD'), v_time using errcode = '22023';
  end if;

  insert into public.requests (source, name, phone, addr, wish, extras)
  values ('web', v_name, v_phone, v_addr, v_wish, v_extras)
  returning id into rid;
  return rid;
end $$;
revoke all on function public.submit_public_request(jsonb) from public;
grant execute on function public.submit_public_request(jsonb) to anon, authenticated;
