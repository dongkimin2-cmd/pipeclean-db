-- =====================================================================
--  v2 마이그레이션 — 수도(급수)/난방 계통 분리 구조 (2026-09-03)
--  이미 운영 중인 Supabase 프로젝트의 SQL Editor 에서 실행하세요.
--  ⚠️ 기존 시공 기록(records)을 전부 삭제하고 새 구조로 만듭니다 (사용자 결정).
--     신청(requests)·계정(profiles)은 그대로 유지됩니다.
--  (신규 설치는 이 파일이 필요 없습니다 — schema.sql 이 이미 v2 구조입니다)
-- =====================================================================

drop table if exists public.records cascade;

create table public.records (
  id             uuid primary key default gen_random_uuid(),
  request_id     uuid references public.requests(id) on delete set null,
  work_date      date not null,
  addr           text not null,
  completion_year int,                                -- 준공연도 (선택)
  pipe_material  text not null default '',            -- 배관 재질 (선택: 아연도강관/동관/PB관/모름)
  worker_id      uuid references public.profiles(id) on delete set null,
  worker_name    text not null default '',
  client_name    text not null default '',
  client_phone   text not null default '',
  -- 수도배관(급수): 청소 중 녹물 탁도 / 세척 후 탁도 (NTU)
  s_dirty        numeric(10,3),
  s_clean        numeric(10,3),
  -- 난방배관
  h_dirty        numeric(10,3),
  h_clean        numeric(10,3),
  -- 사진 storage 경로: <record_id>/s_dirty.jpg 등
  photo_s_dirty  text,
  photo_s_clean  text,
  photo_h_dirty  text,
  photo_h_clean  text,
  memo           text not null default '',
  created_by     uuid references public.profiles(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- 최소 한 계통은 전·후가 모두 있어야 함
  constraint records_one_system check (
    (s_dirty is not null and s_clean is not null) or
    (h_dirty is not null and h_clean is not null)
  )
);
create index records_date_idx on public.records (work_date desc, created_at desc);

drop trigger if exists records_touch on public.records;
create trigger records_touch before update on public.records for each row execute function public.touch_updated_at();

alter table public.records enable row level security;
create policy "records_select" on public.records for select using (public.is_admin() or created_by = auth.uid());
create policy "records_insert" on public.records for insert with check (public.is_approved() and created_by = auth.uid());
create policy "records_update" on public.records for update using (public.is_admin() or created_by = auth.uid());
create policy "records_delete" on public.records for delete using (public.is_admin());

-- (선택) 기존 테스트 사진 정리: 대시보드 → Storage → photos 버킷에서 파일 삭제
select 'v2 마이그레이션 완료' as result;
