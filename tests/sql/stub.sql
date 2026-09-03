-- Supabase 환경 흉내 (로컬 검증용)
drop database if exists sbtest; create database sbtest;
\c sbtest
create schema auth; create schema storage;
create role anon nologin; create role authenticated nologin;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit int, allowed_mime_types text[]);
create table storage.objects (id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid);
alter table storage.objects enable row level security;
create publication supabase_realtime;
-- auth.uid() 흉내: 세션 변수로 사용자 전환
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
-- Supabase 는 public 스키마 테이블에 anon/authenticated 권한을 기본 부여함
grant usage on schema public, storage, auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant all on sequences to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
grant all on storage.objects, storage.buckets to anon, authenticated;
