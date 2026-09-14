-- =====================================================================
--  v7: 단지별 평형·가격 목록 (apartments.sizes) — 관리자 "설정" 탭에서 단지마다 따로 작성
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v6 다음에 실행
-- =====================================================================

-- [{ "size": "17평형", "price": 268000 }, …]  — 신청 페이지에는 "17평형(268,000원)" 로 표시
alter table public.apartments add column if not exists sizes jsonb not null default '[]'::jsonb;

-- 기존 단지에 지금까지 쓰던 기본 목록을 채움 (비어 있는 단지만)
update public.apartments set sizes = '[
  {"size":"17평형","price":268000}, {"size":"21평형","price":284000}, {"size":"25평형","price":300000},
  {"size":"30평형","price":320000}, {"size":"35평형","price":340000}, {"size":"40평형","price":360000}, {"size":"45평형","price":380000}
]'::jsonb where sizes = '[]'::jsonb;

-- 표시용 라벨 "25평형(300,000원)" (앱 sizeLabel 과 동일 형식)
create or replace function public.size_label(o jsonb)
returns text language sql immutable as $$
  select (o->>'size') || '(' || to_char(coalesce((o->>'price')::numeric, 0), 'FM999,999,999') || '원)'
$$;

-- 로그인 없는 신청 페이지용: 사용 중인 단지 + 평형·가격 목록
drop function if exists public.public_apartments();
create or replace function public.public_apartments()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'sizes', sizes) order by sort, name), '[]'::jsonb)
    from public.apartments where active
$$;
revoke all on function public.public_apartments() from public;
grant execute on function public.public_apartments() to anon, authenticated;

-- 접수 함수: 평형이 그 단지의 목록에 있는지도 확인 (목록이 비어 있으면 검사하지 않음)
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
  rid uuid;
begin
  if length(v_digits) < 9 or length(v_digits) > 11 then
    raise exception '연락처(휴대폰 번호)를 확인하세요' using errcode = '22023';
  end if;
  if v_addr = '' or v_addr !~ '\d+\s*동' then
    raise exception '동·호수를 입력하세요' using errcode = '22023';
  end if;
  select a.sizes into v_sizes from public.apartments a where a.active and v_addr like a.name || ' %' order by length(a.name) desc limit 1;
  if v_sizes is null then
    raise exception '신청할 수 있는 단지가 아닙니다' using errcode = '22023';
  end if;
  v_size := btrim(substring(v_extras from '평형·가격:\s*([^·]+)'));
  if jsonb_array_length(v_sizes) > 0 and not exists (select 1 from jsonb_array_elements(v_sizes) o where public.size_label(o) = v_size) then
    raise exception '평형을 다시 선택하세요' using errcode = '22023';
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
