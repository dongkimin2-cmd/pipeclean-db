-- =====================================================================
-- migration-v25-tech-weekly-off.sql  (47차, 2026-10-28) — v24 다음에 한 번 실행. 여러 번 실행해도 같은 결과
--
--  기사별 요일 휴무(tech_weekly_off): 기사 휴가(기간)와 별개로 "김성동 매주 금요일 15:00~17:00" 처럼
--  기사 × 요일(dow 1=월 … 5=금) × 시간대(slot '' = 하루 전체)를 상시 휴무로 둠. 휴가와 똑같이 취급 —
--   · tech_off(기사, 날짜, 시간대) = 휴가 중이거나 그 요일(하루 전체 또는 그 시간대) 휴무
--   · crew_short(날짜): 하루 전체 휴무도 휴가처럼 셈(출동 가능 기사 2명 미만 → 그 날 모든 단지 접수 불가)
--   · crew_short_slot(날짜, 시간대)(신규): 그 시간대에 출동 가능한 기사가 2명 미만 → 그 시간대만 마감
--     (public_slot_status closed_slots "이 시간대는 마감되었습니다", 세 시간대 모두면 하루 마감 · submit_public_request 거절 · public_closed_days 'staff')
--   · team_for_slot: 팀원이 그 시간대 휴무인 팀은 건너뜀(사유 "요일 휴무(이름)") → 자동 배정이 다른 팀으로
--  46차에 잠깐 만들었던 전체 요일별 접수 중지(closed_weekly)는 이 파일이 지우고, day_closed_reason·slot_closed_reason 을 v24 상태로 되돌림
--  (46차 SQL 을 실행하지 않았어도 그대로 실행하면 됨)
-- =====================================================================

-- 0. 46차 closed_weekly 제거(있을 때만) + 두 함수 v24 상태로
drop table if exists public.closed_weekly;
drop function if exists public.day_closed_reason(date);
create or replace function public.day_closed_reason(d date, p_apt text default null)
returns text language sql stable security definer set search_path = public as $$
  select case
    when extract(isodow from d) >= 6 then '주말에는 접수할 수 없습니다'
    when exists (select 1 from public.holidays h where h.day = d) then
      '공휴일(' || (select name from public.holidays h where h.day = d) || ')에는 접수할 수 없습니다'
    else (select '이 날은 접수를 받지 않습니다' || case when c.reason <> '' then ' (' || c.reason || ')' else '' end
            from public.closed_days c
           where c.day = d and c.slot = '' and c.apt in ('', btrim(coalesce(p_apt, '')))
           order by (c.apt = '') desc limit 1)
  end
$$;
create or replace function public.slot_closed_reason(d date, t text, p_apt text default null)
returns text language sql stable security definer set search_path = public as $$
  select '이 시간대는 접수를 받지 않습니다' || case when c.reason <> '' then ' (' || c.reason || ')' else '' end
    from public.closed_days c
   where c.day = d and c.slot = t and c.apt in ('', btrim(coalesce(p_apt, '')))
   order by (c.apt = '') desc limit 1
$$;

-- 1. 기사별 요일 휴무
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

-- 2. 그 날 출동 가능 기사 부족(v21) — 하루 전체 요일 휴무도 휴가처럼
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

-- 3. 팀 고르기 — 팀원 휴가 검사를 휴가 + 요일 휴무로
create or replace function public.team_for_slot(d date, t text, p_apt text, p_rid uuid default null)
returns table (team_id uuid, team_name text, lead_id uuid, sub_id uuid, reason text) language plpgsql stable security definer set search_path = public as $$
declare tm record; v_why text[] := '{}'; v_skip text; v_off text; v_wish text := to_char(d, 'YYYY-MM-DD') || coalesce(' ' || t, '');
begin
  if not exists (select 1 from public.teams) then
    return query select null::uuid, null::text, null::uuid, null::uuid, '등록된 출동 팀이 없습니다 — 기사 관리에서 팀을 만드세요'::text; return;
  end if;
  for tm in
    select x.id, x.name, x.lead_id, x.sub_id
      from public.teams x
      left join public.apartments a on a.name = p_apt
     order by (array_position(coalesce(a.team_priority, '{}'), x.id) is null), array_position(coalesce(a.team_priority, '{}'), x.id), x.sort, x.name
  loop
    v_skip := null;
    if tm.lead_id is null or not exists (select 1 from public.profiles p where p.id = tm.lead_id and p.approved) then v_skip := '정 기사 없음';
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

-- 4. 신청 페이지 현황 — 시간대별 기사 부족(closed_slots "이 시간대는 마감되었습니다"), 세 시간대 모두면 하루 마감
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

-- 5. 접수 함수 — 그 시간대 기사 부족이면 거절 (crew_short 검사 다음)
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

  perform pg_advisory_xact_lock(hashtext('slot:' || v_apt || '|' || v_wish));
  if public.slot_count(v_day, v_time, v_apt) >= public.slot_capacity() then   -- v18: 같은 단지 건만 셈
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

-- 6. 불가일 목록 — v24 와 같고 'staff' 에 "세 시간대 모두 기사 부족" 도 포함(crew_short 는 하루 전체 휴무를 이미 봄)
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

-- 적용 확인 — 결과 줄: v25 ok · tech_weekly_off 1 · closed_weekly 0 · tech_off 1 · crew_short_slot 1
select 'v25 ok' as result,
       (select count(*) from pg_tables where schemaname = 'public' and tablename = 'tech_weekly_off') as tech_weekly_off,
       (select count(*) from pg_tables where schemaname = 'public' and tablename = 'closed_weekly') as closed_weekly,
       (select count(*) from pg_proc where proname = 'tech_off') as tech_off,
       (select count(*) from pg_proc where proname = 'crew_short_slot') as crew_short_slot;
