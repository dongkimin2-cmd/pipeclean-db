-- =====================================================================
-- migration-v26-team-capacity.sql  (48차, 2026-11-06) — v25 다음에 한 번 실행. 여러 번 실행해도 같은 결과
--
--  시간대 정원 = 출동 팀 수. 같은 단지든 다른 단지든 한 시간대에 팀 수(지금 2팀 → 2건)만큼 접수.
--   · slot_capacity(): 1 → greatest(1, 팀 수). 팀이 하나도 없으면 예전처럼 1
--   · slot_count(d, t, apt): v18 부터 그 단지 건만 셌던 것을 → 단지와 무관하게 그 시간대 전체 건 수(apt 매개변수는 호환용으로 남김)
--   · submit_public_request: 정원 검사 잠금 키를 시간대 단위로(단지 무관)
--  "한 팀은 하루에 한 단지만"(team_for_slot 같은 날 다른 단지 일정 건너뜀) 과 팀이 없는 시간대 거절(slot_no_team) 은 그대로 →
--  같은 단지 2건(1팀·2팀) 가능, 다른 단지끼리도 각 1건씩 가능, 한 팀이 빠지면 그 시간대는 1건
--  앱(48차): 격자의 "중복" 표시·펼침 삭제 → 한 칸에 여러 건을 1팀·2팀 순으로 쌓아 보여 주고 칸 위에 팀 표시
-- =====================================================================

-- 1. 정원 = 팀 수 (팀 표가 있어야 하므로 v24 다음)
create or replace function public.slot_capacity()
returns int language sql stable security definer set search_path = public as $$
  select greatest(1, (select count(*) from public.teams))::int
$$;
revoke all on function public.slot_capacity() from public;
grant execute on function public.slot_capacity() to anon, authenticated;

-- 2. 시간대 건 수 — 단지와 무관하게 전체(v18 의 단지별 셈 해제). apt 는 호환용(무시)
create or replace function public.slot_count(d date, t text, apt text default null)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.requests
   where deleted_at is null and wish = to_char(d, 'YYYY-MM-DD') || ' ' || t
$$;

-- 3. 접수 함수 — 정원 검사 잠금을 시간대 단위로 (나머지는 v25 와 같음)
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

-- 적용 확인 — 결과 줄: v26 ok · capacity = 팀 수(팀이 없으면 1) · slot_count 1
select 'v26 ok' as result,
       public.slot_capacity() as capacity,
       (select count(*) from public.teams) as teams,
       (select count(*) from pg_proc where proname = 'slot_count') as slot_count;
