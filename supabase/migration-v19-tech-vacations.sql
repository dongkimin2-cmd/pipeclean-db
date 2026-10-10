-- =====================================================================
--  v19: 기사 휴가 + 인력 부족일 접수 차단
--       ① tech_vacations 표 — 기사 본인(내 정보)·관리자(기사 관리)가 휴가 기간을 입력
--       ② apt_short_staffed(d, apt) — 그 단지의 담당 기사(apartments.tech_ids) 중 그 날 출동 가능한 사람이 2명 미만이면 true
--          (담당 2명 → 한 명만 휴가여도 불가 / 담당 5명 → 4명 이상 겹친 날만 불가. 담당 1명 단지는 그 1명이 휴가인 날만, 0명 단지는 적용 안 함)
--       ③ 신청 페이지: public_slot_status(day, apt) closed "마감" + short_staff, public_closed_days(apt) kind 'staff'(날짜 칩 회색),
--          submit_public_request 가 그 날 접수를 거절. 구글 폼 접수·관리자 수동 추가는 예전처럼 검사하지 않음
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v18 다음에 실행
-- =====================================================================

-- 기사 휴가 (v19) — 기사 본인(내 정보)·관리자(기사 관리)가 기간으로 입력. 단지의 담당 기사(apartments.tech_ids) 중
--  그 날 출동 가능한 사람이 2명 미만이면 그 단지는 그 날 신청 페이지에서 접수 불가(주말·공휴일·접수 중지일과 같은 처리)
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

-- 그 날 그 단지에 출동할 수 있는 담당 기사가 모자라면 true (v19)
--  담당 기사 = apartments.tech_ids 중 승인된 계정. 필요 인원 = 2명(2인 1조) — 담당 기사가 1명뿐인 단지는 1명, 0명인 단지는 이 규칙을 적용하지 않음
--  예: 담당 2명 → 한 명만 휴가여도 불가 / 담당 5명 → 4명 이상 휴가가 겹친 날만 불가
create or replace function public.apt_short_staffed(d date, apt text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select x.n_all >= 1 and x.n_ok < least(2, x.n_all)
      from (select count(*) as n_all,
                   count(*) filter (where not exists (select 1 from public.tech_vacations v
                                                       where v.tech_id = p.id and d between v.start_day and v.end_day)) as n_ok
              from public.apartments a
              join public.profiles p on p.id = any(a.tech_ids) and p.approved
             where a.name = btrim(coalesce(apt, ''))) x
  ), false)
$$;
revoke all on function public.apt_short_staffed(date, text) from public, anon;
grant execute on function public.apt_short_staffed(date, text) to authenticated;   -- 신청 페이지(anon)는 아래 security definer 함수들을 거쳐서만 씀

-- 신청 페이지가 날짜를 고르면 호출: { closed: 사유|null, capacity: 1, slots: { "9:00~11:00": 1, ... }, short_staff: bool }
--  (v14: 시간대 3칸, v18: apt 를 주면 그 단지 건만 셈, v19: apt 의 출동 가능 기사가 모자란 날은 closed "마감" + short_staff true)
drop function if exists public.public_slot_status(date);
drop function if exists public.public_slot_status(date, text);
create or replace function public.public_slot_status(day date, apt text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text; slots jsonb := '{}'::jsonb; v_closed text; v_short boolean := false;
begin
  if day is null then raise exception '날짜가 필요합니다' using errcode = '22023'; end if;
  foreach t in array array['9:00~11:00','12:00~14:00','15:00~17:00'] loop
    slots := slots || jsonb_build_object(t, public.slot_count(day, t, apt));
  end loop;
  v_closed := public.day_closed_reason(day);
  if nullif(btrim(coalesce(apt, '')), '') is not null then v_short := public.apt_short_staffed(day, apt); end if;
  if v_closed is null and v_short then v_closed := '이 날은 마감되었습니다 — 다른 날짜를 선택해 주세요'; end if;   -- 고객에게는 사유 없이 "마감"
  return jsonb_build_object('closed', v_closed, 'capacity', public.slot_capacity(), 'slots', slots, 'short_staff', v_short);
end $$;
revoke all on function public.public_slot_status(date, text) from public;
grant execute on function public.public_slot_status(date, text) to anon, authenticated;

-- 로그인 없는 신청 페이지용 (v15): 오늘부터 60일 안의 접수 불가일 [{ day, reason, kind: 'holiday'|'closed'|'staff' }] — 날짜 칩을 회색으로
--  v19: apt 를 주면 그 단지의 출동 가능 기사가 모자란 평일도 kind 'staff'(reason '') 로 포함 (공휴일·접수 중지일과 겹치면 그쪽 우선)
drop function if exists public.public_closed_days();
drop function if exists public.public_closed_days(text);
create or replace function public.public_closed_days(apt text default null)
returns table (day date, reason text, kind text) language sql stable security definer set search_path = public as $$
  with rng as (select (now() at time zone 'Asia/Seoul')::date as d0, (now() at time zone 'Asia/Seoul')::date + 60 as d1)
  select h.day, h.name as reason, 'holiday'::text as kind from public.holidays h, rng where h.day between rng.d0 and rng.d1
  union all
  select c.day, c.reason, 'closed' from public.closed_days c, rng
   where c.day between rng.d0 and rng.d1 and not exists (select 1 from public.holidays h where h.day = c.day)
  union all
  select g.d::date, ''::text, 'staff' from rng, generate_series(rng.d0::timestamp, rng.d1::timestamp, interval '1 day') g(d)
   where nullif(btrim(coalesce(apt, '')), '') is not null
     and extract(isodow from g.d) < 6
     and not exists (select 1 from public.holidays h where h.day = g.d::date)
     and not exists (select 1 from public.closed_days c where c.day = g.d::date)
     and public.apt_short_staffed(g.d::date, apt)
  order by 1
$$;
revoke all on function public.public_closed_days(text) from public;
grant execute on function public.public_closed_days(text) to anon, authenticated;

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
  if v_day < (now() at time zone 'Asia/Seoul')::date then
    raise exception '오늘 이후 날짜를 선택하세요' using errcode = '22023';
  end if;
  v_reason := public.day_closed_reason(v_day);
  if v_reason is not null then raise exception '%', v_reason using errcode = '22023'; end if;
  if public.apt_short_staffed(v_day, v_apt) then   -- v19: 그 날 출동 가능한 담당 기사가 모자람(휴가) — 고객에게는 사유 없이 마감
    raise exception '% 는 마감되었습니다. 다른 날짜를 선택해 주세요', to_char(v_day, 'YYYY-MM-DD') using errcode = '22023';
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

  perform pg_advisory_xact_lock(hashtext('slot:' || v_apt || '|' || v_wish));
  if public.slot_count(v_day, v_time, v_apt) >= public.slot_capacity() then   -- v18: 같은 단지 건만 셈
    raise exception '% %는 접수가 마감되었습니다. 다른 시간대를 선택해 주세요', to_char(v_day, 'YYYY-MM-DD'), v_time using errcode = '22023';
  end if;

  insert into public.requests (source, name, phone, addr, wish, extras)
  values ('web', v_name, v_phone, v_addr, v_wish, v_extras)
  returning id into rid;
  return rid;
end $$;
revoke all on function public.submit_public_request(jsonb) from public;
grant execute on function public.submit_public_request(jsonb) to anon, authenticated;
