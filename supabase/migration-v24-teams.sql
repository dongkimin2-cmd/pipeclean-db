-- =====================================================================
-- migration-v24-teams.sql  (45차, 2026-10-25) — v23 다음에 한 번 실행. 여러 번 실행해도 같은 결과
--
--  ① 출동 팀(teams): 기사 2인 1조(정 lead_id · 부 sub_id, 부는 비울 수 있음). 한 기사는 한 팀에만(트리거 teams_guard).
--     읽기 = 승인 사용자 전체, 쓰기 = 관리자 (기사 관리 탭 "출동 팀" 카드)
--  ② 단지별 팀 우선순위: apartments.team_priority uuid[] (앞이 우선. 예: 송파삼성래미안 = {1팀, 2팀}, 인덕원 = {2팀, 1팀}). 목록에 없는 팀은 그 뒤에 sort 순
--  ③ 자동 배정 auto_assign_request(rid): 신규 건을 단지 우선순위 순으로 팀에 배정 → 접수완료(정·부 = 팀원, team_id, auto_assigned_at).
--     팀을 건너뛰는 조건: 팀원이 그 날 휴가 · 팀원이 그 날 **다른 단지** 일정(접수완료·출동중·완료)이 있음 · 팀원이 같은 시간대에 다른 일정이 있음 · 정 기사가 없음(삭제됨)
--     어느 팀도 안 되면 신규로 남김(관리자가 신청 목록에서 수동 지정 또는 "자동 배정" 버튼). 결과 jsonb { assigned, team_id, team_name, reason }
--     · 신청 페이지 접수(submit_public_request)가 저장 직후 자동 호출 — **이미 들어와 있던 신규 건은 건드리지 않음**(관리자가 버튼으로 건마다)
--     · 관리자용 admin_auto_assign(rid) — 신청 목록 신규 카드의 "자동 배정" 버튼
--  ④ 신청 페이지 접수는 **2일 후 날짜부터**(예전: 익일부터) — public_slot_status · submit_public_request. same_day 플래그는 "오늘·내일" 에 true
--  ④-2 **배정할 팀이 없는 시간대는 신청 페이지에서 마감**(세 시간대 모두 없으면 그 날 마감, 불가일 목록에도 포함) · 접수 함수도 거절 — 팀이 하나도 등록되지 않았으면 예전처럼 받음(team_for_slot · slot_no_team)
--  ⑤ requests.team_id(teams on delete set null) · requests.auto_assigned_at
--  캘린더 연동은 45차부터 앱에서 없음(SQL 변경 없음 — 앱 코드만)
-- =====================================================================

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
alter table public.requests   add column if not exists team_id uuid references public.teams(id) on delete set null;
alter table public.requests   add column if not exists auto_assigned_at timestamptz;

-- 승인된 사용자가 팀 목록을 읽음 (profiles 는 관리자만 읽으므로 이름은 list_techs 로 맞춤 — 표는 RLS 읽기 정책으로 충분)

-- ③-0 팀 고르기 — 날짜 d · 시간대 t(없으면 null) · 단지 p_apt 에 배정할 수 있는 팀 한 개(단지 우선순위 순). 없으면 team_id null + reason(팀별 건너뛴 사유)
--   p_rid = 지금 배정하려는 신청(그 건 자체는 충돌로 보지 않음). 자동 배정·신청 페이지 현황·접수 거절이 모두 이 함수를 씀
create or replace function public.team_for_slot(d date, t text, p_apt text, p_rid uuid default null)
returns table (team_id uuid, team_name text, lead_id uuid, sub_id uuid, reason text) language plpgsql stable security definer set search_path = public as $$
declare tm record; v_why text[] := '{}'; v_skip text; v_wish text := to_char(d, 'YYYY-MM-DD') || coalesce(' ' || t, '');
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
      select string_agg(p.name, ', ') into v_skip from public.profiles p
       where p.id in (tm.lead_id, tm.sub_id)
         and exists (select 1 from public.tech_vacations v where v.tech_id = p.id and d between v.start_day and v.end_day);
      if v_skip is not null then v_skip := '휴가(' || v_skip || ')'; end if;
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

-- ④ 접수 가능 첫날 = 2일 후 (서울 기준). 오늘·내일은 closed + same_day true
drop function if exists public.public_slot_status(date);
drop function if exists public.public_slot_status(date, text);
create or replace function public.public_slot_status(day date, apt text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text; slots jsonb := '{}'::jsonb; cslots jsonb := '{}'::jsonb; noteam jsonb := '[]'::jsonb; v_noteam_day boolean := false; v_closed text; v_short boolean := false; v_same boolean := false; v_sr text;
begin
  if day is null then raise exception '날짜가 필요합니다' using errcode = '22023'; end if;
  v_closed := public.day_closed_reason(day, apt);   -- v20: 전체 단지 중지 + 이 단지만 중지
  v_short := public.crew_short(day);                -- v21: 전체 기사 기준(단지와 무관)
  v_same := (day <= (now() at time zone 'Asia/Seoul')::date + 1);   -- v24(45차): 오늘·내일 접수 불가 — 2일 후부터
  foreach t in array array['9:00~11:00','12:00~14:00','15:00~17:00'] loop
    slots := slots || jsonb_build_object(t, public.slot_count(day, t, apt));
    v_sr := public.slot_closed_reason(day, t, apt);   -- v22: 시간대별 중지 → closed_slots { 시간대: 사유 }
    if v_sr is not null then cslots := cslots || jsonb_build_object(t, v_sr); end if;
    -- v24(45차): 배정할 팀이 없는 시간대(팀이 등록된 경우만) → no_team 목록(앱은 "마감" 으로 표시). 이미 닫힌 날은 셈 안 함
    if v_closed is null and not v_same and not v_short and apt is not null and public.slot_no_team(day, t, btrim(apt)) then noteam := noteam || to_jsonb(t); end if;
  end loop;
  if v_closed is null and v_same then v_closed := '접수는 2일 후 날짜부터 가능합니다 — 다른 날짜를 선택해 주세요'; end if;
  if v_closed is null and v_short then v_closed := '이 날은 마감되었습니다 — 다른 날짜를 선택해 주세요'; end if;   -- 고객에게는 사유 없이 "마감"
  if v_closed is null and jsonb_array_length(noteam) = 3 then v_closed := '이 날은 마감되었습니다 — 다른 날짜를 선택해 주세요'; v_noteam_day := true; end if;   -- v24: 세 시간대 모두 팀 없음 → 하루 마감
  return jsonb_build_object('closed', v_closed, 'capacity', public.slot_capacity(), 'slots', slots, 'short_staff', v_short, 'same_day', v_same, 'closed_slots', cslots, 'no_team', noteam, 'no_team_day', v_noteam_day);
end $$;
revoke all on function public.public_slot_status(date, text) from public;
grant execute on function public.public_slot_status(date, text) to anon, authenticated;

-- 불가일 목록(v15~v21 과 같고 v24: 그 단지에 배정할 팀이 하루 내내 없는 날도 kind 'staff'(= 칩 "마감") 로 포함)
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
     and (public.crew_short(g.d::date)   -- v21: 단지와 무관
          or (public_closed_days.apt is not null and exists (select 1 from public.teams)   -- v24(45차): 그 단지에 배정할 팀이 세 시간대 모두 없는 날(팀이 등록된 경우만, 단지를 준 경우만)
              and not exists (select 1 from unnest(array['9:00~11:00','12:00~14:00','15:00~17:00']) s(t) where not public.slot_no_team(g.d::date, s.t, btrim(public_closed_days.apt)))))
  order by 1
$$;
revoke all on function public.public_closed_days(text) from public;
grant execute on function public.public_closed_days(text) to anon, authenticated;

-- 접수 함수 — v23 과 같고 ④ 2일 후 검사 + ③ 저장 직후 자동 배정(실패해도 접수는 유지)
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

-- 적용 확인 (v21 미실행 사고 재발 방지) — 결과 줄: v24 ok · teams 1 · team_priority 1 · team_id 1 · auto_assign_request 1 · team_for_slot 1 · slot_no_team 1 · admin_auto_assign 1
select 'v24 ok' as result,
       (select count(*) from pg_tables where schemaname = 'public' and tablename = 'teams') as teams,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'apartments' and column_name = 'team_priority') as team_priority,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'requests' and column_name = 'team_id') as team_id,
       (select count(*) from pg_proc where proname = 'auto_assign_request') as auto_assign_request,
       (select count(*) from pg_proc where proname = 'team_for_slot') as team_for_slot,
       (select count(*) from pg_proc where proname = 'slot_no_team') as slot_no_team,
       (select count(*) from pg_proc where proname = 'admin_auto_assign') as admin_auto_assign;
