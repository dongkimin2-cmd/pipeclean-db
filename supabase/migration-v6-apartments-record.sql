-- =====================================================================
--  v6: 단지(아파트) 목록 + 시공 완료 기록 저장(관리자 수정용)
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전)
--  ※ v5(migration-v5-public-request.sql) 를 먼저 실행해야 함
-- =====================================================================

-- 1. 단지 목록 — 신청 페이지에서 고르는 아파트. 관리자 "설정" 탭에서 추가·사용 중지
create table if not exists public.apartments (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  active     boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.apartments enable row level security;
drop policy if exists "apartments_admin" on public.apartments;
create policy "apartments_admin" on public.apartments for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "apartments_read" on public.apartments;
create policy "apartments_read" on public.apartments for select using (public.is_approved());
insert into public.apartments (name, sort) values ('인덕원센트럴자이아파트', 0) on conflict (name) do nothing;

-- 로그인 없는 신청 페이지용: 사용 중인 단지 이름만
create or replace function public.public_apartments()
returns text[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(name order by sort, name), '{}') from public.apartments where active
$$;
revoke all on function public.public_apartments() from public;
grant execute on function public.public_apartments() to anon, authenticated;

-- 2. 시공 완료 기록 — 리포트 저장 때 결과값을 함께 보관해 관리자가 나중에 수정(시트·PDF 재생성)할 수 있게
alter table public.requests add column if not exists record jsonb;

-- 3. 접수 함수: 주소가 사용 중인 단지로 시작하는지 확인 (v5 함수 재정의)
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
  if not exists (select 1 from public.apartments a where a.active and v_addr like a.name || ' %') then
    raise exception '신청할 수 있는 단지가 아닙니다' using errcode = '22023';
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
