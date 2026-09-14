-- =====================================================================
--  v5: 앱 내 공개 신청 페이지(#/apply) — 로그인 없이 신청 접수
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전)
-- =====================================================================

-- 신청 출처에 'web'(앱 신청 페이지) 추가
alter table public.requests drop constraint if exists requests_source_check;
alter table public.requests add constraint requests_source_check check (source in ('form','manual','web'));

-- 로그인 없는 방문자(anon key)가 호출하는 접수 함수.
-- 테이블에는 직접 쓸 수 없고(RLS) 이 함수만 허용 — 안에서 값 검사·도배 방지를 한 뒤 저장한다.
create or replace function public.submit_public_request(payload jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name   text := left(btrim(coalesce(payload->>'name', '')), 40);
  v_phone  text := left(btrim(coalesce(payload->>'phone', '')), 20);
  v_digits text := regexp_replace(coalesce(payload->>'phone', ''), '\D', '', 'g');
  v_addr   text := left(btrim(coalesce(payload->>'addr', '')), 120);
  v_wish   text := left(btrim(coalesce(payload->>'wish', '')), 40);
  v_extras text := left(btrim(coalesce(payload->>'extras', '')), 300);
  rid uuid;
begin
  if length(v_digits) < 9 or length(v_digits) > 11 then
    raise exception '연락처(휴대폰 번호)를 확인하세요' using errcode = '22023';
  end if;
  if v_addr = '' or v_addr !~ '\d+\s*동' then
    raise exception '동·호수를 입력하세요' using errcode = '22023';
  end if;
  if v_wish !~ '^\d{4}-\d{2}-\d{2}( \d{1,2}:\d{2}~\d{1,2}:\d{2})?$' then
    raise exception '받으실 날짜·시간을 확인하세요' using errcode = '22023';
  end if;
  -- 도배 방지: 전체 1시간 30건, 같은 연락처 하루 5건
  if (select count(*) from public.requests where source = 'web' and submitted_at > now() - interval '1 hour') >= 30 then
    raise exception '접수가 몰려 잠시 후 다시 시도해 주세요' using errcode = '22023';
  end if;
  if (select count(*) from public.requests where source = 'web'
        and regexp_replace(phone, '\D', '', 'g') = v_digits and submitted_at > now() - interval '1 day') >= 5 then
    raise exception '같은 연락처로 하루에 접수할 수 있는 횟수를 넘었습니다. 전화로 문의해 주세요' using errcode = '22023';
  end if;
  -- 같은 내용을 10분 안에 두 번 보내면(중복 클릭) 새로 만들지 않고 기존 건을 돌려줌
  select id into rid from public.requests
   where source = 'web' and deleted_at is null and addr = v_addr and wish = v_wish
     and regexp_replace(phone, '\D', '', 'g') = v_digits and submitted_at > now() - interval '10 minutes'
   order by submitted_at desc limit 1;
  if rid is not null then return rid; end if;

  insert into public.requests (source, name, phone, addr, wish, extras)
  values ('web', v_name, v_phone, v_addr, v_wish, v_extras)
  returning id into rid;
  return rid;
end $$;
revoke all on function public.submit_public_request(jsonb) from public;
grant execute on function public.submit_public_request(jsonb) to anon, authenticated;
