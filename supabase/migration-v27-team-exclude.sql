-- =====================================================================
-- migration-v27-team-exclude.sql  (50차, 2026-11-08) — v26 다음에 한 번 실행. 여러 번 실행해도 같은 결과
--
--  단지별 "배정 받지 않을 팀": 설정 → 단지 정보에서 팀마다 "배정 제외" 를 켜면 그 단지 신청은 그 팀에 자동 배정하지 않음.
--   · apartments.team_exclude uuid[] (teams.id 목록, 기본 빈 배열)
--   · team_for_slot: 제외된 팀은 사유 "이 단지 배정 제외" 로 건너뜀 → 자동 배정·신청 페이지 현황(slot_no_team)·접수 거절·불가일 목록(public_closed_days) 모두 같이 적용
--     모든 팀을 제외하면 그 단지는 신청 페이지에서 "마감"(팀 없음과 같은 처리). 관리자 수동 지정(기사 지정·수정 폼)은 제외 팀도 그대로 가능
--  team_priority(우선순위)·slot_capacity(정원 = 팀 수)는 그대로
-- =====================================================================

-- 1. 열
alter table public.apartments add column if not exists team_exclude uuid[] not null default '{}';

-- 2. 팀 고르기 — 제외 팀 건너뜀 (나머지는 v25 와 같음)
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

-- 적용 확인 — 결과 줄: v27 ok · team_exclude 1 · team_for_slot 1
select 'v27 ok' as result,
       (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'apartments' and column_name = 'team_exclude') as team_exclude,
       (select count(*) from pg_proc where proname = 'team_for_slot') as team_for_slot;
