-- =====================================================================
--  v18: ① 하루 한 단지 규칙(v17) 해제 — 다른 단지끼리는 같은 날 접수 가능
--       ② 시간대 정원(1건)을 단지별로 — slot_count(d, t, apt): 다른 단지끼리는 같은 시간대도 겹칠 수 있음 (같은 단지만 1건)
--       ③ 단지별 담당 기사 apartments.tech_ids — 기사는 담당 단지의 신청 + 자기에게 배정된 건(정·부)만 조회·수정 (관리자는 전부)
--       ④ 2인 1조: requests.assignee2_id/assignee2_name(부) + list_techs()(승인 사용자가 동행 기사를 고르기 위한 목록)
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v17 다음에 실행
--  실행 뒤: 설정 탭 → 각 단지 "단지 정보" → 담당 기사를 체크해 저장 (체크 안 하면 그 단지 신청은 관리자만 봄)
-- =====================================================================

alter table public.apartments add column if not exists tech_ids uuid[] not null default '{}';   -- 담당 기사(profiles.id)

drop function if exists public.slot_count(date, text);
create or replace function public.slot_count(d date, t text, apt text default null)
returns int language sql stable security definer set search_path = public as $$
  -- v18: apt 를 주면 그 단지(주소 앞 단지명) 건만 셈 → 다른 단지끼리는 같은 시간대에 겹쳐도 됨
  select count(*)::int from public.requests
   where deleted_at is null and wish = to_char(d, 'YYYY-MM-DD') || ' ' || t
     and (nullif(btrim(coalesce(apt, '')), '') is null or public.apt_of_addr(addr) = btrim(apt))
$$;

drop function if exists public.day_other_apt(date, text);

-- 신청 페이지가 날짜를 고르면 호출: { closed: 사유|null, capacity: 1, slots: { "9:00~11:00": 1, ... } } (v14: 시간대 3칸, v18: apt 를 주면 그 단지 건만 셈)
drop function if exists public.public_slot_status(date);
drop function if exists public.public_slot_status(date, text);
create or replace function public.public_slot_status(day date, apt text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text; slots jsonb := '{}'::jsonb;
begin
  if day is null then raise exception '날짜가 필요합니다' using errcode = '22023'; end if;
  foreach t in array array['9:00~11:00','12:00~14:00','15:00~17:00'] loop
    slots := slots || jsonb_build_object(t, public.slot_count(day, t, apt));
  end loop;
  return jsonb_build_object('closed', public.day_closed_reason(day), 'capacity', public.slot_capacity(), 'slots', slots);
end $$;
revoke all on function public.public_slot_status(date, text) from public;
grant execute on function public.public_slot_status(date, text) to anon, authenticated;

-- 로그인 없는 신청 페이지용 (v15): 오늘부터 60일 안의 접수 불가일 [{ day, reason, kind: 'holiday'|'closed' }] — 날짜 칩을 회색으로
--  (apt 인자는 v17 호환용으로 남김 — v18 부터는 쓰지 않음)
drop function if exists public.public_closed_days();
drop function if exists public.public_closed_days(text);
create or replace function public.public_closed_days(apt text default null)
returns table (day date, reason text, kind text) language sql stable security definer set search_path = public as $$
  with rng as (select (now() at time zone 'Asia/Seoul')::date as d0, (now() at time zone 'Asia/Seoul')::date + 60 as d1)
  select h.day, h.name as reason, 'holiday'::text as kind from public.holidays h, rng where h.day between rng.d0 and rng.d1
  union all
  select c.day, c.reason, 'closed' from public.closed_days c, rng
   where c.day between rng.d0 and rng.d1 and not exists (select 1 from public.holidays h where h.day = c.day)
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

alter table public.requests add column if not exists assignee2_id uuid references public.profiles(id) on delete set null;   -- 부 기사(2인 1조)
alter table public.requests add column if not exists assignee2_name text;
create or replace function public.tech_is_busy(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.requests r where (r.assignee_id = uid or r.assignee2_id = uid) and r.status = '출동중' and r.deleted_at is null);
$$;
drop policy if exists "requests_select" on public.requests;
drop policy if exists "requests_update" on public.requests;
drop function if exists public.can_see_request(text, uuid);
-- v18: 기사는 자기에게 배정된 건 + 담당 단지(apartments.tech_ids)의 건만. 관리자는 전부
create or replace function public.can_see_request(p_addr text, p_assignee uuid, p_assignee2 uuid default null)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or p_assignee = auth.uid() or p_assignee2 = auth.uid()
      or exists (select 1 from public.apartments a where auth.uid() = any(a.tech_ids) and (p_addr = a.name or p_addr like a.name || ' %'))
$$;
create policy "requests_select" on public.requests for select using (public.is_approved() and public.can_see_request(addr, assignee_id, assignee2_id));
create policy "requests_update" on public.requests for update using (public.is_approved() and public.can_see_request(addr, assignee_id, assignee2_id));

-- v18: 승인된 사용자가 동행 기사(정·부)를 고를 수 있게 — 승인된 기사·관리자 목록(이름·연락처·이메일만). profiles 표는 관리자만 읽으므로 함수로
create or replace function public.list_techs()
returns table (id uuid, name text, phone text, email text, role text) language sql stable security definer set search_path = public as $$
  select p.id, p.name, p.phone, p.email, p.role from public.profiles p
   where public.is_approved() and p.approved order by p.role desc, p.name
$$;
revoke all on function public.list_techs() from public;
grant execute on function public.list_techs() to authenticated;
