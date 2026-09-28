-- =====================================================================
--  v15: 관리자 "접수 중지일" — 특정 날짜(예: 10월 6일) 하루를 신청 불가로 잠금
--   1) closed_days 표(날짜·사유) — 관리자만 쓰기, 승인 사용자 읽기
--   2) day_closed_reason(): 주말·공휴일에 이어 접수 중지일도 불가 사유로 → 앱 신청 페이지·public_slot_status·submit_public_request 가 자동으로 막음
--   3) public_closed_days(): 로그인 없는 신청 페이지가 앞으로 60일의 공휴일+접수 중지일을 받아 날짜 칩을 회색으로
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v14 다음에 실행
-- =====================================================================

create table if not exists public.closed_days (
  day        date primary key,
  reason     text not null default '',
  created_at timestamptz not null default now()
);
alter table public.closed_days enable row level security;
drop policy if exists "closed_days_admin" on public.closed_days;
create policy "closed_days_admin" on public.closed_days for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists "closed_days_read" on public.closed_days;
create policy "closed_days_read" on public.closed_days for select using (public.is_approved());

-- 날짜가 접수 가능한지 (주말·공휴일·접수 중지일 아님). 불가면 사유 문자열, 가능하면 null
create or replace function public.day_closed_reason(d date)
returns text language sql stable security definer set search_path = public as $$
  select case
    when extract(isodow from d) >= 6 then '주말에는 접수할 수 없습니다'
    when exists (select 1 from public.holidays h where h.day = d) then
      '공휴일(' || (select name from public.holidays h where h.day = d) || ')에는 접수할 수 없습니다'
    when exists (select 1 from public.closed_days c where c.day = d) then
      '이 날은 접수를 받지 않습니다' || coalesce(nullif(' (' || (select reason from public.closed_days c where c.day = d) || ')', ' ()'), '')
    else null end
$$;

-- 로그인 없는 신청 페이지용: 오늘부터 60일 안의 접수 불가일 [{ day, reason, kind: 'holiday'|'closed' }]
drop function if exists public.public_closed_days();
create or replace function public.public_closed_days()
returns table (day date, reason text, kind text) language sql stable security definer set search_path = public as $$
  select h.day, h.name, 'holiday' from public.holidays h
   where h.day between (now() at time zone 'Asia/Seoul')::date and (now() at time zone 'Asia/Seoul')::date + 60
  union all
  select c.day, c.reason, 'closed' from public.closed_days c
   where c.day between (now() at time zone 'Asia/Seoul')::date and (now() at time zone 'Asia/Seoul')::date + 60
     and not exists (select 1 from public.holidays h where h.day = c.day)
  order by 1
$$;
revoke all on function public.public_closed_days() from public;
grant execute on function public.public_closed_days() to anon, authenticated;
