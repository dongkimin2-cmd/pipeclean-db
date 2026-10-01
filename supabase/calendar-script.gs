/**
 * 배관세정 앱 — 구글 워크스페이스 연동 웹 앱 (v12)
 *   · (v21 부터 꺼짐) 신청 접수/수정 → '배관세정 신청 목록' 시트 — REQUEST_SHEET_ENABLED=false: 신청 목록은 앱(Supabase)에만 두고 드라이브에 저장하지 않음. request_sync 는 알림 메일에만 쓰임
 *   · 신규 신청 알림 메일 (v17) → request_sync 행에 notify:true 가 있으면 NOTIFY_EMAIL 로 "[신규 신청] 주소" 메일 (앱 #/apply 접수 · 구글 폼 apps-script.gs 가 보냄, 같은 신청은 한 번만)
 *   · 출동 시작  → 관리자 캘린더에 일정 생성 + 담당 기사를 참석자로 초대 (기사 본인 구글 캘린더에 표시) + 신청 목록 상태 갱신
 *   · 시공 완료  → 드라이브에 사진·결과 리포트(PDF) 저장, 시공 기록 시트에 한 줄 추가, 완료 메일 발송, 출동 일정 삭제
 *   · 완료 기록 수정 → 시공 기록 행 갱신 + PDF 재생성 (type:'report_update', 사진은 폴더의 기존 파일 사용)
 *
 * 설치 (폼 웹훅과 같은 Apps Script 프로젝트에 추가):
 *  1. 응답 시트 → 확장 프로그램 → Apps Script 를 연다.
 *  2. 왼쪽 파일 목록의 ＋ → "스크립트" → 이름 calendar 로 새 파일을 만들고 이 내용을 붙여넣는다.
 *  3. 아래 설정값을 채우고 저장:
 *       CAL_TOKEN     아무 비밀 문자열(영문+숫자 20자 이상). 앱의 VITE_CAL_WEBHOOK_TOKEN 과 같아야 함
 *       NOTIFY_EMAIL  완료 알림을 받을 이메일 (비우면 메일 알림 꺼짐)
 *       REPORT_FOLDER_NAME / REPORT_SHEET_NAME  드라이브 폴더·시트 이름 (없으면 처음 실행 때 내 드라이브에 자동 생성)
 *  4. 편집기에서 setupReports 를 ▶ 실행 → 권한 승인(드라이브·시트·캘린더·메일) → 로그에 폴더/시트 링크가 나오면 성공.
 *  5. 오른쪽 위 "배포" → "새 배포" → 유형 "웹 앱": 실행 "나" / 액세스 "모든 사용자" → 배포 → 웹 앱 URL 복사.
 *  6. Netlify → Environment variables:  VITE_CAL_WEBHOOK_URL = 웹 앱 URL,  VITE_CAL_WEBHOOK_TOKEN = 3번 값 → 재배포.
 *  7. (확인) testCalendar → 캘린더 일정 생성 / testCalendarRemove → 삭제 / testEmail → 메일 / testReport → 드라이브·시트 저장.
 *
 *  ⚠️ 코드나 설정값을 고친 뒤에는 "배포 → 배포 관리 → 연필 → 새 버전 → 배포" 를 해야 반영됩니다.
 *  🔍 배포본 상태 확인: 앱 페이지 콘솔에서 type:'ping' 으로 POST 하면 { version, notifyEmailSet, mailQuota, folderUrl, sheetUrl } 가 옵니다.
 *  기사 캘린더: 일정에 기사 이메일이 참석자로 들어가므로 기사가 구글 계정으로 가입돼 있으면 별도 설정 없이 본인 캘린더에 뜹니다.
 */

var CAL_TOKEN = '';                       // 앱의 VITE_CAL_WEBHOOK_TOKEN 과 같은 비밀 문자열 (비워두면 동작 안 함)
var CALENDAR_ID = '';                     // 비우면 기본 캘린더. 별도 캘린더를 쓰려면 캘린더 설정의 "캘린더 ID"
var NOTIFY_EMAIL = '';                    // 신규 신청·작업 완료 알림을 받을 이메일 (쉼표로 여러 개 가능). 비우면 이메일 알림은 꺼짐
var APP_URL = 'https://fastidious-shortbread-dcc964.netlify.app';   // 신규 신청 메일에 넣는 앱 주소 (관리자 신청 목록 링크)
var REPORT_FOLDER_NAME = '배관세정 리포트';   // 내 드라이브의 리포트 폴더 이름 (없으면 자동 생성). 아래 ID 를 직접 넣어도 됨
var REPORT_FOLDER_ID = '';                // 특정 폴더(공유 드라이브 등)에 저장하려면 폴더 URL 의 ID
var REPORT_SHEET_NAME = '배관세정 시공 기록';  // 시공 기록 시트 이름 (없으면 리포트 폴더 안에 자동 생성)
var REPORT_SHEET_ID = '';                 // 특정 스프레드시트를 쓰려면 그 ID
var REQUEST_SHEET_NAME = '배관세정 신청 목록'; // 신청 목록 시트 이름 (리포트 폴더 안에 자동 생성)
var REQUEST_SHEET_ID = '';
var REQUEST_SHEET_ENABLED = false;         // v21: 신청 목록 시트에 쓰지 않음 (true 로 바꾸면 예전처럼 행 추가·갱신·삭제)
var SCRIPT_VERSION = 'v21';               // 배포본 확인용. 코드 고칠 때마다 올리면 ping 응답으로 새 버전이 배포됐는지 알 수 있음

// v11: 신청자 이름 열 없음(폼·앱 모두 이름을 받지 않음). 옛 시트는 reportSheet() 가 '신청자' 열을 자동으로 지움
var SHEET_HEADERS = ['시공일', '주소', '연락처', '시공기사', '기사 연락처',
  '수도 녹물 NTU', '수도 세정 후 NTU', '수도 기준 비교', '난방 녹물 NTU', '난방 세정 후 NTU', '난방 기준 비교',
  '준공연도', '배관 재질', '비고', '리포트 폴더', '리포트 PDF', '등록 시각', '신청 ID', '시공 금액'];   // v20: 시공 금액(기사가 적은 실제 받은 금액)
var REQUEST_HEADERS = ['신청 ID', '접수 시각', '상태', '주소', '연락처', '희망 일시', '평형·가격', '메모/항목', '담당 기사', '출처', '리포트 폴더', '수정 시각'];

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    if (!CAL_TOKEN || d.token !== CAL_TOKEN) return jsonOut({ ok: false, error: 'bad token' });
    if (d.type === 'ping') return jsonOut(pingInfo());
    if (d.type === 'report') return jsonOut(handleReport(d));
    if (d.type === 'report_update') return jsonOut(handleReportUpdate(d));
    if (d.type === 'request_sync') return jsonOut(handleRequestSync(d));
    if (d.type === 'complete') {                       // 구버전 앱 호환 (리포트 없이 메일·일정 삭제만)
      var out = { ok: true, mail: sendCompleteMail(d, null) };
      try { out.calendarRemoved = removeDispatchEvents(d); } catch (err2) { out.calendarError = String(err2); }
      return jsonOut(out);
    }
    if (d.replace) { try { removeDispatchEvents(d); } catch (err3) { /* 무시 */ } }   // v16: 시공 일정 변경 → 기존 일정 삭제 후 재생성
    createDispatchEvent(d);
    return jsonOut({ ok: true });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

/** 배포된 버전의 설정 상태 (type:'ping') — 이메일 주소 자체는 노출하지 않음 */
function pingInfo() {
  var info = { ok: true, version: SCRIPT_VERSION, notifyEmailSet: !!NOTIFY_EMAIL, calendarIdSet: !!CALENDAR_ID };
  try { info.mailQuota = MailApp.getRemainingDailyQuota(); } catch (err) { info.mailError = String(err); }
  try { info.folderUrl = reportFolder().getUrl(); info.sheetUrl = reportSheet().getUrl(); info.requestSheetUrl = REQUEST_SHEET_ENABLED ? requestSheet().getUrl() : '(v21: 사용 안 함)'; } catch (err) { info.driveError = String(err); }
  return info;
}

/* ───────────── 캘린더 ───────────── */

function calendar() { return CALENDAR_ID ? CalendarApp.getCalendarById(CALENDAR_ID) : CalendarApp.getDefaultCalendar(); }
function reqTag(id) { return '[req:' + id + ']'; }

/** 출동 시작 → 종일 일정. techEmail 이 있으면 참석자로 초대해 기사 본인 캘린더에도 표시 */
function createDispatchEvent(d) {
  // 제목: [배관세정] 주소 · 평형 · 시간대  /  설명: 전체 항목
  var ex = splitExtras(d.extras);
  var w = parseWish(d.wish);
  var title = '[배관세정] ' + [d.name, d.addr, ex.size ? ex.size.replace(/\(.*$/, '') : '', w.start ? substrTime(d.wish) : ''].filter(String).join(' · ');
  var desc = [
    '주소: ' + (d.addr || '-'),
    '연락처: ' + (d.phone || '-'),
    '시공 일시: ' + (d.wish || '-'),
    '평형·가격: ' + (ex.size || '-'),
    ex.rest ? '메모/항목: ' + ex.rest : '',
    '담당 기사: ' + (d.tech2 ? '정 ' : '') + (d.tech || '-') + (d.techPhone ? ' (' + d.techPhone + ')' : '') + (d.tech2 ? ' · 부 ' + d.tech2 + (d.techPhone2 ? ' (' + d.techPhone2 + ')' : '') : ''),   // v19: 2인 1조 정·부
    d.submittedAt ? '접수 시각: ' + d.submittedAt : '',
    '',
    '(배관세정 앱 · 출동 시작 시 자동 등록)',
    d.reqId ? reqTag(d.reqId) : '',   // 완료 시 이 태그로 일정을 찾아 삭제
  ].filter(function (x, i, a) { return x !== '' || (i > 0 && a[i - 1] !== ''); }).join('\n');
  // 희망 방문 "2026-09-15" → 그 날짜 종일 일정, "2026-09-15 11:00~13:00" → 그 시간대 일정, 그 외 → 오늘 종일 일정
  var w = parseWish(d.wish);
  var opt = { description: desc, location: d.addr || '' };
  var guests = [d.techEmail, d.techEmail2].filter(function (e) { return e && /@/.test(e); });   // v19: 정·부 둘 다 초대
  if (guests.length) { opt.guests = guests.join(','); opt.sendInvites = true; }
  if (w.start && w.end) calendar().createEvent(title, w.start, w.end, opt);
  else calendar().createAllDayEvent(title, w.date || new Date(), opt);
  // 신청 목록 시트의 상태·담당 기사 갱신 (행이 없으면 만들지 않음)
  if (REQUEST_SHEET_ENABLED && d.reqId) { try { patchRequestRow(d.reqId, { '상태': '접수완료', '담당 기사': (d.tech || '') + (d.tech2 ? ' · ' + d.tech2 : '') }); } catch (e) { /* 무시 */ } }   // v15: 접수 시점에 일정을 만들므로 상태는 '접수완료' (출동중은 앱이 request_sync 로 갱신)
}
function substrTime(wish) { var m = /\d{4}-\d{2}-\d{2}\s+(.+)$/.exec(String(wish || '')); return m ? m[1] : ''; }
/** "평형·가격: 25평형(300,000원) · 메모: …" → { size, rest } */
function splitExtras(extras) {
  var size = '', rest = [];
  String(extras || '').split(' · ').forEach(function (p) {
    p = p.trim(); if (!p) return;
    var m = /^평형·가격:\s*(.+)$/.exec(p);
    if (m) size = m[1].trim(); else rest.push(p);
  });
  return { size: size, rest: rest.join(' · ') };
}

/** "2026-09-15", "2026-09-15 11:00~13:00", "2026-09-15 11:00" 을 날짜/시각으로. 형식이 다르면 모두 null */
function parseWish(wish) {
  var m = /^(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}):(\d{2})(?:\s*[~\-–]\s*(\d{1,2}):(\d{2}))?)?/.exec(String(wish || '').trim());
  if (!m) return {};
  var date = new Date(m[1] + 'T00:00:00+09:00');
  if (!m[2]) return { date: date };
  var start = new Date(m[1] + 'T' + pad2(m[2]) + ':' + m[3] + ':00+09:00');
  var end = m[4] ? new Date(m[1] + 'T' + pad2(m[4]) + ':' + m[5] + ':00+09:00') : new Date(start.getTime() + 2 * 3600000);
  if (end <= start) end = new Date(start.getTime() + 2 * 3600000);
  return { date: date, start: start, end: end };
}
function pad2(n) { return ('0' + n).slice(-2); }

/** 시공 완료 → 출동 일정 삭제(태그 우선, 없으면 제목의 주소로). 삭제 개수 반환 */
function removeDispatchEvents(d) {
  var cal = calendar(), now = new Date();
  var from = new Date(now.getTime() - 183 * 86400000), to = new Date(now.getTime() + 365 * 86400000);
  var tag = d.reqId ? reqTag(d.reqId) : '', addr = String(d.addr || '').trim();
  var found = [];
  if (tag) found = cal.getEvents(from, to, { search: tag }).filter(function (ev) { return (ev.getDescription() || '').indexOf(tag) >= 0; });
  if (!found.length && addr) {
    found = cal.getEvents(from, to, { search: addr }).filter(function (ev) {
      var t = ev.getTitle() || ''; return (t.indexOf('[배관세정]') === 0 || t.indexOf('[배관세척]') === 0) && t.indexOf(addr) >= 0;
    });
  }
  found.forEach(function (ev) { ev.deleteEvent(); });
  return found.length;
}

/* ───────────── 리포트 (드라이브 + 시트) ───────────── */

function reportFolder() {
  if (REPORT_FOLDER_ID) return DriveApp.getFolderById(REPORT_FOLDER_ID);
  var it = DriveApp.getRootFolder().getFoldersByName(REPORT_FOLDER_NAME);
  return it.hasNext() ? it.next() : DriveApp.getRootFolder().createFolder(REPORT_FOLDER_NAME);
}
function subFolder(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function reportSheet() {
  var ss;
  if (REPORT_SHEET_ID) ss = SpreadsheetApp.openById(REPORT_SHEET_ID);
  else {
    var root = reportFolder(), it = root.getFilesByName(REPORT_SHEET_NAME);
    if (it.hasNext()) ss = SpreadsheetApp.openById(it.next().getId());
    else {
      ss = SpreadsheetApp.create(REPORT_SHEET_NAME);
      DriveApp.getFileById(ss.getId()).moveTo(root);
    }
  }
  var sh = ss.getSheets()[0];
  if (sh.getLastRow() === 0) {
    sh.appendRow(SHEET_HEADERS);
    sh.getRange(1, 1, 1, SHEET_HEADERS.length).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else {
    // 옛 양식(3번째 열 '신청자') 이면 그 열을 통째로 지우고 제목줄을 새 양식으로
    var head = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
    if (head[2] === '신청자') { sh.deleteColumn(3); head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0]; }
    if (head.join('|') !== SHEET_HEADERS.join('|')) {   // 열이 늘어난 경우(v12: 신청 ID)도 제목줄만 다시 씀
      sh.getRange(1, 1, 1, SHEET_HEADERS.length).setValues([SHEET_HEADERS]).setFontWeight('bold');
    }
  }
  return ss;
}

/* ───────────── 신청 목록 시트 ───────────── */

function requestSheet() {
  var ss;
  if (REQUEST_SHEET_ID) ss = SpreadsheetApp.openById(REQUEST_SHEET_ID);
  else {
    var root = reportFolder(), it = root.getFilesByName(REQUEST_SHEET_NAME);
    if (it.hasNext()) ss = SpreadsheetApp.openById(it.next().getId());
    else { ss = SpreadsheetApp.create(REQUEST_SHEET_NAME); DriveApp.getFileById(ss.getId()).moveTo(root); }
  }
  var sh = ss.getSheets()[0];
  if (sh.getLastRow() === 0) {
    sh.appendRow(REQUEST_HEADERS);
    sh.getRange(1, 1, 1, REQUEST_HEADERS.length).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.hideColumns(1);   // 신청 ID 는 앱이 행을 찾는 열쇠 — 숨겨 두고 지우지 말 것
  }
  return ss;
}
/** 시트에서 첫 열(신청 ID) 이 id 인 행 번호. 없으면 0 */
function findRowById(sh, id) {
  if (!id) return 0;
  var last = sh.getLastRow(); if (last < 2) return 0;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}
/** 앱 신청 한 건 → 시트 한 행 값 */
function requestRowValues(r) {
  var ex = splitExtras(r.extras);
  return [r.id, r.submitted_at || '', r.status || '', r.addr || '', r.phone || '', r.wish || '',
    ex.size, ex.rest, r.assignee || '', r.source === 'form' ? '구글 폼' : r.source === 'web' ? '앱 신청' : '수동 추가',
    r.report_url || '', Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm')];
}
function upsertRequestRow(sh, r) {
  var row = findRowById(sh, r.id);
  if (r.deleted || r.status === '완료') { if (row) { sh.deleteRow(row); return 'deleted'; } return 'skipped'; }   // 삭제·완료 → 신청 목록에서 행을 없앰 (완료 건은 시공 기록 시트에)
  var vals = requestRowValues(r);
  if (row) sh.getRange(row, 1, 1, vals.length).setValues([vals]);
  else sh.appendRow(vals);
  return row ? 'updated' : 'added';
}
/** 일부 열만 갱신 (예: 출동 시작 → 상태·담당 기사). 행이 없으면 아무것도 안 함 */
function patchRequestRow(id, patch) {
  var sh = requestSheet().getSheets()[0];
  var row = findRowById(sh, id); if (!row) return false;
  Object.keys(patch).forEach(function (k) {
    var c = REQUEST_HEADERS.indexOf(k); if (c >= 0) sh.getRange(row, c + 1).setValue(patch[k]);
  });
  sh.getRange(row, REQUEST_HEADERS.indexOf('수정 시각') + 1).setValue(Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm'));
  return true;
}
/**
 * type:'request_sync' — 앱이 신청 접수·수정·삭제 때 보냄. d.rows = [{ id, submitted_at, status, addr, phone, wish, extras, assignee, source, report_url, deleted, notify }]
 * notify:true (v17) 이면 신규 신청 알림 메일도 보냄 (앱 #/apply 접수 · 폼 apps-script.gs)
 * 같은 id 행이 있으면 갱신, 없으면 추가, deleted 면 행 삭제. 관리자 "시트 동기화" 는 전체 목록을 한꺼번에 보냄
 */
function handleRequestSync(d) {
  var rows = d.rows || (d.row ? [d.row] : []);
  if (!rows.length) throw new Error('rows 가 비어 있습니다');
  var added = 0, updated = 0, deleted = 0, sheetUrl = '';
  // 삭제는 뒤에서부터 처리해야 행 번호가 밀리지 않음 → 삭제 건을 먼저 모아 행 번호 내림차순으로
  var dels = rows.filter(function (r) { return r && r.id && (r.deleted || r.status === '완료'); }), ups = rows.filter(function (r) { return r && r.id && !r.deleted && r.status !== '완료'; });
  if (REQUEST_SHEET_ENABLED) {   // v21: 기본 꺼짐 — 시트 없이 메일만
    var sh = requestSheet().getSheets()[0]; sheetUrl = sh.getParent().getUrl();
    ups.forEach(function (r) { if (upsertRequestRow(sh, r) === 'added') added++; else updated++; });
    dels.map(function (r) { return findRowById(sh, r.id); }).filter(Boolean).sort(function (a, b) { return b - a; })
      .forEach(function (row) { sh.deleteRow(row); deleted++; });
  }
  // v17: 신규 신청 알림 — notify:true 인 신규 행만, 같은 신청 id 는 한 번만(6시간 캐시). 메일 실패는 시트 반영에 영향 없음
  var notified = 0, mailError = null;
  ups.filter(function (r) { return r.notify && r.status === '신규'; }).forEach(function (r) {
    try { if (sendNewRequestMail(r) === 'sent') notified++; } catch (err) { mailError = String(err); }
  });
  var out = { ok: true, added: added, updated: updated, deleted: deleted, notified: notified, sheetUrl: sheetUrl, requestSheet: REQUEST_SHEET_ENABLED };
  if (mailError) out.mailError = mailError;
  return out;
}

/**
 * type:'report' — 앱이 시공 결과를 보냄.
 * d = { reqId, date, addr, tech, techPhone, clientPhone, completionYear, material, memo,
 *       s_dirty, s_clean, h_dirty, h_clean, photos: { s_dirty: 'data:image/jpeg;base64,…', … } }
 * 반환: { ok, folderUrl, pdfUrl, sheetUrl, mail, calendarRemoved }
 */
function handleReport(d) {
  var results = systemResults(d);
  if (!results.length) throw new Error('수도·난방 중 시공한 계통을 하나 이상 켜 주세요');
  var date = d.date || Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
  var safeAddr = String(d.addr || '주소없음').replace(/[\\\/:*?"<>|]/g, ' ').trim();

  // 1. 폴더: 리포트 폴더 / YYYY-MM / 주소_YYYYMMDD
  var monthFolder = subFolder(reportFolder(), date.slice(0, 7));
  var jobName = safeAddr + '_' + date.replace(/-/g, '');
  var jobFolder = subFolder(monthFolder, jobName);
  var stamp = Utilities.formatDate(new Date(), 'Asia/Seoul', 'HHmmss');

  // 2. 사진 저장 (앱에서 압축된 JPEG data URL)
  var photoLabels = { s_dirty: '수도_세정전_녹물', s_clean: '수도_세정후', h_dirty: '난방_세정전_녹물', h_clean: '난방_세정후' };
  var photoUrls = {};
  var photos = d.photos || {};
  Object.keys(photoLabels).forEach(function (k) {
    var dataUrl = photos[k]; if (!dataUrl) return;
    var m = /^data:(image\/\w+);base64,(.+)$/.exec(dataUrl); if (!m) return;
    var ext = m[1] === 'image/png' ? 'png' : 'jpg';
    var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], photoLabels[k] + '_' + stamp + '.' + ext);
    photoUrls[k] = jobFolder.createFile(blob).getUrl();
  });

  // 3. 결과 리포트 PDF
  var html = reportHtml(d, results, photos);
  var pdf = Utilities.newBlob(html, 'text/html', 'report.html').getAs('application/pdf')
    .setName('배관세정_결과리포트_' + safeAddr + '_' + date + '.pdf');
  var pdfFile = jobFolder.createFile(pdf);

  // 4. 시트에 한 줄
  var ss = reportSheet();
  var s = results.filter(function (r) { return r.key === 's'; })[0], h = results.filter(function (r) { return r.key === 'h'; })[0];
  ss.getSheets()[0].appendRow([
    date, d.addr || '', d.clientPhone || '', d.tech || '', d.techPhone || '',
    s ? cell(s.dirty) : '', s ? cell(s.clean) : '', s ? s.compare : '',
    h ? cell(h.dirty) : '', h ? cell(h.clean) : '', h ? h.compare : '',
    d.completionYear || '', d.material || '', d.memo || '',
    jobFolder.getUrl(), pdfFile.getUrl(), Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm'), d.reqId || '', cell(num(d.price)),
  ]);

  // 5. 완료 메일 + 출동 일정 삭제 + 신청 목록 상태 (실패해도 리포트는 이미 저장됨)
  var out = { ok: true, folderUrl: jobFolder.getUrl(), pdfUrl: pdfFile.getUrl(), sheetUrl: ss.getUrl(), photos: photoUrls };
  try { out.mail = sendCompleteMail(d, out); } catch (err) { out.mailError = String(err); }
  try { out.calendarRemoved = removeDispatchEvents(d); } catch (err2) { out.calendarError = String(err2); }
  if (REQUEST_SHEET_ENABLED && d.reqId) { try { var qs = requestSheet().getSheets()[0], qr = findRowById(qs, d.reqId); if (qr) qs.deleteRow(qr); } catch (err3) { /* 무시 */ } }   // 완료 → 신청 목록에서 제거
  return out;
}

/**
 * type:'report_update' — 관리자가 완료 기록의 결과값을 수정. d 는 report 와 같은 값 + folderUrl (사진은 보내지 않음)
 * 시공 기록 시트에서 신청 ID(없으면 리포트 폴더 URL) 로 행을 찾아 갱신하고, 폴더의 기존 사진으로 PDF 를 다시 만든 뒤 옛 PDF 는 휴지통으로
 */
function handleReportUpdate(d) {
  var results = systemResults(d);
  if (!results.length) throw new Error('수도·난방 중 시공한 계통을 하나 이상 켜 주세요');
  var ss = reportSheet(), sh = ss.getSheets()[0];
  var last = sh.getLastRow(), row = 0;
  var cId = SHEET_HEADERS.indexOf('신청 ID') + 1, cFolder = SHEET_HEADERS.indexOf('리포트 폴더') + 1, cPdf = SHEET_HEADERS.indexOf('리포트 PDF') + 1;
  if (last >= 2) {
    var data = sh.getRange(2, 1, last - 1, SHEET_HEADERS.length).getValues();
    for (var i = 0; i < data.length && !row; i++) {
      if (d.reqId && String(data[i][cId - 1]) === String(d.reqId)) row = i + 2;
      else if (d.folderUrl && String(data[i][cFolder - 1]) === String(d.folderUrl)) row = i + 2;
    }
  }
  var folderUrl = row ? String(sh.getRange(row, cFolder).getValue()) : (d.folderUrl || '');
  var fm = /folders\/([\w-]+)/.exec(folderUrl);
  if (!fm) throw new Error('리포트 폴더를 찾지 못했습니다' + (row ? '' : ' (시트에 해당 행이 없음)'));
  var jobFolder = DriveApp.getFolderById(fm[1]);

  // 폴더의 기존 사진을 다시 읽어 PDF 재생성
  var photoLabels = { s_dirty: '수도_세정전_녹물', s_clean: '수도_세정후', h_dirty: '난방_세정전_녹물', h_clean: '난방_세정후' };
  var photos = {};
  var files = jobFolder.getFiles();
  while (files.hasNext()) {
    var f = files.next(), n = f.getName();
    Object.keys(photoLabels).forEach(function (k) {
      if (n.indexOf(photoLabels[k] + '_') === 0 && !photos[k]) {
        var b = f.getBlob(); photos[k] = 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
      }
    });
  }
  var date = d.date || Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd');
  var safeAddr = String(d.addr || '주소없음').replace(/[\\\/:*?"<>|]/g, ' ').trim();
  var html = reportHtml(d, results, photos);
  var pdf = Utilities.newBlob(html, 'text/html', 'report.html').getAs('application/pdf')
    .setName('배관세정_결과리포트_' + safeAddr + '_' + date + '.pdf');
  // 옛 PDF 휴지통 → 새 PDF 저장
  var olds = jobFolder.getFiles();
  while (olds.hasNext()) { var o = olds.next(); if (o.getName().indexOf('배관세정_결과리포트_') === 0) o.setTrashed(true); }
  var pdfFile = jobFolder.createFile(pdf);

  // 시트 행 갱신 (없으면 추가)
  var s = results.filter(function (r) { return r.key === 's'; })[0], h = results.filter(function (r) { return r.key === 'h'; })[0];
  var vals = [date, d.addr || '', d.clientPhone || '', d.tech || '', d.techPhone || '',
    s ? cell(s.dirty) : '', s ? cell(s.clean) : '', s ? s.compare : '', h ? cell(h.dirty) : '', h ? cell(h.clean) : '', h ? h.compare : '',
    d.completionYear || '', d.material || '', d.memo || '',
    jobFolder.getUrl(), pdfFile.getUrl(), Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm') + ' (수정)', d.reqId || '', cell(num(d.price))];
  if (row) sh.getRange(row, 1, 1, vals.length).setValues([vals]); else sh.appendRow(vals);
  if (REQUEST_SHEET_ENABLED && d.reqId) { try { patchRequestRow(d.reqId, { '리포트 폴더': jobFolder.getUrl(), '담당 기사': d.tech || '' }); } catch (e) { /* 무시 */ } }
  return { ok: true, folderUrl: jobFolder.getUrl(), pdfUrl: pdfFile.getUrl(), sheetUrl: ss.getUrl(), row: row || 'appended', photos: Object.keys(photos) };
}

/* ───────────── 탁도 기준 (앱 src/lib/domain.ts 와 동일 — 등급·배수·판정 문구 없음) ───────────── */

var SUPPLY_LIMIT = 0.5, HEATING_LIMIT = 10;
function num(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isNaN(n) ? null : n; }
function cell(v) { return v === null || v === undefined ? '' : v; }   // 시트 칸: 미측정은 빈 칸
function compareToLimit(clean, limit) {
  if (clean < limit) return { pass: true, compare: '기준 미만' };
  if (clean === limit) return { pass: true, compare: '기준과 동일' };
  return { pass: false, compare: '기준 초과' };
}
/** 계통별 결과. v18: 탁도·사진은 선택 — d.systems("s,h", 앱이 "시공함"으로 켠 계통)에 있으면 값이 없어도 계통을 넣고(dirty/clean null, compare '미측정'),
 *  systems 가 없는 옛 요청은 예전처럼 두 값이 모두 있는 계통만 */
function systemResults(d) {
  var out = [];
  var sys = String(d.systems || '').split(',').map(function (x) { return x.trim(); }).filter(String);
  var sd = num(d.s_dirty), sc = num(d.s_clean), hd = num(d.h_dirty), hc = num(d.h_clean);
  function one(key, name, dirty, clean, limit, standard) {
    if (sys.indexOf(key) < 0 && (dirty === null || clean === null)) return;
    var c = clean !== null ? compareToLimit(clean, limit) : { pass: null, compare: '미측정' };
    out.push({ key: key, name: name, dirty: dirty, clean: clean, limit: limit, standard: standard, pass: c.pass, compare: c.compare });
  }
  one('s', '수도배관(급수)', sd, sc, SUPPLY_LIMIT, '수돗물 탁도 법정기준 ' + SUPPLY_LIMIT + ' NTU 이하');
  one('h', '난방배관', hd, hc, HEATING_LIMIT, '난방수 권장기준 ' + HEATING_LIMIT + ' NTU 이하');
  return out;
}

/* ───────────── 결과 리포트 HTML (PDF 변환용) ───────────── */

function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function fmtNtu(v) { return v === null || v === undefined ? '미측정' : Number(v).toLocaleString(undefined, { maximumFractionDigits: 3 }); }
function ntuCell(v) { return v === null || v === undefined ? '' : fmtNtu(v) + ' <span style="font-size:12px">NTU</span>'; }

function reportHtml(d, results, photos) {
  var next = d.date ? new Date(d.date + 'T00:00:00+09:00') : new Date();
  next.setFullYear(next.getFullYear() + 3);
  var nextStr = Utilities.formatDate(next, 'Asia/Seoul', 'yyyy년 M월');
  var rows = results.map(function (r) {
    var pd = photos[r.key + '_dirty'], pc = photos[r.key + '_clean'];
    return '' +
      '<div style="border:1.5px solid #D9E3EA;border-radius:12px;padding:14px 16px;margin:12px 0;page-break-inside:avoid">' +
        '<div style="font-weight:700;font-size:15px;color:#17456B;margin-bottom:8px">' + esc(r.name) + '</div>' +
        '<table style="width:100%;border-collapse:collapse;font-size:13px"><tr>' +
          '<td style="width:50%;padding:6px 8px;background:#F7EBD4;border-radius:8px 0 0 8px"><div style="font-size:11px;color:#8A5A12">청소 중 녹물 탁도</div><div style="font-size:20px;font-weight:700;color:#8A5A12">' + (r.dirty === null ? '<span style="font-size:14px;color:#B08A55">미측정</span>' : ntuCell(r.dirty)) + '</div></td>' +
          '<td style="width:50%;padding:6px 8px;background:#E1F0F9;border-radius:0 8px 8px 0"><div style="font-size:11px;color:#17456B">세정 후 탁도</div><div style="font-size:20px;font-weight:700;color:#17456B">' + (r.clean === null ? '<span style="font-size:14px;color:#6B8FA8">미측정</span>' : ntuCell(r.clean)) + '</div></td>' +
        '</tr></table>' +
        '<div style="margin-top:8px;font-size:13px;color:#4A5A66">기준: ' + esc(r.standard) + ' · <b style="color:' + (r.pass === null ? '#6B7A86' : r.pass ? '#22633A' : '#96382E') + '">' + esc(r.compare) + '</b></div>' +
        ((pd || pc) ? '<table style="width:100%;margin-top:10px;border-collapse:separate;border-spacing:8px 0"><tr>' +
          '<td style="width:50%;text-align:center;vertical-align:top">' + (pd ? '<img src="' + pd + '" style="max-width:100%;max-height:220px;border-radius:8px">' : '') + '<div style="font-size:11px;color:#8A5A12;margin-top:4px">세정 전 · 녹물</div></td>' +
          '<td style="width:50%;text-align:center;vertical-align:top">' + (pc ? '<img src="' + pc + '" style="max-width:100%;max-height:220px;border-radius:8px">' : '') + '<div style="font-size:11px;color:#17456B;margin-top:4px">세정 후</div></td>' +
        '</tr></table>' : '') +
      '</div>';
  }).join('');
  var info = [
    ['시공일', d.date], ['주소', d.addr], ['연락처', d.clientPhone],
    ['시공기사', [d.tech, d.techPhone].filter(String).join(' · ')],
    ['준공연도', d.completionYear], ['배관 재질', d.material], ['시공 금액', num(d.price) !== null ? Number(d.price).toLocaleString() + '원' : ''], ['비고', d.memo],
  ].filter(function (p) { return p[1]; }).map(function (p) {
    return '<tr><td style="padding:4px 8px 4px 0;color:#6B7A86;white-space:nowrap">' + esc(p[0]) + '</td><td style="padding:4px 0;color:#1B2A36">' + esc(p[1]) + '</td></tr>';
  }).join('');
  return '<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:"IBM Plex Sans KR","Noto Sans KR","Malgun Gothic",sans-serif;color:#1B2A36;margin:28px;font-size:13px}</style></head><body>' +
    '<div style="font-size:11.5px;letter-spacing:.06em;color:#3C90C0;font-weight:700">배관 세정 결과</div>' +
    '<div style="font-size:22px;font-weight:700;color:#17456B;margin:2px 0 10px">' + esc(d.addr || '') + '</div>' +
    '<table style="font-size:13px;border-collapse:collapse;margin-bottom:6px">' + info + '</table>' +
    rows +
    '<div style="margin-top:14px;padding:10px 12px;background:#F3F7FA;border-radius:10px;font-size:12.5px;color:#4A5A66">' +
      '수돗물 탁도 법정기준 ' + SUPPLY_LIMIT + ' NTU 이하 · 난방수 권장기준 ' + HEATING_LIMIT + ' NTU 이하. ' +
      '다음 점검 권장 시기: <b>' + esc(nextStr) + '</b> (시공 3년 후)</div>' +
    '<div style="margin-top:10px;font-size:11px;color:#8A97A2">배관세정 앱에서 자동 생성 · ' + Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd HH:mm') + '</div>' +
    '</body></html>';
}

/* ───────────── 메일 ───────────── */

/** 완료 알림 발송. 반환값: 'sent' | 'skipped: NOTIFY_EMAIL empty' */
function sendCompleteMail(d, links) {
  var to = NOTIFY_EMAIL;
  if (!to) return 'skipped: NOTIFY_EMAIL empty';
  var subject = '[시공 완료] ' + (d.addr || '');
  var lines = [
    '시공 완료', '',
    '주소: ' + (d.addr || '-'),
    '연락처: ' + (d.clientPhone || '-'),
    '시공기사: ' + nameWithPhone(d.tech, d.techPhone),
    '시공일: ' + (d.date || '-'),
  ];
  if (links && links.pdfUrl) lines = lines.concat(['', '결과 리포트: ' + links.pdfUrl, '사진 폴더: ' + links.folderUrl]);
  lines = lines.concat(['', '(배관세정 앱에서 자동 발송)']);
  MailApp.sendEmail(to, subject, lines.join('\n'));
  return 'sent';
}
/** v17: 신규 신청 알림. 반환값: 'sent' | 'skipped: NOTIFY_EMAIL empty' | 'skipped: already notified' */
function sendNewRequestMail(r) {
  var to = NOTIFY_EMAIL;
  if (!to) return 'skipped: NOTIFY_EMAIL empty';
  var cache = CacheService.getScriptCache(), key = 'notified:' + r.id;
  if (cache.get(key)) return 'skipped: already notified';
  var src = { web: '앱 신청', form: '구글 폼', manual: '수동 추가' }[r.source] || (r.source || '-');
  var subject = '[신규 신청] ' + (r.addr || '');
  var lines = [
    '새 세정 신청이 들어왔습니다', '',
    '주소: ' + (r.addr || '-'),
    '연락처: ' + (r.phone || '-'),
    '희망 일시: ' + (r.wish || '-'),
    '항목: ' + (r.extras || '-'),
    '접수 경로: ' + src,
    '접수 시각: ' + fmtDateTime(r.submitted_at),
    '', '신청 목록 열기: ' + APP_URL + '/#/requests',
    '', '(배관세정 앱에서 자동 발송)'];
  MailApp.sendEmail(to, subject, lines.join('\n'));
  cache.put(key, '1', 21600);
  return 'sent';
}
/** ISO 시각 → 'yyyy-MM-dd HH:mm' (서울). 형식이 아니면 그대로 */
function fmtDateTime(iso) {
  if (!iso) return '-';
  var d = new Date(iso); if (isNaN(d.getTime())) return String(iso);
  return Utilities.formatDate(d, 'Asia/Seoul', 'yyyy-MM-dd HH:mm');
}
function nameWithPhone(name, phone) {
  if (!name && !phone) return '-';
  return (name || '-') + (phone ? ' (' + phone + ')' : '');
}

function jsonOut(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/* ───────────── 편집기에서 직접 실행하는 설치·테스트 함수 ───────────── */

/** 처음 한 번: 권한 승인 + 리포트 폴더·시트 생성 */
function setupReports() {
  var f = reportFolder(), s = reportSheet();
  MailApp.getRemainingDailyQuota(); calendar().getName();
  Logger.log('리포트 폴더: ' + f.getUrl() + '\n시공 기록 시트: ' + s.getUrl() + '\n신청 목록 시트: ' + (REQUEST_SHEET_ENABLED ? requestSheet().getUrl() : '사용 안 함(v21)') + '\n권한 승인 완료 — 이제 "배포 → 새 배포"를 진행하세요');
}
/** 리포트 저장 테스트 — 드라이브 폴더 "테스트 주소_…" 와 시트 한 줄이 생김 (확인 후 삭제) */
function testReport() {
  var px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  var r = handleReport({ reqId: 'test-0000', date: Utilities.formatDate(new Date(), 'Asia/Seoul', 'yyyy-MM-dd'), addr: '테스트 주소 101동 1001호',
    tech: '테스트 기사', techPhone: '010-1111-2222', clientPhone: '010-0000-0000',
    completionYear: 1995, material: '아연도강관', memo: '테스트', s_dirty: 3, s_clean: 0.042, h_dirty: 31.5, h_clean: 2.4,
    photos: { s_dirty: px, s_clean: px } });
  Logger.log(JSON.stringify(r, null, 2));
}
function testEmail() {
  Logger.log(sendCompleteMail({ date: '2026-09-04', addr: '인덕원자이아파트 101동 1001호', tech: '테스트 기사', techPhone: '010-1111-2222',
    clientPhone: '010-0000-0000' }, null) + ' — 메일함을 확인하세요');
}
function testCalendar() {
  createDispatchEvent({ reqId: 'test-0000', name: '테스트', phone: '010-0000-0000', addr: '인덕원자이아파트 101동 1001호', wish: '', tech: '테스트 기사' });
  Logger.log('내 캘린더에 오늘 날짜 테스트 일정이 생겼는지 확인하세요 (testCalendarRemove 로 삭제)');
}
function testCalendarRemove() {
  Logger.log('삭제한 일정: ' + removeDispatchEvents({ reqId: 'test-0000', addr: '인덕원자이아파트 101동 1001호' }) + '개');
}
