/**
 * 배관세정 데이터베이스 — 구글 폼 → Supabase 웹훅
 *
 * 설치:
 *  1. 구글 폼 "응답" 탭 → 스프레드시트 아이콘으로 응답 시트를 연다.
 *  2. 응답 시트에서 확장 프로그램 → Apps Script → 이 파일 내용을 붙여넣고 저장.
 *  3. 아래 SUPABASE_URL / SUPABASE_ANON_KEY / WEBHOOK_SECRET 세 값을 채운다.
 *     (선택) CAL_WEBAPP_URL / CAL_TOKEN 을 채우면 폼 신청이 들어올 때 캘린더 웹 앱(calendar-script.gs v17 이상)으로 보내
 *       관리자 NOTIFY_EMAIL 에 "[신규 신청]" 메일이 가고 '배관세정 신청 목록' 시트에도 행이 바로 추가됨. 비우면 이 단계는 건너뜀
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
var CAL_WEBAPP_URL    = '';   // 캘린더 웹 앱 URL (앱의 VITE_CAL_WEBHOOK_URL 과 같음). 비우면 신규 신청 메일·신청 목록 시트 반영 안 함
var CAL_TOKEN         = '';   // 캘린더 웹 앱의 CAL_TOKEN (앱의 VITE_CAL_WEBHOOK_TOKEN 과 같음)

// 폼이 "주소" 대신 "동 및 호수"만 받는 단지 전용 폼이면, 여기에 단지 이름을 적으세요.
// 예: '인덕원센트럴자이아파트 ' → 주소가 "인덕원센트럴자이아파트 101동 1004호" 로 저장됩니다. (전체 주소를 받는 폼이면 '' 로 두세요)
var ADDR_PREFIX = '';

// 폼 질문 제목 → 필드 매핑 규칙 (정확히 일치 → 포함 순으로 검사). 제목의 공백·기호(*, /, · 등)는 무시하고 비교합니다.
var RULES = {
  phone: ['연락처', '전화번호', '전화', '휴대폰', '핸드폰'],
  addr:  ['주소', '소재지', '동 및 호수', '동/호수', '동호수', '동 호수', '동*호수'],
  wish:  ['희망 방문일', '희망일', '희망', '예정일', '방문일', '받으실 요일', '받으실 날짜', '요일', '날짜'],
  time:  ['받으실 시간', '희망 시간', '방문 시간', '시간대', '시간'],   // 희망일 뒤에 붙여 "2026-09-15 11:00~13:00" 로 저장
  name:  ['이름', '성함', '신청자', '성명'],
};
// 카드에 표시되는 나머지 질문의 라벨 줄이기 (질문 제목에 왼쪽 문자열이 들어 있으면 오른쪽으로 표시)
var LABELS = { '평형대별 가격': '평형·가격', '평형': '평형·가격' };

var norm = function (h) { return String(h || '').replace(/[\s*＊·・\/／()\[\]:：?？!！,，.]/g, ''); };

function onFormSubmit(e) {
  var sheet = e.range.getSheet();
  var row = e.range.getRow();
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var values = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  sendRow(headers, values, row, sheet, true);   // 폼 제출 → 신규 신청 알림 메일도 보냄 (backfillAll·testConnection 은 안 보냄)
}

function sendRow(headers, values, row, sheet, notify) {
  var used = {};
  function find(keys) {
    var ks = keys.map(norm);
    for (var i = 0; i < headers.length; i++) if (!used[i] && ks.indexOf(norm(headers[i])) >= 0) { used[i] = 1; return i; }
    for (var j = 0; j < headers.length; j++) if (!used[j] && ks.some(function (k) { return k && norm(headers[j]).indexOf(k) >= 0; })) { used[j] = 1; return j; }
    return -1;
  }
  var iTs = -1;
  for (var t = 0; t < headers.length; t++) if (/타임스탬프|Timestamp|응답 시간/.test(String(headers[t]))) { iTs = t; used[t] = 1; break; }
  var iPhone = find(RULES.phone), iAddr = find(RULES.addr), iWish = find(RULES.wish), iTime = find(RULES.time), iName = find(RULES.name);
  var extras = [];
  // 동·호수 칸에 메모를 같이 적은 경우("103동 804호 *물이 잘 안 내려가요") → 주소는 동·호수까지만, 나머지는 메모로
  var addrRaw = iAddr >= 0 ? String(values[iAddr] || '').trim() : '';
  var addrNote = '';
  var m = addrRaw.match(/^([^\n*]*?\d+\s*동\s*\d+\s*호)\s*[*\n:;,-]*\s*(.+)$/);
  if (m) { addrRaw = m[1].trim(); addrNote = m[2].trim(); }
  if (addrNote) extras.push('메모: ' + addrNote);
  for (var c = 0; c < headers.length; c++) {
    if (used[c]) continue;
    var v = fmt(values[c]);
    if (v) extras.push(label(headers[c]) + ': ' + v);
  }
  var ts = iTs >= 0 && values[iTs] instanceof Date ? values[iTs] : new Date();
  // 받으실 시간 → 앱 시간대 3칸(9:00~11:00 · 12:00~14:00 · 15:00~17:00). 폼에 옛 4칸 선택지가 남아 있어도 가장 가까운 칸으로 옮기고 메모에 남김
  var timeSlot = iTime >= 0 ? normalizeSlot(fmt(values[iTime])) : '';
  if (iTime >= 0 && timeSlot && timeSlot !== fmt(values[iTime])) extras.push('메모: 폼 선택 시간 ' + fmt(values[iTime]));
  var payload = {
    // 같은 행이 다시 와도 중복 저장되지 않음. 제출 시각(ms)을 넣어 시트 행을 지운 뒤 행 번호가 재사용돼도 옛 신청과 겹치지 않게 함
    external_id: sheet.getParent().getId() + '#' + sheet.getName() + '#' + row + '#' + ts.getTime(),
    name:  iName  >= 0 ? String(values[iName])  : '',
    phone: iPhone >= 0 ? String(values[iPhone]) : '',
    addr:  iAddr  >= 0 ? (ADDR_PREFIX + addrRaw).trim() : '',
    wish:  [iWish >= 0 ? fmt(values[iWish]) : '', timeSlot].filter(String).join(' '),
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
  // 신규 신청 알림 + 신청 목록 시트 행 (캘린더 웹 앱 request_sync, notify:true). 실패해도 Supabase 접수는 이미 끝났으므로 로그만 남김
  if (notify && CAL_WEBAPP_URL && CAL_TOKEN) {
    try {
      var rid = String(res.getContentText() || '').replace(/^"|"$/g, '');   // ingest_form_request 가 돌려준 신청 uuid
      if (rid) UrlFetchApp.fetch(CAL_WEBAPP_URL, {
        method: 'post', contentType: 'text/plain', followRedirects: true, muteHttpExceptions: true,
        payload: JSON.stringify({ type: 'request_sync', token: CAL_TOKEN, rows: [{
          id: rid, submitted_at: payload.submitted_at, status: '신규', addr: payload.addr, phone: payload.phone, wish: payload.wish,
          extras: payload.extras, source: 'form', notify: true }] }),
      });
    } catch (err) { Logger.log('신규 신청 알림 실패: ' + err); }
  }
}

/** 폼의 시간 선택지를 앱 시간대로. "9:00~11:00"·"9시~11시"·"09:00-11:00" 등 → "9:00~11:00", 옛 11~13시·13~15시 → 12:00~14:00, 모르는 값은 그대로 */
function normalizeSlot(v) {
  var m = /^\s*0?(\d{1,2})\s*(?::\s*(\d{2}))?\s*시?\s*[~\-–]\s*0?(\d{1,2})/.exec(String(v || ''));
  if (!m) return String(v || '');
  var h = Number(m[1]);
  if (h <= 10) return '9:00~11:00';
  if (h <= 13) return '12:00~14:00';   // 11~13시 · 12~14시 · 13~15시
  return '15:00~17:00';
}

/** 셀 값을 표시용 문자열로: 날짜 → 2026-09-15, 시간만 있는 값(시트 내부 1899-12-30 기준) → 10:05 */
function fmt(v) {
  if (v instanceof Date) {
    var tz = Session.getScriptTimeZone();
    if (v.getFullYear() < 1900) return Utilities.formatDate(v, tz, 'HH:mm');
    return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  }
  return String(v == null ? '' : v).trim();
}
function label(h) {
  var t = String(h || '').trim();
  for (var k in LABELS) if (t.indexOf(k) >= 0) return LABELS[k];
  return t.replace(/\s*\*+\s*$/, '');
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
