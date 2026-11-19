-- =====================================================================
-- migration-v28-tech-insert.sql  (52차, 2026-11-19) — v27 다음에 한 번 실행. 여러 번 실행해도 같은 결과
--
--  기사도 수동으로 신청 추가: 내 일정 탭의 "＋ 신청 추가" / 빈 시간대 칸 → 폼(정 = 본인으로 미리 채움, 상태 접수완료) → 바로 내 일정에 들어감.
--   · requests_insert 정책: 관리자 ∨ (승인된 사용자 + 수동 추가(source 'manual') + 본인이 정 또는 부)
--     기사는 자기가 정·부인 건만 보이므로(requests_select) insert 때 정·부를 같이 넣어야 함 — 앱은 한 번의 insert 로 상태·정·부까지 넣음
--   · 신청 페이지 접수(submit_public_request, security definer)·관리자 추가·완료 기록 추가(관리자)는 그대로
-- =====================================================================

drop policy if exists "requests_insert" on public.requests;
create policy "requests_insert" on public.requests for insert
  with check (public.is_admin()
           or (public.is_approved() and source = 'manual' and (assignee_id = auth.uid() or assignee2_id = auth.uid())));

-- 적용 확인 — 결과 줄: v28 ok · requests_insert 1 · tech_clause 1
select 'v28 ok' as result,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'requests' and policyname = 'requests_insert') as requests_insert,
       (select count(*) from pg_policies where schemaname = 'public' and tablename = 'requests' and policyname = 'requests_insert' and with_check like '%assignee2_id%') as tech_clause;
