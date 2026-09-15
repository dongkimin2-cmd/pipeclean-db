-- =====================================================================
--  v10: 단지 기본 정보 + 누적 광고비 (현황 탭 단지 카드용) — 관리자 "설정" 탭 단지 추가/단지 정보에서 입력
--  Supabase 대시보드 → SQL Editor → New query 에 붙여넣고 Run (여러 번 실행해도 안전). v9 다음에 실행
--  ※ public_apartments()(로그인 없는 신청 페이지) 는 name·sizes 만 내보내므로 광고비 등은 외부에 노출되지 않음
-- =====================================================================
alter table public.apartments add column if not exists address    text    not null default '';   -- 주소
alter table public.apartments add column if not exists households int;                           -- 세대 수
alter table public.apartments add column if not exists built_year int;                           -- 준공연도
alter table public.apartments add column if not exists heating    text    not null default '';   -- 난방방식(개별난방·지역난방·중앙난방)
alter table public.apartments add column if not exists ad_cost    bigint  not null default 0;    -- 누적 광고비(원)
