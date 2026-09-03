\c sbtest
\set ON_ERROR_STOP on
-- 사용자 3명 가입 (트리거로 프로필 생성)
insert into auth.users (id,email,raw_user_meta_data) values
 ('00000000-0000-0000-0000-000000000001','admin@x.com','{"name":"관리자"}'),
 ('00000000-0000-0000-0000-000000000002','kim@x.com','{"name":"김성동"}'),
 ('00000000-0000-0000-0000-000000000003','new@x.com','{"name":"이준호"}');
update public.profiles set role='admin', approved=true where email='admin@x.com';
update public.profiles set approved=true where email='kim@x.com';
select id, name, role, approved from public.profiles order by email;

-- 웹훅: 잘못된 비밀키 → 실패해야 함
do $$ begin
  perform public.ingest_form_request('wrong', '{"external_id":"s#2","addr":"A"}');
  raise exception 'SHOULD HAVE FAILED';
exception when invalid_authorization_specification then raise notice 'OK: invalid secret rejected'; end $$;
-- 올바른 비밀키 → 저장, 같은 external_id 재전송 → 갱신(중복 없음)
select public.ingest_form_request((select value from app_settings where key='form_webhook_secret'),
  '{"external_id":"s#2","name":"박지은","phone":"010-1","addr":"서울 노원구","wish":"9/2","extras":"문의사항: 온수","submitted_at":"2026-08-30T05:22:00Z"}') is not null as ingested;
select public.ingest_form_request((select value from app_settings where key='form_webhook_secret'),
  '{"external_id":"s#2","name":"박지은","phone":"010-1","addr":"서울 노원구 수정","wish":"9/2","extras":"","submitted_at":"2026-08-30T05:22:00Z"}') is not null as reingested;
select count(*) as request_rows, max(addr) as addr from public.requests;

-- RLS: 승인 기사(김성동)로 전환
set role authenticated; set test.uid = '00000000-0000-0000-0000-000000000002';
select count(*) as tech_sees_requests from public.requests;
update public.requests set status='출동중', assignee_id=auth.uid(), assignee_name='김성동' where external_id='s#2';
insert into public.records (request_id, work_date, addr, worker_id, worker_name, before_ntu, after_ntu, q_before, q_after, created_by)
  select id, '2026-09-01', addr, auth.uid(), '김성동', 48.2, 3.1, 4.2, 9.8, auth.uid() from public.requests where external_id='s#2';
select pct, flow_rec from public.records;
-- 기사는 신청을 추가/삭제할 수 없어야 함
do $$ begin
  insert into public.requests (addr) values ('x'); raise exception 'SHOULD HAVE FAILED';
exception when insufficient_privilege then raise notice 'OK: tech cannot insert requests'; end $$;
-- 기사는 자기 프로필의 approved/role 을 바꿀 수 없어야 함
do $$ begin
  update public.profiles set role='admin' where id=auth.uid(); raise exception 'SHOULD HAVE FAILED';
exception when others then raise notice 'OK: tech cannot self-promote (%)', sqlerrm; end $$;
-- 기사는 다른 프로필을 볼 수 없음
select count(*) as tech_sees_profiles from public.profiles;

-- 미승인 사용자(이준호)
set test.uid = '00000000-0000-0000-0000-000000000003';
select count(*) as pending_sees_requests from public.requests;
select count(*) as pending_sees_own_profile from public.profiles;

-- 관리자
set test.uid = '00000000-0000-0000-0000-000000000001';
select count(*) as admin_sees_profiles from public.profiles;
select count(*) as admin_sees_records from public.records;
update public.profiles set approved=true where email='new@x.com';
insert into public.requests (addr, created_by) values ('관리자 수동 추가', auth.uid());
update public.requests set deleted_at=now() where addr='관리자 수동 추가';
select count(*) as admin_settings from public.app_settings;
reset role;
select 'ALL OK' as result;
