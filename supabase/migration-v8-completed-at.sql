-- =====================================================================
--  v8: 완료 일시(requests.completed_at) — 처음 완료된 시각을 고정. 신청 일시(submitted_at)도 수정으로 바뀌지 않게 보호
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v7 다음에 실행
-- =====================================================================

alter table public.requests add column if not exists completed_at timestamptz;

-- 상태가 처음 '완료' 가 될 때 completed_at 을 찍고, 그 뒤로는 어떤 수정에도 바뀌지 않음. submitted_at 은 수정 시 항상 원래 값 유지
create or replace function public.requests_guard_times()
returns trigger language plpgsql as $$
begin
  new.submitted_at := old.submitted_at;
  if old.completed_at is not null then new.completed_at := old.completed_at;
  elsif new.status = '완료' then new.completed_at := now();
  end if;
  return new;
end $$;
drop trigger if exists requests_guard_times on public.requests;
create trigger requests_guard_times before update on public.requests for each row execute function public.requests_guard_times();

-- 이미 완료된 건은 마지막 수정 시각을 완료 일시로
update public.requests set completed_at = updated_at where status = '완료' and completed_at is null;
