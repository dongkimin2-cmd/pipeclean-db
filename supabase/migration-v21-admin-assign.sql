-- =====================================================================
-- migration-v21-admin-assign.sql  (41차, 2026-10-12) — v20 다음에 한 번 실행. 여러 번 실행해도 같은 결과
--
--  1) 신청 목록은 관리자만: 기사는 자기가 정 또는 부로 지정된 건만 읽고 고침 (can_see_request 에서 "담당 단지" 조건 삭제)
--     + release_request(rid): 지정된 기사가 건을 관리자에게 되돌림(신규·담당 해제)
--  2) 단지별 담당 기사 지정 폐지: 출동 가능 기사 부족 판정을 전체 기사 기준으로 (apt_short_staffed(d, apt) → crew_short(d))
--     — 승인된 계정(기사 + 관리자) 가운데 그 날 휴가가 아닌 사람이 2명 미만이면 모든 단지 접수 불가
--     — apartments.tech_ids 열은 지우지 않고 남겨 둠(앱은 더 이상 읽지도 쓰지도 않음)
--  3) 당일 접수 불가: public_slot_status 가 오늘이면 closed + same_day, submit_public_request 가 오늘 날짜를 거절
--
--  구글 폼 접수(ingest_form_request)와 관리자 수동 추가는 예전처럼 이 검사들을 하지 않음
-- =====================================================================

-- 그 날 출동할 수 있는 기사가 모자라면 true (v21, 41차) — **단지 구분 없이 전체 기사 기준**
--  (v19 의 apt_short_staffed(d, apt) = 단지별 담당 기사 기준은 v21 에서 없앰 — 단지별 담당 기사 지정(apartments.tech_ids) 자체를 쓰지 않음)
--  출동 인원 = 승인된 계정 전부(기사 + 관리자 — 관리자도 출동함, list_techs 와 같은 범위). 그 날 휴가가 아닌 사람이 2명 미만이면 모든 단지 접수 불가.
--  승인된 계정이 1명뿐이면 그 1명이 휴가인 날. 예: 승인 6명 → 5명 이상 휴가가 겹친 날만 불가
create or replace function public.crew_short(d date)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select x.n_all >= 1 and x.n_ok < least(2, x.n_all)
      from (select count(*) as n_all,
                   count(*) filter (where not exists (select 1 from public.tech_vacations v
                                                       where v.tech_id = p.id and d between v.start_day and v.end_day)) as n_ok
              from public.profiles p
             where p.approved) x
  ), false)
$$;
revoke all on function public.crew_short(date) from public, anon;
grant execute on function public.crew_short(date) to authenticated;   -- 신청 페이지(anon)는 아래 security definer 함수들을 거쳐서만 씀

-- 신청 페이지가 날짜를 고르면 호출: { closed: 사유|null, capacity: 1, slots: { "9:00~11:00": 1, ... }, short_staff: bool, same_day: bool }
--  (v14: 시간대 3칸, v18: apt 를 주면 그 단지 건만 셈, v19: 출동 가능 기사가 모자란 날은 closed "마감" + short_staff true,
--   v20: 접수 중지일이 단지별 — apt 를 주면 전체 단지 중지 + 그 단지 중지를 봄,
--   v21: 기사 부족은 단지와 무관하게 전체 기사 기준(crew_short) · **당일(오늘, 서울 기준)은 접수 불가** — closed "당일 신청은 받지 않습니다" + same_day true)
drop function if exists public.public_slot_status(date);
drop function if exists public.public_slot_status(date, text);
create or replace function public.public_slot_status(day date, apt text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text; slots jsonb := '{}'::jsonb; v_closed text; v_short boolean := false; v_same boolean := false;
begin
  if day is null then raise exception '날짜가 필요합니다' using errcode = '22023'; end if;
  foreach t in array array['9:00~11:00','12:00~14:00','15:00~17:00'] loop
    slots := slots || jsonb_build_object(t, public.slot_count(day, t, apt));
  end loop;
  v_closed := public.day_closed_reason(day, apt);   -- v20: 전체 단지 중지 + 이 단지만 중지
  v_short := public.crew_short(day);                -- v21: 전체 기사 기준(단지와 무관)
  v_same := (day = (now() at time zone 'Asia/Seoul')::date);   -- v21: 당일 접수 불가(시공 시간이 임박해 들어오는 신청 방지)
  if v_closed is null and v_same then v_closed := '당일 신청은 받지 않습니다 — 내일 이후 날짜를 선택해 주세요'; end if;
  if v_closed is null and v_short then v_closed := '이 날은 마감되었습니다 — 다른 날짜를 선택해 주세요'; end if;   -- 고객에게는 사유 없이 "마감"
  return jsonb_build_object('closed', v_closed, 'capacity', public.slot_capacity(), 'slots', slots, 'short_staff', v_short, 'same_day', v_same);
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
     where c.day between rng.d0 and rng.d1 and c.apt in ('', btrim(coalesce(public_closed_days.apt, '')))   -- v20: 전체 단지 중지 + 이 단지 중지
       and not exists (select 1 from public.holidays h where h.day = c.day)
     order by c.day, (c.apt = '') desc) x
  union all
  select g.d::date, ''::text, 'staff' from rng, generate_series(rng.d0::timestamp, rng.d1::timestamp, interval '1 day') g(d)
   where extract(isodow from g.d) < 6
     and not exists (select 1 from public.holidays h where h.day = g.d::date)
     and not exists (select 1 from public.closed_days c where c.day = g.d::date and c.apt in ('', btrim(coalesce(public_closed_days.apt, ''))))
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

drop function if exists public.apt_short_staffed(date, text);   -- v19 의 단지별 판정 함수는 더 이상 쓰지 않음(위 세 함수가 crew_short 를 씀)

-- ---------------------------------------------------------------------
-- RLS: 신청 목록은 관리자만, 기사는 자기에게 지정된 건만
-- ---------------------------------------------------------------------
drop policy if exists "requests_select" on public.requests;
drop policy if exists "requests_update" on public.requests;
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

-- 확인용: 함수·정책이 바뀌었는지
select 'v21 ok' as result,
       (select count(*) from pg_proc where proname = 'crew_short') as crew_short,
       (select count(*) from pg_proc where proname = 'release_request') as release_request,
       (select count(*) from pg_proc where proname = 'apt_short_staffed') as old_apt_short_staffed_left;
