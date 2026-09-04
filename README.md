# 배관세정 데이터베이스 — 서버 버전

계측 기반 세대 배관 재생 서비스의 현장용 웹앱입니다. 기사는 휴대폰으로 신청을 확인하고 수도·난방 계통별 세척 전후 탁도와 사진을 기록하며, 관리자는 PC에서 신청·기록·기사 계정을 관리하고 데이터를 내보냅니다.

| 구성 | 사용 기술 |
|---|---|
| 화면 | Vite + React + TypeScript (단일 페이지, 해시 라우팅) |
| 서버 | Supabase — Postgres(DB) · Auth(로그인) · Storage(사진) · Realtime(신청 자동 갱신) |
| 구글 폼 연동 | 응답 시트의 Apps Script → Supabase 함수 호출 (제출 즉시 저장) |
| 배포 | 정적 호스팅 (Netlify / Vercel / Cloudflare Pages 등) |

---

## 1. 설치 순서 (처음 한 번)

총 4단계이며 30분 정도 걸립니다. 순서대로 진행하세요.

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

1. 앱에서 **기사 가입** 으로 본인 계정을 만듭니다 (이름·이메일·비밀번호). "승인 대기 중" 화면이 나옵니다.
2. Supabase **SQL Editor** 에서 이메일만 바꿔 실행:
   ```sql
   update public.profiles set role = 'admin', approved = true where email = '본인이메일@example.com';
   ```
3. 앱에서 **승인 여부 다시 확인** 을 누르면 관리자 화면이 열립니다.
   이후 다른 기사들은 앱에서 가입하고, 관리자가 **기사 관리** 탭에서 승인하면 됩니다.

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

### 1-5. (선택) 출동 캘린더 등록 + 완료 이메일 알림

기사가 "출동 시작"을 누르면 관리자 구글 캘린더에 일정이 자동 생성되고, 시공 기록을 저장하면 그 일정이 자동으로 삭제되면서
지정 이메일(`NOTIFY_EMAIL`, 비우면 이메일 알림 꺼짐)로 완료 알림 메일이 발송됩니다. 두 기능은 같은 스크립트·같은 배포 하나로 동작합니다.
메일에는 **시공 완료 · 주소 · 신청자 이름(연락처) · 시공기사 이름(연락처) · 시공일** 이 실립니다(탁도 결과는 앱에서 확인).
기사 연락처는 가입 폼에서 필수로 받으며(v3), 그 전에 가입한 계정은 로그인하면 상단에 연락처 등록 칸이 한 번 나타납니다.
`NOTIFY_EMAIL` 이나 코드를 고친 뒤에는 반드시 **배포 → 배포 관리 → 새 버전** 을 해야 앱에서 호출하는 웹 앱에 반영됩니다.
설치 방법은 `supabase/calendar-script.gs` 파일 상단 주석에 단계별로 있습니다 — 같은 Apps Script
프로젝트에 파일을 추가하고 웹 앱으로 배포한 뒤, Netlify 환경변수 `VITE_CAL_WEBHOOK_URL` ·
`VITE_CAL_WEBHOOK_TOKEN` 을 등록하고 재배포하면 켜집니다. 환경변수가 없으면 기능은 조용히 꺼져 있습니다.
희망 방문일이 날짜 형식(예: 2026-09-05)이면 그 날짜에, 아니면 출동 누른 날에 종일 일정으로 잡힙니다.
기사들도 일정을 보려면 구글 캘린더를 기사 계정에 공유하세요.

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
| 기사 (승인) | 진행 중 · 신청 목록 | 신청 확인, 출동 시작, 시공 결과 입력(사진 포함), 본인 기록 수정 |
| 관리자 | 신청 목록 · 기록 목록 · 기사 관리 | 신청 추가/수정/삭제, 상태·담당 변경, 전체 기록 열람·수정·삭제, CSV/ZIP 내보내기, 기사 승인·차단·역할 변경 (시공 결과 신규 입력은 기사만) |

- 시공 결과 입력은 기사가 "진행 중" 탭의 신청 건에서만 시작합니다(빈 폼 수동 입력 없음). 시공기사 칸은 로그인한 기사의 이름·연락처로 고정되어 수정할 수 없습니다.

- 신청 상태: **신규**(호박) → **출동중**(파랑, 담당 기사 기록) → **완료**(흐림). 시공 결과를 저장하면 자동 완료.
- 시공 기록: **수도배관(급수) / 난방배관** 계통별로 청소 중 녹물 탁도 → 세척 후 탁도(NTU)를 기록, 사진(녹물/깨끗한 물)은 선택. 한 계통만 시공해도 저장 가능.
- 판정 기준: 수도는 수돗물 법정 기준 **0.5 NTU**, 난방은 권장 자율기준 **10 NTU**. 등급(1~5)·"약 N배 맑아짐"·기준 판정이 자동 표시됩니다. 제거량(g) 계산은 실서비스 계산식 확정 전이라 미포함.
- 사진: 기기에서 긴 변 1000px JPEG 로 압축 후 업로드(계통별 녹물/세척 후, 최대 4장). 비공개 버킷이며 앱에서 1시간짜리 서명 URL 로 표시.
- 신청 삭제는 숨김 처리(soft delete)라 DB 에는 남습니다. 기록 삭제는 사진과 함께 실제 삭제됩니다.

---

## 4. 개발자를 위한 메모

```
src/
  api/        데이터 접근 계층. index.ts 가 환경에 따라 supabase.ts / mock.ts 를 고름
  lib/        타입(types.ts), 인증·데이터·UI 컨텍스트, 포맷·사진 압축·내보내기 유틸, 해시 라우터
  pages/      화면 단위 컴포넌트 (Login, Pending, Work, Requests, RecordForm, Records, RecordDetail, Techs)
  components/ 공용 카드
supabase/
  schema.sql        테이블·RLS·저장소 정책·웹훅 수신 함수 (멱등, 재실행 가능) — v3 구조
  migration-v2.sql  v1 에서 운영 중이던 DB 를 v2(계통 분리)로 바꿀 때 한 번 실행 (기존 records 삭제)
  migration-v3.sql  v2 DB 에 기사 연락처(profiles.phone) 추가 — 운영 DB 에서 한 번 실행
  apps-script.gs    구글 응답 시트용 스크립트 (폼 → 신청 목록)
  calendar-script.gs 출동 캘린더 등록 + 완료 이메일 알림 웹 앱
```

- **목업 모드**: `npm run dev:mock` (또는 `.env` 에 `VITE_MOCK=1`). 서버 없이 가짜 데이터로 모든 화면을 볼 수 있어 디자인 수정 때 편합니다. 로그인 이메일에 `admin` 이 들어가면 관리자, `pending` 이면 승인 대기, 그 외는 기사.
- `Api` 인터페이스(`lib/types.ts`)만 맞추면 백엔드를 바꿀 수 있습니다.
- 입력 폼(`RecordForm`)은 항상 마운트되어 있어 탭을 옮겨도 입력 중인 내용이 유지됩니다. 상단 배너의 취소로만 비워집니다.
- 신청 목록은 Supabase Realtime 으로 자동 갱신되고, 탭이 다시 보일 때(visibilitychange)도 다시 불러옵니다.
- 웹훅은 Edge Function 대신 Postgres RPC(`ingest_form_request`)를 씁니다. CLI 없이 SQL 만으로 설치되게 하기 위해서이며, 비밀키는 `app_settings` 테이블에 있습니다(관리자만 조회 가능).
- RLS 정책은 로컬 PostgreSQL 16 에서 auth/storage 스키마를 흉내 내어 검증했습니다: 미승인 사용자는 아무것도 못 보고, 기사는 신청 추가·자기 승격이 불가하며, 관리자만 프로필 전체를 봅니다.

## 5. 이후 확장 후보

- 기사 앱 PWA(오프라인 입력 후 동기화), 푸시 알림(새 신청)
- 관리자 대시보드(월별 시공 수·평균 감소율 그래프)
- 신청자에게 시공 결과 리포트 자동 발송(카카오 알림톡/이메일)
- 탁도 센서 일체형 장비 연동 시 `records` 에 원시 계측 로그 테이블 추가
