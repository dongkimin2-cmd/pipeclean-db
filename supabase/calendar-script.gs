/**
 * 배관세정 데이터베이스 — 출동 시작 → 구글 캘린더 자동 등록 + 작업 완료 → 이메일 알림
 *
 * 설치 (폼 웹훅과 같은 Apps Script 프로젝트에 추가):
 *  1. 응답 시트 → 확장 프로그램 → Apps Script 를 연다.
 *  2. 왼쪽 파일 목록의 ＋ → "스크립트" → 이름 calendar 로 새 파일을 만들고 이 내용을 붙여넣는다.
 *  3. 아래 CAL_TOKEN 에 아무 비밀 문자열(예: 영문+숫자 20자)을 넣고 저장. 이 값은 앱 쪽에도 똑같이 넣는다.
 *  4. 오른쪽 위 파란 "배포" → "새 배포" → 톱니에서 유형 "웹 앱" 선택:
 *       - 다음 사용자 인증 정보로 실행: "나"
 *       - 액세스 권한이 있는 사용자: "모든 사용자"
 *     → 배포 → 권한 승인 → 나온 "웹 앱 URL"(https://script.google.com/macros/s/…/exec)을 복사.
 *  5. Netlify → Site configuration → Environment variables 에 두 개 추가 후 재배포(Deploys → Trigger deploy):
 *       VITE_CAL_WEBHOOK_URL   = 4번의 웹 앱 URL
 *       VITE_CAL_WEBHOOK_TOKEN = 3번의 비밀 문자열
 *  6. 편집기에서 함수 testCalendar 를 ▶ 실행 → 내 캘린더에 테스트 일정이 생기면 성공 (캘린더에서 삭제).
 *
 *  ⚠️ 코드를 고친 뒤에는 "배포 → 배포 관리 → 연필 → 새 버전 → 배포" 를 해야 반영됩니다.
 *  일정은 이 스크립트 소유자(구글 계정)의 기본 캘린더에 생성됩니다. 기사들도 보려면
 *  구글 캘린더 → 설정 → 특정 사용자와 공유 로 기사들 계정에 공유하세요.
 */

var CAL_TOKEN = '';        // 앱의 VITE_CAL_WEBHOOK_TOKEN 과 같은 비밀 문자열 (비워두면 동작 안 함)
var CALENDAR_ID = '';      // 비우면 기본 캘린더. 별도 캘린더를 쓰려면 캘린더 설정의 "캘린더 ID"
var NOTIFY_EMAIL = '';     // 작업 완료 알림을 받을 이메일 (쉼표로 여러 개 가능). 비우면 스크립트 소유자에게 발송

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    if (!CAL_TOKEN || d.token !== CAL_TOKEN) return jsonOut({ ok: false, error: 'bad token' });
    if (d.type === 'complete') sendCompleteMail(d);
    else createDispatchEvent(d);
    return jsonOut({ ok: true });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function createDispatchEvent(d) {
  var cal = CALENDAR_ID ? CalendarApp.getCalendarById(CALENDAR_ID) : CalendarApp.getDefaultCalendar();
  var title = '[배관세척] ' + (d.name || '신청자') + ' · ' + (d.addr || '');
  var desc = [
    '연락처: ' + (d.phone || '-'),
    '희망 방문: ' + (d.wish || '-'),
    '담당 기사: ' + (d.tech || '-'),
    d.extras ? '문의: ' + d.extras : '',
    '(출동 시작 시 자동 등록)',
  ].filter(String).join('\n');
  // 희망 방문일이 2026-09-05 형식이면 그 날짜에, 아니면 오늘 날짜에 종일 일정
  var date = /^\d{4}-\d{2}-\d{2}$/.test(d.wish || '')
    ? new Date(d.wish + 'T00:00:00+09:00')
    : new Date();
  cal.createAllDayEvent(title, date, { description: desc, location: d.addr || '' });
}

function sendCompleteMail(d) {
  var to = NOTIFY_EMAIL || Session.getEffectiveUser().getEmail();
  var subject = '[배관세척 완료] ' + (d.addr || '');
  var lines = [
    '시공일: ' + (d.date || '-'),
    '주소: ' + (d.addr || '-'),
    '시공기사: ' + (d.tech || '-'),
    d.client ? '신청자: ' + d.client : '',
  ].concat(d.summary || []).concat(['', '(배관세정 데이터베이스 앱에서 자동 발송)']);
  MailApp.sendEmail(to, subject, lines.filter(String).join('\n'));
}

function jsonOut(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** 이메일 테스트 (편집기에서 직접 실행 → 메일함 확인) */
function testEmail() {
  sendCompleteMail({ date: '2026-09-04', addr: '인덕원자이아파트 101동 1001호', tech: '테스트 기사',
    client: '테스트 (010-0000-0000)', summary: ['수도배관: 3 → 0.042 NTU · 목표 달성', '난방배관: 3 → 1.5 NTU · 권장기준 충족'] });
  Logger.log('알림 이메일이 도착했는지 확인하세요');
}

/** 캘린더 테스트 (편집기에서 직접 실행 → 캘린더 확인 후 일정 삭제) */
function testCalendar() {
  createDispatchEvent({ name: '테스트', phone: '010-0000-0000', addr: '인덕원자이아파트 101동 1001호', wish: '', tech: '테스트 기사' });
  Logger.log('내 캘린더에 오늘 날짜 테스트 일정이 생겼는지 확인하세요');
}
