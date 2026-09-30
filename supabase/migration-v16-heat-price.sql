-- =====================================================================
--  v16: 평형별 가격을 두 가지로 — 수도+난방배관 통합(price, 필수) + 난방배관만(price_heat, 선택)
--   apartments.sizes jsonb 항목에 price_heat 가 추가될 뿐 표 구조 변경 없음(인덕원센트럴자이는 통합만 → 그대로 "25평형(300,000원)")
--   1) size_label(): 난방만 가격이 있으면 통합 라벨이 "25평형 수도+난방배관(300,000원)" 으로
--   2) size_labels(): 신청 페이지에 보이는 라벨 전부(난방만 → 통합)
--   3) submit_public_request(): 평형 검사가 두 라벨 모두 허용 (나머지는 v14 와 같음)
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v15 다음에 실행
-- =====================================================================

-- 표시용 라벨 (앱 lib/types sizeLabel/sizeLabels 와 동일 형식, v16)
--  price = 수도+난방배관 통합, price_heat = 난방배관만(선택). 난방만 가격이 없으면 "25평형(300,000원)" 하나,
--  있으면 "25평형 난방배관만(200,000원)" · "25평형 수도+난방배관(300,000원)" 두 개
create or replace function public.size_label(o jsonb)
returns text language sql immutable as $$
  select case when coalesce((o->>'price_heat')::numeric, 0) > 0
    then (o->>'size') || ' 수도+난방배관(' || to_char(coalesce((o->>'price')::numeric, 0), 'FM999,999,999') || '원)'
    else (o->>'size') || '(' || to_char(coalesce((o->>'price')::numeric, 0), 'FM999,999,999') || '원)' end
$$;
create or replace function public.size_labels(o jsonb)
returns setof text language sql immutable as $$
  select (o->>'size') || ' 난방배관만(' || to_char((o->>'price_heat')::numeric, 'FM999,999,999') || '원)'
   where coalesce((o->>'price_heat')::numeric, 0) > 0
  union all
  select public.size_label(o)
$$;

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
