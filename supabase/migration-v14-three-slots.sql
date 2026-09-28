-- =====================================================================
--  v14: 받으실 시간대를 4칸(9~11·11~13·13~15·15~17) → 3칸(9:00~11:00 · 12:00~14:00 · 15:00~17:00)으로
--   1) public_slot_status: 3칸만 돌려줌  2) submit_public_request: 3칸만 허용
--   3) 이미 들어와 있는 미완료 신청의 옛 시간대(11~13·13~15)를 가장 가까운 새 시간대로 옮기고, 메모에 변경 전 시간을 남김
--      - 11:00~13:00 → 12:00~14:00 (그 날 12~14 가 이미 있으면 9:00~11:00)
--      - 13:00~15:00 → 12:00~14:00 (그 날 12~14 가 이미 있으면 15:00~17:00)
--      - 접수 순서대로 처리 → 먼저 접수된 건이 12~14 를 차지. 인접 칸도 이미 차 있으면 그대로 12~14 에 두고(앱에서 "중복" 표시) 고객과 조정
--      - 완료·삭제 건은 그대로 둠(기록 보존)
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전 — 3) 은 옛 시간대 건이 없으면 아무것도 안 함). v13 다음에 실행
--  실행 뒤: 앱 설정 탭 → "시트 동기화" 를 눌러 '배관세정 신청 목록' 시트의 희망 일시를 맞추고, 접수완료·출동중 건은 캘린더 출동 일정을 손으로 옮겨 주세요
--  구글 폼의 "받으실 시간" 선택지도 9:00~11:00 / 12:00~14:00 / 15:00~17:00 세 개로 바꿔 주세요(apps-script 는 옛 선택지가 와도 새 칸으로 옮겨 저장)
-- =====================================================================

-- 1) 날짜별 접수 현황 — 3칸
create or replace function public.public_slot_status(day date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare t text; slots jsonb := '{}'::jsonb;
begin
  if day is null then raise exception '날짜가 필요합니다' using errcode = '22023'; end if;
  foreach t in array array['9:00~11:00','12:00~14:00','15:00~17:00'] loop
    slots := slots || jsonb_build_object(t, public.slot_count(day, t));
  end loop;
  return jsonb_build_object('closed', public.day_closed_reason(day), 'capacity', public.slot_capacity(), 'slots', slots);
end $$;
revoke all on function public.public_slot_status(date) from public;
grant execute on function public.public_slot_status(date) to anon, authenticated;

-- 2) 공개 접수 함수 — 시간대 검사만 3칸으로 바뀜(나머지는 v12 와 같음)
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
  if not exists (select 1 from jsonb_array_elements(v_sizes) o where public.size_label(o) = v_size) then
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

-- 3) 기존 미완료 신청의 옛 시간대 이관 (+ 메모에 "시간대 변경 전 13:00~15:00")
do $$
declare
  r      record;
  v_day  text;
  v_old  text;
  v_new  text;
  v_note text;
  n      int := 0;
begin
  for r in
    select id, wish, extras from public.requests
     where deleted_at is null and status <> '완료'
       and wish ~ '^\d{4}-\d{2}-\d{2} (11:00~13:00|13:00~15:00)$'
     order by submitted_at
  loop
    v_day := left(r.wish, 10); v_old := substr(r.wish, 12);
    v_new := '12:00~14:00';
    if exists (select 1 from public.requests x where x.deleted_at is null and x.status <> '완료' and x.id <> r.id and x.wish = v_day || ' 12:00~14:00') then
      if v_old = '11:00~13:00' and not exists (select 1 from public.requests x where x.deleted_at is null and x.status <> '완료' and x.wish = v_day || ' 9:00~11:00') then
        v_new := '9:00~11:00';
      elsif v_old = '13:00~15:00' and not exists (select 1 from public.requests x where x.deleted_at is null and x.status <> '완료' and x.wish = v_day || ' 15:00~17:00') then
        v_new := '15:00~17:00';
      end if;
    end if;
    v_note := '시간대 변경 전 ' || v_old;
    update public.requests
       set wish = v_day || ' ' || v_new,
           extras = case when extras ~ '메모:' then extras || ' / ' || v_note     -- 메모는 항목 맨 뒤 → 이어 붙임(앱은 "메모: …$" 로 읽음)
                         when extras = '' then '메모: ' || v_note
                         else extras || ' · 메모: ' || v_note end
     where id = r.id;
    n := n + 1;
    raise notice '% : % → % %', r.id, r.wish, v_day, v_new;
  end loop;
  raise notice '시간대 이관 %건', n;
end $$;

-- 확인: 옛 시간대가 남아 있으면 0 이어야 함
select count(*) as old_slot_left from public.requests
 where deleted_at is null and status <> '완료' and wish ~ ' (11:00~13:00|13:00~15:00)$';
