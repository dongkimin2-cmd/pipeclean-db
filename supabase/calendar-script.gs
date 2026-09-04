/**
 * 배관세정 데이터베이스 — 출동 시작 → 구글 캘린더 자동 등록 · 작업 완료 → 이메일 알림 + 해당 일정 자동 삭제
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
 *  7. 이메일 알림: NOTIFY_EMAIL 에 받을 주소를 넣고 저장 → 편집기에서 testEmail 을 ▶ 실행(메일 권한 승인) → 메일함 확인.
 *
 *  ⚠️ 코드나 NOTIFY_EMAIL 을 고친 뒤에는 "배포 → 배포 관리 → 연필 → 새 버전 → 배포" 를 해야 반영됩니다.
 *     (편집기의 testEmail 은 저장된 코드로 돌지만, 앱이 호출하는 웹 앱 URL 은 마지막으로 "배포"한 버전으로 돕니다)
 *  🔍 배포본 상태 확인: 앱 페이지 콘솔에서 type:'ping' 으로 POST 하면
 *     { version, notifyEmailSet, mailQuota } 가 옵니다. notifyEmailSet:false 면 새 버전 배포 누락.
 *  일정은 이 스크립트 소유자(구글 계정)의 기본 캘린더에 생성됩니다. 기사들도 보려면
 *  구글 캘린더 → 설정 → 특정 사용자와 공유 로 기사들 계정에 공유하세요.
 */

var CAL_TOKEN = '';        // 앱의 VITE_CAL_WEBHOOK_TOKEN 과 같은 비밀 문자열 (비워두면 동작 안 함)
var CALENDAR_ID = '';      // 비우면 기본 캘린더. 별도 캘린더를 쓰려면 캘린더 설정의 "캘린더 ID"
var NOTIFY_EMAIL = '';     // 작업 완료 알림을 받을 이메일 (쉼표로 여러 개 가능). 비우면 이메일 알림은 꺼짐
var SCRIPT_VERSION = 'v6'; // 배포본 확인용. 코드 고칠 때마다 올리면 ping 응답으로 새 버전이 배포됐는지 알 수 있음

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    if (!CAL_TOKEN || d.token !== CAL_TOKEN) return jsonOut({ ok: false, error: 'bad token' });
    if (d.type === 'ping') return jsonOut(pingInfo());          // 진단용: 배포본 설정 상태 확인
    if (d.type === 'complete') {
      var out = { ok: true, mail: sendCompleteMail(d) };
      try { out.calendarRemoved = removeDispatchEvents(d); }    // 일정 삭제 실패해도 메일은 이미 발송됨
      catch (err2) { out.calendarError = String(err2); }
      return jsonOut(out);
    }
    createDispatchEvent(d);
    return jsonOut({ ok: true });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

/** 배포된 버전의 설정 상태 (type:'ping' 으로 호출) — 이메일 주소 자체는 노출하지 않음 */
function pingInfo() {
  var info = { ok: true, version: SCRIPT_VERSION, notifyEmailSet: !!NOTIFY_EMAIL, calendarIdSet: !!CALENDAR_ID };
  try { info.mailQuota = MailApp.getRemainingDailyQuota(); }   // 메일 권한 미승인이면 여기서 오류
  catch (err) { info.mailError = String(err); }
  return info;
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
    d.reqId ? reqTag(d.reqId) : '',   // 완료 시 이 태그로 일정을 찾아 삭제
  ].filter(String).join('\n');
  // 희망 방문일이 2026-09-05 형식이면 그 날짜에, 아니면 오늘 날짜에 종일 일정
  var date = /^\d{4}-\d{2}-\d{2}$/.test(d.wish || '')
    ? new Date(d.wish + 'T00:00:00+09:00')
    : new Date();
  cal.createAllDayEvent(title, date, { description: desc, location: d.addr || '' });
}

function reqTag(id) { return '[req:' + id + ']'; }

/**
 * 시공 완료 → 출동 시 만든 캘린더 일정 삭제. 삭제한 개수 반환.
 *  - 신청 id 태그([req:…])가 있는 일정을 우선 찾고,
 *  - 태그가 없던 예전 일정은 제목의 주소가 같은 "[배관세척]" 일정으로 대신 찾음.
 *  검색 범위: 오늘 기준 6개월 전 ~ 1년 후.
 */
function removeDispatchEvents(d) {
  var cal = CALENDAR_ID ? CalendarApp.getCalendarById(CALENDAR_ID) : CalendarApp.getDefaultCalendar();
  var now = new Date();
  var from = new Date(now.getTime() - 183 * 86400000), to = new Date(now.getTime() + 365 * 86400000);
  var tag = d.reqId ? reqTag(d.reqId) : '';
  var addr = String(d.addr || '').trim();
  var found = [];
  if (tag) found = cal.getEvents(from, to, { search: tag }).filter(function (ev) { return (ev.getDescription() || '').indexOf(tag) >= 0; });
  if (!found.length && addr) {
    found = cal.getEvents(from, to, { search: addr }).filter(function (ev) {
      var t = ev.getTitle() || '';
      return t.indexOf('[배관세척]') === 0 && t.indexOf(addr) >= 0;
    });
  }
  found.forEach(function (ev) { ev.deleteEvent(); });
  return found.length;
}

/** 완료 알림 발송. 반환값: 'sent' | 'skipped: NOTIFY_EMAIL empty' (doPost 응답에 그대로 실림) */
function sendCompleteMail(d) {
  var to = NOTIFY_EMAIL;
  if (!to) return 'skipped: NOTIFY_EMAIL empty';   // 받는 주소가 없으면 발송하지 않음
  var subject = '[시공 완료] ' + (d.addr || '');
  var lines = [
    '시공 완료',
    '',
    '주소: ' + (d.addr || '-'),
    '신청자: ' + nameWithPhone(d.clientName, d.clientPhone),
    '시공기사: ' + nameWithPhone(d.tech, d.techPhone),
    '시공일: ' + (d.date || '-'),
    '',
    '(배관세정 데이터베이스 앱에서 자동 발송)',
  ];
  MailApp.sendEmail(to, subject, lines.join('\n'));
  return 'sent';
}

/** "이름 (연락처)" — 이름이 없으면 '-', 연락처가 없으면 이름만 */
function nameWithPhone(name, phone) {
  if (!name && !phone) return '-';
  return (name || '-') + (phone ? ' (' + phone + ')' : '');
}

function jsonOut(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** 이메일 테스트 (편집기에서 직접 실행 → 메일함 확인) */
function testEmail() {
  sendCompleteMail({ date: '2026-09-04', addr: '인덕원자이아파트 101동 1001호',
    tech: '테스트 기사', techPhone: '010-1111-2222', clientName: '테스트 신청자', clientPhone: '010-0000-0000' });
  Logger.log('알림 이메일이 도착했는지 확인하세요');
}

/** 캘린더 테스트 (편집기에서 직접 실행 → 캘린더 확인 → testCalendarRemove 로 삭제) */
function testCalendar() {
  createDispatchEvent({ reqId: 'test-0000', name: '테스트', phone: '010-0000-0000', addr: '인덕원자이아파트 101동 1001호', wish: '', tech: '테스트 기사' });
  Logger.log('내 캘린더에 오늘 날짜 테스트 일정이 생겼는지 확인하세요 (testCalendarRemove 로 삭제)');
}

/** 완료 시 일정 삭제 테스트 — testCalendar 로 만든 일정을 지움 */
function testCalendarRemove() {
  var n = removeDispatchEvents({ reqId: 'test-0000', addr: '인덕원자이아파트 101동 1001호' });
  Logger.log('삭제한 일정: ' + n + '개 (캘린더 권한 창이 뜨면 승인)');
}
