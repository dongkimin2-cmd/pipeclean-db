-- =====================================================================
--  v9: 관리자가 기사 계정의 이메일·비밀번호를 앱에서 바꿀 수 있게 (이름·연락처는 profiles RLS 로 이미 가능)
--      + 출동 중인 건이 있는 기사는 계정 정보 변경 불가 (트리거)
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v8 다음에 실행
--  ⚠️ auth.users 를 직접 고치는 함수입니다. 관리자(is_admin)만 실행되고, 다른 관리자 계정은 바꿀 수 없습니다.
-- =====================================================================

-- 출동 중인 건이 있는 기사는 계정 정보(이름·연락처·이메일)를 바꿀 수 없음 — 본인·관리자 모두
create or replace function public.tech_is_busy(uid uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.requests r where r.assignee_id = uid and r.status = '출동중' and r.deleted_at is null);
$$;
create or replace function public.profiles_guard_busy() returns trigger language plpgsql as $$
begin
  if (new.name is distinct from old.name or new.phone is distinct from old.phone or new.email is distinct from old.email) and public.tech_is_busy(old.id) then
    raise exception '출동 중인 건이 있어 계정 정보를 바꿀 수 없습니다. 완료 후 다시 시도하세요' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard_busy on public.profiles;
create trigger profiles_guard_busy before update on public.profiles for each row execute function public.profiles_guard_busy();

create or replace function public.admin_update_user(uid uuid, new_email text default null, new_password text default null)
returns void language plpgsql security definer set search_path = public, auth, extensions as $$
declare v_email text := lower(btrim(coalesce(new_email, '')));
begin
  if not public.is_admin() then raise exception '관리자만 할 수 있습니다' using errcode = '42501'; end if;
  if uid <> auth.uid() and exists (select 1 from public.profiles p where p.id = uid and p.role = 'admin') then
    raise exception '다른 관리자 계정은 바꿀 수 없습니다' using errcode = '42501';
  end if;
  if public.tech_is_busy(uid) then raise exception '출동 중인 건이 있어 계정 정보를 바꿀 수 없습니다. 완료 후 다시 시도하세요' using errcode = '42501'; end if;
  if v_email <> '' then
    if v_email !~ '^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$' then raise exception '이메일 형식을 확인하세요' using errcode = '22023'; end if;
    if exists (select 1 from auth.users u where lower(u.email) = v_email and u.id <> uid) then raise exception '이미 쓰고 있는 이메일입니다' using errcode = '23505'; end if;
    update auth.users set email = v_email, raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('email', v_email), updated_at = now() where id = uid;
    update public.profiles set email = v_email where id = uid;
  end if;
  if coalesce(new_password, '') <> '' then
    if length(new_password) < 6 then raise exception '비밀번호는 6자 이상이어야 합니다' using errcode = '22023'; end if;
    update auth.users set encrypted_password = extensions.crypt(new_password, extensions.gen_salt('bf')), updated_at = now() where id = uid;
  end if;
end $$;
revoke all on function public.admin_update_user(uuid, text, text) from public;
grant execute on function public.admin_update_user(uuid, text, text) to authenticated;
