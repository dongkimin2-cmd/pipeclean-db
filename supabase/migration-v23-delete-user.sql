-- =====================================================================
-- migration-v23-delete-user.sql  (44차, 2026-10-25) — v22 다음에 한 번 실행. 여러 번 실행해도 같은 결과
--  기사 계정 삭제 함수 admin_delete_user(uid): 기사 관리의 "차단"(승인 대기로 되돌림)을 "삭제"(auth.users 에서 제거)로 바꿈.
--  requests 의 assignee_id 등은 set null 이 되지만 이름은 글자로 남아 기록은 유지됨. 휴가는 함께 지워짐
-- =====================================================================

-- 관리자가 기사 계정을 삭제 (v23, 44차) — 예전 "차단"(approved=false → 승인 대기로 되돌아감) 대신 auth.users 에서 지움(profiles 는 cascade).
--  조건: 관리자만 · 본인 불가 · 다른 관리자 불가 · 출동 중인 건이 있으면 불가. 승인 대기 계정도 삭제 가능(가입 거절).
--  기록은 남음: requests.assignee_id/assignee2_id/created_by 는 on delete set null 이지만 이름(assignee_name 등)은 글자로 남아 완료 기록·현황에 그대로 보임.
--  휴가(tech_vacations)는 cascade 로 함께 지워짐
create or replace function public.admin_delete_user(uid uuid)
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다' using errcode = '42501'; end if;
  if uid = auth.uid() then raise exception '내 계정은 삭제할 수 없습니다' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles p where p.id = uid and p.role = 'admin') then
    raise exception '다른 관리자 계정은 삭제할 수 없습니다' using errcode = '42501';
  end if;
  if public.tech_is_busy(uid) then raise exception '출동 중인 건이 있어 삭제할 수 없습니다. 완료 후 다시 시도하세요' using errcode = '42501'; end if;
  delete from auth.users where id = uid;
  if not found then raise exception '계정을 찾을 수 없습니다' using errcode = '42501'; end if;
end $$;
revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

select 'v23 ok' as result, (select count(*) from pg_proc where proname = 'admin_delete_user') as admin_delete_user;
