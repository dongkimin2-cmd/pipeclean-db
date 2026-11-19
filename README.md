# 배관세정 앱 — 서버 버전

계측 기반 세대 배관 재생 서비스의 현장용 웹앱입니다. 구글 폼·앱 신청 페이지로 들어온 신청에 관리자가 출동 기사(정·부)를 지정하면(또는 45차 출동 팀 자동 배정) 그 기사의 '내 일정'에 일정이 잡히고, 시공 결과(수도·난방 탁도·사진)를 저장하면 관리자 구글 드라이브·시트에 리포트가 쌓입니다. 신청 목록은 관리자만 보고(기사 지정·단지·접수 중지일·현황·완료 기록 관리), 관리자도 출동할 수 있어 '내 일정' 을 같이 씁니다.

| 구성 | 사용 기술 |
|---|---|
| 화면 | Vite + React + TypeScript (단일 페이지, 해시 라우팅) |
| 서버 | Supabase — Postgres(신청·기사 계정) · Auth(이메일 로그인, Google 로그인은 선택) · Realtime(신청 자동 갱신) |
| 구글 폼 연동 | 응답 시트의 Apps Script → Supabase 함수 호출 (제출 즉시 저장) |
| 구글 워크스페이스 | 같은 Apps Script 웹 앱 — 드라이브(사진·PDF 리포트) · 시트(시공 기록) · Gmail(신규 신청·완료 알림). 캘린더 연동은 45차부터 쓰지 않음 |
| 배포 | 정적 호스팅 (Netlify / Vercel / Cloudflare Pages 등) |

---

## 1. 설치 순서 (처음 한 번)

총 5단계(+선택 1)이며 30분 정도 걸립니다. 순서대로 진행하세요.

### 1-1. Supabase 프로젝트 만들기

1. https://supabase.com 에서 가입 → **New project**.
   - Name: `pipeclean` (아무거나), Database Password: 안전한 비밀번호(메모해 두세요), Region: **Northeast Asia (Seoul)**.
2. 만들어지면 왼쪽 메뉴 **SQL Editor → New query** 를 열고, `supabase/schema.sql` 파일 내용 전체를 붙여넣고 **Run**.
   - "Success" 가 나오면 됩니다. (여러 번 실행해도 안전합니다.)
3. 왼쪽 **Authentication → Providers → Email** 에서 **Confirm email 을 끕니다(OFF)**.
   - 켜 두면 기사 가입 때 이메일 인증 링크를 눌러야 하고, Supabase 기본 메일은 시간당 발송 수가 매우 적습니다. 관리자 승인이 별도로 있으므로 꺼도 안전합니다.
4. 왼쪽 **Project Settings → API** 에서 두 값을 복사해 둡니다.
   - **Project URL** (`https://xxxx.supabase.co`)
   - **anon public** key (`eyJ...` 로 시작하는 긴 문자열)

### 1-2. 앱 실행하기 (내 컴퓨터에서 확인)

1. Node.js 20 이상 설치 (https://nodejs.org).
2. 이 폴더에서 터미널을 열고:
   ```bash
   npm install
   cp .env.example .env      # Windows: copy .env.example .env
   ```
3. `.env` 파일을 열어 1-1 에서 복사한 두 값을 넣습니다.
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   ```
4. `npm run dev` → 화면에 나오는 주소(보통 http://localhost:5173)를 브라우저로 엽니다.

### 1-3. 최초 관리자 지정

1. 앱에서 **기사 가입**(이름·연락처·이메일·비밀번호)으로 본인 계정을 만듭니다. "승인 대기 중" 화면이 나옵니다.
2. Supabase **SQL Editor** 에서 이메일만 바꿔 실행:
   ```sql
   update public.profiles set role = 'admin', approved = true where email = '본인이메일@example.com';
   ```
3. 앱에서 **승인 여부 다시 확인** 을 누르면 관리자 화면이 열립니다.
   이후 다른 기사들은 앱에서 가입하고, 관리자가 **기사 관리** 탭에서 승인하면 됩니다. 출동 일정이 가입 이메일로 초대되므로 기사는 **Gmail(구글 계정) 주소**로 가입하는 것이 좋습니다.

### 1-4. 구글 폼 연결

1. Supabase **SQL Editor** 에서 웹훅 비밀키를 확인해 복사:
   ```sql
   select value from public.app_settings where key = 'form_webhook_secret';
   ```
2. 구글 폼 → **응답** 탭 → 스프레드시트 아이콘 → 응답 시트 열기.
3. 응답 시트에서 **확장 프로그램 → Apps Script** → 기본 코드를 지우고 `supabase/apps-script.gs` 내용을 붙여넣기.
4. 파일 상단 세 값(`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `WEBHOOK_SECRET`)을 채우고 저장(💾).
5. 왼쪽 **시계 아이콘(트리거) → 트리거 추가**:
   - 실행할 함수 `onFormSubmit` · 이벤트 소스 **스프레드시트에서** · 이벤트 유형 **양식 제출 시** → 저장 → 권한 허용.
6. 편집기 상단 함수 선택에서 `testConnection` 을 골라 ▶ 실행 → 앱 신청 목록에 "테스트" 건이 나타나면 성공 (앱에서 삭제하세요).
7. 이미 쌓인 응답을 한꺼번에 넣으려면 `backfillAll` 을 한 번 실행합니다.

폼 질문 제목에 **주소 / 연락처(전화) / 이름 / 희망(방문일)** 이 들어 있으면 자동으로 카드 항목에 들어가고, 나머지 질문(문의사항 등)은 카드 아래에 "질문: 답변" 형태로 표시됩니다.

### 1-5. 구글 워크스페이스 연동 (드라이브 · 시트 · 완료 메일)

시공 결과 리포트가 이 연동으로 저장되므로 **필수**입니다. 폼 웹훅과 같은 Apps Script 프로젝트에 `supabase/calendar-script.gs` 를 파일로 추가하고, 파일 상단 주석의 순서대로 설정값을 채운 뒤 `setupReports` 를 한 번 실행(권한 승인, 드라이브 폴더·시트 자동 생성)하고 **웹 앱으로 배포**합니다. 배포로 나온 URL과 비밀 문자열을 Netlify 환경변수 `VITE_CAL_WEBHOOK_URL` · `VITE_CAL_WEBHOOK_TOKEN` 에 넣고 재배포하면 켜집니다.

동작은 다음과 같습니다.
- (45차부터) 기사 지정(접수완료) 때 캘린더 일정은 만들지 않습니다 — 일정은 앱의 '내 일정' 탭에서만 봅니다. 스크립트의 dispatch 처리는 남아 있지만 앱이 부르지 않습니다.
- 기사가 **시공 완료 · 리포트 저장** → 관리자 드라이브 `배관세정 리포트/YYYY-MM/주소_YYYYMMDD/` 폴더에 세정 전후 사진과 결과 리포트 PDF 가 저장되고, `배관세정 시공 기록` 시트에 한 줄이 추가되며, `NOTIFY_EMAIL` 로 완료 메일(리포트 링크 포함)이 갑니다. 앱은 저장 성공을 확인한 뒤에야 신청을 완료 처리하고 리포트 폴더 링크를 남깁니다.
- 코드나 설정값을 고친 뒤에는 반드시 **배포 → 배포 관리 → 새 버전** 을 해야 반영됩니다. 편집기의 `testReport` · `testCalendar` · `testEmail` 로 각 기능을 따로 확인할 수 있습니다.

### 1-6. (선택) Google 로그인 버튼 켜기 — 무료, 결제 계정 불필요

기본 로그인은 이메일+비밀번호이며 이것만으로 모든 기능이 동작합니다. "Google 계정으로 계속하기" 버튼을 쓰고 싶을 때만 아래를 진행하고, 마지막에 Netlify 환경변수 **`VITE_GOOGLE_LOGIN=1`** 을 추가해 재배포하면 버튼이 나타납니다.

1. https://console.cloud.google.com → 프로젝트 만들기 → **API 및 서비스 → OAuth 동의 화면**: 외부, 앱 이름·지원 이메일 입력 → 저장. (테스트 상태면 "테스트 사용자"에 기사 이메일을 추가하거나 "앱 게시"를 누릅니다.)
2. **사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID** → 웹 애플리케이션.
   - 승인된 JavaScript 원본: 앱 주소 (예: `https://xxxx.netlify.app`)
   - 승인된 리디렉션 URI: `https://<프로젝트>.supabase.co/auth/v1/callback`
   → 만들기 → 클라이언트 ID·보안 비밀 복사.
3. Supabase → **Authentication → Providers → Google** 을 켜고 두 값을 넣고 저장.
4. Supabase → **Authentication → URL Configuration**: Site URL 에 앱 주소, Redirect URLs 에 `https://xxxx.netlify.app/**` (로컬 확인용이면 `http://localhost:5173/**` 도) 추가.
5. 앱에서 "Google 계정으로 계속하기"가 동작하면 완료. 같은 이메일의 기존 이메일 계정은 자동으로 합쳐지므로 관리자 권한이 유지됩니다.

---

## 2. 배포 (기사들이 휴대폰에서 쓰게 하기)

빌드 결과물은 정적 파일이라 어디든 올릴 수 있습니다. 가장 쉬운 방법은 Netlify 입니다.

```bash
npm run build          # dist/ 폴더 생성
```

**Netlify (드래그 앤 드롭)**
1. https://app.netlify.com → Sites → **Add new site → Deploy manually**.
2. `dist` 폴더를 끌어다 놓으면 `https://xxxx.netlify.app` 주소가 생깁니다.
3. 주소를 기사들에게 공유 → 휴대폰 브라우저에서 열고 "홈 화면에 추가" 하면 앱처럼 쓸 수 있습니다.

**Vercel / Cloudflare Pages** 도 같은 방식입니다 (GitHub 연결 시 빌드 명령 `npm run build`, 출력 폴더 `dist`, 환경변수에 `VITE_SUPABASE_URL`·`VITE_SUPABASE_ANON_KEY` 등록).

> anon key 는 브라우저에 노출되어도 되는 공개 키입니다. 데이터 보호는 DB 의 RLS(행 수준 보안) 정책이 담당합니다. **service_role** key 는 절대 앱이나 Apps Script 에 넣지 마세요.

---

## 3. 화면·권한 요약

| 역할 | 탭 | 할 수 있는 것 |
|---|---|---|
| 기사 (승인 전) | — | 승인 대기 화면만 표시 |
| 기사 (승인) | 내 일정 · 완료 목록 | 관리자가 나를 정·부로 지정한 건만 날짜 격자로 확인, 출동·체크리스트·시공 결과 입력·리포트 저장, 일정·메모 수정, 보류(관리자에게 되돌리기), 내가 완료한 건 목록, 내 휴가 |
| 관리자 | 신청 목록 · 내 일정 · 기사 관리 · 현황 · 완료 기록 · 설정 | 신청 추가/수정/삭제, **신규 건에 기사 지정(정·부) → 접수완료**·기사 변경·"내가 접수"(관리자 본인 출동), 접수 중지일, 기사 승인·차단·휴가, 완료 기록 수정 |

- 신청 상태: **신규** → **접수완료**(관리자가 기사 지정) → **출동중**(작업 전 체크) → **완료**(작업 후 체크 + 리포트). 시공 결과를 저장하면 자동 완료.
- 접수 규칙(신청 페이지): **당일 접수 불가**(내일 날짜부터) · 주말·공휴일·접수 중지일 불가 · 시간대당 단지별 1세대 · 휴가로 출동 가능한 기사(승인된 기사 + 관리자 전체)가 2명 미만인 날은 모든 단지 접수 불가. 그 날 휴가인 기사는 기사 지정 목록에 나오지 않습니다.
- 시공 결과 입력은 "내 일정" 탭의 지정된 건에서만 시작합니다(빈 폼 수동 입력 없음). 시공기사 칸은 로그인한 기사의 이름·연락처로 고정됩니다.
- 기록: **수도배관(급수) / 난방배관** 계통별로 청소 중 녹물 탁도 → 세정 후 탁도(NTU), 사진(녹물/깨끗한 물)은 선택. 한 계통만 시공해도 저장 가능. 화면·PDF 리포트·시트에는 측정값과 기준(**수돗물 탁도 법정기준 0.5 NTU 이하 · 난방수 권장기준 10 NTU 이하**), 그리고 세정 후 수치의 기준 비교(**기준 미만 / 기준과 동일 / 기준 초과**)를 표시합니다. 등급·"N배 맑아짐"·목표 달성 같은 문구는 넣지 않습니다. 다음 점검 권장 시기는 시공 3년 후.
- 사진은 기기에서 긴 변 1000px JPEG 로 압축돼 구글 드라이브에만 저장됩니다(앱 DB 에는 남지 않음).
- 신청 삭제는 숨김 처리(soft delete)라 DB 에는 남습니다.

---

## 4. 개발자를 위한 메모

```
src/
  api/        데이터 접근 계층. index.ts 가 환경에 따라 supabase.ts / mock.ts 를 고름
  lib/        타입(types.ts), 인증·데이터·UI 컨텍스트, 구글 연동(google.ts), 판정 규칙(domain.ts), 포맷·사진 압축, 해시 라우터
  pages/      화면 단위 컴포넌트 (Login, Pending, Requests(관리자 신청 목록), Work(내 일정), MyDone(기사 완료 목록), RecordForm, Techs, Stats, Done, Settings, Account, Apply, Home)
  components/ 공용 카드
supabase/
  schema.sql                   테이블·RLS·웹훅 수신 함수 (멱등, 재실행 가능) — v4 구조 (시공 기록 테이블 없음)
  migration-v2.sql / -v3.sql   구버전 운영 DB 를 올릴 때 순서대로 한 번씩 실행
  migration-v4.sql             requests.report_url 추가 + 가입 트리거 갱신 — 운영 DB 에서 한 번 실행
  migration-v4-drop-records.sql (선택) 더 이상 쓰지 않는 records 테이블·photos 버킷 삭제 — 리포트 저장 확인 후
  migration-v5-public-request.sql  앱 신청 페이지(#/apply) 접수 함수 submit_public_request + source 'web' — 운영 DB 에서 한 번 실행
  migration-v6-apartments-record.sql  단지 목록(apartments) + 완료 기록(requests.record) + 접수 함수 재정의 — v5 다음에 한 번 실행
  migration-v7-apartment-sizes.sql   단지별 평형·가격(apartments.sizes) + public_apartments/접수 함수 재정의 — v6 다음에 한 번 실행
  migration-v8-completed-at.sql      완료 일시(completed_at) 고정 + 신청 일시 보호 트리거 — v7 다음에 한 번 실행
  migration-v9-admin-update-user.sql 관리자가 기사 이메일·비밀번호 변경하는 함수 admin_update_user — v8 다음에 한 번 실행
  migration-v10-apartment-info.sql   단지 정보(주소·세대 수·준공연도·난방·누적 광고비) 열 추가 — 현황 탭 단지 카드용, v9 다음에 한 번 실행
  migration-v11-checklist.sql        상태 '접수완료' 추가 + 작업 전/후 체크리스트 기록(requests.checklist) — v10 다음에 한 번 실행
  migration-v12-slot-capacity.sql    시간대별 접수 정원 2건 → 1건 (slot_capacity) — v11 다음에 한 번 실행
  migration-v13-holidays-read.sql    승인 사용자가 공휴일 표를 읽는 정책(신청 목록 격자에서 공휴일 숨김) — v12 다음에 한 번 실행
  migration-v14-three-slots.sql      받으실 시간대 4칸 → 3칸(9~11·12~14·15~17) 함수 재정의 + 기존 미완료 신청 시간대 이관(메모에 변경 전 시간) — v13 다음에 한 번 실행
  migration-v15-closed-days.sql      관리자 접수 중지일(closed_days) 표 + day_closed_reason 확장 + public_closed_days — v14 다음에 한 번 실행
  migration-v16-heat-price.sql       평형별 난방배관만 가격(price_heat, 선택) — size_label/size_labels + 접수 함수 평형 검사 — v15 다음에 한 번 실행
  migration-v17-one-apt-per-day.sql  하루 한 단지 규칙(같은 날 다른 단지 접수 불가) — apt_of_addr/day_other_apt + public_slot_status(day, apt) + 접수 함수 — v16 다음에 한 번 실행
  migration-v18-per-apt-slots-techs.sql  하루 한 단지 규칙 해제 + 시간대 정원 단지별(slot_count apt) + 단지별 담당 기사(tech_ids, 기사 조회 범위 RLS) — v17 다음에 한 번 실행
  migration-v19-tech-vacations.sql   기사 휴가(tech_vacations) + 단지의 출동 가능 담당 기사가 2명 미만인 날 접수 차단(apt_short_staffed → public_slot_status·public_closed_days·접수 함수) — v18 다음에 한 번 실행
  migration-v20-closed-days-per-apt.sql  접수 중지일을 단지별로(closed_days.apt, '' = 전체 단지 · 기본 키 (day, apt)) — day_closed_reason(d, p_apt)·public_slot_status·public_closed_days·접수 함수 — v19 다음에 한 번 실행
  migration-v21-admin-assign.sql     신청 목록은 관리자만(기사는 자기에게 지정된 건만 — can_see_request, 되돌리기 release_request) + 단지별 담당 기사 폐지 → 출동 가능 기사 부족은 전체 기사 기준(crew_short) + 당일 접수 불가(public_slot_status·접수 함수) — v20 다음에 한 번 실행
  migration-v22-closed-slots.sql     시간대별 접수 중지(closed_days.slot, '' = 하루 전체 · 기본 키 (day, apt, slot)) — slot_closed_reason·public_slot_status closed_slots·접수 함수 — v21 다음에 한 번 실행
  migration-v23-delete-user.sql      기사 계정 삭제 함수 admin_delete_user(기사 관리 "차단" → "삭제") — v22 다음에 한 번 실행
  migration-v24-teams.sql            출동 팀(teams, 정·부) · 단지별 팀 우선순위(apartments.team_priority) · 신청 자동 배정(auto_assign_request/admin_auto_assign, requests.team_id) · 접수는 2일 후 날짜부터 — v23 다음에 한 번 실행
  migration-v25-tech-weekly-off.sql  기사별 요일 휴무(tech_weekly_off: 기사 × 요일 × 시간대/하루 전체) — tech_off·crew_short_slot, crew_short·team_for_slot·public_slot_status·submit_public_request·public_closed_days 가 휴무를 휴가처럼 봄 — v24 다음에 한 번 실행
  migration-v26-team-capacity.sql    시간대 정원 = 팀 수(slot_capacity) · slot_count 는 단지 무관 전체 건 수 · submit_public_request 잠금 키 시간대 단위 — v25 다음에 한 번 실행
  migration-v27-team-exclude.sql     단지별 배정 제외 팀(apartments.team_exclude) · team_for_slot 이 제외 팀을 건너뜀 — v26 다음에 한 번 실행
  migration-v28-tech-insert.sql      기사도 수동 신청 추가(requests_insert: 본인이 정·부인 manual 건) — v27 다음에 한 번 실행
  apps-script.gs               구글 응답 시트용 스크립트 (폼 → 앱 신청 목록 + 신규 알림 메일)
  calendar-script.gs           구글 워크스페이스 웹 앱 (드라이브/시트 리포트 · [캘린더 초대는 45차부터 앱이 부르지 않음] · 완료 메일 · v17 신규 신청 메일 · v18 탁도·사진 없는 리포트 · v19 정·부 기사 초대 · v20 시공 금액 열 · v21 신청 목록 시트 저장 안 함)
```

- **목업 모드**: `npm run dev:mock` (또는 `.env` 에 `VITE_MOCK=1`). 서버 없이 가짜 데이터로 모든 화면을 볼 수 있어 디자인 수정 때 편합니다. 로그인 이메일에 `admin` 이 들어가면 관리자, `pending` 이면 승인 대기, 그 외는 기사. 리포트 저장은 전송 없이 가짜 링크를 돌려줍니다.
- **리포트 전송**: `lib/google.ts` 가 Apps Script 웹 앱에 `type:'report'` 로 탁도·사진(data URL)을 POST 하고 응답(`folderUrl` 등)을 확인합니다. Apps Script 는 text/plain 단순 POST 에 CORS 를 허용하므로 응답을 읽을 수 있습니다. 실패하면 신청은 완료 처리되지 않고 입력이 유지됩니다.
- `Api` 인터페이스(`lib/types.ts`)만 맞추면 백엔드를 바꿀 수 있습니다.
- 입력 폼(`RecordForm`)은 항상 마운트되어 있어 탭을 옮겨도 입력 중인 내용이 유지됩니다. 상단 배너의 취소로만 비워집니다.
- 신청 목록은 Supabase Realtime 으로 자동 갱신되고, 탭이 다시 보일 때(visibilitychange)도 다시 불러옵니다.
- 웹훅은 Edge Function 대신 Postgres RPC(`ingest_form_request`)를 씁니다. CLI 없이 SQL 만으로 설치되게 하기 위해서이며, 비밀키는 `app_settings` 테이블에 있습니다(관리자만 조회 가능).
- RLS 정책은 로컬 PostgreSQL 16 에서 auth 스키마를 흉내 내어 검증했습니다(tests/sql — records 관련 검사는 v4 에서 더 이상 해당 없음): 미승인 사용자는 아무것도 못 보고, 기사는 신청 추가·자기 승격이 불가하며, 관리자만 프로필 전체를 봅니다. v21 부터 기사는 자기가 정·부로 지정된 신청만 읽고 고칠 수 있습니다(신규 건은 관리자만).

## 5. 이후 확장 후보

- 기사 앱 PWA(오프라인 입력 후 동기화), 푸시 알림(새 신청)
- 구글 시트 기반 대시보드(월별 시공 수·평균 감소율 그래프)
- 신청자에게 드라이브의 결과 리포트 PDF 자동 발송(카카오 알림톡/이메일)
- 탁도 센서 일체형 장비 연동 시 `records` 에 원시 계측 로그 테이블 추가
