-- =====================================================================
--  v17: 하루 한 단지 규칙 — 같은 날짜에는 한 단지만 예약 가능 (예: 화요일에 인덕원 건이 있으면 송파는 그 화요일 접수 불가)
--   1) apt_of_addr(addr): 주소 앞 단지명  2) day_other_apt(d, apt): 그 날 다른 단지 건이 있으면 그 단지명
--   3) public_slot_status(day, apt default null): apt 를 주면 다른 단지 건이 있는 날은 closed 문구 + other_apt (옛 1-인자 버전은 삭제 — 앱 v26 이 apt 를 함께 보냄)
--   4) public_closed_days(apt default null): apt 를 주면 다른 단지 건이 잡힌 날도 kind 'other' 로 → 신청 페이지 날짜 칩이 미리 회색
--   5) submit_public_request: 접수 직전에 같은 검사 (나머지는 v16 과 같음)
--   판정 기준: 미삭제 신청 전부(신규·접수완료·출동중·완료). 주소가 어떤 단지에도 안 맞는 옛 건은 무시. 관리자 수동 추가·구글 폼은 검사하지 않음(예전과 같음)
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v16 다음에 실행
-- =====================================================================

-- 주소 앞의 단지명 (apartments 중 가장 긴 접두어, 사용 중지 단지 포함). 단지를 못 찾으면 null — v17
create or replace function public.apt_of_addr(addr text)
returns text language sql stable security definer set search_path = public as $$
  select a.name from public.apartments a where addr = a.name or addr like a.name || ' %' order by length(a.name) desc limit 1
$$;

-- 하루 한 단지 규칙 (v17): 그 날 미삭제 신청 중 다른 단지 건이 있으면 그 단지명, 없으면 null
create or replace function public.day_other_apt(d date, apt text)
returns text language sql stable security definer set search_path = public as $$
  select public.apt_of_addr(r.addr) from public.requests r
   where r.deleted_at is null and r.wish like to_char(d, 'YYYY-MM-DD') || '%'
     and public.apt_of_addr(r.addr) is not null and public.apt_of_addr(r.addr) <> apt
   order by r.submitted_at limit 1
$$;

-- 신청 페이지가 날짜를 고르면 호출: { closed: 사유|null, capacity: 1, slots: { "9:00~11:00": 1, ... }, other_apt } (v14: 시간대 3칸, v17: apt 를 주면 하루 한 단지 검사)
drop function if exists public.public_slot_status(date);
drop function if exists public.public_slot_status(date, text);
create or replace function public.public_slot_status(day date, apt text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text; slots jsonb := '{}'::jsonb; v_other text; v_closed text;
begin
  if day is null then raise exception '날짜가 필요합니다' using errcode = '22023'; end if;
  foreach t in array array['9:00~11:00','12:00~14:00','15:00~17:00'] loop
    slots := slots || jsonb_build_object(t, public.slot_count(day, t));
  end loop;
  v_closed := public.day_closed_reason(day);
  if v_closed is null and nullif(btrim(coalesce(apt, '')), '') is not null then
    v_other := public.day_other_apt(day, btrim(apt));
    if v_other is not null then v_closed := '이 날은 마감되었습니다 — 다른 날짜를 선택해 주세요'; end if;   -- 고객에게는 다른 단지명을 보이지 않음(other_apt 는 관리자 폼 참고용)
  end if;
  return jsonb_build_object('closed', v_closed, 'capacity', public.slot_capacity(), 'slots', slots, 'other_apt', v_other);
end $$;
revoke all on function public.public_slot_status(date, text) from public;
grant execute on function public.public_slot_status(date, text) to anon, authenticated;

-- 로그인 없는 신청 페이지용 (v15, v17): 오늘부터 60일 안의 접수 불가일 [{ day, reason, kind: 'holiday'|'closed'|'other' }] — 날짜 칩을 회색으로
--  apt 를 주면 다른 단지 건이 잡힌 날도 kind 'other'(reason = 그 단지명) 로 포함 (하루 한 단지 규칙)
drop function if exists public.public_closed_days();
drop function if exists public.public_closed_days(text);
create or replace function public.public_closed_days(apt text default null)
returns table (day date, reason text, kind text) language sql stable security definer set search_path = public as $$
  with rng as (select (now() at time zone 'Asia/Seoul')::date as d0, (now() at time zone 'Asia/Seoul')::date + 60 as d1),
  base as (
    select h.day, h.name as reason, 'holiday'::text as kind from public.holidays h, rng where h.day between rng.d0 and rng.d1
    union all
    select c.day, c.reason, 'closed' from public.closed_days c, rng
     where c.day between rng.d0 and rng.d1 and not exists (select 1 from public.holidays h where h.day = c.day)
  ),
  other as (
    select distinct on (left(r.wish, 10)::date) left(r.wish, 10)::date as day, public.apt_of_addr(r.addr) as reason, 'other'::text as kind
      from public.requests r, rng
     where nullif(btrim(coalesce(apt, '')), '') is not null and r.deleted_at is null
       and r.wish ~ '^\d{4}-\d{2}-\d{2}' and left(r.wish, 10)::date between rng.d0 and rng.d1
       and public.apt_of_addr(r.addr) is not null and public.apt_of_addr(r.addr) <> btrim(apt)
     order by left(r.wish, 10)::date, r.submitted_at
  )
  select * from base
  union all
  select o.* from other o where not exists (select 1 from base b where b.day = o.day)
  order by 1
$$;
revoke all on function public.public_closed_days(text) from public;
grant execute on function public.public_closed_days(text) to anon, authenticated;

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
  v_other  text;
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
  -- v17: 하루 한 단지 — 같은 날 다른 단지 건이 있으면 접수 불가 (동시 접수 경쟁은 날짜 잠금으로 막음)
  perform pg_advisory_xact_lock(hashtext('day:' || to_char(v_day, 'YYYY-MM-DD')));
  v_other := public.day_other_apt(v_day, v_apt);
  if v_other is not null then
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
