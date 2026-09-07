/**
 * 배관세정 데이터베이스 — 구글 폼 → Supabase 웹훅
 *
 * 설치:
 *  1. 구글 폼 "응답" 탭 → 스프레드시트 아이콘으로 응답 시트를 연다.
 *  2. 응답 시트에서 확장 프로그램 → Apps Script → 이 파일 내용을 붙여넣고 저장.
 *  3. 아래 SUPABASE_URL / SUPABASE_ANON_KEY / WEBHOOK_SECRET 세 값을 채운다.
 *     - URL·anon key: Supabase 대시보드 → Project Settings → API
 *     - WEBHOOK_SECRET: SQL Editor 에서
 *         select value from public.app_settings where key = 'form_webhook_secret';
 *  4. 왼쪽 시계 아이콘(트리거) → 트리거 추가 →
 *       실행할 함수: onFormSubmit / 이벤트 소스: 스프레드시트에서 / 이벤트 유형: 양식 제출 시
 *     저장하면 권한 승인 창이 뜬다 → 허용.
 *  5. (선택) 기존 응답을 한꺼번에 보내려면 편집기 상단에서 함수 backfillAll 을 선택해 실행.
 *
 *  테스트 응답 정리: 폼 "응답" 탭 ⋮ → 모든 응답 삭제, 응답 시트는 2행부터 행 삭제(1행 제목·시트 자체는 유지).
 *  앱(Supabase)에 들어간 테스트 신청은 SQL Editor 에서  delete from public.requests where source = 'form';
 */

var SUPABASE_URL      = 'https://XXXXXXXXXXXX.supabase.co';
var SUPABASE_ANON_KEY = 'eyJ...';
var WEBHOOK_SECRET    = '';

// 폼이 "주소" 대신 "동 및 호수"만 받는 단지 전용 폼이면, 여기에 단지 이름을 적으세요.
// 예: '인덕원센트럴자이아파트 ' → 주소가 "인덕원센트럴자이아파트 101동 1004호" 로 저장됩니다. (전체 주소를 받는 폼이면 '' 로 두세요)
var ADDR_PREFIX = '';

// 폼 질문 제목 → 필드 매핑 규칙 (정확히 일치 → 포함 순으로 검사)
var RULES = {
  phone: ['연락처', '전화번호', '전화', '휴대폰', '핸드폰'],
  addr:  ['주소', '소재지', '동 및 호수', '동/호수', '동호수', '동 호수'],
  wish:  ['희망 방문일', '희망일', '희망', '예정일', '방문일'],
  name:  ['이름', '성함', '신청자', '성명'],
};

function onFormSubmit(e) {
  var sheet = e.range.getSheet();
  var row = e.range.getRow();
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  sendRow(headers, values, row, sheet);
}

function sendRow(headers, values, row, sheet) {
  var used = {};
  function find(keys) {
    for (var i = 0; i < headers.length; i++) if (!used[i] && keys.indexOf(String(headers[i]).trim()) >= 0) { used[i] = 1; return i; }
    for (var j = 0; j < headers.length; j++) if (!used[j] && keys.some(function (k) { return String(headers[j]).indexOf(k) >= 0; })) { used[j] = 1; return j; }
    return -1;
  }
  var iTs = -1;
  for (var t = 0; t < headers.length; t++) if (/타임스탬프|Timestamp|응답 시간/.test(String(headers[t]))) { iTs = t; used[t] = 1; break; }
  var iPhone = find(RULES.phone), iAddr = find(RULES.addr), iWish = find(RULES.wish), iName = find(RULES.name);
  var extras = [];
  for (var c = 0; c < headers.length; c++) {
    if (used[c]) continue;
    var v = String(values[c] || '').trim();
    if (v) extras.push(String(headers[c]).trim() + ': ' + v);
  }
  var ts = iTs >= 0 && values[iTs] instanceof Date ? values[iTs] : new Date();
  var payload = {
    // 같은 행이 다시 와도 중복 저장되지 않음. 제출 시각(ms)을 넣어 시트 행을 지운 뒤 행 번호가 재사용돼도 옛 신청과 겹치지 않게 함
    external_id: sheet.getParent().getId() + '#' + sheet.getName() + '#' + row + '#' + ts.getTime(),
    name:  iName  >= 0 ? String(values[iName])  : '',
    phone: iPhone >= 0 ? String(values[iPhone]) : '',
    addr:  iAddr  >= 0 ? (ADDR_PREFIX + String(values[iAddr])).trim() : '',
    wish:  iWish  >= 0 ? fmt(values[iWish])     : '',
    extras: extras.join(' · '),
    submitted_at: ts.toISOString(),
  };
  var res = UrlFetchApp.fetch(SUPABASE_URL + '/rest/v1/rpc/ingest_form_request', {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + SUPABASE_ANON_KEY },
    payload: JSON.stringify({ secret: WEBHOOK_SECRET, payload: payload }),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() >= 300) throw new Error('Supabase 응답 ' + res.getResponseCode() + ': ' + res.getContentText());
}

function fmt(v) {
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(v || '');
}

/** 기존 응답 전체를 한 번에 보냄 (편집기에서 직접 실행) */
function backfillAll() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  var data = sheet.getDataRange().getValues();
  for (var r = 1; r < data.length; r++) sendRow(data[0], data[r], r + 1, sheet);
  Logger.log('보냄: ' + (data.length - 1) + '건');
}

/** 연결 테스트 (편집기에서 직접 실행 → 로그 확인) */
function testConnection() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheets()[0];
  sendRow(['타임스탬프', '이름', '연락처', '주소', '문의사항'], [new Date(), '테스트', '010-0000-0000', '테스트 주소', '연결 확인'], 0, sheet);
  Logger.log('성공 — 앱의 신청 목록에서 "테스트" 건을 삭제하세요');
}
