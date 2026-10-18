-- =====================================================================
-- migration-v22-closed-slots.sql  (43차, 2026-10-18) — v21 다음에 한 번 실행. 여러 번 실행해도 같은 결과
--
--  시간대별 접수 중지: closed_days.slot 열 추가('' = 하루 전체, '12:00~14:00' 같은 값 = 그 시간대만). 기본 키 (day, apt, slot).
--  예전 줄은 모두 slot '' (하루 전체) 로 남음.
--   · day_closed_reason: 하루 전체 줄만 봄 · slot_closed_reason(d, t, p_apt) 신규
--   · public_slot_status: closed_slots { 시간대: 사유 } 추가 · public_closed_days: 하루 전체 줄만
--   · submit_public_request: 시간대 중지면 거절
--  관리자 수동 추가는 예전처럼 검사 없음(현황만 표시)
-- =====================================================================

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


-- 신청 페이지가 날짜를 고르면 호출: { closed: 사유|null, capacity: 1, slots: { "9:00~11:00": 1, ... }, short_staff: bool, same_day: bool, closed_slots: { "12:00~14:00": 사유 } (v22) }
--  (v14: 시간대 3칸, v18: apt 를 주면 그 단지 건만 셈, v19: 출동 가능 기사가 모자란 날은 closed "마감" + short_staff true,
--   v20: 접수 중지일이 단지별 — apt 를 주면 전체 단지 중지 + 그 단지 중지를 봄,
--   v21: 기사 부족은 단지와 무관하게 전체 기사 기준(crew_short) · **당일(오늘, 서울 기준)은 접수 불가** — closed "당일 신청은 받지 않습니다" + same_day true)
drop function if exists public.public_slot_status(date);
drop function if exists public.public_slot_status(date, text);
create or replace function public.public_slot_status(day date, apt text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text; slots jsonb := '{}'::jsonb; cslots jsonb := '{}'::jsonb; v_closed text; v_short boolean := false; v_same boolean := false; v_sr text;
begin
  if day is null then raise exception '날짜가 필요합니다' using errcode = '22023'; end if;
  foreach t in array array['9:00~11:00','12:00~14:00','15:00~17:00'] loop
    slots := slots || jsonb_build_object(t, public.slot_count(day, t, apt));
    v_sr := public.slot_closed_reason(day, t, apt);   -- v22: 시간대별 중지 → closed_slots { 시간대: 사유 }
    if v_sr is not null then cslots := cslots || jsonb_build_object(t, v_sr); end if;
  end loop;
  v_closed := public.day_closed_reason(day, apt);   -- v20: 전체 단지 중지 + 이 단지만 중지
  v_short := public.crew_short(day);                -- v21: 전체 기사 기준(단지와 무관)
  v_same := (day = (now() at time zone 'Asia/Seoul')::date);   -- v21: 당일 접수 불가(시공 시간이 임박해 들어오는 신청 방지)
  if v_closed is null and v_same then v_closed := '당일 신청은 받지 않습니다 — 내일 이후 날짜를 선택해 주세요'; end if;
  if v_closed is null and v_short then v_closed := '이 날은 마감되었습니다 — 다른 날짜를 선택해 주세요'; end if;   -- 고객에게는 사유 없이 "마감"
  return jsonb_build_object('closed', v_closed, 'capacity', public.slot_capacity(), 'slots', slots, 'short_staff', v_short, 'same_day', v_same, 'closed_slots', cslots);
end $$;
revoke all on function public.public_slot_status(date, text) from public;
grant execute on function public.public_slot_status(date, text) to anon, authenticated;

-- 로그인 없는 신청 페이지용 (v15): 오늘부터 60일 안의 접수 불가일 [{ day, reason, kind: 'holiday'|'closed'|'staff' }] — 날짜 칩을 회색으로
--  v19: 출동 가능 기사가 모자란 평일도 kind 'staff'(reason '') 로 포함 (공휴일·접수 중지일과 겹치면 그쪽 우선)
--  v20: 접수 중지일은 전체 단지 중지 + apt 로 준 단지의 중지만(다른 단지만 막은 날은 안 나옴). 함수 안에서는 매개변수를 public_closed_days.apt 로 씀(closed_days.apt 열과 구분)
--  v21: 기사 부족일은 전체 기사 기준(crew_short) — apt 를 주지 않아도 나옴. 당일(오늘)은 이 목록에 넣지 않고 앱이 직접 막음(서버는 public_slot_status·접수 함수에서 거절)
drop function if exists public.public_closed_days();
drop function if exists public.public_closed_days(text);
create or replace function public.public_closed_days(apt text default null)
returns table (day date, reason text, kind text) language sql stable security definer set search_path = public as $$
  with rng as (select (now() at time zone 'Asia/Seoul')::date as d0, (now() at time zone 'Asia/Seoul')::date + 60 as d1)
  select h.day, h.name as reason, 'holiday'::text as kind from public.holidays h, rng where h.day between rng.d0 and rng.d1
  union all
  select x.day, x.reason, 'closed' from (
    select distinct on (c.day) c.day, c.reason from public.closed_days c, rng
     where c.day between rng.d0 and rng.d1 and c.slot = '' and c.apt in ('', btrim(coalesce(public_closed_days.apt, '')))   -- v20: 전체 단지 중지 + 이 단지 중지 · v22: 하루 전체 줄만(시간대만 막힌 날은 칩이 열려 있고 시간대에서 막힘)
       and not exists (select 1 from public.holidays h where h.day = c.day)
     order by c.day, (c.apt = '') desc) x
  union all
  select g.d::date, ''::text, 'staff' from rng, generate_series(rng.d0::timestamp, rng.d1::timestamp, interval '1 day') g(d)
   where extract(isodow from g.d) < 6
     and not exists (select 1 from public.holidays h where h.day = g.d::date)
     and not exists (select 1 from public.closed_days c where c.day = g.d::date and c.slot = '' and c.apt in ('', btrim(coalesce(public_closed_days.apt, ''))))
     and public.crew_short(g.d::date)   -- v21: 단지와 무관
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
  if v_day <= (now() at time zone 'Asia/Seoul')::date then   -- v21: 당일 접수 불가(내일 날짜부터)
    raise exception '당일 신청은 받지 않습니다. 내일 이후 날짜를 선택해 주세요' using errcode = '22023';
  end if;
  v_reason := public.day_closed_reason(v_day, v_apt);   -- v20: 전체 단지 중지 + 이 단지만 중지
  if v_reason is not null then raise exception '%', v_reason using errcode = '22023'; end if;
  v_reason := public.slot_closed_reason(v_day, v_time, v_apt);   -- v22: 그 시간대만 중지
  if v_reason is not null then raise exception '% %', v_time, v_reason using errcode = '22023'; end if;
  if public.crew_short(v_day) then   -- v19 → v21: 그 날 출동 가능한 기사가 전체에서 2명 미만(휴가) — 고객에게는 사유 없이 마감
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

select 'v22 ok' as result,
       (select count(*) from information_schema.columns where table_name = 'closed_days' and column_name = 'slot') as slot_col,
       (select count(*) from pg_proc where proname = 'slot_closed_reason') as slot_closed_reason;
