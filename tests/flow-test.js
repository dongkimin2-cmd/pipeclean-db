// v7 목업 E2E(2026-11-06 48차: 시간대 정원 = 팀 수 · "중복" 표시 삭제 · 칸 안 팀 순 정렬 + 팀 배지 / 2026-10-28 47차: 기사별 요일 휴무·완료 건 주소 수정 추가 / 2026-10-25 45차: 출동 팀·자동 배정·2일 후 접수·기사 완료 건·단지 QR 추가 / 2026-10-12 41차): 홈 단지 카드 → 신청 3단계(당일 접수 불가), 기사 화면(내 일정·완료 목록), 관리자 기사 지정 → 기사 출동→리포트 저장→완료, 관리자 목록·설정, 휴가(전체 기사 기준), QR 꼬리표
import { chromium } from 'playwright';  // 사용: npm i -D playwright → VITE_MOCK=1 npx vite build && npx vite preview --port 4173 → node tests/flow-test.js http://localhost:4173
const base = process.argv[2];
(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, timezoneId: 'Asia/Seoul' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const out = {};
  // 0. 첫 화면 → 단지 카드 탭 → 신청 3단계(세대 → 일정 → 확인) → 목록에 카드 생김
  const shots = process.env.SHOTS ? process.env.SHOTS : null;   // SHOTS=디렉터리 로 주면 화면 캡처
  const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png`, fullPage: false }); };
  await page.goto(base + '/#/'); await page.waitForTimeout(500);
  out.homeButtons = [...await page.locator('.apt-card .an').allTextContents(), await page.textContent('.home-login')];
  await shot('01-home');
  await page.click('.apt-card >> nth=0'); await page.waitForTimeout(400);
  out.hashAfterHome = decodeURIComponent(page.url().split('#')[1]);
  out.applyTitle = await page.textContent('.apply-head h2');
  out.applyPrefix = await page.textContent('.aptlock .name');
  out.applyOptions = await page.locator('.opt').allTextContents();
  await page.click('button[type=submit]'); await page.waitForTimeout(200);
  out.applyErrEmpty = await page.textContent('.err').catch(() => null);
  await page.fill('.unitwrap input.dong', '103'); await page.fill('.unitwrap input.ho', '804');
  await page.type('.phonewrap input', '12345678');
  out.phoneMasked = await page.inputValue('.phonewrap input');
  await page.click('.opt:has-text("25평형")');
  await page.fill('textarea', '온수가 잘 안 나와요');
  await shot('02-apply-unit');
  await page.click('button[type=submit]'); await page.waitForTimeout(300);   // → 2단계 일정
  out.stepAfterUnit = await page.textContent('.step.on');
  await page.focus('input[type=date]'); await page.keyboard.type('2026'); out.dateAfterTyping = await page.inputValue('input[type=date]');
  const fmt = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  // 주말 → 접수 불가 안내 + 시간대 비활성화 (날짜 칩은 주말이 눌리지 않음 → 달력 칸으로 강제 입력)
  const sat = new Date(); sat.setDate(sat.getDate() + ((6 - sat.getDay() + 7) % 7 || 7));
  out.weekendChipDisabled = await page.locator(`.datestrip .day[aria-label="${fmt(sat)}"]`).isDisabled();
  await page.fill('input[type=date]', fmt(sat)); await page.waitForTimeout(300);
  out.weekendMsg = await page.textContent('.slot-closed').catch(() => null);
  out.weekendDisabled = await page.locator('input[name=time]:disabled').count();
  // 41차(v21) 당일 접수 불가 → 45차(v24) 2일 후부터: 오늘·내일 칩 선택 불가(.sameday), 달력 입력 최소값은 오늘+2일, 억지로 오늘을 넣어도 안내 + 시간대 비활성, 서버(목업)도 거절
  const today0 = fmt(new Date()), tomorrow0 = fmt(new Date(Date.now() + 86400000));
  out.sameDay = { chip: await page.locator(`.datestrip .day[aria-label="${today0}"]`).evaluate(b => ({ disabled: b.disabled, sameday: b.classList.contains('sameday') })),
    chipTomorrow: await page.locator(`.datestrip .day[aria-label="${tomorrow0}"]`).evaluate(b => ({ disabled: b.disabled, sameday: b.classList.contains('sameday') })),
    minIsDayAfter: (await page.getAttribute('input[type=date]', 'min')) === fmt(new Date(Date.now() + 2 * 86400000)),
    submitTomorrow: await page.evaluate(d => window.__mockApi.submitPublicRequest({ name: '', phone: '010-1212-3435', addr: '인덕원센트럴자이아파트 101동 102호', wish: d + ' 9:00~11:00', extras: '평형·가격: 25평형(300,000원)' }).then(() => 'accepted').catch(e => e.message), tomorrow0),
    api: await page.evaluate(d => window.__mockApi.getSlotStatus(d, '인덕원센트럴자이아파트').then(s => ({ same: s.same_day, closed: !!s.closed })), today0),
    submit: await page.evaluate(d => window.__mockApi.submitPublicRequest({ name: '', phone: '010-1212-3434', addr: '인덕원센트럴자이아파트 101동 101호', wish: d + ' 9:00~11:00', extras: '평형·가격: 25평형(300,000원)' }).then(() => 'accepted').catch(e => e.message), today0) };
  await page.fill('input[type=date]', today0); await page.waitForTimeout(400);
  out.sameDay.msg = new Date().getDay() % 6 ? await page.textContent('.slot-closed').catch(() => null) : '(주말 실행 — 주말 문구)'; out.sameDay.disabled = await page.locator('input[name=time]:disabled').count();
  // 평일(2일 뒤부터 첫 평일, 목업 공휴일 제외) → 시간대마다 '가능' 표시(정원 1건, v12) — 날짜 칩으로 선택
  const holEarly = await page.evaluate(() => window.__mockApi.listHolidays());
  const d = new Date(Date.now() + 86400000 * 2); while (d.getDay() === 0 || d.getDay() === 6 || holEarly[fmt(d)]) d.setDate(d.getDate() + 1);
  const ymd = fmt(d);
  await page.click(`.datestrip .day[aria-label="${ymd}"]`); await page.waitForTimeout(400);
  out.dateChipValue = await page.inputValue('input[type=date]');
  out.slotTagsBefore = await page.locator('.slot-tag').allTextContents();
  await page.click('.opt:has-text("12:00~14:00")');   // 21차: 시간대 3칸(9~11 · 12~14 · 15~17)
  out.sumbox = (await page.textContent('.sumbox').catch(() => null))?.replace(/\s+/g, ' ');
  await shot('03-apply-schedule');
  await page.click('button[type=submit]'); await page.waitForTimeout(300);   // → 3단계 확인
  out.confirmList = await page.locator('.confirm-list dd').allTextContents();
  await shot('04-apply-confirm');
  await page.click('button[type=submit]'); await page.waitForTimeout(400);
  out.applyDone = await page.textContent('.apply-done h2').catch(() => null);
  out.applySum = await page.locator('.apply-sum dd').allTextContents();
  out.applyExpectWish = ymd + ' 12:00~14:00';
  await shot('05-apply-done');
  // 신청 3단계 한 번에 진행하는 도우미 (단지는 유지된 상태)
  const applyUnit = async (dong, ho, phone, size) => {
    await page.fill('.unitwrap input.dong', dong); await page.fill('.unitwrap input.ho', ho); await page.fill('.phonewrap input', phone); await page.click(`.opt:has-text("${size}")`);
    await page.click('button[type=submit]'); await page.waitForTimeout(300);
  };
  // 두 번째 접수: 같은 날 12~14시는 이미 마감(정원 1건) → 15~17시로 접수 → 세 번째는 두 시간대 마감·비활성화(9~11시만 남음)
  await page.click('button:has-text("다른 세대 추가 접수")'); await page.waitForTimeout(200);
  await applyUnit('104', '101', '99998888', '30평형');
  await page.click(`.datestrip .day[aria-label="${ymd}"]`); await page.waitForTimeout(400);
  out.slotTagsAfterOne = await page.locator('.slot-tag').allTextContents();
  out.fullAfterOne = await page.locator('.opt.off input[name=time]:disabled').count();
  await page.click('.opt:has-text("15:00~17:00")'); await page.click('button[type=submit]'); await page.waitForTimeout(300); await page.click('button[type=submit]'); await page.waitForTimeout(400);
  out.applyDone2 = await page.textContent('.apply-done h2').catch(() => null);
  await page.click('button:has-text("다른 세대 추가 접수")'); await page.waitForTimeout(200);
  await applyUnit('105', '202', '77775555', '25평형');
  await page.click(`.datestrip .day[aria-label="${ymd}"]`); await page.waitForTimeout(400);
  out.slotTagsAfterTwo = await page.locator('.slot-tag').allTextContents();
  out.fullDisabled = await page.locator('.opt.off input[name=time]:disabled').count();
  out.fullOptText = await page.locator('.opt.off').first().textContent().catch(() => null);
  await page.click('.apply-head .linkbtn'); await page.waitForTimeout(200); await page.click('.apply-head .linkbtn'); await page.waitForTimeout(300);   // ‹ ‹ → 홈
  out.backHome = await page.locator('.apt-card, .home-login').count();
  await page.click('.home-login'); await page.waitForTimeout(300);
  out.loginHomeLink = await page.textContent('.apply-link .linkbtn');
  await shot('06-login');
  // 1. 비밀번호 보기 토글 → 기사(김성동) 로그인
  await page.fill('input[type=email]', 'kim@example.com'); await page.fill('input[type=password]', 'secret1');
  out.pwTypeBefore = await page.getAttribute('.pwwrap input', 'type');
  await page.click('.pweye');
  out.pwTypeAfter = await page.getAttribute('.pwwrap input', 'type');
  out.pweyeLabel = await page.textContent('.pweye');
  await page.click('.pweye');
  await page.click('button[type=submit]'); await page.waitForTimeout(500);
  out.afterLogin = await page.textContent('.userchip span');
  const todayYmd = fmt(new Date());
  const slotInfo = () => page.locator('.dslot.has').evaluateAll(bs => bs.map(b => b.closest('.dday').dataset.date.slice(5).replace(/^0/, '').replace('-0', '/').replace('-', '/') + ' | ' + b.querySelector('.t').textContent + ' | ' + b.querySelector('.s').textContent));
  // 월 단위 격자: 찾는 칸·날짜가 이번 달에 없으면 다음 달로 넘겨 찾음(최대 3달), 끝나면 이번 달로 복귀
  const gotoSlot = async () => { for (let i = 0; i < 3 && !(await page.locator('.dslot.has').count()); i++) { await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200); } };
  const gotoDay = async d => { for (let i = 0; i < 3 && !(await page.locator(`.dday[data-date="${d}"]`).count()); i++) { await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200); } };
  // 48차: "지난 일정" 묶음은 접힌 채 시작 — 검사들은 지난 건 칸도 보므로 격자가 뜰 때마다 펼침
  const expandPast = async () => { const b = page.locator('button.dgroup.past:not(.open)'); if (await b.count()) { await b.first().click(); await page.waitForTimeout(150); } };
  const backToThisWeek = async () => { if (await page.locator('.dnav .linkbtn').count()) { await page.click('.dnav .linkbtn'); await page.waitForTimeout(200); } else if (await page.locator('.dnav .dtag:has-text("다음 달")').count()) { await page.click('.dnav button[aria-label="이전 달"]'); await page.waitForTimeout(200); await expandPast(); } await expandPast(); };
  /** 그 날짜의 칸을 열어 세부 카드가 보이게 (달을 넘기면 열린 카드가 닫히므로 다시 엶) */
  const openAt = async d => { await gotoDay(d); if (!(await page.locator('.ddetail .req').count())) { await page.click(`.dday[data-date="${d}"] .dslot.has >> nth=0`); await page.waitForTimeout(250); } };
  const login = async email => { await page.click('.userchip button:has-text("로그아웃")'); await page.waitForTimeout(300); await page.click('.home-login'); await page.waitForTimeout(300);
    await page.fill('input[type=email]', email); await page.fill('input[type=password]', 'secret1'); await page.click('button[type=submit]'); await page.waitForTimeout(500); await expandPast(); };
  const tabs = () => page.locator('nav.tabbar button > span:last-child').allTextContents();
  const toastNow = () => page.textContent('.toast').then(x => x || null);
  const modalText = async () => await page.locator('.modal .sheet p').count() ? (await page.textContent('.modal .sheet p')).replace(/\s+/g, ' ') : null;
  const dmask = x => x == null ? x : x.replace(/\s+/g, ' ').replace(/\d+\/\d+\([월화수목금토일]\)/g, 'M/D(요)');
  const hol = await page.evaluate(() => window.__mockApi.listHolidays());   // 목업 공휴일(10/5 대체공휴일 등) — 격자에서 주말처럼 빠져야 함
  const weekday = n => { const d = new Date(Date.now() + 86400000 * n); while (d.getDay() === 0 || d.getDay() === 6 || hol[fmt(d)]) d.setDate(d.getDate() + 1); return fmt(d); };   // 오늘+n일 이후 첫 평일(공휴일 제외)

  // 1-1. 41차: 기사 화면 = 내 일정 · 완료 목록 (신청 목록 탭 없음 — #/requests 로 가도 내 일정). 관리자가 지정하기 전의 신규 건은 기사에게 보이지 않음(목업: 김성동에게 지정된 출동중 1건 + 완료 1건만)
  out.techTabs = await tabs();
  out.techWorkBefore = { slots: await slotInfo(), note: await page.textContent('.reqsum .note'), api: await page.evaluate(() => window.__mockApi.listRequests().then(L => L.map(r => r.status + ' ' + r.addr.slice(-9)).sort())) };
  await page.goto(base + '/#/requests'); await page.waitForTimeout(300); await expandPast();
  out.techNoRequests = { reqstat: await page.locator('.reqstat').count(), mywork: await page.locator('section.mywork').count(), addBtn: await page.locator('button:has-text("신청 추가")').count(), adminActs: await page.locator('.dslot.empty.addable').count(), dateBtn: (await page.locator('button.ddate.act').first().getAttribute('aria-label')).replace(/^\S+ /, '') };   // 42차: 기사 화면의 날짜 박스 = 내 휴가 등록(접수 중지·빈 칸 추가는 관리자만)
  out.techSelfAccept = await page.evaluate(() => window.__mockApi.setRequestStatus('q1', '접수완료', { lead: { id: 'u-kim', name: '김성동' } }).then(() => 'accepted').catch(e => e.message));   // 기사는 신규 건을 스스로 접수할 수 없음(서버 RLS 와 같은 규칙)

  // 1-2. 52차: 기사도 수동 신청 추가 — 내 일정 상단 "＋ 신청 추가"(정 = 나로 미리 채움, 상태 선택지에 신규 없음) / 빈 시간대 칸 → 그 날·시간대 폼. 본인이 정·부에 없으면 저장 거절(앱 + 목업 = 서버 RLS v28)
  await page.goto(base + '/#/work'); await page.waitForTimeout(400); await expandPast();
  out.techAddBtn = await page.locator('.reqsum button:has-text("신청 추가")').count();
  await page.click('.reqsum button:has-text("신청 추가")'); await page.waitForTimeout(300);
  out.techAddForm = { title: await page.textContent('form.narrow h3').then(x => x.replace(/\s+/g, ' ')), statusOpts: await page.locator('form.narrow select[aria-label="상태"] option').allTextContents(),
    status: await page.inputValue('form.narrow select[aria-label="상태"]'), lead: await page.locator('form.narrow select[aria-label="정 기사"] option:checked').textContent(), note: await page.textContent('form.narrow .techself, form.narrow p.note:has-text("내 일정")').catch(() => null) };
  // 정을 민동기로 바꾸고 나(김성동)를 빼면 경고 + 저장 거절
  const minOpt = await page.locator('form.narrow select[aria-label="정 기사"] option:has-text("민동기")').getAttribute('value');
  await page.selectOption('form.narrow select[aria-label="정 기사"]', minOpt); await page.waitForTimeout(150);
  const tAdd = weekday(12);
  await page.fill('form.narrow input[aria-label="주소 직접 입력"]', '평촌동 52-1 기사추가빌라 301호'); await page.type('form.narrow .phonewrap input', '52005201'); await page.fill('form.narrow input[aria-label="시공 날짜 직접 입력"]', tAdd); await page.click('form.narrow label.opt:has(input[name=dtime][value="12:00~14:00"])');
  out.techAddGuard = { warn: await page.textContent('form.narrow .techself').catch(() => null) };
  await page.click('form.narrow button:has-text("저장")'); await page.waitForTimeout(300); out.techAddGuard.toast = await toastNow();
  out.techAddGuard.stillOpen = await page.locator('form.narrow').count();
  // 부에 나를 넣으면 저장됨(정 민동기 · 부 김성동) → 내 일정에 바로 보임
  const kimOpt = await page.locator('form.narrow select[aria-label="부 기사"] option:has-text("김성동")').getAttribute('value');
  await page.selectOption('form.narrow select[aria-label="부 기사"]', kimOpt); await page.waitForTimeout(150);
  out.techAddSaved = { noteAfter: await page.textContent('form.narrow p.note:has-text("내 일정")').catch(() => null) };
  await page.click('form.narrow button:has-text("저장")'); await page.waitForTimeout(600); out.techAddSaved.toast = await toastNow();
  await expandPast(); await gotoDay(tAdd);
  out.techAddSaved.cell = await page.locator(`.dday[data-date="${tAdd}"] .dslot.has`).allTextContents().then(a => a.map(x => x.replace(/\s+/g, ' ')));
  out.techAddSaved.api = await page.evaluate(() => window.__mockApi.listRequests().then(L => L.filter(r => r.phone === '010-5200-5201').map(r => [r.status, r.source, r.assignee_name, r.assignee2_name, r.created_by])));
  // 빈 시간대 칸 → 그 날·시간대로 미리 채워진 폼(정 = 나) → 저장
  const tAdd2 = weekday(13);
  await gotoDay(tAdd2); const addCell52 = page.locator(`.dday[data-date="${tAdd2}"] .dslot.empty.addable`).first();
  out.techAddCell = { label: await addCell52.getAttribute('aria-label'), title: await addCell52.getAttribute('title') };
  await addCell52.click(); await page.waitForTimeout(300);
  out.techAddCell.form = { title: await page.textContent(`.dday[data-date="${tAdd2}"] form.narrow h3`).then(x => x.replace(/\s+/g, ' ')), date: await page.inputValue('form.narrow input[type=date]'), time: await page.inputValue('form.narrow input[name=dtime]:checked'), lead: await page.locator('form.narrow select[aria-label="정 기사"] option:checked').textContent() };
  await page.fill('form.narrow input[aria-label="주소 직접 입력"]', '평촌동 52-2 기사추가빌라 302호'); await page.type('form.narrow .phonewrap input', '52005202');
  await page.click('form.narrow button:has-text("저장")'); await page.waitForTimeout(600); out.techAddCell.toast = await toastNow();
  out.techAddCell.cell = await page.locator(`.dday[data-date="${tAdd2}"] .dslot.has`).allTextContents().then(a => a.map(x => x.replace(/\s+/g, ' ')));
  out.techAddCell.api = await page.evaluate(() => window.__mockApi.listRequests().then(L => L.filter(r => r.phone === '010-5200-5202').map(r => [r.status, r.assignee_name, r.assignee2_name, r.wish.slice(11)])));
  // 목업 API 직접: 본인 없이 추가 → 거절(서버 RLS v28 과 같은 규칙)
  out.techAddDenied = await page.evaluate(() => window.__mockApi.createRequest({ name: '', phone: '010-5200-5203', addr: 'x', wish: '2026-12-30 9:00~11:00', extras: '' }).then(() => 'created').catch(e => e.message));
  out.techAddDenied2 = await page.evaluate(() => window.__mockApi.createRequest({ name: '', phone: '010-5200-5204', addr: 'x', wish: '2026-12-30 9:00~11:00', extras: '' }, { status: '접수완료', assignee_id: 'u-min', assignee_name: '민동기', assignee2_id: null, assignee2_name: null }).then(() => 'created').catch(e => e.message));
  // 정리(뒤 검사의 건수·격자에 영향 없게)
  await page.evaluate(() => window.__mockApi.listRequests().then(L => Promise.all(L.filter(r => r.phone.startsWith('010-5200-')).map(r => window.__mockApi.deleteRequest(r.id)))));
  await page.click('button:has-text("새로고침")'); await page.waitForTimeout(400);

  // 2. 관리자 로그인 → 신청 목록(41차: 관리자 전용) → 신규 건에 기사 지정(정 김성동 · 부 민동기) → 접수완료
  await login('admin@example.com');
  out.adminTabs = await tabs();
  // 20차: 날짜 행(월/일·요일) + 시간대 격자 — 시공 있는 칸(.dslot.has) 을 누르면 그 날 아래 세부 카드. 빈 평일도 행으로(주말·공휴일 제외), 한 화면 = 한 달(이번 달은 오늘부터) ‹ ›
  out.newCardsBefore = await page.locator('.dslot.has.st-신규, .dnoslot.st-신규').count();
  out.reqRows = await slotInfo();   // 지난 일정(9/21·9/22 목업) → 오늘부터 이달 말까지 순
  out.reqRange = await page.textContent('.dnav .drange'); out.reqNoSort = await page.locator('.toolbar select[aria-label="정렬"]').count();
  out.reqWait = await page.textContent('.reqsum .waitcnt').catch(() => null);   // 41차: "기사 지정 대기 N건"
  out.gridDays = await page.locator('.dday[data-date]').evaluateAll(ds => ds.map(d => d.dataset.date));
  // 20차: 한 화면 = 한 달의 평일(주말·공휴일 제외). 이번 달은 오늘부터(지난 날짜는 행 없음 — 지난 미완료 건만 "지난 일정" 묶음)
  const monthDays = (y, m, from) => { const a = []; for (let d = new Date(y, m, 1); d.getMonth() === m; d.setDate(d.getDate() + 1)) { const s = fmt(d); if (s >= from && d.getDay() % 6 && !hol[s]) a.push(s); } return a; };
  const now = new Date();
  const expectDays = monthDays(now.getFullYear(), now.getMonth(), todayYmd);
  out.gridWeekdayOnly = JSON.stringify(out.gridDays.filter(d => d >= todayYmd)) === JSON.stringify(expectDays);
  out.gridPastHidden = (await page.locator('.dday[data-date]:not(.past)').evaluateAll(ds => ds.map(d => d.dataset.date))).every(d => d >= todayYmd);   // 오늘 이전 날짜 행은 "지난 일정" 묶음(.past, 미완료 건 있는 날만) 안에만
  out.gridHolidayHidden = { holidays: Object.keys(hol).filter(h => h >= todayYmd && h.slice(0, 7) === todayYmd.slice(0, 7)), shownHoliday: out.gridDays.filter(d => hol[d]).length };
  out.gridPast = await page.locator('.dgroup.past').textContent().catch(() => null); out.gridFreeDays = await page.locator('.dday.free').count();
  // 48차: 지난 일정 묶음은 접힌 채 시작(버튼 "펼치기 ▾", 지난 행 0) → 누르면 펼침(행 > 0, "접기 ▴") → 다시 누르면 접힘 → 검사 계속을 위해 펼쳐 둠
  await page.goto(base + '/#/settings'); await page.waitForTimeout(300); await page.goto(base + '/#/requests'); await page.waitForTimeout(400);
  out.pastFold = { btn: await page.textContent('button.dgroup.past'), rows: await page.locator('.dday.past').count(), open: await page.locator('button.dgroup.past.open').count() };
  await page.click('button.dgroup.past'); await page.waitForTimeout(150);
  out.pastUnfold = { btn: await page.textContent('button.dgroup.past'), rows: await page.locator('.dday.past').count(), open: await page.locator('button.dgroup.past.open').count() };
  await page.click('button.dgroup.past'); await page.waitForTimeout(150);
  out.pastRefold = await page.locator('.dday.past').count();
  await expandPast();
  await page.click('.dslot.has.st-신규 >> nth=0'); await page.waitForTimeout(250);   // 첫 신규 칸 열기 → 세부 카드
  out.webCard = await page.locator('.req.st-신규').first().evaluate(c => ({ title: c.querySelector('.rname').textContent, hasNameEl: !!c.querySelector('.raddr'), meta: [...c.querySelectorAll('.rmeta')].map(m => m.textContent.replace(/\s+/g, ' ')), wish: c.querySelector('.pill.wish')?.textContent ?? '' }));
  out.cardWishHasDow = /^희망 \d{4}-\d{2}-\d{2}\([일월화수목금토]\) \d{1,2}:\d{2}~\d{1,2}:\d{2}$/.test(out.webCard.wish);   // 카드 희망 일시에 요일 표시
  // 41차: 신규 카드 = [기사 지정] [내가 접수] 지도 · 수정 · 삭제. "기사 지정" → 정(선택 안 됨)·부 패널 → 정을 안 고르면 안내 → 정 김성동 · 부 민동기 → 접수 확정
  out.newCardBtns = await page.locator('.req.st-신규 .racts').first().locator('button, a').allTextContents();
  await page.click('.req.st-신규 >> text=기사 지정'); await page.waitForTimeout(300);
  out.acceptPanel = { note: (await page.textContent('.acceptpanel .note')).slice(0, 30), lead: await page.locator('.acceptpanel select[aria-label="정 기사"] option:checked').textContent(), leadOpts: await page.locator('.acceptpanel select[aria-label="정 기사"] option').allTextContents(), subOpts: await page.locator('.acceptpanel select[aria-label="부 기사"] option').allTextContents() };
  await page.click('.acceptpanel button:has-text("접수 확정")'); await page.waitForTimeout(200); out.assignNoLead = await toastNow();
  await page.selectOption('.acceptpanel select[aria-label="정 기사"]', 'u-kim'); await page.waitForTimeout(100);
  out.acceptSubOpts = await page.locator('.acceptpanel select[aria-label="부 기사"] option').allTextContents();   // 정(김성동)은 부 목록에서 빠짐
  await page.selectOption('.acceptpanel select[aria-label="부 기사"]', 'u-min'); await shot('07-admin-assign');
  await page.click('.acceptpanel button:has-text("접수 확정")'); await page.waitForTimeout(400);
  out.assignToast = await toastNow();
  out.newCardsAfter = await page.locator('.dslot.has.st-신규, .dnoslot.st-신규').count();
  out.assignedCard = { pill: await page.textContent('.ddetail .req .pill'), btns: await page.locator('.ddetail .req .racts').locator('button, a').allTextContents(), panel: await page.locator('.acceptpanel').count() };
  // 기사 변경(접수완료 건): 패널에 현재 팀 → 부를 비워 저장 → 다시 부 민동기로
  await page.click('.ddetail .req >> text=기사 변경'); await page.waitForTimeout(300);
  out.changePanel = { lead: await page.inputValue('.acceptpanel select[aria-label="정 기사"]'), sub: await page.inputValue('.acceptpanel select[aria-label="부 기사"]'), btn: await page.textContent('.acceptpanel .acts .btn:not(.ghost)') };
  await page.selectOption('.acceptpanel select[aria-label="부 기사"]', ''); await page.click('.acceptpanel button:has-text("기사 변경 저장")'); await page.waitForTimeout(400);
  out.changeSaved = { toast: await toastNow(), pill: await page.textContent('.ddetail .req .pill') };
  await page.click('.ddetail .req >> text=기사 변경'); await page.waitForTimeout(300);
  await page.selectOption('.acceptpanel select[aria-label="부 기사"]', 'u-min'); await page.click('.acceptpanel button:has-text("기사 변경 저장")'); await page.waitForTimeout(400);
  out.changeBack = await page.textContent('.ddetail .req .pill');
  // 41차: 관리자도 출동 — 다른 신규 건(ymd 의 마지막 칸)에서 "내가 접수" → 정 = 나로 채워진 패널 → 접수 확정 → 관리자 '내 일정' 탭에 표시 → "배정 취소" 로 신청 목록에 되돌림
  await gotoDay(ymd);
  await page.locator(`.dday[data-date="${ymd}"] .dslot.has.st-신규`).last().click(); await page.waitForTimeout(250);
  await page.click('.ddetail .req >> text=내가 접수'); await page.waitForTimeout(300);
  out.selfPanel = { lead: await page.locator('.acceptpanel select[aria-label="정 기사"] option:checked').textContent(), sub: await page.locator('.acceptpanel select[aria-label="부 기사"] option:checked').textContent() };
  await page.click('.acceptpanel button:has-text("접수 확정")'); await page.waitForTimeout(400);
  out.selfToast = await toastNow();
  await backToThisWeek();
  await page.click('nav.tabbar button:has-text("내 일정")'); await page.waitForTimeout(400); await expandPast();
  out.adminWork = { hash: page.url().split('#')[1], note: await page.textContent('.reqsum .note'), badge: await page.locator('nav.tabbar button:has-text("내 일정") .badge').textContent().catch(() => null) };
  await openAt(ymd);
  out.adminWork.slots = await page.locator(`.dday[data-date="${ymd}"] .dslot.has`).evaluateAll(bs => bs.map(b => b.querySelector('.t').textContent + ' | ' + b.querySelector('.s').textContent));
  out.adminWork.card = { pill: await page.textContent('.ddetail .req .pill'), btns: await page.locator('.ddetail .req .racts').locator('button, a').allTextContents() };
  await shot('10b-admin-mywork');
  await page.click('.ddetail .req >> text=배정 취소'); await page.waitForTimeout(200);
  out.adminRelease = { confirm: await modalText() };
  await page.click('.modal .sheet button:has-text("되돌리기")'); await page.waitForTimeout(400);
  out.adminRelease.toast = await toastNow(); out.adminRelease.left = await page.locator('.dslot.has').count(); out.adminRelease.note = await page.textContent('.reqsum .note');
  await backToThisWeek();
  await page.click('nav.tabbar button:has-text("신청 목록")'); await page.waitForTimeout(300); await expandPast();
  out.newCardsAfterRelease = await page.evaluate(() => window.__mockApi.listRequests().then(L => L.filter(r => r.status === '신규').length));

  // 3. 기사(김성동) 로그인 → 내 일정(41차: 신청 목록과 같은 날짜 격자, 내게 지정된 접수완료·출동중 건만) → [출동 · 작업 전 체크] 13개 → 출동중 → [완료 · 작업 후 체크] 15개 → 작업 리포트
  await login('kim@example.com');
  out.workRows = await slotInfo();   // 지난 일정 묶음: 목업 출동중 건(9/21) + 방금 지정받은 건(9/22 접수완료)
  out.workNote = await page.textContent('.reqsum .note');
  out.workGrid = { nav: await page.locator('.dnav').count(), first: await page.locator('main section.mywork').evaluate(s => s.firstElementChild.className), past: await page.locator('.dgroup.past').textContent().catch(() => null), freeDays: await page.locator('.dday.free').count() > 0, adminActs: await page.locator('.dslot.empty.addable').count(), badge: await page.locator('nav.tabbar button:has-text("내 일정") .badge').textContent().catch(() => null) };
  out.workNoSort = await page.locator('.toolbar select[aria-label="정렬"]').count(); out.workCardsBeforeOpen = await page.locator('.req').count();
  // 24차: 같은 날 여러 건은 시간대 순(9 → 12 → 15시) — 격자에서는 시간대 칸 순서. 15·9·12 순으로 넣고 그 날 행의 칸 순서 확인 후 정리
  const sortDay = weekday(20); const sortIds = [];
  for (const [t, ho] of [['15:00~17:00', '901'], ['9:00~11:00', '902'], ['12:00~14:00', '903']]) {
    const id = await page.evaluate(async ([w, h]) => { const r = await window.__mockApi.createRequest({ name: '', phone: '010-1111-2222', addr: `인덕원센트럴자이아파트 909동 ${h}호`, wish: w, extras: '' }, { status: '접수완료', assignee_id: 'u-kim', assignee_name: '김성동', assignee2_id: null, assignee2_name: null }); return r.id; }   /* 52차: 기사 로그인 상태라 정 = 본인을 insert 때 같이(서버 RLS v28 과 같은 규칙) */, [sortDay + ' ' + t, ho]);
    sortIds.push(id);
  }
  await page.waitForTimeout(400); await gotoDay(sortDay);
  out.workTimeOrder = await page.locator(`.dday[data-date="${sortDay}"] .dslot.has`).evaluateAll(bs => bs.map(b => /(\d+호)/.exec(b.getAttribute('aria-label'))[1]));   // 기대 902호(9시) → 903호(12시) → 901호(15시)
  for (const id of sortIds) await page.evaluate(id => window.__mockApi.deleteRequest(id), id);
  await page.waitForTimeout(300); await backToThisWeek();
  await page.click('.dslot.has.st-접수완료 >> nth=0'); await page.waitForTimeout(250);
  out.workCards = await page.locator('.req').count(); out.workPill = await page.textContent('.req >> nth=0 >> .pill'); out.workWishLabel = await page.textContent('.req >> nth=0 >> .pill.wish');
  out.workBtns = await page.locator('.ddetail .req .racts').locator('button, a').allTextContents(); await shot('08-tech-work');
  // 시공 일정 수정 → 격자의 날짜 행·카드 알약 갱신
  //  48차: 기사도 신청 목록과 같은 전체 수정 폼(form.narrow — 주소·연락처·평형·일정·메모·상태·정부 기사)
  await page.click('.req >> nth=0 >> button:has-text("수정")'); await page.waitForTimeout(300);
  out.workEditForm = { title: await page.textContent('.ddetail form.narrow h3'), fields: await page.locator('.ddetail form.narrow input.dong, .ddetail form.narrow .phonewrap input, .ddetail form.narrow input[type=date], .ddetail form.narrow textarea, .ddetail form.narrow select[aria-label="상태"], .ddetail form.narrow select[aria-label="정 기사"]').count() };   // 제목 "신청 수정" · 입력칸 6
  const editDate = weekday(10);   // 오늘+10일 이후 첫 평일(주말이면 격자 칸이 아니라 묶음에 들어감)
  await page.fill('.ddetail form.narrow input[type=date]', editDate); await page.fill('.ddetail form.narrow textarea', '고객 요청으로 오후 변경'); await page.click('.ddetail form.narrow label.opt:has(input[name=time][value="15:00~17:00"])');
  await page.click('.ddetail form.narrow button:has-text("저장")'); await page.waitForTimeout(400); await openAt(editDate);
  out.workWishAfterEdit = (await page.textContent('.req >> nth=0 >> .pill.wish')).replace(editDate, 'EDIT-DATE').replace(/\([일월화수목금토]\)/, '(요)'); out.workMovedTo = await page.locator(`.dday[data-date="${editDate}"] .dslot.has`).evaluateAll(bs => bs.map(b => b.querySelector('.t').textContent + ' | ' + b.querySelector('.s').textContent));
  out.workMemoAfterEdit = await page.locator('.req >> nth=0 >> .rmeta').textContent().then(x => x.replace(/\s+/g, ' '));
  // 오늘 건 강조: 일정을 오늘로 바꾸면 오늘 행(.dday.today)의 칸으로 옮겨짐
  await page.click('.req >> nth=0 >> button:has-text("수정")'); await page.waitForTimeout(300);
  const todayStr = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  await page.fill('.ddetail form.narrow input[type=date]', todayStr); await page.click('.ddetail form.narrow button:has-text("저장")'); await page.waitForTimeout(400); await backToThisWeek();
  if (new Date().getDay() % 6 && !hol[todayStr]) await openAt(todayStr); else if (!(await page.locator('.ddetail .req').count())) { await page.click('.dnoslot.dated >> nth=0'); await page.waitForTimeout(250); }   // 주말·공휴일에 실행하면 오늘 건은 격자 대신 "주말·공휴일 접수" 묶음에 들어감
  out.workTodayRows = await page.locator('.dday.today .dslot.has').count(); out.workTodayBox = await page.textContent('.dday.today .ddate em').catch(() => null); await shot('08-3-work-today');
  out.workToolbar = await page.locator('.toolbar').count(); out.workPlaceholder = await page.getAttribute('.toolbar input.search', 'placeholder');
  await page.fill('.toolbar input.search', '없는동'); await page.waitForTimeout(200); out.workSearchNone = await page.locator('.dslot.has').count();
  await page.fill('.toolbar input.search', ''); await page.waitForTimeout(200);
  await page.click('.req.st-접수완료 >> text=출동 · 작업 전 체크'); await page.waitForTimeout(300);
  out.chkPreTitle = await page.textContent('.chk-sheet .chk-head b'); out.chkPreItems = await page.locator('.chk-item').count();
  out.chkPreBtnBefore = await page.locator('.chk-foot .btn:not(.ghost)').evaluate(b => ({ text: b.textContent, disabled: b.disabled }));
  await shot('08-2-checklist-pre');
  for (const it of await page.locator('.chk-item').all()) await it.click();
  out.chkPreBtnAfter = await page.locator('.chk-foot .btn:not(.ghost)').evaluate(b => ({ text: b.textContent, disabled: b.disabled }));
  out.chkPreCount = await page.textContent('.chk-count');
  await page.click('.chk-foot .btn:not(.ghost)'); await page.waitForTimeout(400);
  out.workPillAfterPre = await page.textContent('.req.st-출동중 >> .pill');   // 열린 카드(방금 출동 시작한 건)
  await page.click('.req.st-출동중 >> text=완료 · 작업 후 체크'); await page.waitForTimeout(300);
  out.chkPostTitle = await page.textContent('.chk-sheet .chk-head b'); out.chkPostItems = await page.locator('.chk-item').count();
  for (const it of await page.locator('.chk-item').all()) await it.click();
  out.chkPostBtn = await page.textContent('.chk-foot .btn:not(.ghost)');
  await page.click('.chk-foot .btn:not(.ghost)'); await page.waitForTimeout(400);
  out.addr = await page.inputValue('.form-card input[placeholder^="예:"]');
  out.addrPlaceholder = await page.getAttribute('.form-card input[placeholder^="예:"]', 'placeholder');
  out.builtYearRo = await page.inputValue('.form-card input[title^="설정 탭"]'); out.yearInputs = await page.locator('.form-card input[type=number][placeholder^="예: 1"]').count();   // 준공연도 입력란 없음, 단지 정보로 채움
  await page.locator('.sys').nth(1).locator('input[type=checkbox]').uncheck();
  const inputs = page.locator('.sys').nth(0).locator('input[type=number]');
  await inputs.nth(0).fill('45'); await inputs.nth(1).fill('0.31');
  out.sysline = (await page.textContent('.sysline')).replace(/\s+/g, ' '); await shot('09-record-form');
  out.photoLabels = await page.locator('.sys').nth(0).locator('.ph label, .ph .lbl, .ph').allTextContents().then(a => a.map(s => s.replace(/\s+/g, ' ').slice(0, 40)));
  // 4. 21차: 탁도·사진은 선택 — 라벨 "(선택)" + 안내 줄. 세정 후 탁도를 지우고(미측정) 사진은 1장만 붙여도 저장됨
  // 29차: 받은 금액 — 신청 가격(300,000)으로 미리 채워짐 → 할인가 250,000 으로 고침 → 완료 기록·매출에 반영
  out.pricePrefilled = await page.inputValue('.form-card input[aria-label="받은 금액"]');   // 29차: 선택 — 비어 있고 placeholder 가 신청 가격
  out.pricePlaceholder = await page.getAttribute('.form-card input[aria-label="받은 금액"]', 'placeholder');
  await page.click('.discbtns .opt:has-text("후기 작성")'); await page.click('.discbtns .opt:has-text("QR 신청")'); await page.waitForTimeout(150);
  out.priceAuto = await page.inputValue('.form-card input[aria-label="받은 금액"]');   // 320,000 − 20,000 = 300,000 (51차: 후기 작성 −10,000 · QR −10,000)
  await page.click('.discbtns .opt:has-text("QR 신청")'); await page.waitForTimeout(100);   // QR 끔 → 300,000
  out.priceAuto2 = await page.inputValue('.form-card input[aria-label="받은 금액"]');
  await page.fill('.form-card input[aria-label="받은 금액"]', '250000'); await page.waitForTimeout(150);   // 직접 입력이 우선
  out.priceNote = await page.locator('.form-card .note:has-text("매출 집계")').textContent().catch(() => null);
  out.optionalNote = await page.locator('.form-card .note').last().textContent();
  out.ntuLabels = await page.locator('.sys').nth(0).locator('.ntu label').allTextContents().then(a => a.map(x => x.replace(/\s+/g, ' ')));
  await inputs.nth(1).fill(''); await page.waitForTimeout(150);
  out.syslineAfterClear = await page.locator('.sysline').count();   // 두 값이 다 있어야 기준 비교 줄
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const files = page.locator('.sys').nth(0).locator('input[type=file]');
  await files.nth(0).setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: png }); await page.waitForTimeout(400);
  out.photos = await page.locator('.sys .ph img').count();

  await page.click('text=시공 완료 · 리포트 저장'); await page.waitForTimeout(800);
  out.toastSaved = await page.textContent('.toast').catch(() => null);
  out.hash = page.url().split('#')[1];
  out.recordPrice = await page.evaluate(() => window.__mockApi.listRequests().then(L => L.filter(r => r.status === '완료').map(r => [r.addr.slice(-9), r.record?.price ?? null, r.record?.memo ?? ''])));   // 메모 끝에 "할인: 후기 작성 −10,000원"(51차) 
  await expandPast();
  out.workCardsAfter = await page.locator('.dslot.has').count();   // 남은 건 = 목업 출동중 1건
  // 3-0. 41차: 완료 목록 탭 — 내가 정·부로 완료한 건만(방금 완료한 건 + 목업 완료 건). 행을 누르면 세부, 검색(함께 간 기사)·시공 월
  await page.click('nav.tabbar button:has-text("완료 목록")'); await page.waitForTimeout(400);
  const mdToday = `${new Date().getMonth() + 1}/${new Date().getDate()}`;
  out.myDone = { hash: page.url().split('#')[1], head: await page.textContent('.mydone .stats-head p'),
    rows: await page.locator('.mydone .wjob').evaluateAll(js => js.map(j => j.querySelector('.waddr').firstChild.textContent + ' | ' + j.querySelector('.waddr small').textContent)),
    firstIsToday: (await page.locator('.mydone .wjob .wdate b').first().textContent()) === mdToday, months: (await page.locator('.mydone select[aria-label="시공 월"] option').count()) };
  await page.click('.mydone .wjob >> nth=0 >> .wrow'); await page.waitForTimeout(200);
  out.myDoneDetail = await page.locator('.mydone .mydetail').evaluate(d => { const o = {}; d.querySelectorAll('dt').forEach(t => { o[t.textContent] = t.nextElementSibling.textContent; }); delete o['시공일']; delete o['완료 처리']; o.links = [...d.querySelectorAll('.racts a')].map(a => a.textContent); o.editBtns = d.querySelectorAll('button').length; return o; });
  await shot('08-4-mydone');
  await page.fill('.mydone input[aria-label="완료 검색"]', '민동기'); await page.waitForTimeout(250); out.myDoneSearchSub = await page.locator('.mydone .wjob').count();
  await page.fill('.mydone input[aria-label="완료 검색"]', '없는검색어'); await page.waitForTimeout(250); out.myDoneSearchNone = await page.textContent('.mydone .empty b').catch(() => null);
  await page.fill('.mydone input[aria-label="완료 검색"]', ''); await page.waitForTimeout(200);
  // 다른 기사가 완료한 건은 보이지 않음
  const otherDone = await page.evaluate(async () => { const A = window.__mockApi; window.__mockLogin('admin'); /* 52차: 다른 기사의 건은 기사 계정으로 못 넣으므로(RLS v28) 관리자로 잠깐 */ const r = await A.createRequest({ name: '', phone: '010-2323-0000', addr: '인덕원센트럴자이아파트 606동 606호', wish: '2026-09-01 9:00~11:00', extras: '' }); await A.updateRequest(r.id, { status: '완료', assignee_id: 'u-min', assignee_name: '민동기' }); window.__mockLogin('kim'); return r.id; });
  await page.waitForTimeout(400); out.myDoneOnlyMine = await page.locator('.mydone .wjob').count();
  await page.evaluate(id => window.__mockApi.deleteRequest(id), otherDone);
  // 3-0-1. 보류 — 내게(부로) 지정된 건을 관리자에게 되돌림 → 내 일정에서 빠짐
  const holdId = await page.evaluate(async d => { const A = window.__mockApi; const r = await A.createRequest({ name: '', phone: '010-6666-0000', addr: '인덕원센트럴자이아파트 808동 808호', wish: d + ' 9:00~11:00', extras: '' }, { status: '접수완료', assignee_id: 'u-min', assignee_name: '민동기', assignee2_id: 'u-kim', assignee2_name: '김성동' }) /* 52차: 부 = 본인을 insert 때 같이 */; return r.id; }, sortDay);
  await page.click('nav.tabbar button:has-text("내 일정")'); await page.waitForTimeout(400); await expandPast(); await openAt(sortDay);
  out.holdCard = { pill: await page.textContent('.ddetail .req .pill'), btn: await page.locator('.ddetail .req .racts button').last().textContent() };
  await page.locator('.ddetail .req .racts button').last().click(); await page.waitForTimeout(200);
  out.holdConfirm = await modalText();
  await page.click('.modal .sheet button:has-text("되돌리기")'); await page.waitForTimeout(400);
  out.holdDone = { toast: await toastNow(), slots: await page.locator(`.dday[data-date="${sortDay}"] .dslot.has`).count(), visible: await page.evaluate(id => window.__mockApi.listRequests().then(L => L.some(r => r.id === id)), holdId) };
  await page.evaluate(id => window.__mockApi.deleteRequest(id), holdId); await page.waitForTimeout(200); await backToThisWeek();
  // 3-0-2. 42차: 내 일정의 날짜 박스를 누르면 그 날을 내 휴가로 등록·취소(하루 단위). 그 날 지정된 일정이 있으면 확인창에 안내. 기간 휴가의 하루만 취소하면 앞·뒤로 나뉨
  const tvA = weekday(15), tvB = (() => { const d = new Date(tvA + 'T00:00:00'); do { d.setDate(d.getDate() + 1); } while (d.getDay() % 6 === 0 || hol[fmt(d)]); return fmt(d); })(), tvC = (() => { const d = new Date(tvB + 'T00:00:00'); do { d.setDate(d.getDate() + 1); } while (d.getDay() % 6 === 0 || hol[fmt(d)]); return fmt(d); })();
  const myVacs = () => page.evaluate(() => window.__mockApi.listVacations().then(l => l.filter(v => v.tech_id === 'u-kim').map(v => v.start_day + '~' + v.end_day).sort()));
  const tvJob = await page.evaluate(async d => { const A = window.__mockApi; const r = await A.createRequest({ name: '', phone: '010-7878-0000', addr: '인덕원센트럴자이아파트 707동 707호', wish: d + ' 12:00~14:00', extras: '' }, { status: '접수완료', assignee_id: 'u-kim', assignee_name: '김성동', assignee2_id: null, assignee2_name: null }); return r.id; }, tvA);   // 52차: 정 = 본인을 insert 때 같이
  await page.waitForTimeout(400); await gotoDay(tvA);
  const tvBtn = d => `.dday[data-date="${d}"] button.ddate.act`;
  out.vacTap = { hint: (await page.textContent('.mywork .vachint')).slice(0, 34), label: (await page.getAttribute(tvBtn(tvA), 'aria-label')).replace(/^\S+ /, ''), title: await page.getAttribute(tvBtn(tvA), 'title') };
  await page.click(tvBtn(tvA)); await page.waitForTimeout(200);
  out.vacTap.confirm = dmask(await modalText()); out.vacTap.yes = await page.textContent('.modal .sheet .btn.danger');
  await page.click('.modal .sheet button:has-text("취소")'); await page.waitForTimeout(200); out.vacTap.afterCancel = await myVacs();
  await page.click(tvBtn(tvA)); await page.waitForTimeout(200); await page.click('.modal .sheet .btn.danger'); await page.waitForTimeout(400);
  out.vacTap.toast = dmask(await toastNow()); out.vacTap.saved = (await myVacs()).length === 1 && (await myVacs())[0] === tvA + '~' + tvA;
  out.vacTap.row = await page.locator(`.dday[data-date="${tvA}"]`).evaluate(el => ({ myvac: el.classList.contains('myvac'), mark: el.querySelector('.ddate em.vac')?.textContent ?? null, label: el.querySelector('button.ddate').getAttribute('aria-label').replace(/^\S+ /, ''), slots: el.querySelectorAll('.dslot.has').length }));
  out.vacTap.others = await page.locator('.dday.myvac').count();   // 그 날 한 줄만
  if (shots) { await page.locator(`.dday[data-date="${tvA}"]`).scrollIntoViewIfNeeded(); await shot('08-5-work-vacation-tap'); }
  await page.waitForTimeout(1800);
  await page.click(tvBtn(tvA)); await page.waitForTimeout(200);
  out.vacTap.cancelConfirm = dmask(await modalText()); await page.click('.modal .sheet .btn.danger'); await page.waitForTimeout(400);
  out.vacTap.cancelled = { toast: dmask(await toastNow()), left: await myVacs(), myvac: await page.locator('.dday.myvac').count() };
  // 기간 휴가(A~C, 내 정보에서 넣은 것과 같은 모양)의 가운데 날(B)만 취소 → A 와 C 로 나뉨
  await page.evaluate(([a, c]) => window.__mockApi.addVacation({ tech_id: 'u-kim', start_day: a, end_day: c, note: '여행' }), [tvA, tvC]);
  await page.click('button:has-text("새로고침")'); await page.waitForTimeout(500); await expandPast(); await gotoDay(tvB);
  out.vacTapRange = { marked: await page.locator('.dday.myvac').count() };
  await page.waitForTimeout(1800);
  await page.click(tvBtn(tvB)); await page.waitForTimeout(200);
  out.vacTapRange.confirm = dmask(await modalText()); await page.click('.modal .sheet .btn.danger'); await page.waitForTimeout(500);
  const tvBm = fmt(new Date(new Date(tvB + 'T00:00:00').getTime() - 86400000)), tvBp = fmt(new Date(new Date(tvB + 'T00:00:00').getTime() + 86400000)); out.vacTapRange.split = JSON.stringify(await myVacs()) === JSON.stringify([tvA + '~' + tvBm, tvBp + '~' + tvC].sort()); /* 51차: 앞 조각 = A~(B 전날), 뒤 조각 = (B 다음날)~C — A 가 금요일이면 주말이 앞 조각에 포함됨 */ out.vacTapRange.markedAfter = await page.locator('.dday.myvac').count();
  await page.evaluate(id => Promise.all([window.__mockApi.deleteRequest(id), window.__mockApi.listVacations().then(l => Promise.all(l.map(v => window.__mockApi.removeVacation(v.id))))]), tvJob);
  await page.click('button:has-text("새로고침")'); await page.waitForTimeout(500); await expandPast(); out.vacTapRange.cleaned = (await myVacs()).length + await page.locator('.dday.myvac').count(); await backToThisWeek();
  // 3-1. 기사 내 정보: 출동 중인 건이 남아 있으면 수정 불가 안내
  await page.click('.userchip button:has-text("내 정보")'); await page.waitForTimeout(300);
  out.techMeBusy = await page.textContent('.acct-busy .bk').catch(() => null); out.techMeForm = await page.locator('.acctform').count();
  // 32차 → 41차(v21): 내 휴가 — 출동 가능 기사는 단지 구분 없이 승인된 계정 전체(목업: 관리자·김성동·민동기 3명) → 한 명 휴가(2명 남음)는 접수에 영향 없음(확인창 없이 등록) → 삭제로 원복
  const vd = new Date(Date.now() + 86400000 * 23); while (vd.getDay() === 0 || vd.getDay() === 6 || hol[fmt(vd)]) vd.setDate(vd.getDate() + 1);
  const vacYmd = fmt(vd), APT = '인덕원센트럴자이아파트';
  out.vacCard = { title: await page.textContent('.vaccard h3'), empty: await page.textContent('.vaccard .vacedit > .note').catch(() => null) };
  await page.click('.vaccard button:has-text("휴가 등록")'); await page.waitForTimeout(200); out.vacNoDate = await toastNow();
  await page.fill('.vaccard input[aria-label="휴가 시작일"]', vacYmd); await page.fill('.vaccard input[aria-label="휴가 메모"]', '가족 여행');
  await page.click('.vaccard button:has-text("휴가 등록")'); await page.waitForTimeout(400);
  out.vacConfirm = dmask(await modalText());   // 기대 null — 2명이 남으므로 접수가 막히지 않음
  if (out.vacConfirm) { await page.click('.modal .sheet button:has-text("등록")'); await page.waitForTimeout(400); }
  out.vacToast = dmask(await toastNow());
  out.vacRows = await page.locator('.vaccard .vacrow .vinfo').evaluateAll(rs => rs.map(r => r.textContent.replace(/\s+/g, ' ').replace(/\d+\/\d+\([월화수목금]\)/g, 'M/D(요)')));
  out.vacStatus = await page.evaluate(([d, a]) => Promise.all([window.__mockApi.getSlotStatus(d, a), window.__mockApi.getSlotStatus(d, '')]).then(([x, n]) => ({ closed: x.closed, short: x.short_staff, noApt: n.closed })), [vacYmd, APT]);
  if (shots) { await page.locator('.vaccard').scrollIntoViewIfNeeded(); await shot('06b-my-vacation'); }
  await page.waitForTimeout(2100);
  await page.fill('.vaccard input[aria-label="휴가 시작일"]', vacYmd); await page.click('.vaccard button:has-text("휴가 등록")'); await page.waitForTimeout(200);
  out.vacOverlap = await toastNow();   // 겹치는 날짜는 다시 못 넣음
  out.vacOtherDenied = await page.evaluate(d => window.__mockApi.addVacation({ tech_id: 'u-min', start_day: d, end_day: d, note: '' }).then(() => 'saved').catch(e => e.message), vacYmd);   // 기사는 남의 휴가를 못 넣음(서버 RLS 와 같은 규칙)
  await page.click('.vaccard .vacrow button:has-text("삭제")'); await page.waitForTimeout(200); await page.click('.modal .sheet button:has-text("삭제")'); await page.waitForTimeout(400);
  out.vacAfterDelete = { rows: await page.locator('.vaccard .vacrow').count(), closed: await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(x => x.closed), [vacYmd, APT]) };
  // 7. 관리자 로그인 → 필터·수정 버튼
  await login('admin@example.com');
  // 33차: 요약 카드 3칸(접수 = 예약중 + 완료 · 예약중 · 완료, 숫자만 — 상태 필터 없음) + 달 넘기기가 화면 맨 위(격자 안에는 없음)
  out.adminFilters = await page.locator('.reqstat > div').evaluateAll(bs => bs.map(b => b.querySelector('small').textContent + ':' + b.querySelector('b').textContent));
  out.adminSumOk = await page.evaluate(() => { const n = [...document.querySelectorAll('.reqstat b')].map(b => Number(b.textContent)); return n.length === 3 && n[0] === n[1] + n[2]; });
  out.oldFilterGone = await page.locator('.statfilter, .stat.four').count();
  out.topNav = await page.evaluate(() => { const sec = document.querySelector('main > section');   /* 41차: 관리자 화면에도 시공 결과 입력 폼이 (숨긴 채) 있으므로 main 의 직접 자식 section 만 */ const navs = document.querySelectorAll('.dnav'); return { count: navs.length, first: sec.firstElementChild.className, inGrid: document.querySelectorAll('.dgrid .dnav').length, aboveCards: !!(navs[0].compareDocumentPosition(document.querySelector('.reqstat')) & Node.DOCUMENT_POSITION_FOLLOWING), label: navs[0].querySelector('.drange').textContent }; });
  // 행 목록(상태) + 첫 행을 열어 세부 카드 버튼 확인
  // 칸 목록(상태) + 첫 칸을 열어 세부 카드 버튼 확인 (열린 칸 .on → 그 날 .ddetail 의 버튼)
  const cardInfo = async () => page.locator('.dslot.has').evaluateAll(cs => cs.map(c => { const d = c.classList.contains('on') ? c.closest('.dday').querySelector('.ddetail') : null; return { st: [...c.classList].find(k => k.startsWith('st-')), edit: !!d && [...d.querySelectorAll('.req button,.req a')].map(b => b.textContent.trim()) }; }));
  await expandPast();
  if (await page.locator('.dslot.has').count()) { await page.click('.dslot.has >> nth=0'); await page.waitForTimeout(250); }
  out.adminProgressCards = await cardInfo(); await shot('10-admin-requests');
  // 48차: 펼치기/접기 때 화면이 튀지 않음 — 지난 건 세부 카드가 위에 열린 채 아래 칸을 누르면(위 카드가 접혀 내용이 올라옴) 누른 칸이 화면에서 같은 자리에 남음
  {
    const anchor = page.locator('.dday:not(.past) .dslot.has').first();
    if (await anchor.count() && await page.locator('.dday.past .ddetail').count()) {
      await anchor.scrollIntoViewIfNeeded(); await page.waitForTimeout(200);
      const before = await anchor.evaluate(b => Math.round(b.getBoundingClientRect().top));
      const detailH = await page.locator('.dday.past .ddetail').evaluate(d => Math.round(d.getBoundingClientRect().height));
      await anchor.click(); await page.waitForTimeout(400);
      const after = await anchor.evaluate(b => Math.round(b.getBoundingClientRect().top));
      out.keepPos = { before, after, moved: Math.abs(after - before) <= 2, closedAboveH: detailH, pastDetailLeft: await page.locator('.dday.past .ddetail').count(), opened: await anchor.evaluate(b => b.classList.contains('on')) };
      await anchor.click(); await page.waitForTimeout(200);   // 원복(닫기)
    } else out.keepPos = 'skip';
  }
  if (await page.locator('.dslot.has.on').count()) { await page.click('.dslot.has.on'); await page.waitForTimeout(150); }
  // 검색 · 단지 · 정렬
  await page.fill('.toolbar input.search', '103동'); await page.waitForTimeout(200); await gotoSlot();
  out.searchCount = await page.locator('.dslot.has').count(); out.searchFirst = (await page.locator('.dslot.has').first().getAttribute('aria-label')).split(' ').slice(1, -1).join(' ');
  await page.fill('.toolbar input.search', '1234'); await page.waitForTimeout(200); out.searchPhone = await page.locator('.dslot.has').count();
  await page.fill('.toolbar input.search', ''); await page.waitForTimeout(200); await backToThisWeek();
  out.aptOptions = await page.locator('.toolbar select[aria-label="단지"] option').allTextContents();
  out.adminSlots = await slotInfo();   // 격자는 날짜순 고정(정렬 select 없음)
  // 달 넘기기: › → 다음 달 평일 전부(공휴일 제외) · 이전 기간 안내 · 이번 달로
  out.gridThisMonth = await page.textContent('.dnav .drange b');
  await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200);
  const nm = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  out.gridNext = { range: await page.textContent('.dnav .drange b'), expectRange: `${nm.getFullYear()}년 ${nm.getMonth() + 1}월`, days: await page.locator('.dday[data-date]').evaluateAll(ds => ds.map(d => d.dataset.date)), expect: monthDays(nm.getFullYear(), nm.getMonth(), '0'), tag: await page.textContent('.dnav .dtag').catch(() => null), hint: await page.textContent('.dhint').catch(() => null), prevOn: !(await page.locator('.dnav button[aria-label="이전 달"]').isDisabled()) };
  await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200);
  await page.click('.dnav .linkbtn:has-text("이번 달로")'); await page.waitForTimeout(200); out.gridBack = await page.textContent('.dnav .drange b');
  out.completedHidden = await page.locator('.dslot.has.st-완료, .dnoslot.st-완료').count();   // 완료 건은 앱에 표시 안 함
  
  // 33차: 상태 필터가 없어져 신규 칸(.st-신규)을 직접 찾아 엶 — 신규 접수 건은 다음 달(오늘+2일 평일)에 있을 수 있음
  for (let i = 0; i < 3 && !(await page.locator('.dslot.has.st-신규').count()); i++) { await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200); }
  if (await page.locator('.dslot.has.st-신규').count()) { await page.click('.dslot.has.st-신규 >> nth=0'); await page.waitForTimeout(250); }
  out.newCardsAdmin = (await cardInfo()).filter(c => c.st === 'st-신규');
  // 신규 건이 없으면 수동 추가 후 수정 버튼 확인
  if (out.newCardsAdmin.length === 0) {
    await page.click('button:has-text("추가")'); await page.waitForTimeout(300);
    out.addFormTitle = await page.textContent('h3').catch(() => null);
    await page.click('button:has-text("취소")').catch(() => null); await page.waitForTimeout(200);
  } else {
    await page.click('.req >> nth=0 >> button:has-text("수정")'); await page.waitForTimeout(500);
    out.editTitle = await page.textContent('h3').catch(() => null);
    out.editMemo = await page.inputValue('form.narrow textarea');
  out.editFields = { dong: await page.inputValue('form.narrow input.dong'), ho: await page.inputValue('form.narrow input.ho'), phone: await page.inputValue('form.narrow .phonewrap input'),
      size: await page.inputValue('form.narrow input[name=size]:checked').catch(() => null), date: await page.inputValue('form.narrow input[type=date]'), time: await page.inputValue('form.narrow input[name=time]:checked').catch(() => null),
      tags: await page.locator('form.narrow .slot-tag').allTextContents(), disabled: await page.locator('form.narrow input[name=time]:disabled').count() };
    await page.fill('form.narrow input.ho', '1502'); await page.click('form.narrow button:has-text("저장")'); await page.waitForTimeout(400);
    for (let i = 0; i < 3 && !(await page.locator('.dslot.has[aria-label*="1502호"]').count()); i++) { await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200); }
    out.editSavedTitle = (await page.locator('.dslot.has[aria-label*="1502호"]').first().getAttribute('aria-label')).split(' ').slice(1, -1).join(' ');
    await backToThisWeek();
  }
  // 21차: 단지명이 목록과 다르고 호가 빠진 옛/폼 주소("인덕원센트럴자이 106동 707")도 수정 폼이 단지를 자동으로 맞춰 저장됨
  //  (예전엔 단지 자동 선택·평형 해제 effect 가 서로 덮어써 단지가 비고 "단지(아파트)를 선택하세요" 로 저장 불가)
  const oddD = new Date(Date.now() + 86400000 * 30); while (oddD.getDay() === 0 || oddD.getDay() === 6 || hol[fmt(oddD)]) oddD.setDate(oddD.getDate() + 1);   // 평일(공휴일 제외) — 주말이면 격자 칸이 아니라 묶음에 들어감
  const oddDate = fmt(oddD);
  await page.evaluate(async w => { await window.__mockApi.createRequest({ name: '', phone: '010-7777-1234', addr: '인덕원센트럴자이 106동 707', wish: w + ' 9:00~11:00', extras: '평형·가격: 25평형(300,000원)' }); }, oddDate);
  await page.click('button:has-text("새로고침")'); await page.waitForTimeout(500); await expandPast();
  await page.fill('.toolbar input.search', '106동'); await page.waitForTimeout(200); await gotoSlot();
  await page.click('.dslot.has >> nth=0'); await page.waitForTimeout(250);
  await page.click('.req >> nth=0 >> button:has-text("수정")'); await page.waitForTimeout(500);
  out.oddEdit = { apt: await page.locator('form.narrow .aptsel').count() ? await page.inputValue('form.narrow .aptsel') : await page.textContent('form.narrow .prefix-line'), dong: await page.inputValue('form.narrow input.dong'), ho: await page.inputValue('form.narrow input.ho'),
    size: await page.inputValue('form.narrow input[name=size]:checked').catch(() => null), legacy: await page.locator('form.narrow .warn').count() };
  await page.click('form.narrow button:has-text("저장")'); await page.waitForTimeout(500);
  out.oddEditToast = await page.textContent('.toast').catch(() => null);
  await page.click('button:has-text("새로고침")'); await page.waitForTimeout(500); await expandPast(); await gotoSlot();
  out.oddEditSaved = (await page.locator('.dslot.has[aria-label*="106동"]').first().getAttribute('aria-label').catch(() => null));
  await page.fill('.toolbar input.search', ''); await page.waitForTimeout(200); await backToThisWeek();
  // 28차: 관리자 수동 추가 — "직접 입력"(미등록 주택) + 담당 기사 정 지정 → 저장 때 접수완료로 배정
  await page.click('button:has-text("신청 추가")'); await page.waitForTimeout(300);
  out.modeTabs = await page.locator('form.narrow .modetabs button').allTextContents();
  await page.click('form.narrow .modetabs button:has-text("직접 입력")'); await page.waitForTimeout(200);
  const directDate = fmt(new Date(Date.now() + 86400000 * 40));
  await page.fill('form.narrow input[aria-label="주소 직접 입력"]', '평촌동 123-4 OO빌라 201호'); await page.fill('form.narrow .phonewrap input', '55556666');
  await page.fill('form.narrow input[aria-label="평형·가격 직접 입력"]', '단독주택 수도+난방(450,000원)'); await page.fill('form.narrow input[aria-label="시공 날짜 직접 입력"]', directDate);
  await page.click('form.narrow .opt:has-text("시간 미정")'); await page.fill('form.narrow textarea[aria-label="메모 직접 입력"]', '대문 옆 계량기');
  await page.selectOption('form.narrow select[aria-label="정 기사"]', 'u-kim'); await page.selectOption('form.narrow select[aria-label="부 기사"]', 'u-min');
  out.directSubOpts = await page.locator('form.narrow select[aria-label="부 기사"] option').allTextContents();   // 정(김성동)은 부 목록에서 빠짐
  await page.click('form.narrow button:has-text("저장")'); await page.waitForTimeout(500);
  out.directToast = await page.textContent('.toast').catch(() => null);
  await page.fill('.toolbar input.search', 'OO빌라'); await page.waitForTimeout(200);
  for (let i = 0; i < 3 && !(await page.locator('.dnoslot, .dslot.has').count()); i++) { await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200); }
  out.directRow = await page.locator('.dnoslot, .dslot.has').first().textContent().then(x => x.replace(/\s+/g, ' ')).catch(() => null);   // 시간 미정 → 행 아래 한 줄
  await page.click('.dnoslot >> nth=0'); await page.waitForTimeout(250);
  out.directCard = { pill: await page.locator('.req .pill').first().textContent(), addr: await page.textContent('.req .rname') };   // "접수완료 · 정 김성동 · 부 민동기"
  const directId = await page.evaluate(() => window.__mockApi.listRequests().then(L => L.find(r => r.addr.includes('OO빌라'))?.id));
  await page.evaluate(id => window.__mockApi.deleteRequest(id), directId);
  await page.fill('.toolbar input.search', ''); await page.waitForTimeout(200); await backToThisWeek();
  // 8. 기사 관리: 검색·필터·정렬
  await page.click('nav button:has-text("기사 관리")'); await page.waitForTimeout(400);
  out.techsAll = await page.locator('.techlist .tech').count();
  await page.selectOption('.techlist select[aria-label="필터"]', 'wait'); await page.waitForTimeout(200); out.techsWait = await page.locator('.techlist .tech').count();
  await page.selectOption('.techlist select[aria-label="필터"]', 'all'); await page.fill('.techlist input.search', '3000'); await page.waitForTimeout(200);
  out.techsSearch = await page.locator('.techlist .tname').allTextContents();
  await page.fill('.techlist input.search', ''); await page.selectOption('.techlist select[aria-label="정렬"]', 'name'); await page.waitForTimeout(200);
  out.techsByName = await page.locator('.techlist .tname').allTextContents();
  // 8-1. 관리자가 기사 계정 수정: 이름·연락처 → 저장. 관리자 행에는 "수정" 없음, 본인 행은 "내 정보"
  out.editBtnOnAdminRow = await page.locator('.techlist .tech:has(.trole.admin) button:has-text("수정")').count();
  await page.selectOption('.techlist select[aria-label="정렬"]', 'new'); await page.waitForTimeout(200);
  await page.locator('.techlist .tech:has-text("김성동") button:has-text("수정")').click(); await page.waitForTimeout(200);
  out.editBusyToast = await page.textContent('.toast').catch(() => null); out.editBusyForm = await page.locator('.acctedit').count();
  const techRow = page.locator('.techlist .tech:has-text("민동기")'); out.editTarget = await techRow.locator('.tname').textContent();
  await techRow.locator('button:has-text("수정")').click(); await page.waitForTimeout(200);
  out.editGmailSuffix = await page.textContent('.acctedit .gmailwrap .suffix');
  await page.fill('.acctedit input[autocomplete=name]', '수정된기사'); await page.fill('.acctedit input[aria-label="새 비밀번호"]', '1234');
  await page.click('.acctedit button[type=submit]'); await page.waitForTimeout(200); out.editPwErr = await page.textContent('.acctedit .err').catch(() => null);
  await page.fill('.acctedit input[aria-label="새 비밀번호"]', ''); await page.click('.acctedit button[type=submit]'); await page.waitForTimeout(400);
  out.techsAfterEdit = await page.locator('.techlist .tname').allTextContents();
  // 8-1-1. 44차: "차단" → "삭제". 출동 중인 기사(김성동)는 거절 · 임시 가입 계정(승인 대기)을 삭제하면 목록에서 사라짐 · 본인·관리자는 서버(목업)가 거절
  out.blockBtnGone = await page.locator('.techlist button:has-text("차단")').count();
  out.delBtns = { tech: await page.locator('.techlist .tech:has-text("수정된기사") button:has-text("삭제")').count(), admin: await page.locator('.techlist .tech:has(.trole.admin) button:has-text("삭제")').count(), wait: await page.locator('.techlist .tech.wait button:has-text("삭제")').count() };
  await page.locator('.techlist .tech:has-text("김성동") button:has-text("삭제")').click(); await page.waitForTimeout(200);
  out.delBusy = { toast: await toastNow(), modal: await page.locator('.modal').count() };
  await page.evaluate(async () => { await window.__mockApi.signUp('temp@gmail.com', 'x', '임시기사', '010-1234-0000'); window.__mockLogin('admin'); });   // 승인 대기 계정 하나 추가(가입 → 관리자로 복귀)
  await page.waitForTimeout(500); await page.goto(base + '/#/settings'); await page.waitForTimeout(300); await page.goto(base + '/#/techs'); await page.waitForTimeout(500);   // 다른 탭을 거쳐 목록 다시 불러오기
  const tmpRow = page.locator('.techlist .tech:has-text("임시기사")');
  out.delWaitRow = { rows: await tmpRow.count(), wait: await tmpRow.evaluate(el => el.classList.contains('wait')) };
  await tmpRow.locator('button:has-text("삭제")').click(); await page.waitForTimeout(200);
  out.delConfirm = (await modalText())?.replace(/\s+/g, ' ');
  await page.click('.modal .sheet button:has-text("취소")'); await page.waitForTimeout(200); out.delCancelled = await tmpRow.count();
  await tmpRow.locator('button:has-text("삭제")').click(); await page.waitForTimeout(200); await page.click('.modal .sheet .btn.danger'); await page.waitForTimeout(500);
  out.delDone = { toast: await toastNow(), rows: await tmpRow.count(), names: await page.locator('.techlist .tname').allTextContents().then(l => l.map(x => x.trim())) };
  out.delDenied = await page.evaluate(() => Promise.all([window.__mockApi.adminDeleteUser('u-admin').then(() => 'ok').catch(e => e.message), window.__mockApi.adminDeleteUser('u-kim').then(() => 'ok').catch(e => e.message), window.__mockApi.adminDeleteUser('nope').then(() => 'ok').catch(e => e.message)]));
  // 8-2. 내 정보: 관리자 본인 이름 바꾸기 → 헤더에 반영
  await page.click('.userchip button:has-text("내 정보")'); await page.waitForTimeout(300);
  out.meHash = page.url().split('#')[1]; out.meEmailType = await page.locator('.acctform input[type=email]').count();
  await page.fill('.acctform input[autocomplete=name]', '관리자B'); await page.click('.acctform button[type=submit]'); await page.waitForTimeout(400);
  out.chipAfterMe = await page.textContent('.userchip span');
  // 8-3. 현황 탭(BI 대시보드): 기간 탭 · 지표 6개(이전 기간 대비) · 그래프 6개(canvas) · 단지 카드
  await page.click('nav button:has-text("현황")'); await page.waitForTimeout(700);
  out.statsHash = page.url().split('#')[1];
  out.statsPeriods = await page.locator('.period button').allTextContents();
  out.statsPeriodOn = await page.textContent('.period button.on');   // 28차: 기본 주간
  out.statsTechTable = { head: await page.locator('.techtable thead th').allTextContents(), rows: await page.locator('.techtable tbody tr').evaluateAll(rs => rs.map(r => [...r.querySelectorAll('td')].map(t => t.textContent))) };
  out.statsFirstBlock = await page.locator('.stats > .chart, .stats > .kpis').first().evaluate(el => el.className);   // 기사별 표가 지표 카드보다 위
  out.statsKpis = await page.locator('.kpis .kpi').evaluateAll(ks => ks.map(k => k.querySelector('small').textContent + ':' + k.querySelector('b').textContent + ' (' + k.querySelector('.kchg').textContent.trim() + ')'));
  out.statsCharts = await page.locator('.charts .chart h3').evaluateAll(hs => hs.map(h => h.firstChild.textContent.trim()));
  out.statsCanvas = await page.locator('.charts canvas').count();
  out.statsRecentGone = { title: await page.locator('.stats h3:has-text("최근 예약")').count(), tables: await page.locator('.stats table.recent').count() };   // 35차: 최근 예약 현황(최신 10건) 표 삭제 — 남는 표는 기사별 완료 실적 하나
  out.statsAptCards = await page.locator('.aptcard').evaluateAll(cs => cs.map(c => ({ name: c.dataset.apt, info: [...c.querySelectorAll('.aptinfo-list dd')].map(d => d.textContent), kpi: [...c.querySelectorAll('.aptkpi b')].map(b => b.textContent) })));
  out.statsAptLabels = await page.locator('.aptcard').first().locator('.aptkpi small').allTextContents();   // 32차: 총 접수 · 예약 중 · 시공 완료 + 매출 · 광고비
  out.statsAptSub = await page.textContent('h2.sec:has-text("단지별 현황") small');
  await page.click('.period button:has-text("전체")'); await page.waitForTimeout(400);
  out.statsKpisAll = await page.locator('.kpis .kpi').evaluateAll(ks => ks.map(k => k.querySelector('small').textContent + ':' + k.querySelector('b').textContent));
  await shot('12-stats');
  await page.click('.period button:has-text("주간")'); await page.waitForTimeout(400);
  out.statsKpisWeek = await page.locator('.kpis .kpi').evaluateAll(ks => ks.map(k => k.querySelector('b').textContent));
  // 34차: 월간·분기·연간은 달력 단위(이번 달 · 이번 분기 · 올해) + ‹ › 로 앞 기간. 목업 완료 건(시공일 9/11, 300,000원)은 9월·3분기에, 오늘 완료한 건(250,000원)은 이번 달·이번 분기에 잡힘
  const pInfo = async () => ({ label: await page.evaluate(() => { const x = document.querySelector('.pnav select.psel'); return x ? x.selectedOptions[0].textContent : document.querySelector('.pnav .drange b').textContent; }), tag: await page.textContent('.pnav .dtag, .pnav .linkbtn'), nextOff: await page.locator('.pnav button[aria-label="다음 기간"]').isDisabled(),
    sub: (await page.textContent('.stats-head p')).split(' · ').pop(), sales: await page.textContent('.kpi.k-sales b'), done: await page.textContent('.kpi.k-done b'), bars: await page.evaluate(() => document.querySelectorAll('.charts canvas').length) });
  const Y = now.getFullYear(), Mo = now.getMonth(), lastDay = new Date(Y, Mo + 1, 0).getDate(), pm = new Date(Y, Mo - 1, 1), q = Math.floor(Mo / 3), pq = new Date(Y, q * 3 - 3, 1);
  out.statsWeekNav = await pInfo();   // 주간: "M/D(월)~M/D(일)" · 이번 주
  out.statsWeekSelect = await page.locator('.pnav select.psel').count();   // 주간은 목록 없이 ‹ › 만
  await page.click('.period button:has-text("월간")'); await page.waitForTimeout(400);
  out.statsMonth = await pInfo(); out.statsMonthExpect = { label: `${Y}년 ${Mo + 1}월`, sub: `${Mo + 1}/1~${Mo + 1}/${lastDay}` };
  await page.click('.pnav button[aria-label="이전 기간"]'); await page.waitForTimeout(400);
  out.statsPrevMonth = await pInfo(); out.statsPrevMonthExpect = `${pm.getFullYear()}년 ${pm.getMonth() + 1}월`;
  await page.click('.pnav .linkbtn'); await page.waitForTimeout(300); out.statsMonthBack = (await pInfo()).label;
  // 기간 선택 목록: 가장 오래된 기록(목업 신청 8월)부터 이번 달까지 — 목록에서 9월을 고르면 ‹ 와 같은 결과
  out.statsMonthOptions = await page.locator('.pnav select.psel option').allTextContents();
  await page.selectOption('.pnav select.psel', { label: out.statsPrevMonthExpect }); await page.waitForTimeout(400);
  out.statsPickMonth = await pInfo(); if (shots) await shot('12c-stats-month-picked');
  await page.selectOption('.pnav select.psel', '0'); await page.waitForTimeout(300);
  await page.click('.period button:has-text("분기")'); await page.waitForTimeout(400);
  out.statsQuarterOptions = await page.locator('.pnav select.psel option').allTextContents();
  out.statsQuarter = await pInfo(); out.statsQuarterExpect = { label: `${Y}년 ${q + 1}분기`, sub: `${q * 3 + 1}/1~${q * 3 + 3}/${new Date(Y, q * 3 + 3, 0).getDate()}` };
  await page.click('.pnav button[aria-label="이전 기간"]'); await page.waitForTimeout(400);
  out.statsPrevQuarter = await pInfo(); out.statsPrevQuarterExpect = `${pq.getFullYear()}년 ${Math.floor(pq.getMonth() / 3) + 1}분기`;
  await page.click('.period button:has-text("연간")'); await page.waitForTimeout(400);   // 탭을 바꾸면 올해로 돌아옴
  out.statsYear = await pInfo(); out.statsYearExpect = { label: `${Y}년`, sub: '1/1~12/31' };
  out.statsYearOptions = await page.locator('.pnav select.psel option').allTextContents();
  out.statsYearSecLabels = [await page.textContent('.techtable h3 small'), await page.textContent('h2.sec:has-text("단지별 현황") small')].map(x => x.split(' · ')[0]);
  await page.click('.pnav button[aria-label="이전 기간"]'); await page.waitForTimeout(400);
  out.statsPrevYear = await pInfo();
  if (shots) await shot('12b-stats-year');
  await page.click('.period button:has-text("전체")'); await page.waitForTimeout(300); out.statsAllNoNav = await page.locator('.pnav').count();
  await page.click('.period button:has-text("주간")'); await page.waitForTimeout(400);
  // 8-4. 완료 기록 탭: 완료 건 표(리포트 저장한 건 + 목업 완료 건) · 검색 · CSV 버튼
  await page.click('nav button:has-text("완료 기록")'); await page.waitForTimeout(500);
  out.doneHash = page.url().split('#')[1];
  out.doneRows = await page.locator('table.donetbl tbody tr').count();
  out.doneSortDefault = await page.inputValue('.done select[aria-label="정렬"]');   // 29차: 기본 시공일 최신순(work_desc) — 오늘 시공한 테스트 건이 9/11 목업 건보다 위
  out.doneWorkDates = await page.locator('table.donetbl tbody tr').evaluateAll(rs => rs.map(r => r.querySelectorAll('td')[1]?.textContent));
  out.doneFirst = await page.locator('table.donetbl tbody tr').first().locator('td').allTextContents();
  out.doneTeams = await page.locator('table.donetbl tbody tr td.team').evaluateAll(ts => ts.map(t => [...t.querySelectorAll('span')].map(x => x.textContent).join(' / ')));   // 35차: 기사 칸 = 정·부(부가 없으면 정만) — 접수 때 정 김성동·부 민동기로 잡은 건
  out.doneCsvBtn = await page.textContent('.done .stats-tools .btn.ghost');
  await page.fill('.done input[aria-label="완료 검색"]', '민동기'); await page.waitForTimeout(250); out.doneSearchSub = await page.locator('table.donetbl tbody tr td.team').count();   // 부 기사 이름으로도 검색
  await page.fill('.done input[aria-label="완료 검색"]', '104동'); await page.waitForTimeout(250);
  out.doneSearch = await page.locator('table.donetbl tbody tr').count(); out.doneSum = await page.textContent('.done .reqsum');
  await page.fill('.done input[aria-label="완료 검색"]', ''); await page.waitForTimeout(200);
  await shot('13-done');
  // 36차: 완료 기록 수정 — 첫 행(오늘 완료한 건: 250,000원 · 정 김성동/부 민동기 · 수도만)의 "수정" → 창에 현재 값 → 계통을 모두 끄면 차단 → 금액·탁도·부 기사·비고를 고쳐 저장 → 표·매출·목업 기록에 반영(구글 시트·PDF 갱신은 목업 응답)
  const editId = await page.evaluate(() => window.__mockApi.listRequests().then(L => L.filter(r => r.status === '완료').sort((a, b) => (b.record?.work_date ?? '').localeCompare(a.record?.work_date ?? ''))[0].id));
  await page.click('table.donetbl tbody tr >> nth=0 >> button:has-text("수정")'); await page.waitForTimeout(400);
  const rv = l => page.inputValue(`.recedit [aria-label="${l}"]`);
  out.recEdit = { title: await page.textContent('.recedit-head b'), addr: await page.textContent('.recedit-head small'), date: await rv('시공일'), price: await rv('받은 금액'), lead: await rv('정 기사'), sub: await rv('부 기사'),
    sOn: await page.isChecked('.recedit [aria-label="수도 시공함"]'), hOn: await page.isChecked('.recedit [aria-label="난방 시공함"]'), sDirty: await rv('수도 세정 전 탁도'), sClean: await rv('수도 세정 후 탁도'), memo: await rv('비고'), sync: await page.isChecked('.recedit [aria-label="구글 시트·PDF 도 갱신"]') };
  if (shots) await shot('13b-done-edit');
  await page.uncheck('.recedit [aria-label="수도 시공함"]'); await page.click('.recedit button[type=submit]'); await page.waitForTimeout(200);
  out.recEditErr = await page.textContent('.recedit .err').catch(() => null);
  await page.check('.recedit [aria-label="수도 시공함"]');
  await page.fill('.recedit [aria-label="받은 금액"]', '240000'); await page.fill('.recedit [aria-label="수도 세정 후 탁도"]', '0.25');
  await page.selectOption('.recedit [aria-label="부 기사"]', ''); await page.fill('.recedit [aria-label="비고"]', '할인: 후기 작성 −10,000원 · 현장 추가 할인');
  await page.click('.recedit button[type=submit]'); await page.waitForTimeout(1200);
  out.recEditSaved = { toast: await page.textContent('.toast').catch(() => null), closed: await page.locator('.recedit').count() === 0,
    row: (await page.locator('table.donetbl tbody tr').first().locator('td').allTextContents()).slice(4, 13), sum: await page.textContent('.done .reqsum'),
    mock: await page.evaluate(id => window.__mockApi.listRequests().then(L => { const r = L.find(x => x.id === id); return { price: r.record.price, s: [r.record.s_dirty, r.record.s_clean], systems: r.record.systems, memo: r.record.memo, pdf: r.record.pdf_url, work: r.record.work_date, lead: r.assignee_name, sub: r.assignee2_name ?? null, status: r.status }; }), editId) };
  // 38·39차: 완료 기록 직접 추가("＋ 기록 추가") + 통계 제외 기준 = **등록되지 않은 단지를 수동으로 추가한 건**.
  //  ① 직접 입력(미등록 빌라) → 표에 "통계 제외" 표시, 완료 기록 매출 합계·현황(전체 지표·기사 실적·단지 카드)·신청 목록 카드는 그대로
  //  ② 등록 단지(인덕원) 로 추가 → 표시 없음, 현황 총 시공 +1·총 매출 +평형 가격, 신청 목록 카드 접수·완료 +1
  //  ③ 신청 목록에서 미등록 주택을 수동 추가한 예약 건 → 격자에는 보이지만 카드 숫자·현황에서는 제외
  const statsAll = async () => { await page.click('nav button:has-text("현황")'); await page.waitForTimeout(600); await page.click('.period button:has-text("전체")'); await page.waitForTimeout(400);
    const x = { kpis: await page.locator('.kpis .kpi').evaluateAll(ks => ks.map(k => k.querySelector('small').textContent + ':' + k.querySelector('b').textContent)), techs: await page.locator('.techtable tbody tr').evaluateAll(rs => rs.map(r => r.textContent)), cards: await page.locator('.aptcard').evaluateAll(cs => cs.map(c => c.dataset.apt + ' ' + [...c.querySelectorAll('.aptkpi b')].map(b => b.textContent).join('/'))) };
    await page.click('nav button >> nth=0'); await page.waitForTimeout(400); x.req = await page.locator('.reqstat b').allTextContents();
    await page.click('nav button:has-text("완료 기록")'); await page.waitForTimeout(500); return x; };
  const won38 = x => Number(x.kpis[0].replace(/\D/g, '')), done38 = x => Number(x.kpis[2].replace(/\D/g, ''));
  const before38 = await statsAll(); const sumBefore = await page.textContent('.done .reqsum'); const rowsBefore = await page.locator('table.donetbl tbody tr').count();
  await page.click('.done .stats-tools button:has-text("기록 추가")'); await page.waitForTimeout(500);
  out.addForm = { title: (await page.textContent('.recedit-head b')).replace(/\s+/g, ' '), apts: await page.locator('.recedit select[aria-label="단지"] option').allTextContents(), fields: await page.locator('.recedit [aria-label]').evaluateAll(es => es.map(e => e.getAttribute('aria-label'))).then(f => f.slice(0, 6)), sync: await page.locator('.recedit .recsync').count(), btn: await page.textContent('.recedit button[type=submit]') };
  if (shots) await shot('13d-done-add');
  await page.click('.recedit button[type=submit]'); await page.waitForTimeout(200); out.addErr = await page.textContent('.recedit .err').catch(() => null);
  await page.fill('.recedit [aria-label="주소"]', '미등록빌라 302호'); await page.fill('.recedit [aria-label="평형"]', '34'); await page.fill('.recedit [aria-label="시공일"]', '2026-01-15');
  await page.fill('.recedit [aria-label="받은 금액"]', '330000'); await page.selectOption('.recedit [aria-label="정 기사"]', 'u-kim'); await page.fill('.recedit [aria-label="비고"]', '지인 소개');
  await page.click('.recedit button[type=submit]'); await page.waitForTimeout(700);
  out.offAdded = { toast: await page.textContent('.toast').catch(() => null), rows: await page.locator('table.donetbl tbody tr').count() - rowsBefore, sumSame: (await page.textContent('.done .reqsum')).startsWith(sumBefore.replace(/^\d+건/, (rowsBefore + 1) + '건')), sum: await page.textContent('.done .reqsum'),
    row: await page.locator('table.donetbl tbody tr:has(.ptag)').first().locator('td').allTextContents().then(t => t.slice(1, 7)),
    mock: await page.evaluate(() => window.__mockApi.listRequests().then(L => { const r = L.find(x => x.addr.includes('미등록빌라')); return { status: r.status, source: r.source, wish: r.wish, extras: r.extras, price: r.record.price, lead: r.assignee_name, report: r.report_url, completed: !!r.completed_at, keys: Object.keys(r.record).includes('private') }; })) };
  await page.fill('.done input[aria-label="완료 검색"]', '통계 제외'); await page.waitForTimeout(250); out.offSearch = await page.locator('table.donetbl tbody tr td.team').count(); await page.fill('.done input[aria-label="완료 검색"]', ''); await page.waitForTimeout(200);
  const after38 = await statsAll();
  out.offExcluded = { kpisSame: JSON.stringify(before38.kpis) === JSON.stringify(after38.kpis), techsSame: JSON.stringify(before38.techs) === JSON.stringify(after38.techs), cardsSame: JSON.stringify(before38.cards) === JSON.stringify(after38.cards), reqSame: JSON.stringify(before38.req) === JSON.stringify(after38.req) };
  // ② 등록 단지로 추가 → 통계 반영
  await page.click('.done .stats-tools button:has-text("기록 추가")'); await page.waitForTimeout(500);
  await page.selectOption('.recedit select[aria-label="단지"]', '인덕원센트럴자이아파트'); await page.waitForTimeout(200);
  out.regForm = { tag: await page.textContent('.recedit-head .ptag'), sizes: await page.locator('.recedit select[aria-label="평형·가격"] option').allTextContents() };
  await page.click('.recedit button[type=submit]'); await page.waitForTimeout(200); out.regErr = await page.textContent('.recedit .err').catch(() => null);
  await page.fill('.recedit [aria-label="동"]', '333'); await page.fill('.recedit [aria-label="호"]', '303'); await page.selectOption('.recedit select[aria-label="평형·가격"]', { index: 1 }); await page.fill('.recedit [aria-label="시공일"]', '2026-01-16');
  await page.click('.recedit button[type=submit]'); await page.waitForTimeout(700);
  const reg38 = await statsAll();
  out.regAdded = { toast: await page.evaluate(() => window.__mockApi.listRequests().then(L => { const r = L.find(x => x.addr.includes('333동')); return { addr: r.addr, extras: r.extras, source: r.source, status: r.status }; })),
    tagged: await page.locator('table.donetbl tbody tr:has-text("333동") .ptag').count(), salesUp: won38(reg38) - won38(after38), doneUp: done38(reg38) - done38(after38), req: reg38.req.map((v, i) => Number(v) - Number(after38.req[i])), sum: await page.textContent('.done .reqsum') };
  // ③ 신청 목록: 미등록 주택 수동 추가(예약 건) → 카드 숫자 그대로, 세부 카드에 안내 / 등록 단지 수동 추가는 카드 숫자에 포함
  const pendIds = await page.evaluate(async d => { const A = window.__mockApi; const a = await A.createRequest({ name: '', phone: '010-9999-0000', addr: '미등록주택 1층', wish: d + ' 9:00~11:00', extras: '' }); const b = await A.createRequest({ name: '', phone: '010-9999-0001', addr: '인덕원센트럴자이아파트 444동 404호', wish: d + ' 15:00~17:00', extras: '평형·가격: 25평형(300,000원)' }); return [a.id, b.id]; }, vacYmd);
  await page.click('nav button >> nth=0'); await page.waitForTimeout(500);
  out.offPending = { req: (await page.locator('.reqstat b').allTextContents()).map((v, i) => Number(v) - Number(reg38.req[i])) };   // 기대 [1, 1, 0] — 등록 단지 수동 추가 1건만 늘어남
  for (let i = 0; i < 2 && !(await page.locator(`.dday[data-date="${vacYmd}"]`).count()); i++) { await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200); }
  out.offPending.inGrid = await page.locator(`.dday[data-date="${vacYmd}"] .dslot.has`).count();
  await page.click(`.dday[data-date="${vacYmd}"] .dslot.has >> nth=0`); await page.waitForTimeout(300); out.offPending.note = await page.textContent('.ddetail .offnote').catch(() => null);
  await page.click(`.dday[data-date="${vacYmd}"] .dslot.has >> nth=1`); await page.waitForTimeout(300); out.offPending.noteOnRegistered = await page.locator('.ddetail .offnote').count();
  await page.evaluate(ids => Promise.all(ids.map(id => window.__mockApi.deleteRequest(id))), pendIds); await page.waitForTimeout(300); await backToThisWeek();
  await page.click('nav button:has-text("완료 기록")'); await page.waitForTimeout(500);
  // 미등록 건 수정: "통계 제외" 표시 유지(주소 기준이라 수정해도 그대로)
  await page.click('table.donetbl tbody tr:has(.ptag) >> button:has-text("수정")'); await page.waitForTimeout(400);
  out.offEdit = { tag: await page.textContent('.recedit-head .ptag').catch(() => null), note: (await page.locator('.recedit p.note').first().textContent()).slice(0, 22) };
  await page.fill('.recedit [aria-label="받은 금액"]', '300000'); await page.click('.recedit button[type=submit]'); await page.waitForTimeout(600);
  out.offEditSaved = { stillTagged: await page.locator('table.donetbl tbody tr:has-text("미등록빌라") .ptag').count(), price: await page.evaluate(() => window.__mockApi.listRequests().then(L => L.find(x => x.addr.includes('미등록빌라')).record.price)) };
  await page.evaluate(() => window.__mockApi.listRequests().then(L => Promise.all(L.filter(x => x.addr.includes('미등록빌라') || x.addr.includes('333동')).map(x => window.__mockApi.deleteRequest(x.id))))); await page.waitForTimeout(400);   // 뒤 검사에 영향 없게 정리
  // 37·39차: 시공일 정렬은 시공 시간대까지 포함 — 최신순이면 같은 날에도 늦은 시간대가 위(218동 12~14시 → 115동 9~11시), 오래된순이면 115동 → 218동.
  //  신청 순서(115동 먼저)·완료 처리 순서(218동 먼저)와 무관하게 예약 시간대로 정렬 (예전엔 날짜만 비교해 같은 날은 신청이 늦게 들어온 순으로 남았음)
  const sd = new Date(Date.now() - 86400000 * 2), sameDay = fmt(sd);
  const sameIds = await page.evaluate(async d => { const A = window.__mockApi; const mk = (addr, wish) => A.createRequest({ name: '', phone: '010-4444-0000', addr, wish, extras: '평형·가격: 25평형(300,000원)' });
    const a = await mk('인덕원센트럴자이아파트 115동 101호', d + ' 9:00~11:00'); const b = await mk('인덕원센트럴자이아파트 218동 202호', d + ' 12:00~14:00');
    const rec = { work_date: d, completion_year: 2004, pipe_material: '동관', worker_name: '김성동', worker_phone: '', client_phone: '', s_dirty: null, s_clean: null, h_dirty: null, h_clean: null, systems: ['s'], price: null, memo: '', pdf_url: null };
    await A.completeRequest(b.id, null, rec); await new Promise(r => setTimeout(r, 30)); await A.completeRequest(a.id, null, rec); return [a.id, b.id]; }, sameDay);
  await page.waitForTimeout(400);
  const sameRows = () => page.locator('table.donetbl tbody tr').evaluateAll((rs, d) => rs.filter(r => r.querySelectorAll('td')[1]?.textContent === d).map(r => /(\d+동)/.exec(r.querySelectorAll('td')[2].textContent)[1]), sameDay);
  out.doneSameDayDesc = await sameRows();
  out.doneDatesDesc = await page.locator('table.donetbl tbody tr').evaluateAll(rs => rs.map(r => r.querySelectorAll('td')[1]?.textContent)).then(ds => ds.every((d, i) => i === 0 || ds[i - 1] >= d));   // 날짜는 여전히 최신순
  await page.selectOption('.done select[aria-label="정렬"]', 'work_asc'); await page.waitForTimeout(250);
  out.doneSameDayAsc = await sameRows();
  await page.selectOption('.done select[aria-label="정렬"]', 'work_desc'); await page.waitForTimeout(250);
  if (shots) await shot('13c-done-same-day');
  await page.evaluate(ids => Promise.all(ids.map(id => window.__mockApi.deleteRequest(id))), sameIds); await page.waitForTimeout(400);
  // 완료 건 삭제(소프트) → 행 감소, 취소하면 그대로
  await page.click('table.donetbl tbody tr >> nth=0 >> button:has-text("삭제")'); await page.waitForTimeout(200); await page.click('.modal .sheet button:has-text("취소")'); await page.waitForTimeout(200);
  out.doneRowsAfterCancel = await page.locator('table.donetbl tbody tr').count();
  await page.click('table.donetbl tbody tr >> nth=0 >> button:has-text("삭제")'); await page.waitForTimeout(200); await page.click('.modal .sheet button:has-text("삭제")'); await page.waitForTimeout(400);
  out.doneRowsAfterDelete = await page.locator('table.donetbl tbody tr').count(); out.doneDelToast = await page.textContent('.toast').catch(() => null);
  // 8-5. 32차 → 41차(v21): 기사 휴가 — 출동 가능 기사는 **단지 구분 없이 승인된 계정 전체**(목업: 관리자·김성동·민동기(수정된기사) 3명).
  //  관리자가 기사 관리에서 김성동 휴가(이틀)를 대신 등록 → 2명이 남아 접수에 영향 없음(확인창 없음) → 민동기도 첫날 휴가 → 1명만 남는 그 날은 **모든 단지** 접수 불가:
  //  신청 페이지 날짜 칩 회색 "마감"·시간대 비활성·접수 거절 / 설정 접수 중지일 카드·신청 목록 격자에 표시. 휴가인 기사는 기사 지정 목록(패널·수정 폼)에 나오지 않음 → 삭제로 원복
  const vd2 = new Date(vd); do { vd2.setDate(vd2.getDate() + 1); } while (vd2.getDay() === 0 || vd2.getDay() === 6 || hol[fmt(vd2)]);
  const vacEnd = fmt(vd2), mask = x => x == null ? x : x.replace(/\s+/g, ' ').replace(/\d+\/\d+\([월화수목금토일]\)/g, 'M/D(요)');
  await page.click('nav button:has-text("기사 관리")'); await page.waitForTimeout(400);
  const kimRow = page.locator('.techlist .tech:has-text("김성동")');
  out.vacBtn = await kimRow.locator('button.vacbtn').textContent();
  await kimRow.locator('button.vacbtn').click(); await page.waitForTimeout(300);
  out.vacBoxNote = (await page.textContent('.vacbox > .note')).slice(0, 12);
  await page.fill('.vacbox input[aria-label="휴가 시작일"]', vacYmd); await page.fill('.vacbox input[aria-label="휴가 종료일"]', vacEnd);
  await page.click('.vacbox button:has-text("휴가 등록")'); await page.waitForTimeout(400);
  out.vacAdminConfirm = mask(await modalText());   // 기대 null — 김성동만 휴가면 2명이 남음
  if (out.vacAdminConfirm) { await page.click('.modal .sheet button:has-text("등록")'); await page.waitForTimeout(500); }
  out.vacAdminToast = mask(await toastNow());
  out.vacAdminRow = { btn: await kimRow.locator('button.vacbtn').textContent(), tvac: mask(await kimRow.locator('.tvac').textContent().catch(() => null)), rows: (await page.locator('.vacbox .vacrow .vinfo').allTextContents()).map(mask) };
  await kimRow.locator('button.vacbtn').click(); await page.waitForTimeout(200);   // 닫기
  // 두 번째 기사(민동기 → 8-1 에서 이름을 "수정된기사" 로 바꿈)도 첫날 휴가 → 1명만 남음 → 확인창(전체 단지 접수 불가) → 등록
  const minRow = page.locator('.techlist .tech:has-text("수정된기사")');
  await minRow.locator('button.vacbtn').click(); await page.waitForTimeout(300);
  await page.waitForTimeout(1800);
  await page.fill('.vacbox input[aria-label="휴가 시작일"]', vacYmd); await page.click('.vacbox button:has-text("휴가 등록")'); await page.waitForTimeout(400);
  out.vacAdminConfirm2 = mask(await modalText());
  await page.click('.modal .sheet button:has-text("등록")'); await page.waitForTimeout(500);
  out.vacAdminToast2 = mask(await toastNow());
  out.vacAdminRow2 = (await page.locator('.vacbox .vacrow .vinfo').allTextContents()).map(mask);
  if (shots) { await minRow.scrollIntoViewIfNeeded(); await shot('13-techs-vacation'); }
  await minRow.locator('button.vacbtn').click(); await page.waitForTimeout(200);
  // 규칙 확인(목업 = 서버 crew_short 와 같은 식): 승인 3명 — 1명 휴가는 가능 / 2명 휴가면 불가(단지를 주든 안 주든) / 관리자도 출동 인원에 포함 / 미승인 계정은 세지 않음
  out.vacLogic = await page.evaluate(async ([d, e, apt]) => {
    const A = window.__mockApi; const st = async (day, a) => { const x = await A.getSlotStatus(day, a); return (x.short_staff ? 'short' : 'ok') + (x.closed ? '/closed' : ''); };
    const r = { twoOff: await st(d, apt), twoOffNoApt: await st(d, ''), twoOffOtherApt: await st(d, '없는단지'), oneOff: await st(e, apt) };
    const minVac = (await A.listVacations()).find(v => v.tech_id === 'u-min'); await A.removeVacation(minVac.id); r.afterRemove = await st(d, apt);
    await A.addVacation({ tech_id: 'u-admin', start_day: d, end_day: d, note: '' }); r.adminCounts = await st(d, apt);   // 관리자 + 김성동 휴가 → 민동기 1명만 남음
    await A.removeVacation((await A.listVacations()).find(v => v.tech_id === 'u-admin').id);
    await A.addVacation({ tech_id: 'u-new', start_day: e, end_day: e, note: '' }); r.unapprovedIgnored = await st(e, apt);   // 미승인(이준호) 휴가는 영향 없음
    await A.removeVacation((await A.listVacations()).find(v => v.tech_id === 'u-new').id);
    await A.addVacation({ tech_id: 'u-min', start_day: d, end_day: d, note: '' });   // 원래 상태(김성동 d~e · 민동기 d)로
    const staff = async a => (await A.publicClosedDays(a)).filter(c => c.kind === 'staff').map(c => c.day);
    r.staffDaysOk = (await staff(apt)).join() === d; r.staffNoAptOk = (await staff()).join() === d;
    r.submit = await A.submitPublicRequest({ name: '', phone: '010-7777-0000', addr: apt + ' 101동 101호', wish: d + ' 9:00~11:00', extras: '평형·가격: 25평형(300,000원)' }).then(() => 'accepted').catch(x => x.message);
    return r;
  }, [vacYmd, vacEnd, APT]);
  await page.click('nav button:has-text("설정")'); await page.waitForTimeout(500);
  out.vacClosedLine = await page.locator('.closedcard .vacclosed').evaluate(el => ({ cls: el.className, text: el.textContent })).then(x => ({ cls: x.cls, text: mask(x.text) })).catch(() => null);   // 접수 중지일 카드에 "휴가로 자동 접수 불가 — M/D(요) · 전체 단지"
  out.aptTechGone = await page.locator('.apttech, .aptvac, .techchecks').count();   // 41차: 단지별 담당 기사 표시·체크 목록 없음
  await page.click('nav button >> nth=0'); await page.waitForTimeout(500);   // 신청 목록 격자: 그 날 행에 "휴가 김성동, 수정된기사 · 전체 단지 접수 불가"
  await gotoDay(vacYmd);
  out.vacGrid = await page.locator(`.dday[data-date="${vacYmd}"] .dvac`).evaluate(el => ({ cls: el.className, text: el.textContent })).catch(() => null);
  out.vacGridEnd = await page.locator(`.dday[data-date="${vacEnd}"] .dvac`).evaluate(el => ({ cls: el.className, text: el.textContent })).catch(() => 'other month');   // 둘째 날은 김성동만 휴가 → 접수는 받음
  if (shots) { await page.locator(`.dday[data-date="${vacYmd}"]`).scrollIntoViewIfNeeded(); await shot('14-grid-vacation'); }
  // 41차: 그 날 휴가인 기사는 기사 지정 목록에 나오지 않음 — ① 빈 칸에서 연 추가 폼 ② 신규 건의 "기사 지정" 패널
  await page.locator(`.dday[data-date="${vacYmd}"] .dslot.empty.addable`).nth(0).click(); await page.waitForTimeout(300); await page.click('.dayclose .dc-add'); await page.waitForTimeout(400);   // 43차: 빈 칸 → 시간대 창 → 신청 추가
  out.vacTeamOptions = await page.locator('form.narrow select[aria-label="정 기사"] option').allTextContents();
  out.vacTeamHidden = await page.textContent('form.narrow .teamhid').catch(() => null);
  await page.click('form.narrow button:has-text("취소")'); await page.waitForTimeout(200);
  const vacReq = await page.evaluate(d => window.__mockApi.createRequest({ name: '', phone: '010-4545-0000', addr: '인덕원센트럴자이아파트 555동 505호', wish: d + ' 12:00~14:00', extras: '평형·가격: 25평형(300,000원)' }).then(r => r.id), vacYmd);
  await page.waitForTimeout(400);
  await page.click(`.dday[data-date="${vacYmd}"] .dslot.has >> nth=0`); await page.waitForTimeout(250);
  await page.click('.ddetail .req >> text=기사 지정'); await page.waitForTimeout(300);
  out.vacAssign = { leadOpts: await page.locator('.acceptpanel select[aria-label="정 기사"] option').allTextContents(), subOpts: await page.locator('.acceptpanel select[aria-label="부 기사"] option').allTextContents(), hidden: await page.textContent('.acceptpanel .teamhid').catch(() => null) };
  if (shots) { await page.locator('.acceptpanel').scrollIntoViewIfNeeded(); await shot('14b-assign-vacation-hidden'); }
  await page.click('.acceptpanel button:has-text("취소")'); await page.waitForTimeout(200);
  await page.evaluate(id => window.__mockApi.deleteRequest(id), vacReq); await page.waitForTimeout(300);
  await backToThisWeek();
  await page.goto(base + '/#/apply'); await page.waitForTimeout(600);   // 신청 페이지: 단지 하나뿐 → 자동 선택
  await page.fill('.unitwrap input.dong', '109'); await page.fill('.unitwrap input.ho', '901'); await page.fill('.phonewrap input', '55554444'); await page.click('.opt:has-text("25평형")');
  await page.click('button[type=submit]'); await page.waitForTimeout(500);   // → 2단계(날짜 칩)
  const chipOf = d => page.locator(`.datestrip .day[aria-label="${d}"]`).evaluate(b => ({ cls: b.className, disabled: b.disabled, title: b.title })).catch(() => 'not in strip');
  out.vacChip = await chipOf(vacYmd); out.vacChipEnd = await chipOf(vacEnd);   // 기대: 첫날 day wk closed · disabled · title "마감"(고객에게는 사유 없음) / 둘째 날은 선택 가능
  await page.fill('input[type=date]', vacYmd); await page.waitForTimeout(400);
  out.vacApply = { msg: await page.textContent('.slot-closed').catch(() => null), disabled: await page.locator('input[name=time]:disabled').count() };
  if (shots) { await shot('15-apply-vacation-closed'); }
  await page.goto(base + '/#/techs'); await page.waitForTimeout(500);   // 원복: 휴가 삭제 → 다시 접수 가능
  await kimRow.locator('button.vacbtn').click(); await page.waitForTimeout(300);
  await page.click('.vacbox .vacrow button:has-text("삭제")'); await page.waitForTimeout(200); await page.click('.modal .sheet button:has-text("삭제")'); await page.waitForTimeout(500);
  await page.evaluate(() => window.__mockApi.listVacations().then(l => Promise.all(l.map(v => window.__mockApi.removeVacation(v.id)))));
  out.vacCleanup = { rows: await page.locator('.vacbox .vacrow').count(), btn: await kimRow.locator('button.vacbtn').textContent(), left: await page.evaluate(() => window.__mockApi.listVacations().then(l => l.length)),
    closed: await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(x => x.closed), [vacYmd, APT]) };
  await kimRow.locator('button.vacbtn').click(); await page.waitForTimeout(200);
  // 9. 설정 탭: 단지 추가 → 신청 페이지에 선택 목록 생김
  await page.click('nav button:has-text("설정")'); await page.waitForTimeout(400);
  out.settingsApts = await page.locator('.tech .tname').allTextContents();
  // '단지 추가' 를 누르면 입력란이 펼쳐짐 · 평형·가격 없이 저장하면 안내 · 평형 25/300000 입력 후 저장
  out.addFormBefore = await page.locator('.aptform').count();
  await page.click('.card button:has-text("단지 추가")'); await page.waitForTimeout(200); out.addFormAfter = await page.locator('.aptform').count();
  await page.fill('.card input[placeholder^="새 단지"]', '테스트아파트'); await page.fill('.aptform input[aria-label="세대 수"]', '500'); await page.selectOption('.aptform select[aria-label="난방방식"]', '개별난방'); await page.fill('.aptform input[aria-label="광고비"]', '20000');
  await page.click('.aptform button:has-text("단지 저장")'); await page.waitForTimeout(300); out.addNoSizeToast = await page.textContent('.toast').catch(() => null);
  await page.fill('.aptform .size-row input[aria-label="평형"]', '25'); await page.fill('.aptform .size-row input[aria-label="가격"]', '300000');
  await page.click('.aptform button:has-text("단지 저장")'); await page.waitForTimeout(400);
  out.addFormClosed = await page.locator('.aptform').count(); out.addSizesBtn = await page.textContent('.tech:has-text("테스트아파트") button:has-text("평형·가격")');
  out.aptMeta = await page.locator('.tech:has-text("테스트아파트") .aptmeta').textContent();
  // 단지 정보 수정: 준공연도 입력 → 요약 줄에 반영
  await page.click('.tech:has-text("테스트아파트") button:has-text("단지 정보")'); await page.waitForTimeout(200);
  await page.fill('.sizes-editor input[aria-label="준공연도"]', '2010'); await page.click('.sizes-editor button:has-text("단지 정보 저장")'); await page.waitForTimeout(400);
  out.aptMetaAfter = await page.locator('.tech:has-text("테스트아파트") .aptmeta').textContent();
  out.settingsAptsAfter = await page.locator('.tech .tname').allTextContents();
  out.syncBtn = await page.locator('button:has-text("시트 동기화")').count();   // 30차: 신청 목록 시트 동기화 카드 삭제 → 0
  // 단지별 평형·가격: 테스트아파트의 25평형을 30평형 350,000원으로 바꿈
  await page.click('.tech:has-text("테스트아파트") button:has-text("평형·가격")'); await page.waitForTimeout(200);
  await page.fill('.size-row input[aria-label="평형"]', '30평형'); await page.fill('.size-row input[aria-label="가격"]', '350000');
  await page.click('.sizes-editor button:has-text("평형·가격 저장")'); await page.waitForTimeout(400);
  out.sizesSavedBtn = await page.textContent('.tech:has-text("테스트아파트") button:has-text("평형·가격")').catch(() => null);
  // 41차: 단지별 담당 기사 지정은 없앰 — 단지 정보 편집기에 체크 목록이 없고 목록 행에도 표시 없음
  await page.click('.tech:has-text("테스트아파트") button:has-text("단지 정보")'); await page.waitForTimeout(200);
  out.aptInfoNoTechs = { checks: await page.locator('.sizes-editor .techchecks').count(), fields: await page.locator('.sizes-editor .aptinfo [aria-label]').evaluateAll(es => es.map(e => e.getAttribute('aria-label'))) };
  await page.click('.tech:has-text("테스트아파트") button:has-text("닫기")'); await page.waitForTimeout(200);
  await page.fill('.card input[aria-label="단지 검색"]', '테스트'); await page.waitForTimeout(200); out.aptSearch = await page.locator('.tech .tname').allTextContents();
  await page.fill('.card input[aria-label="단지 검색"]', ''); await page.selectOption('.card select[aria-label="단지 필터"]', 'nosize'); await page.waitForTimeout(200); out.aptNoSize = await page.locator('.tech .tname').allTextContents();
  await page.selectOption('.card select[aria-label="단지 필터"]', 'all'); await page.waitForTimeout(200);
  // 단지 삭제: 접수 중이면 삭제 버튼 없음 → 중지 후 삭제 (테스트 뒤 신청 페이지 검증용으로 다시 추가)
  out.delBtnActive = await page.locator('.tech:has-text("테스트아파트") button:has-text("삭제")').count();
  await page.click('.tech:has-text("테스트아파트") button:has-text("중지")'); await page.waitForTimeout(200); await page.click('.modal .sheet button:has-text("중지")'); await page.waitForTimeout(300);
  out.delBtnOff = await page.locator('.tech:has-text("테스트아파트") button:has-text("삭제")').count();
  await page.click('.tech:has-text("테스트아파트") button:has-text("삭제")'); await page.waitForTimeout(200); await page.click('.modal .sheet button:has-text("삭제")'); await page.waitForTimeout(300);
  out.aptsAfterDelete = await page.locator('.tech .tname').allTextContents();
  await page.click('.card button:has-text("단지 추가")'); await page.waitForTimeout(200);
  await page.fill('.card input[placeholder="새 단지 이름"]', '테스트아파트'); await page.fill('.aptform .size-row input[aria-label="평형"]', '30'); await page.fill('.aptform .size-row input[aria-label="가격"]', '350000');
  // 25차: 난방배관만 가격(선택) — 통합보다 높으면 저장 차단, 낮게 넣으면 신청 페이지에 "난방배관만 / 수도+난방배관" 두 가지
  await page.fill('.aptform .size-row input[aria-label="난방만 가격"]', '400000'); await page.click('.aptform button:has-text("단지 저장")'); await page.waitForTimeout(300);
  out.heatTooHigh = await page.textContent('.toast').catch(() => null); await page.waitForTimeout(2500);
  await page.fill('.aptform .size-row input[aria-label="난방만 가격"]', '200000'); await page.click('.aptform button:has-text("단지 저장")'); await page.waitForTimeout(300);
  out.sizeHead = await page.locator('.size-row.size-head span').allTextContents().catch(() => null);
  // 9-1. 접수 중지일(22차): 설정 카드에서 날짜 하루를 잠금 → 목록에 표시 → 신청 목록 격자 행에 "중지" → 신청 페이지 날짜 칩 회색·선택 불가 + 서버 현황 closed
  const cd = new Date(Date.now() + 86400000 * 8); while (cd.getDay() === 0 || cd.getDay() === 6 || hol[fmt(cd)] || fmt(cd) === ymd) cd.setDate(cd.getDate() + 1);
  const closedYmd = fmt(cd);
  out.closedEmpty = await page.locator('.closedcard .note').last().textContent();
  await page.fill('.closedform input[aria-label="중지할 날짜"]', closedYmd); await page.fill('.closedform input[aria-label="중지 사유"]', '장비 점검');
  await page.click('.closedform button:has-text("접수 중지")'); await page.waitForTimeout(400);
  if (await page.locator('.modal .sheet button:has-text("중지")').count()) { await page.click('.modal .sheet button:has-text("중지")'); await page.waitForTimeout(300); }
  out.closedToast = await page.textContent('.toast').catch(() => null);
  out.closedList = await page.locator('.closedlist .tech.closed').evaluateAll(rs => rs.map(r => r.querySelector('.tname').textContent + ' | ' + r.querySelector('.note').textContent));
  // 40차(v20): 설정 카드 — 단지를 골라 그 단지만 중지(다음 평일 partYmd · 테스트아파트) → 목록에 범위 표시 → 전체 중지인 날에는 단지별 추가 거절 → 그 줄만 "다시 받기"
  const pd = new Date(cd); do { pd.setDate(pd.getDate() + 1); } while (pd.getDay() === 0 || pd.getDay() === 6 || hol[fmt(pd)] || fmt(pd) === ymd);
  const partYmd = fmt(pd), IN = '인덕원센트럴자이아파트';
  const cmask = x => x == null ? x : x.replace(/\s+/g, ' ').replace(/\d+\/\d+\([월화수목금토일]\)/g, 'M/D(요)');
  out.closedAptOptions = await page.locator('.closedform select[aria-label="중지할 단지"] option').allTextContents();
  await page.waitForTimeout(2200);
  await page.fill('.closedform input[aria-label="중지할 날짜"]', partYmd); await page.selectOption('.closedform select[aria-label="중지할 단지"]', '테스트아파트'); await page.fill('.closedform input[aria-label="중지 사유"]', '소독');
  await page.click('.closedform button:has-text("접수 중지")'); await page.waitForTimeout(400);
  out.closedAptToast = cmask(await page.textContent('.toast').catch(() => null));
  out.closedAptList = await page.locator('.closedlist .tech.closed').evaluateAll(rs => rs.map(r => r.dataset.apt + ' | ' + r.querySelector('.ctag').textContent + ' | ' + r.querySelector('.note').textContent));
  await page.waitForTimeout(2200);
  await page.fill('.closedform input[aria-label="중지할 날짜"]', closedYmd); await page.click('.closedform button:has-text("접수 중지")'); await page.waitForTimeout(300);   // 단지 = 테스트아파트 그대로
  out.closedAptOnAllDay = { toast: cmask(await page.textContent('.toast').catch(() => null)), rows: await page.locator('.closedlist .tech.closed').count() };
  out.closedAptStatus = await page.evaluate(d => Promise.all([window.__mockApi.getSlotStatus(d, '테스트아파트'), window.__mockApi.getSlotStatus(d, '인덕원센트럴자이아파트')]).then(([a, b]) => ({ test: a.closed, main: b.closed })), partYmd);
  await page.click(`.closedlist .tech.closed[data-day="${partYmd}"][data-apt="테스트아파트"] button:has-text("다시 받기")`); await page.waitForTimeout(200);
  out.closedAptRemoveConfirm = cmask(await page.textContent('.modal .sheet p').catch(() => null));
  await page.click('.modal .sheet button:has-text("다시 받기")'); await page.waitForTimeout(400);
  out.closedAptRemoved = { rows: await page.locator('.closedlist .tech.closed').count(), left: await page.evaluate(() => window.__mockApi.listClosedDays().then(l => l.map(c => c.apt || '전체'))) };
  await page.selectOption('.closedform select[aria-label="중지할 단지"]', ''); await page.fill('.closedform input[aria-label="중지할 날짜"]', '');
  await page.click('nav button >> nth=0'); await page.waitForTimeout(500);   // 신청 목록
  for (let i = 0; i < 2 && !(await page.locator(`.dday[data-date="${closedYmd}"]`).count()); i++) { await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200); }
  out.closedRow = { rows: await page.locator(`.dday[data-date="${closedYmd}"]`).count(), closed: await page.locator(`.dday.closed[data-date="${closedYmd}"]`).count(), lock: await page.locator(`.dday[data-date="${closedYmd}"] .ddate em.lock`).textContent().catch(() => null), title: await page.getAttribute(`.dday[data-date="${closedYmd}"]`, 'title') };
  // 23차: 격자에서 바로 — 날짜 박스 클릭 → 접수 재개(confirm) → 다시 클릭 → 접수 중지(confirm) / 빈 칸 클릭 → 그 날짜·시간대가 채워진 추가 폼(폼으로 스크롤)
  out.gridDateBtn = await page.getAttribute(`.dday[data-date="${closedYmd}"] button.ddate.act`, 'aria-label');
  await page.click(`.dday[data-date="${closedYmd}"] button.ddate.act`); await page.waitForTimeout(200);
  out.gridReopenConfirm = await page.textContent('.modal .sheet').then(x => x.replace(/\s+/g, ' ').slice(0, 80)).catch(() => null);
  // 40차: 날짜 박스 → 단지 선택 창(전체 단지 + 등록 단지 체크). 전체 단지 체크를 풀고 "다시 받기"
  out.dcSheet = { opts: await page.locator('.dayclose .dc-opt span').allTextContents(), checked: await page.locator('.dayclose .dc-opt input:checked').count(), disabled: await page.locator('.dayclose .dc-opt input:disabled').count(),
    reason: await page.inputValue('.dayclose .dc-reason').catch(() => null), btn: await page.locator('.dayclose button[type=submit]').evaluate(b => b.textContent + (b.disabled ? ' (disabled)' : '')) };
  await page.uncheck('.dayclose .dc-opt.all input'); await page.waitForTimeout(100);
  await page.click('.modal .sheet button:has-text("다시 받기")'); await page.waitForTimeout(500);
  out.gridReopened = { closed: await page.locator(`.dday.closed[data-date="${closedYmd}"]`).count(), label: await page.getAttribute(`.dday[data-date="${closedYmd}"] button.ddate.act`, 'aria-label') };
  await page.click(`.dday[data-date="${closedYmd}"] button.ddate.act`); await page.waitForTimeout(200);
  out.dcOpenDay = { checked: await page.locator('.dayclose .dc-opt input:checked').count(), btn: await page.locator('.dayclose button[type=submit]').evaluate(b => b.textContent + (b.disabled ? ' (disabled)' : '')) };   // 열린 날: 체크 없음 · 저장 비활성
  await page.check('.dayclose .dc-opt.all input'); await page.waitForTimeout(100);
  await page.click('.modal .sheet button:has-text("중지")'); await page.waitForTimeout(500);
  out.gridReclosed = { closed: await page.locator(`.dday.closed[data-date="${closedYmd}"]`).count(), toast: await page.textContent('.toast').catch(() => null) };
  // 40차(v20): 단지별 접수 중지 — 다음 평일(partYmd)에 인덕원만 막음 → 격자 "일부 중지" + 단지명 한 줄(행 빗금 없음), 인덕원은 접수 불가·테스트아파트는 그대로
  for (let i = 0; i < 2 && !(await page.locator(`.dday[data-date="${partYmd}"]`).count()); i++) { await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200); }
  await page.click(`.dday[data-date="${partYmd}"] button.ddate.act`); await page.waitForTimeout(200);
  await page.check(`.dayclose .dc-opt input[aria-label="${IN}"]`); await page.waitForTimeout(100);
  out.dcPartPick = { on: await page.locator('.dayclose .dc-opt.on span').allTextContents(), state: await page.locator('.dayclose .dc-opt em').allTextContents(), btn: await page.textContent('.dayclose button[type=submit]') };
  if (shots) { await shot('16-dayclose-sheet'); }
  await page.click('.dayclose button[type=submit]'); await page.waitForTimeout(500);
  out.dcPartToast = await page.textContent('.toast').then(x => x.replace(/\d+\/\d+\([월화수목금토일]\)/g, 'M/D(요)')).catch(() => null);
  const partRow = `.dday[data-date="${partYmd}"]`;
  out.dcPartRow = { closed: await page.locator(`.dday.closed[data-date="${partYmd}"]`).count(), part: await page.locator(`.dday.partclosed[data-date="${partYmd}"]`).count(), lock: await page.locator(partRow + ' .ddate em.lock').textContent().catch(() => null),
    line: await page.locator(partRow + ' .dpart').textContent().catch(() => null), title: await page.getAttribute(partRow, 'title'), label: await page.getAttribute(partRow + ' button.ddate.act', 'aria-label').then(x => x.replace(/^\S+ /, '')) };
  if (shots) { await page.locator(partRow).scrollIntoViewIfNeeded(); await shot('17-grid-part-closed'); }
  out.dcPartApi = await page.evaluate(async ([d, a]) => {
    const A = window.__mockApi; const st = async apt => (await A.getSlotStatus(d, apt)).closed;
    const days = async apt => (await A.publicClosedDays(apt)).filter(c => c.day === d).map(c => c.kind + ':' + c.reason).join();
    const sub = await A.submitPublicRequest({ name: '', phone: '010-8888-2222', addr: a + ' 101동 202호', wish: d + ' 9:00~11:00', extras: '평형·가격: 25평형(300,000원)' }).then(() => 'accepted').catch(e => 'ERR ' + e.message);
    return { main: await st(a), other: await st('테스트아파트'), none: await st(), daysMain: await days(a), daysOther: await days('테스트아파트'), daysNone: await days(), submitMain: sub,
      rows: (await A.listClosedDays()).filter(c => c.day === d).map(c => c.apt + ':' + c.reason) };
  }, [partYmd, IN]);
  // 위 단지 필터로 인덕원을 고르면 그 단지 기준 → 행 전체 "중지"
  if (await page.locator(`.toolbar select[aria-label="단지"] option[value="${IN}"]`).count()) {
    await page.selectOption('.toolbar select[aria-label="단지"]', IN); await page.waitForTimeout(300);
    out.dcPartFiltered = { closed: await page.locator(`.dday.closed[data-date="${partYmd}"]`).count(), part: await page.locator(`.dday.partclosed[data-date="${partYmd}"]`).count() };
    await page.selectOption('.toolbar select[aria-label="단지"]', ''); await page.waitForTimeout(300);
  } else out.dcPartFiltered = 'no apt option';
  // 창을 다시 열어 테스트아파트도 추가(사유 입력) → 두 단지 중지, 그 다음 전체 단지로 바꾸면 단지별 줄은 정리됨 → 다시 인덕원만
  await page.click(partRow + ' button.ddate.act'); await page.waitForTimeout(200);
  out.dcPartReopen = { checked: await page.locator('.dayclose .dc-opt input:checked').evaluateAll(xs => xs.map(x => x.getAttribute('aria-label') || '전체')), btn: await page.locator('.dayclose button[type=submit]').evaluate(b => b.textContent + (b.disabled ? ' (disabled)' : '')) };
  await page.check('.dayclose .dc-opt input[aria-label="테스트아파트"]'); await page.fill('.dayclose .dc-reason', '단지 행사'); await page.click('.dayclose button[type=submit]'); await page.waitForTimeout(500);
  out.dcTwoApts = { line: await page.locator(partRow + ' .dpart').textContent().catch(() => null), rows: await page.evaluate(d => window.__mockApi.listClosedDays().then(l => l.filter(c => c.day === d).map(c => c.apt + ':' + c.reason)), partYmd),
    other: await page.evaluate(d => window.__mockApi.getSlotStatus(d, '테스트아파트').then(s => s.closed), partYmd) };
  await page.click(partRow + ' button.ddate.act'); await page.waitForTimeout(200);
  await page.check('.dayclose .dc-opt.all input'); await page.waitForTimeout(100);
  out.dcAllOver = { disabled: await page.locator('.dayclose .dc-opt input:disabled').count(), on: await page.locator('.dayclose .dc-opt.on').count() };
  await page.click('.dayclose button[type=submit]'); await page.waitForTimeout(500);
  out.dcAllSaved = { closed: await page.locator(`.dday.closed[data-date="${partYmd}"]`).count(), rows: await page.evaluate(d => window.__mockApi.listClosedDays().then(l => l.filter(c => c.day === d).map(c => c.apt + ':' + c.reason)), partYmd) };
  await page.click(partRow + ' button.ddate.act'); await page.waitForTimeout(200);
  await page.uncheck('.dayclose .dc-opt.all input'); await page.check(`.dayclose .dc-opt input[aria-label="${IN}"]`); await page.click('.dayclose button[type=submit]'); await page.waitForTimeout(500);
  out.dcBackToPart = await page.evaluate(d => window.__mockApi.listClosedDays().then(l => l.filter(c => c.day === d).map(c => c.apt + ':' + c.reason)), partYmd);
  // 취소·바깥 클릭은 저장하지 않음
  await page.click(partRow + ' button.ddate.act'); await page.waitForTimeout(200); await page.uncheck(`.dayclose .dc-opt input[aria-label="${IN}"]`); await page.click('.dayclose button:has-text("취소")'); await page.waitForTimeout(200);
  out.dcCancel = { open: await page.locator('.dayclose').count(), part: await page.locator(`.dday.partclosed[data-date="${partYmd}"]`).count() };
  const addCell = page.locator(`.dday[data-date="${closedYmd}"] .dslot.empty.addable`).nth(1);   // 12~14시 칸
  out.gridAddLabel = await addCell.getAttribute('aria-label');
  await addCell.click(); await page.waitForTimeout(300); await page.click('.dayclose .dc-add'); await page.waitForTimeout(400);   // 43차: 빈 칸 → 시간대 창 → "이 시간대로 신청 추가"
  out.gridAddFormPlace = await page.locator(`.dday[data-date="${closedYmd}"] form.narrow`).count();   // 29차: 폼이 그 날 행 아래에 열림
  out.gridAddForm = { title: await page.textContent('form.narrow h3').then(x => x.replace(/\s+/g, ' ')), date: await page.inputValue('form.narrow input[type=date]'), time: await page.inputValue('form.narrow input[name=dtime]:checked, form.narrow input[name=time]:checked').catch(() => null),   // 29차: 추가는 직접 입력 모드(dtime)가 기본
    closedNote: await page.textContent('form.narrow .slot-closed').catch(() => null), inView: await page.locator('form.narrow').evaluate(el => el.getBoundingClientRect().top >= -5 && el.getBoundingClientRect().top < window.innerHeight) };
  await page.click('form.narrow button:has-text("취소")'); await page.waitForTimeout(200);
  // 43차(v22): 시간대별 접수 중지 — 빈 시간대 칸을 누르면 창(그 시간대만 중지: 전체 단지/단지별 + "이 시간대로 신청 추가"). 전체 단지로 막으면 칸 "중지", 단지만 막으면 "일부 중지".
  //  신청 페이지는 그 시간대만 "중지"(선택 불가), 날짜 칩은 그대로 열림. 서버(목업) closed_slots · 접수 거절. 설정 카드의 시간대 select 로도 추가·해제
  const sd43 = new Date(pd); do { sd43.setDate(sd43.getDate() + 1); } while (sd43.getDay() === 0 || sd43.getDay() === 6 || hol[fmt(sd43)] || fmt(sd43) === ymd);
  const slotYmd = fmt(sd43), SLOT = '12:00~14:00';
  await gotoDay(slotYmd);
  const slotCell = () => page.locator(`.dday[data-date="${slotYmd}"] .dslot.empty`).nth(1);   // 12~14시 칸
  out.slotCell = { label: (await slotCell().getAttribute('aria-label')).replace(/^\S+ /, ''), title: await slotCell().getAttribute('title') };
  await slotCell().click(); await page.waitForTimeout(300);
  out.slotSheet = { title: (await page.textContent('.dayclose .dc-head b')).replace(/\d+-\d+-\d+\([월화수목금토일]\)/, 'DATE'), add: await page.locator('.dayclose .dc-add').count(), opts: await page.locator('.dayclose .dc-opt span').allTextContents(), checked: await page.locator('.dayclose .dc-opt input:checked').count() };
  await page.click('.dayclose .dc-add'); await page.waitForTimeout(400);   // "이 시간대로 신청 추가" → 창 닫히고 그 날 행 아래 추가 폼(날짜·시간 채워짐)
  out.slotAddForm = { sheet: await page.locator('.dayclose').count(), form: await page.locator(`.dday[data-date="${slotYmd}"] form.narrow`).count(), time: await page.inputValue('form.narrow input[name=dtime]:checked').catch(() => null) };
  await page.click('form.narrow button:has-text("취소")'); await page.waitForTimeout(200);
  await slotCell().click(); await page.waitForTimeout(300);
  await page.check('.dayclose .dc-opt.all input'); await page.fill('.dayclose .dc-reason', '점심'); await page.click('.dayclose button[type=submit]'); await page.waitForTimeout(500);
  out.slotClosedAll = { toast: cmask(await toastNow()), cell: await slotCell().evaluate(b => ({ cls: b.className, mark: b.querySelector('.u').textContent, label: b.getAttribute('aria-label').replace(/^\S+ /, '') })),
    line: await page.locator(`.dday[data-date="${slotYmd}"] .dslotline`).textContent().catch(() => null), dayClosed: await page.locator(`.dday.closed[data-date="${slotYmd}"], .dday.partclosed[data-date="${slotYmd}"]`).count(), dateBtn: (await page.getAttribute(`.dday[data-date="${slotYmd}"] button.ddate.act`, 'aria-label')).split('현재 ')[1] };
  if (shots) { await page.locator(`.dday[data-date="${slotYmd}"]`).scrollIntoViewIfNeeded(); await shot('18-grid-slot-closed'); }
  out.slotApi = await page.evaluate(async ([d, t, a]) => {
    const A = window.__mockApi; const st = await A.getSlotStatus(d, a);
    const sub = (time, ho) => A.submitPublicRequest({ name: '', phone: '010-9090-' + ho, addr: a + ' 909동 ' + ho + '호', wish: d + ' ' + time, extras: '평형·가격: 25평형(300,000원)' }).then(id => ({ ok: id })).catch(e => ({ err: e.message }));
    const r1 = await sub(t, '1201'); const r2 = await sub('9:00~11:00', '1202'); if (r2.ok) await A.deleteRequest(r2.ok);
    return { closed: st.closed, closedSlots: st.closed_slots, submitClosed: r1.err ?? 'accepted', submitOther: r2.ok ? 'accepted' : r2.err, dayList: (await A.publicClosedDays(a)).some(c => c.day === d),
      rows: (await A.listClosedDays()).filter(c => c.day === d).map(c => (c.apt || '전체') + '|' + c.slot + '|' + c.reason) };
  }, [slotYmd, SLOT, IN]);
  // 창을 다시 열면 전체 단지 체크·사유 → 전체를 풀고 인덕원만 → "일부 중지"(테스트아파트는 그 시간대 접수 가능)
  await slotCell().click(); await page.waitForTimeout(300);
  out.slotReopen = { checked: await page.locator('.dayclose .dc-opt input:checked').evaluateAll(xs => xs.map(x => x.getAttribute('aria-label') || '전체')), reason: await page.inputValue('.dayclose .dc-reason'), btn: await page.locator('.dayclose button[type=submit]').evaluate(b => b.textContent + (b.disabled ? ' (disabled)' : '')) };
  await page.uncheck('.dayclose .dc-opt.all input'); await page.check(`.dayclose .dc-opt input[aria-label="${IN}"]`); await page.click('.dayclose button[type=submit]'); await page.waitForTimeout(500);
  out.slotPart = { cell: await slotCell().evaluate(b => ({ cls: b.className.split(' ').filter(c => c.startsWith('slot')).join(' '), mark: b.querySelector('.u').textContent })), line: await page.locator(`.dday[data-date="${slotYmd}"] .dslotline`).textContent().catch(() => null),
    api: await page.evaluate(([d, t]) => Promise.all([window.__mockApi.getSlotStatus(d, '인덕원센트럴자이아파트'), window.__mockApi.getSlotStatus(d, '테스트아파트')]).then(([a, b]) => ({ main: !!a.closed_slots?.[t], other: !!b.closed_slots?.[t] })), [slotYmd, SLOT]) };
  // 신청 페이지: 그 날 칩은 열려 있고, 12~14시만 "중지"·선택 불가
  await page.goto(base + '/#/apply'); await page.waitForTimeout(600);
  await page.selectOption('select.aptsel', IN).catch(() => null); await page.waitForTimeout(200);
  await page.fill('.unitwrap input.dong', '303'); await page.fill('.unitwrap input.ho', '303'); await page.fill('.phonewrap input', '30303030'); await page.click('.opt:has-text("25평형")'); await page.click('button[type=submit]'); await page.waitForTimeout(500);
  out.slotApply = { chip: await page.locator(`.datestrip .day[aria-label="${slotYmd}"]`).evaluate(b => ({ closed: b.classList.contains('closed'), disabled: b.disabled })) };
  await page.click(`.datestrip .day[aria-label="${slotYmd}"]`); await page.waitForTimeout(400);
  out.slotApply.opts = await page.locator('.opt:has(input[name=time])').evaluateAll(ls => ls.map(l => l.querySelector('span').textContent + ':' + (l.querySelector('.slot-tag')?.textContent ?? '') + (l.querySelector('input').disabled ? ' (disabled)' : '') + (l.classList.contains('slotoff') ? ' slotoff' : '')));
  out.slotApply.msg = await page.locator('.slot-closed').count();   // 날짜 전체 안내는 없음
  if (shots) await shot('19-apply-slot-closed');
  // 설정 카드: 시간대 select 로 다른 날 15~17시(전체 단지) 추가 → 목록 태그 → 하루 전체로 막으면 그 시간대 줄은 정리 → 다시 받기
  await page.goto(base + '/#/settings'); await page.waitForTimeout(500);
  out.slotSelect = await page.locator('.closedform select[aria-label="중지할 시간대"] option').allTextContents();
  await page.fill('.closedform input[aria-label="중지할 날짜"]', slotYmd); await page.selectOption('.closedform select[aria-label="중지할 시간대"]', '15:00~17:00'); await page.click('.closedform button:has-text("접수 중지")'); await page.waitForTimeout(400);
  out.slotCardAdd = { toast: cmask(await toastNow()), rows: await page.locator('.closedlist .tech.closed').evaluateAll(rs => rs.map(r => r.dataset.day.slice(5) + '|' + r.dataset.apt + '|' + r.dataset.slot + '|' + [...r.querySelectorAll('.ctag')].map(x => x.textContent).join(','))) };
  await page.waitForTimeout(2100);
  await page.fill('.closedform input[aria-label="중지할 날짜"]', slotYmd); await page.selectOption('.closedform select[aria-label="중지할 시간대"]', ''); await page.click('.closedform button:has-text("접수 중지")'); await page.waitForTimeout(400);   // 같은 날 하루 전체(전체 단지) → 시간대 줄 2개 정리
  out.slotCardAllDay = { toast: cmask(await toastNow()), rows: await page.evaluate(d => window.__mockApi.listClosedDays().then(l => l.filter(c => c.day === d).map(c => (c.apt || '전체') + '|' + c.slot)), slotYmd) };
  await page.click(`.closedlist .tech.closed[data-day="${slotYmd}"][data-slot=""] button:has-text("다시 받기")`); await page.waitForTimeout(200); await page.click('.modal .sheet button:has-text("다시 받기")'); await page.waitForTimeout(400);
  out.slotCleanup = await page.evaluate(d => window.__mockApi.listClosedDays().then(l => l.filter(c => c.day === d).length), slotYmd);
  await page.goto(base + '/#/requests'); await page.waitForTimeout(500); await expandPast();
  out.techDateBtn = null;   // 기사 화면은 아래 10단계 뒤에 별도 확인 없음(관리자 전용 prop) — 코드에서 admin 조건
  await backToThisWeek();
  out.closedStatus = await page.evaluate(d => window.__mockApi.getSlotStatus(d).then(s => s.closed), closedYmd);
  await page.goto(base + '/#/apply'); await page.waitForTimeout(600);   // 홈을 거치지 않음 → 단지 select
  out.applyAptOptions = await page.locator('select.aptsel option').allTextContents().catch(() => null);
  out.applySizesBeforeApt = await page.locator('fieldset.opts').nth(0).locator('.opt').count();
  await page.selectOption('select.aptsel', '테스트아파트'); await page.waitForTimeout(200);
  out.applySizesTestApt = await page.locator('fieldset.opts').nth(0).locator('.opt').allTextContents();   // 25차: ["30평형 난방배관만200,000원", "30평형 수도+난방배관350,000원"]
  await page.click('fieldset.opts >> nth=0 >> .opt:has-text("난방배관만")'); out.applyHeatPicked = await page.inputValue('input[name=size]:checked');
  // 28차(v18): 하루 한 단지 규칙 해제 + 시간대 정원은 단지별 — ymd 에 인덕원 건이 있어도 테스트아파트는 그 날·그 시간대에 접수 가능
  await page.fill('.unitwrap input.dong', '101'); await page.fill('.unitwrap input.ho', '101'); await page.fill('.phonewrap input', '88881111'); await page.click('button[type=submit]'); await page.waitForTimeout(500);   // → 2단계(날짜 칩)
  out.otherAptChip = await page.locator(`.datestrip .day[aria-label="${ymd}"]`).evaluate(b => ({ cls: b.className, disabled: b.disabled }));   // 기대: 회색 아님·선택 가능
  out.dcChipOther = await page.locator(`.datestrip .day[aria-label="${partYmd}"]`).evaluate(b => ({ cls: b.className, disabled: b.disabled, title: b.title }));   // 40차: 인덕원만 막은 날 — 테스트아파트는 선택 가능
  out.otherAptStatus = await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(s => ({ closed: s.closed, slots: s.slots, capacity: s.capacity })), [ymd, '테스트아파트']);   // 48차(v26): slots 는 단지 무관 전체 — 인덕원이 찬 12~14·15~17 은 1, 팀 없으면 capacity 1
  out.mainAptStatus = await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(s => s.slots), [ymd, '인덕원센트럴자이아파트']);   // 인덕원은 12~14·15~17 각 1
  out.otherAptNoTeam = await page.evaluate(w => window.__mockApi.submitPublicRequest({ name: '', phone: '010-8888-1111', addr: '테스트아파트 101동 101호', wish: w, extras: '평형·가격: 30평형 수도+난방배관(350,000원)' }).then(() => 'accepted').catch(e => 'ERR ' + e.message), ymd + ' 12:00~14:00');   // 팀 없음 → 정원 1 → 거절
  await page.evaluate(() => window.__mockApi.addTeam({ name: '1팀', lead_id: 'u-kim', sub_id: 'u-min' }).then(() => window.__mockApi.addTeam({ name: '2팀', lead_id: 'u-admin', sub_id: null })));   // 팀 2개 → 정원 2
  out.otherAptStatus2 = await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(s => ({ capacity: s.capacity, s12: s.slots['12:00~14:00'], no_team: s.no_team })), [ymd, '테스트아파트']);   // capacity 2 · 12~14 1건 → 남은 자리 1
  const otherId = await page.evaluate(w => window.__mockApi.submitPublicRequest({ name: '', phone: '010-8888-1111', addr: '테스트아파트 101동 101호', wish: w, extras: '평형·가격: 30평형 수도+난방배관(350,000원)' }).then(id => id).catch(e => 'ERR ' + e.message), ymd + ' 12:00~14:00');
  out.otherAptSubmit = String(otherId).startsWith('ERR') ? otherId : 'accepted';   // 인덕원이 12~14 를 쓰고 있어도 정원 2 라 접수됨(1팀 자동 배정)
  out.otherAptThird = await page.evaluate(w => window.__mockApi.submitPublicRequest({ name: '', phone: '010-8888-2222', addr: '테스트아파트 101동 102호', wish: w, extras: '평형·가격: 30평형 수도+난방배관(350,000원)' }).then(() => 'accepted').catch(e => 'ERR ' + e.message), ymd + ' 12:00~14:00');   // 3건째 → 정원 2 → 거절
  if (!String(otherId).startsWith('ERR')) await page.evaluate(id => window.__mockApi.deleteRequest(id), otherId);   // 뒤 검사에 영향 없게 정리
  await page.evaluate(() => window.__mockApi.listTeams().then(async l => { for (const t of l) await window.__mockApi.deleteTeam(t.id); }));
  await page.click('.apply-head .linkbtn'); await page.waitForTimeout(300);   // ‹ → 1단계로 (같은 해시로 goto 하면 SPA 가 안 움직임)
  await page.selectOption('select.aptsel', '인덕원센트럴자이아파트'); await page.waitForTimeout(200);
  out.applySizesMainApt = await page.locator('fieldset.opts').nth(0).locator('.opt').count();
  await page.goto(base + '/#/requests'); await page.waitForTimeout(400); await expandPast();
  out.gridNav = { count: await page.locator('.dnav').count(), prevDisabled: await page.locator('.dnav button[aria-label="이전 달"]').isDisabled(), pager: await page.locator('.pager').count() };   // 20차: 페이지 대신 달 단위 넘기기
  await page.fill('.toolbar input.search', '없는검색어zzz'); await page.waitForTimeout(200);
  out.gridEmpty = { note: await page.textContent('.reqsum .note'), slots: await page.locator('.dslot.has').count(), days: await page.locator('.dday.free').count() }; await page.fill('.toolbar input.search', '');
  // 48차(v26): 같은 단지·같은 시간대 2건은 정상(정원 = 팀 수) — 옛 "중복" 대표 칸·펼침 없음. 한 칸에 두 건을 팀 순(1팀 위 · 2팀 아래)으로 쌓고 칸 위에 팀 배지.
  //  첫 칸의 건을 2팀(관리자)으로, 같은 시간대에 새로 추가한 건을 1팀(김성동)으로 → 나중 건이 위(1팀). 누르면 각각 세부 카드, 다른 건을 누르면 먼저 열린 것은 닫힘 → 원복
  const firstSlot = await page.locator('.dslot.has').first().getAttribute('aria-label');
  const firstReq = await page.evaluate(async lbl => { const L = await window.__mockApi.listRequests(); return L.find(r => lbl.includes(r.addr)); }, firstSlot);
  await page.evaluate(() => window.__mockApi.addTeam({ name: '1팀', lead_id: 'u-kim', sub_id: 'u-min' }).then(() => window.__mockApi.addTeam({ name: '2팀', lead_id: 'u-admin', sub_id: null })));
  const stackNew = await page.evaluate(async w => { const r = await window.__mockApi.createRequest({ name: '', phone: '010-3333-4444', addr: '인덕원센트럴자이아파트 501동 902호', wish: w, extras: '평형·가격: 25평형(300,000원)' });
    await window.__mockApi.updateRequest(r.id, { status: '접수완료', assignee_id: 'u-kim', assignee_name: '김성동', assignee2_id: 'u-min', assignee2_name: '민동기' }); return r.id; }, firstReq.wish);
  await page.evaluate(id => window.__mockApi.updateRequest(id, { status: '접수완료', assignee_id: 'u-admin', assignee_name: '관리자', assignee2_id: null, assignee2_name: null }), firstReq.id);
  await page.click('button:has-text("새로고침")'); await page.waitForTimeout(500); await expandPast();
  out.stackCell = { legacy: await page.locator('.dslot.has.group, .dslot.has.clash, .dclash, .dhint.clash').count(), capacity: await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(s => s.capacity), [firstReq.wish.slice(0, 10), '인덕원센트럴자이아파트']),
    cell: await page.locator(`.dslot.has[data-id="${stackNew}"]`).locator('xpath=..').locator('.dslot.has').evaluateAll(bs => bs.map(b => (b.dataset.team ?? '-') + '|' + (b.querySelector('.tm')?.textContent ?? '') + '|' + b.getAttribute('aria-label'))) };   // ["1팀|1팀|… 501동 902호 접수완료 1팀", "2팀|2팀|…"]
  await page.click(`.dslot.has[data-id="${stackNew}"]`); await page.waitForTimeout(250);
  out.stackOpen1 = { details: await page.locator('.ddetail').count(), addr: await page.textContent('.ddetail .rname').catch(() => null), team: await page.locator('.ddetail .pill.team').textContent().catch(() => null) };
  await page.click(`.dslot.has[data-id="${firstReq.id}"]`); await page.waitForTimeout(250);
  out.stackOpen2 = { details: await page.locator('.ddetail').count(), onIds: await page.locator('.dslot.has.on').evaluateAll(bs => bs.map(b => b.dataset.id)), secondIsFirst: (await page.locator('.dslot.has.on').first().getAttribute('data-id')) === firstReq.id };
  await page.click(`.dslot.has[data-id="${firstReq.id}"]`); await page.waitForTimeout(200);
  out.stackClosed = await page.locator('.ddetail').count();
  // 48차 ②: 팀 표시는 "지정된 기사가 속한 팀" 기준 — 자동 배정(2팀 · 자동)된 건의 기사를 1팀 사람으로 바꾸면 "1팀"(자동 아님), 어느 팀에도 없는 기사로 바꾸면 팀 표시 없음. 카드에 "수정 시각"
  const team2 = await page.evaluate(() => window.__mockApi.listTeams().then(l => l.find(t => t.name === '2팀').id));
  await page.evaluate(([id, t2]) => window.__mockApi.updateRequest(id, { assignee_id: 'u-admin', assignee_name: '관리자', assignee2_id: null, assignee2_name: null }).then(() => window.__mockApi.updateRequest(id, { team_id: t2, auto_assigned_at: new Date().toISOString(), submitted_at: new Date(Date.now() - 7200000).toISOString() })), [stackNew, team2]);   // 자동 배정처럼(2팀·자동), 신청은 2시간 전으로
  const openStack = async () => { await page.click('button:has-text("새로고침")'); await page.waitForTimeout(400); await expandPast(); if (!(await page.locator(`.dslot.has[data-id="${stackNew}"].on`).count())) { await page.click(`.dslot.has[data-id="${stackNew}"]`); await page.waitForTimeout(250); } };
  await openStack();
  out.teamFollow0 = { pill: await page.locator('.ddetail .pill.team').textContent().catch(() => null), slot: await page.getAttribute(`.dslot.has[data-id="${stackNew}"]`, 'data-team'), when: await page.textContent('.ddetail .rwhen') };   // "2팀 · 자동" · 신청 + 수정
  // 48차 ③: 기사 변경 패널 맨 위 "팀으로 채우기" — 1팀 고르면 정·부가 김성동·민동기로 채워짐. 저장 → "1팀"(자동 없음). 한 명만 팀 소속(민동기만)이면 팀 표시 없음
  await page.click('.ddetail .racts button:has-text("기사 변경")'); await page.waitForTimeout(250);
  out.teamFillOpts = await page.locator('.acceptpanel select[aria-label="팀 선택"] option').allTextContents();   // ["직접 선택", "1팀 — 김성동 · 민동기", "2팀 — 관리자B"]
  out.teamFillBefore = await page.locator('.acceptpanel select[aria-label="팀 선택"]').inputValue() === team2;   // 지금 정=관리자 → 2팀 선택돼 보임
  const team1 = await page.evaluate(() => window.__mockApi.listTeams().then(l => l.find(t => t.name === '1팀').id));
  await page.selectOption('.acceptpanel select[aria-label="팀 선택"]', team1); await page.waitForTimeout(150);
  out.teamFillPicked = { lead: await page.locator('.acceptpanel select[aria-label="정 기사"]').inputValue(), sub: await page.locator('.acceptpanel select[aria-label="부 기사"]').inputValue() };   // u-kim · u-min
  await page.click('.acceptpanel button:has-text("기사 변경 저장")'); await page.waitForTimeout(500);
  await openStack();
  out.teamFollow1 = { pill: await page.locator('.ddetail .pill.team').textContent().catch(() => null), slot: await page.getAttribute(`.dslot.has[data-id="${stackNew}"]`, 'data-team'), mock: await page.evaluate(id => window.__mockApi.listRequests().then(L => { const r = L.find(x => x.id === id); return { lead: r.assignee_name, sub: r.assignee2_name, team: r.team_id ? 'set' : null, auto: r.auto_assigned_at }; }), stackNew) };   // "1팀"(자동 없음) · 김성동·민동기 · team_id 1팀 · auto null
  await page.evaluate(id => window.__mockApi.updateRequest(id, { assignee_id: 'u-min', assignee_name: '민동기', assignee2_id: null, assignee2_name: null }), stackNew);   // 민동기 혼자 → 1팀 구성과 다름
  await openStack();
  out.teamFollow1b = { pill: await page.locator('.ddetail .pill.team').count(), slot: await page.getAttribute(`.dslot.has[data-id="${stackNew}"]`, 'data-team'), mockTeam: await page.evaluate(id => window.__mockApi.listRequests().then(L => L.find(x => x.id === id).team_id), stackNew) };   // 팀 표시 없음 · team_id null
  await page.evaluate(t1 => window.__mockApi.setTeam(t1, { sub_id: null }), team1);   // 민동기를 1팀에서 뺌 → 어느 팀에도 없음
  await openStack();
  out.teamFollow2 = { pill: await page.locator('.ddetail .pill.team').count(), slot: await page.getAttribute(`.dslot.has[data-id="${stackNew}"]`, 'data-team'), hasteam: await page.locator(`.dslot.has[data-id="${stackNew}"].hasteam`).count() };   // 팀 표시 없음
  await page.click(`.dslot.has[data-id="${stackNew}"]`); await page.waitForTimeout(200);
  await page.evaluate(([id, r]) => window.__mockApi.updateRequest(id, { status: r.status, assignee_id: r.assignee_id, assignee_name: r.assignee_name, assignee2_id: r.assignee2_id ?? null, assignee2_name: r.assignee2_name ?? null }), [firstReq.id, firstReq]);
  await page.evaluate(id => window.__mockApi.deleteRequest(id), stackNew);
  await page.evaluate(() => window.__mockApi.listTeams().then(async l => { for (const t of l) await window.__mockApi.deleteTeam(t.id); }));
  await page.click('button:has-text("새로고침")'); await page.waitForTimeout(400); await expandPast();
  out.stackAfter = { cells2: await page.locator('.dcell:has(.dslot.has:nth-child(2))').count(), teams: await page.evaluate(() => window.__mockApi.listTeams().then(l => l.length)) };
  // 9-2. 홍보물 QR 꼬리표: #/apply?src=elevator 로 접수하면 항목에 "홍보: elevator"
  await page.goto(base + '/#/apply?src=elevator!'); await page.waitForTimeout(600);
  out.promoPage = await page.textContent('.applyform h2');
  await page.fill('.unitwrap input.dong', '105'); await page.fill('.unitwrap input.ho', '301'); await page.type('.phonewrap input', '77776666');
  await page.selectOption('select.aptsel', '인덕원센트럴자이아파트').catch(() => null); await page.waitForTimeout(200);
  await page.click('.opt:has-text("25평형")'); await page.click('button[type=submit]'); await page.waitForTimeout(300);
  out.closedChip = await page.locator(`.datestrip .day[aria-label="${closedYmd}"]`).evaluate(b => ({ cls: b.className, disabled: b.disabled, title: b.title }));   // 22차: 접수 중지일 칩 회색·선택 불가
  out.dcChipMain = await page.locator(`.datestrip .day[aria-label="${partYmd}"]`).evaluate(b => ({ cls: b.className, disabled: b.disabled, title: b.title }));   // 40차: 인덕원 신청 화면에서는 회색·선택 불가
  await page.evaluate(([d, a]) => window.__mockApi.removeClosedDay(d, a), [partYmd, IN]);   // 뒤 단계에 영향이 없게 단지별 중지 정리
  out.holidayChip = await page.locator('.datestrip .day.closed').evaluateAll(bs => bs.map(b => b.getAttribute('aria-label') + ' ' + b.title)).then(l => l.filter(x => !x.startsWith(partYmd)));   // 공휴일도 같이 회색(4주 안의 공휴일)
  await page.click(`.datestrip .day[aria-label="${ymd}"]`); await page.waitForTimeout(400);
  await page.click('.opt:has-text("9:00~11:00")'); await page.click('button[type=submit]'); await page.waitForTimeout(300); await page.click('button[type=submit]'); await page.waitForTimeout(400);   // 12~14·15~17 은 앞에서 접수됨
  out.promoDone = await page.textContent('.apply-done h2').catch(() => null);
  await page.goto(base + '/#/requests'); await page.waitForTimeout(400); await expandPast();
  await page.fill('.toolbar input.search', '홍보: elevator'); await page.waitForTimeout(200); await gotoSlot();
  if (await page.locator('.dslot.has').count()) { await page.click('.dslot.has >> nth=0'); await page.waitForTimeout(250); }
  out.promoCard = { cards: await page.locator('.dslot.has').count(), extras: await page.locator('.req .rmeta:has-text("홍보")').first().textContent().catch(() => null) };
  await page.fill('.toolbar input.search', '');
  // 11. 45차(v24): 출동 팀(기사 관리) → 단지 팀 우선순위(설정) → 신청 페이지 접수 자동 배정 → "자동 배정" 버튼 사유 → 기사 완료 건 펼침 → 단지 QR·링크
  await page.goto(base + '/#/techs'); await page.waitForTimeout(500);
  out.teamsEmpty = { card: await page.locator('.teamscard').count(), empty: await page.locator('.teamscard .empty').count(), autoBtn: 0 };
  await page.click('.teamscard button:has-text("＋ 팀 추가")'); await page.waitForTimeout(200);
  out.teamFormDefault = await page.inputValue('.teamform input[aria-label="팀 이름"]');   // "1팀"
  await page.selectOption('.teamform select[aria-label="팀 정 기사"]', 'u-kim'); await page.selectOption('.teamform select[aria-label="팀 부 기사"]', 'u-min');
  await page.click('.teamform button:has-text("팀 추가")'); await page.waitForTimeout(400);
  out.team1Toast = await toastNow();
  out.team1Row = await page.locator('.teamrow[data-team="1팀"] .note').textContent().then(x => x.replace(/\s+/g, ' '));
  await page.click('.teamscard button:has-text("＋ 팀 추가")'); await page.waitForTimeout(200);
  out.team2Default = await page.inputValue('.teamform input[aria-label="팀 이름"]');   // "2팀"
  out.team2KimDisabled = await page.locator('.teamform select[aria-label="팀 정 기사"] option[value="u-kim"]').evaluate(o => ({ disabled: o.disabled, text: o.textContent }));   // 다른 팀에 든 기사는 비활성 "김성동 · 1팀"
  await page.selectOption('.teamform select[aria-label="팀 정 기사"]', 'u-admin');
  await page.click('.teamform button:has-text("팀 추가")'); await page.waitForTimeout(400);
  out.teamRows = await page.locator('.teamrow').evaluateAll(rs => rs.map(r => r.dataset.team));
  out.teamDup = await page.evaluate(() => window.__mockApi.addTeam({ name: '3팀', lead_id: 'u-min', sub_id: null }).then(() => 'added').catch(e => e.message));   // 민동기는 1팀 부 → 거절
  out.teamBadge = await page.locator('.tech .trole.team').allTextContents();   // 기사 행 배지: 관리자 "2팀 정", 김성동 "1팀 정", 민동기 "1팀 부"
  // 기사별 완료 건 펼침 — 김성동(목업 완료 q3 + 테스트에서 완료한 건)
  const kimDone = await page.evaluate(() => window.__mockApi.listRequests().then(l => l.filter(r => r.status === '완료' && (r.assignee_id === 'u-kim' || r.assignee2_id === 'u-kim')).length));
  const kimRow45 = page.locator('.tech:has(.tname:has-text("김성동"))').first();
  out.doneBtn = await kimRow45.locator('.donebtn').textContent();   // "완료 N건"
  await kimRow45.locator('.donebtn').click(); await page.waitForTimeout(250);
  out.doneBox = { rows: await page.locator('.donebox[data-tech="김성동"] .donerow').count(), expect: kimDone, first: await page.locator('.donebox[data-tech="김성동"] .donerow').first().evaluate(r => Array.from(r.children).map(c => c.textContent)),
    roles: await page.locator('.donebox[data-tech="김성동"] .drole').allTextContents(), head: (await page.textContent('.donebox[data-tech="김성동"] .note')).replace(/\s+/g, ' ').slice(0, 40) };
  const adminDone = await page.evaluate(() => window.__mockApi.listRequests().then(l => l.filter(r => r.status === '완료' && (r.assignee_id === 'u-admin' || r.assignee2_id === 'u-admin')).length));
  out.doneBoxAdmin = { ...(await page.locator('.tech:has(.tname:has-text("관리자")) .donebtn').first().evaluate(b => ({ text: b.textContent, disabled: b.disabled }))), expect: adminDone };   // 완료 0건이면 비활성
  await shot('12-techs-teams');
  // 설정: 단지 정보의 팀 우선순위(기본 1팀 → 2팀) → 2팀 → 1팀 으로 저장
  await page.goto(base + '/#/settings'); await page.waitForTimeout(500);
  const inRow = page.locator(`.tech:has(.tname:text-is("${IN}"))`).first();
  out.aptTeamsDefault = await inRow.locator('.aptteams').textContent().then(x => x.replace(/\s+/g, ' '));
  await inRow.locator('button:has-text("단지 정보")').click(); await page.waitForTimeout(250);
  out.prioRows = await page.locator('.teamprio .priorow .pt').allTextContents();
  await page.click('.teamprio .priorow:nth-child(3) button[aria-label="2팀 우선순위 위로"]'); await page.waitForTimeout(100);   // .note 가 첫 자식
  out.prioAfterMove = await page.locator('.teamprio .priorow .pt').allTextContents();
  await page.click('button:has-text("단지 정보 저장")'); await page.waitForTimeout(400);
  out.prioSaved = { toast: await toastNow(), line: await page.locator(`.tech:has(.tname:text-is("${IN}"))`).first().locator('.aptteams').textContent().then(x => x.replace(/\s+/g, ' ')),
    api: await page.evaluate(() => window.__mockApi.adminListApartments().then(l => l.find(a => a.name === '인덕원센트럴자이아파트').team_priority)) };
  // 단지 QR·링크
  await inRow.locator('button:has-text("QR·링크")').click(); await page.waitForTimeout(300);
  out.aptQr = { svg: await page.locator('.aptqr .qrimg svg').count(), url: await page.inputValue('.aptqr .qrurl'), expectUrl: base + '/#/apply?apt=' + encodeURIComponent(IN), btns: await page.locator('.aptqr .qrbtns button').allTextContents() };
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('.aptqr button:has-text("QR 저장 (PNG)")')]);
  out.aptQr.png = dl ? dl.suggestedFilename() : null;
  const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('.aptqr button:has-text("QR 저장 (SVG)")')]);
  out.aptQr.svgFile = dl2 ? dl2.suggestedFilename() : null;
  await page.click('.aptqr button:has-text("링크 복사")'); await page.waitForTimeout(300);
  out.aptQr.copyToast = await toastNow();
  await shot('13-settings-qr');
  // 신청 페이지 접수 → 자동 배정: 인덕원 = 2팀(관리자) → 1팀. 자유로운 평일 D(오늘+40일 이후 첫 평일)
  const D = weekday(40), TA = '테스트아파트';
  const sub45 = (addr, w, ph) => page.evaluate(([a, w2, p2]) => window.__mockApi.submitPublicRequest({ name: '', phone: p2, addr: a, wish: w2, extras: a.startsWith('테스트') ? '평형·가격: 30평형 수도+난방배관(350,000원)' : '평형·가격: 25평형(300,000원)' }).then(id => id).catch(e => 'ERR ' + e.message), [addr, w, ph]);
  const row = id => page.evaluate(i => window.__mockApi.listRequests().then(l => { const r = l.find(x => x.id === i); return r && { status: r.status, lead: r.assignee_name, sub: r.assignee2_name, team: r.team_id, auto: !!r.auto_assigned_at }; }), id);
  const teamName = async id => page.evaluate(t => window.__mockApi.listTeams().then(l => l.find(x => x.id === t)?.name ?? null), id);
  // 50차(v27): 단지별 "배정 제외" 팀 — 설정 단지 정보의 우선순위 행마다 체크박스. 인덕원은 지금 2팀 → 1팀 순서 → 2팀을 제외하면 1팀으로, 모두 제외하면 신청 페이지 마감
  const D50 = weekday(60);
  await page.goto(base + '/#/settings'); await page.waitForTimeout(500);
  const inRow50 = page.locator(`.tech:has(.tname:text-is("${IN}"))`).first();
  await inRow50.locator('button:has-text("단지 정보")').click(); await page.waitForTimeout(250);
  out.exclBoxes = { boxes: await page.locator('.teamprio .priorow input[type=checkbox]').count(), off: await page.locator('.teamprio .priorow.off').count(), warn: await page.locator('.teamprio .warn.exclall').count() };   // 2 · 0 · 0
  await page.check('.teamprio input[aria-label="2팀 배정 제외"]'); await page.waitForTimeout(100);
  out.exclChecked = { off: await page.locator('.teamprio .priorow.off').count(), pn: await page.locator('.teamprio .priorow.off .pn').textContent(), warn: await page.locator('.teamprio .warn.exclall').count() };   // 1 · "–" · 0
  await page.check('.teamprio input[aria-label="1팀 배정 제외"]'); await page.waitForTimeout(100);
  out.exclAllWarn = await page.locator('.teamprio .warn.exclall').count();   // 모두 제외 경고 1
  await page.uncheck('.teamprio input[aria-label="1팀 배정 제외"]'); await page.waitForTimeout(100);
  await page.click('button:has-text("단지 정보 저장")'); await page.waitForTimeout(400);
  const t1id50 = await page.evaluate(() => window.__mockApi.listTeams().then(l => l.find(t => t.name === '1팀').id));
  const t2id50 = await page.evaluate(() => window.__mockApi.listTeams().then(l => l.find(t => t.name === '2팀').id));
  out.exclSaved = { toast: await toastNow(), line: await page.locator(`.tech:has(.tname:text-is("${IN}"))`).first().locator('.aptteams').textContent().then(x => x.replace(/\s+/g, ' ')),
    api: await page.evaluate(() => window.__mockApi.adminListApartments().then(l => l.find(a => a.name === '인덕원센트럴자이아파트').team_exclude)), expect: [t2id50] };   // "팀 우선순위 1팀 · 배정 제외 2팀"
  const ex1 = await sub45(IN + ' 601동 101호', D50 + ' 9:00~11:00', '010-5050-0001'); const exr1 = await row(ex1);
  out.exclAssign = { ...exr1, team: await teamName(exr1.team) };   // 2팀 제외 → 1팀(김성동)
  await page.evaluate(([ids]) => window.__mockApi.adminListApartments().then(l => window.__mockApi.setApartment(l.find(a => a.name === '인덕원센트럴자이아파트').id, { team_exclude: ids })), [[t1id50, t2id50]]);   // 모두 제외
  out.exclAll = { status: await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(s => ({ closed: !!s.closed, no_team: s.no_team, day: s.no_team_day })), [D50, IN]),
    submit: await sub45(IN + ' 601동 102호', D50 + ' 12:00~14:00', '010-5050-0002'),   // ERR 마감
    other: await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(s => ({ closed: !!s.closed, day: s.no_team_day })), [D50, TA]),   // 테스트아파트는 영향 없음
    closedDays: await page.evaluate(([d, a]) => window.__mockApi.publicClosedDays(a).then(l => l.filter(c => c.day === d).map(c => c.kind)), [D50, IN]) };   // ['staff']
  const exHeld = await page.evaluate(([d]) => window.__mockApi.createRequest({ name: '', phone: '010-5050-0003', addr: '인덕원센트럴자이아파트 601동 103호', wish: d + ' 15:00~17:00', extras: '평형·가격: 25평형(300,000원)' }).then(r => r.id), [D50]);
  out.exclAutoBtn = await page.evaluate(i => window.__mockApi.autoAssign(i), exHeld);   // assigned false · reason "1팀: 이 단지 배정 제외 · 2팀: 이 단지 배정 제외"
  await page.goto(base + '/#/settings'); await page.waitForTimeout(500);
  out.exclAllLine = await page.locator(`.tech:has(.tname:text-is("${IN}"))`).first().locator('.aptteams').textContent().then(x => x.replace(/\s+/g, ' '));   // "모든 팀 배정 제외 (…) — 신청 페이지 마감, 수동 지정만"
  await page.evaluate(() => window.__mockApi.adminListApartments().then(l => window.__mockApi.setApartment(l.find(a => a.name === '인덕원센트럴자이아파트').id, { team_exclude: [] })));   // 정리: 제외 해제
  await page.evaluate(async ids => { const A = window.__mockApi; for (const i of ids) await A.deleteRequest(i); }, [ex1, exHeld]);
  out.exclCleared = await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(s => s.no_team_day), [D50, IN]);   // false
  const a1 = await sub45(IN + ' 501동 101호', D + ' 9:00~11:00', '010-4545-0001'); const r1 = await row(a1);
  out.autoIn = { ...r1, team: await teamName(r1.team) };   // 2팀(관리자) — 우선순위 2팀 → 1팀
  const a2 = await sub45(TA + ' 501동 102호', D + ' 9:00~11:00', '010-4545-0002'); const r2 = await row(a2);
  out.autoOther = { ...r2, team: await teamName(r2.team) };   // 2팀은 같은 날 인덕원 → 1팀(김성동·민동기)
  const a3 = await sub45(IN + ' 501동 103호', D + ' 12:00~14:00', '010-4545-0003'); const r3 = await row(a3);
  out.autoIn2 = { ...r3, team: await teamName(r3.team) };   // 2팀(같은 단지라 같은 날 계속)
  const a4 = await sub45(TA + ' 501동 104호', D + ' 12:00~14:00', '010-4545-0004'); const r4 = await row(a4);
  out.autoOther2 = { ...r4, team: await teamName(r4.team) };   // 1팀
  await page.evaluate(([d]) => window.__mockApi.addVacation({ tech_id: 'u-min', start_day: d, end_day: d, note: '' }), [D]);   // 이 뒤 테스트아파트 건은 1팀 휴가(민동기)·2팀 같은 날 인덕원 → 자동 배정 불가
  // 배정 가능한 팀이 없는 시간대/날은 신청 페이지 마감(v24 ④-2): 테스트아파트 D 는 1팀 휴가·2팀 인덕원 → 세 시간대 모두 no_team → 하루 마감, 접수 거절. 인덕원 D 15시는 2팀 가능
  out.noTeam = { ta: await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(s => ({ closed: s.closed, no_team: s.no_team, day: s.no_team_day })), [D, TA]),
    inn: await page.evaluate(([d, a]) => window.__mockApi.getSlotStatus(d, a).then(s => ({ closed: s.closed, no_team: s.no_team, day: s.no_team_day })), [D, IN]),
    submit: await sub45(TA + ' 501동 107호', D + ' 15:00~17:00', '010-4545-0007'),
    closedDays: await page.evaluate(([d, a]) => window.__mockApi.publicClosedDays(a).then(l => l.filter(c => c.day === d).map(c => c.kind)), [D, TA]),
    closedDaysIn: await page.evaluate(([d, a]) => window.__mockApi.publicClosedDays(a).then(l => l.filter(c => c.day === d).map(c => c.kind)), [D, IN]) };
  // 신청 페이지에서 보면: 테스트아파트는 D 칩 회색 "마감"
  await page.goto(base + '/#/apply?apt=' + encodeURIComponent(TA)); await page.waitForTimeout(500);
  await page.fill('.unitwrap input.dong', '501'); await page.fill('.unitwrap input.ho', '108'); await page.type('.phonewrap input', '45450008'); await page.click('.opt:has-text("30평형")'); await page.click('button[type=submit]'); await page.waitForTimeout(400);
  await page.fill('input[type=date]', D); await page.waitForTimeout(500);   // D 는 4주 칩 밖 — 달력 입력으로
  out.noTeamApply = { msg: await page.textContent('.slot-closed').catch(() => null), disabled: await page.locator('input[name=time]:disabled').count() };   // 하루 마감 문구 + 시간대 3개 비활성
  await page.goto(base + '/#/requests'); await page.waitForTimeout(400); await expandPast();
  const held = await page.evaluate(([d]) => window.__mockApi.createRequest({ name: '', phone: '010-4545-0006', addr: '테스트아파트 501동 106호', wish: d + ' 15:00~17:00', extras: '평형·가격: 30평형 수도+난방배관(350,000원)' }).then(r => r.id), [D]);
  out.manualStaysNew = await row(held);   // 관리자 수동 추가는 자동 배정하지 않음 → 신규
  await page.goto(base + '/#/requests'); await page.waitForTimeout(500); await expandPast(); await gotoDay(D);
  out.teamPills = await page.locator(`.dday[data-date="${D}"] .dslot.has`).evaluateAll(bs => bs.map(b => b.getAttribute('aria-label')));
  await page.click(`.dday[data-date="${D}"] .dslot.has[aria-label*="106호"]`); await page.waitForTimeout(250);
  out.autoBtn = await page.locator('.ddetail .racts button.auto').count();
  await page.click('.ddetail .racts button.auto'); await page.waitForTimeout(500);
  out.autoBtnToast = await toastNow();   // 1팀: 휴가(민동기) · 2팀: 같은 날 인덕원 — 또는 같은 시간대
  out.heldStill = await row(held);
  await page.click(`.dday[data-date="${D}"] .dslot.has[aria-label*="101호"]`); await page.waitForTimeout(250);
  out.teamPillCard = await page.locator('.ddetail .pill.team').textContent().catch(() => null);   // "2팀 · 자동"
  await page.click('.ddetail .racts button:has-text("기사 변경")'); await page.waitForTimeout(250);
  await page.selectOption('.acceptpanel select[aria-label="정 기사"]', 'u-kim'); await page.waitForTimeout(150);
  out.teamOtherWarn = await page.locator('.acceptpanel .warn.teamother').textContent().catch(() => null);   // 김성동은 같은 날 테스트아파트 일정 → 경고
  await page.click('.acceptpanel button:has-text("취소")'); await page.waitForTimeout(150);
  await shot('14-requests-team');
  // 정리: 휴가 삭제 · 테스트 건 삭제 · 팀 삭제(팀 삭제 → team_id null, 기사 지정 유지)
  await page.evaluate(async ([d]) => { const A = window.__mockApi; for (const v of await A.listVacations()) if (v.tech_id === 'u-min' && v.start_day === d) await A.removeVacation(v.id); }, [D]);
  const t2 = await page.evaluate(() => window.__mockApi.listTeams().then(l => l.find(t => t.name === '2팀').id));
  await page.evaluate(t => window.__mockApi.deleteTeam(t), t2);
  out.teamDeleted = { ...(await row(a1)), teams: await page.evaluate(() => window.__mockApi.listTeams().then(l => l.map(t => t.name))) };   // team null · 정 관리자 유지
  await page.evaluate(async ids => { const A = window.__mockApi; for (const i of ids) await A.deleteRequest(i); }, [a1, a2, a3, a4, held]);
  await page.evaluate(() => window.__mockApi.listTeams().then(async l => { for (const t of l) await window.__mockApi.deleteTeam(t.id); }));
  await page.evaluate(() => window.__mockApi.adminListApartments().then(async l => { for (const a of l) await window.__mockApi.setApartment(a.id, { team_priority: [], team_exclude: [] }); }));
  await backToThisWeek();
  // 12. 47차(v25): 기사별 요일 휴무 — 기사 관리 "휴가·휴무" 패널의 요일 휴무 편집기(김성동 매주 금 15~17) → 2명 남아 영향 없음 → 관리자도 금 15~17 휴무(목업) → 그 시간대만 마감(현황·접수 거절·불가일 목록엔 없음)
  //     → 민동기·관리자 수요일 하루 전체 휴무 → 수요일 하루 마감(불가일 staff) · 격자 한 줄 → 팀 자동 배정이 휴무 팀을 건너뜀 · 기사 지정 목록에서 숨김 · 내 정보 편집기 · 삭제
  //     + 완료 기록 주소 수정(잘못 입력한 채 완료한 건)
  const nextDow = (dw) => { const d = new Date(Date.now() + 86400000 * 3); while ((d.getDay() === 0 ? 7 : d.getDay()) !== dw || hol[fmt(d)] || fmt(d) === closedYmd) d.setDate(d.getDate() + 1); return fmt(d); };   // 51차: 22차에서 막아 둔 접수 중지일(오늘+8)과 겹치지 않게(목요일 실행 때 금요일이 겹쳤음)
  const FRI = nextDow(5), WED = nextDow(3), THU = nextDow(4);
  await page.goto(base + '/#/techs'); await page.waitForTimeout(500);
  const kimRow47 = page.locator('.techlist .tech:has-text("김성동")');
  out.woffBtn = await kimRow47.locator('button.vacbtn').textContent();   // "휴가·휴무"
  // 48차: 기사 카드 정산 기간(전달 30일~이달 29일) 완료 건수 + "지난 기간" 12개 목록(숫자만)
  {
    const mockDone = await page.evaluate(() => window.__mockApi.listRequests().then(L => L.filter(r => r.status === '완료' && (r.assignee_id === 'u-kim' || r.assignee2_id === 'u-kim')).map(r => r.record?.work_date || (r.completed_at || '').slice(0, 10))));
    const line = await kimRow47.locator('.tsettle').textContent();
    const m = /정산 (\d+)\/(\d+)~(\d+)\/(\d+) · 완료 (\d+)건/.exec(line);
    const inPeriod = (d, y) => { const s = `${y}-${String(m[1]).padStart(2, '0')}-${String(m[2]).padStart(2, '0')}`, e = `${y}-${String(m[3]).padStart(2, '0')}-${String(m[4]).padStart(2, '0')}`; return d >= (s > e ? s.replace(String(y), String(y - 1)) : s) && d <= e; };
    const y = new Date().getFullYear(), expect = mockDone.filter(d => inPeriod(d, y)).length;
    await kimRow47.locator('.tsettle .linkbtn').click(); await page.waitForTimeout(200);
    out.settle = { endDay: m && m[4], startDay: m && m[2], count: m && Number(m[5]), expect, match: !!m && Number(m[5]) === expect, pastRows: await kimRow47.locator('.tsettle-list span').count(), pastFirst: await kimRow47.locator('.tsettle-list span').first().textContent(), btn: await kimRow47.locator('.tsettle .linkbtn').textContent() };   // 29일 끝 · 30일 시작 · 12개
    await kimRow47.locator('.tsettle .linkbtn').click(); await page.waitForTimeout(150);
  }
  await kimRow47.locator('button.vacbtn').click(); await page.waitForTimeout(300);
  out.woffEditor = { box: await page.locator('.vacbox .woffedit').count(), dows: await page.locator('.woffform select[aria-label="휴무 요일"] option').allTextContents(), slots: await page.locator('.woffform select[aria-label="휴무 시간대"] option').allTextContents(), empty: await page.locator('.woffedit .note').last().textContent() };
  await page.selectOption('.woffform select[aria-label="휴무 요일"]', '5'); await page.selectOption('.woffform select[aria-label="휴무 시간대"]', '15:00~17:00'); await page.fill('.woffform input[aria-label="휴무 메모"]', '학원');
  await page.click('.woffform button:has-text("요일 휴무 등록")'); await page.waitForTimeout(400);
  out.woffAddToast = await toastNow();   // 2명 남으니 접수 영향 없음(확인창 없음)
  out.woffRows = await page.locator('.wofflist .vacrow').evaluateAll(rs => rs.map(r => r.dataset.dow + '|' + r.dataset.slot + '|' + r.querySelector('b').textContent + '|' + (r.querySelector('.vmemo')?.textContent ?? '') + '|' + r.querySelector('.vimpact').textContent));
  out.woffRowLine = await kimRow47.locator('.tvac.woff').textContent();   // "휴무 매주 금 15~17시"
  await page.waitForTimeout(2100);
  await page.click('.woffform button:has-text("요일 휴무 등록")'); await page.waitForTimeout(300);
  out.woffDupToast = await toastNow();   // 같은 요일·시간대 중복
  await shot('15-techs-weekly-off');
  out.woffStatus1 = await page.evaluate(([f, IN]) => window.__mockApi.getSlotStatus(f, IN).then(s => ({ closed: s.closed, s15: s.closed_slots?.['15:00~17:00'] ?? null })), [FRI, IN]);   // 3명 중 1명 → 열림
  // 관리자도 금 15~17 휴무 → 출동 가능 1명 → 그 시간대만 마감
  await page.evaluate(() => window.__mockApi.addWeeklyOff({ tech_id: 'u-admin', dow: 5, slot: '15:00~17:00', note: '' }));
  out.woffStatus2 = await page.evaluate(([f, IN]) => window.__mockApi.getSlotStatus(f, IN).then(s => ({ closed: s.closed, s15: s.closed_slots?.['15:00~17:00'] ?? null, s9: s.closed_slots?.['9:00~11:00'] ?? null, short: s.short_staff })), [FRI, IN]);
  out.woffReject = await page.evaluate(([f]) => Promise.all([
    window.__mockApi.submitPublicRequest({ name: '', phone: '010-7777-0001', addr: '인덕원센트럴자이아파트 701동 701호', wish: f + ' 15:00~17:00', extras: '평형·가격: 25평형(300,000원)' }).then(() => 'accepted').catch(e => e.message),
    window.__mockApi.submitPublicRequest({ name: '', phone: '010-7777-0002', addr: '인덕원센트럴자이아파트 701동 702호', wish: f + ' 9:00~11:00', extras: '평형·가격: 25평형(300,000원)' }).then(id => { window.__w47 = id; return 'accepted'; }).catch(e => e.message)]), [FRI]);
  const w47 = await page.evaluate(() => window.__w47);
  // 민동기·관리자 수요일 하루 전체 → 수요일 crew_short → 하루 마감 + 불가일 staff
  await page.evaluate(() => Promise.all([window.__mockApi.addWeeklyOff({ tech_id: 'u-min', dow: 3, slot: '', note: '' }), window.__mockApi.addWeeklyOff({ tech_id: 'u-admin', dow: 3, slot: '', note: '' })]));
  out.woffStatusWed = await page.evaluate(([w, t, IN]) => Promise.all([window.__mockApi.getSlotStatus(w, IN), window.__mockApi.getSlotStatus(t, IN)]).then(([a, b]) => ({ wed: a.closed, wedShort: a.short_staff, thu: b.closed })), [WED, THU, IN]);
  out.woffRejectWed = await page.evaluate(([w]) => window.__mockApi.submitPublicRequest({ name: '', phone: '010-7777-0003', addr: '인덕원센트럴자이아파트 701동 703호', wish: w + ' 9:00~11:00', extras: '평형·가격: 25평형(300,000원)' }).then(() => 'accepted').catch(e => e.message), [WED]);
  out.woffClosedDays = await page.evaluate(([w, f]) => window.__mockApi.publicClosedDays('인덕원센트럴자이아파트').then(l => ({ wed: l.find(x => x.day === w) ?? null, wedCount: l.filter(x => x.kind === 'staff' && new Date(x.day + 'T00:00:00').getDay() === 3).length, fri: l.find(x => x.day === f) ?? null })), [WED, FRI]);
  // 신청 페이지: 금요일 칩은 선택 가능, 15~17 시간대만 비활성 "마감"
  await page.goto(base + '/#/apply?apt=' + encodeURIComponent('인덕원센트럴자이아파트')); await page.waitForTimeout(500);
  await page.fill('.unitwrap input.dong', '701'); await page.fill('.unitwrap input.ho', '704'); await page.type('.phonewrap input', '77770004'); await page.click('.opt:has-text("25평형")'); await page.click('button[type=submit]'); await page.waitForTimeout(500);
  out.woffApplyChips = await page.locator(`.datestrip .day[aria-label="${WED}"], .datestrip .day[aria-label="${FRI}"]`).evaluateAll(bs => bs.map(b => b.getAttribute('aria-label') + '|' + b.disabled + '|' + b.className.replace(/\s+/g, ' ')));
  if (await page.locator(`.datestrip .day[aria-label="${FRI}"]`).count()) { await page.click(`.datestrip .day[aria-label="${FRI}"]`); await page.waitForTimeout(500); }
  else { await page.fill('input[type=date]', FRI); await page.waitForTimeout(500); }
  out.woffApplySlots = await page.locator('input[name=time]').evaluateAll(es => es.map(e => e.value + '|' + e.disabled + '|' + (e.closest('label')?.textContent.replace(/\s+/g, ' ') ?? '')));   // 15~17 만 비활성 "마감"
  out.woffApplyMsg = await page.textContent('.slot-closed').catch(() => null);
  await shot('16-apply-weekly-off-slot');
  // 신청 목록 격자: 수요일 행 한 줄 "요일 휴무 관리자, 민동기 · 전체 단지 접수 불가" · 금요일 행 "15~17시 휴무 관리자, 김성동 · 15~17시 접수 불가(기사 부족)"
  await page.evaluate(() => window.__mockLogin('admin')); await page.goto(base + '/#/requests'); await page.waitForTimeout(600); await expandPast();
  for (let i = 0; i < 2 && !(await page.locator(`.dday[data-date="${WED}"]`).count()); i++) { await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200); }
  // 51차: FRI 가 WED 와 다른 달이면 아래 fri 는 null(격자는 WED 의 달에 있음) — 기록용 값
  out.woffGrid = { wed: await page.locator(`.dday[data-date="${WED}"] .dvac`).last().evaluate(e => e.className + '|' + e.textContent).catch(() => null), fri: await page.locator(`.dday[data-date="${FRI}"] .dvac`).last().evaluate(e => e.className + '|' + e.textContent).catch(() => null) };
  await shot('17-requests-weekly-off');
  await backToThisWeek();
  // 관리자 휴무 삭제 → 팀: 1팀 김성동+민동기, 2팀 관리자 → 금 15~17 접수 → 1팀은 요일 휴무(김성동) 로 건너뛰고 2팀 자동 배정 · 사유 문구 · 기사 지정 목록에서 김성동 숨김
  await page.evaluate(() => window.__mockApi.listWeeklyOff().then(async l => { for (const w of l) if (w.tech_id === 'u-admin') await window.__mockApi.removeWeeklyOff(w.id); }));
  await page.evaluate(() => window.__mockApi.addTeam({ name: '1팀', lead_id: 'u-kim', sub_id: 'u-min' }).then(() => window.__mockApi.addTeam({ name: '2팀', lead_id: 'u-admin', sub_id: null })));
  const w47b = await page.evaluate(([f]) => window.__mockApi.submitPublicRequest({ name: '', phone: '010-7777-0005', addr: '인덕원센트럴자이아파트 701동 705호', wish: f + ' 15:00~17:00', extras: '평형·가격: 25평형(300,000원)' }).catch(e => 'ERR ' + e.message), [FRI]);
  out.woffAuto = typeof w47b === 'string' && w47b.startsWith('ERR') ? w47b : { ...(await row(w47b)), teamName: await page.evaluate(id => window.__mockApi.listRequests().then(l => l.find(r => r.id === id)).then(r => window.__mockApi.listTeams().then(t => t.find(x => x.id === r.team_id)?.name ?? null)), w47b) };   // 2팀 · 관리자
  await page.evaluate(() => window.__mockApi.addTeam({ name: '3팀', lead_id: 'u-min', sub_id: null }).catch(() => null));   // 민동기는 1팀 → 거절(무시)
  out.woffWhy = await page.evaluate(([f]) => window.__mockApi.autoAssign(f).then(r => r.reason ?? r), [w47]);   // 이미 접수된 건(금 9~11, 팀 없을 때 신규) → 1팀 배정
  await page.goto(base + '/#/requests'); await page.waitForTimeout(600); await expandPast();
  for (let i = 0; i < 2 && !(await page.locator(`.dday[data-date="${FRI}"]`).count()); i++) { await page.click('.dnav button[aria-label="다음 달"]'); await page.waitForTimeout(200); }
  await page.click(`.dday[data-date="${FRI}"] .dslot.has:has-text("15~17")`).catch(() => page.click(`.dday[data-date="${FRI}"] .dslot.has >> nth=-1`)); await page.waitForTimeout(300);
  await page.click('.ddetail .racts button:has-text("기사 변경")'); await page.waitForTimeout(250);
  out.woffPickerOpts = await page.locator('.acceptpanel select[aria-label="정 기사"] option').allTextContents();   // 김성동 없음(금 15~17 휴무)
  await page.click('.acceptpanel button:has-text("취소")'); await page.waitForTimeout(150);
  await backToThisWeek();
  // 내 정보에도 요일 휴무 편집기(관리자 본인)
  await page.goto(base + '/#/me'); await page.waitForTimeout(500);
  out.woffMine = { editor: await page.locator('.vaccard .woffedit').count(), title: await page.textContent('.vaccard h3') };
  // 삭제(기사 관리 편집기) → 원복
  await page.goto(base + '/#/techs'); await page.waitForTimeout(500);
  await kimRow47.locator('button.vacbtn').click(); await page.waitForTimeout(300);
  await page.click('.wofflist .vacrow[data-dow="5"] button:has-text("삭제")'); await page.waitForTimeout(200);
  out.woffRemoveConfirm = await page.textContent('.modal .sheet p').catch(() => null);
  await page.click('.modal .sheet button:has-text("삭제")'); await page.waitForTimeout(400);
  out.woffRemoved = { toast: await toastNow(), rows: await page.locator('.wofflist .vacrow').count(), line: await kimRow47.locator('.tvac.woff').count() };
  await page.evaluate(() => window.__mockApi.listWeeklyOff().then(async l => { for (const w of l) await window.__mockApi.removeWeeklyOff(w.id); }));
  await page.evaluate(async ids => { const A = window.__mockApi; for (const i of ids) if (i && !String(i).startsWith('ERR')) await A.deleteRequest(i); }, [w47, w47b]);
  await page.evaluate(() => window.__mockApi.listTeams().then(async l => { for (const t of l) await window.__mockApi.deleteTeam(t.id); }));
  out.woffCleanup = await page.evaluate(() => Promise.all([window.__mockApi.listWeeklyOff().then(l => l.length), window.__mockApi.listTeams().then(l => l.length)]));
  // 완료 기록 주소 수정: 완료 기록 탭 첫 행 "수정" → 주소 입력란(현재 주소) → 동·호 고쳐 저장 → 토스트·표·목업 반영 → 원복
  await page.goto(base + '/#/done'); await page.waitForTimeout(600);
  const addrEditId = await page.evaluate(() => window.__mockApi.listRequests().then(L => L.filter(r => r.status === '완료').sort((a, b) => (b.record?.work_date ?? '').localeCompare(a.record?.work_date ?? ''))[0]));
  await page.click('table.donetbl tbody tr >> nth=0 >> button:has-text("수정")'); await page.waitForTimeout(400);
  out.addrEditField = { value: await page.inputValue('.recedit [aria-label="주소"]'), same: (await page.inputValue('.recedit [aria-label="주소"]')) === addrEditId.addr, head: await page.textContent('.recedit-head small') };
  await page.fill('.recedit [aria-label="주소"]', ''); await page.click('.recedit button[type=submit]'); await page.waitForTimeout(200);
  out.addrEditEmptyErr = await page.textContent('.recedit .err').catch(() => null);
  const fixedAddr = addrEditId.addr.replace(/\d+호$/, '1909호');
  await page.fill('.recedit [aria-label="주소"]', fixedAddr); await page.waitForTimeout(100);
  out.addrEditHead = await page.textContent('.recedit-head small');   // "옛 주소 → 새 주소"
  await page.click('.recedit button[type=submit]'); await page.waitForTimeout(1200);
  out.addrEditSaved = { toast: await toastNow(), closed: await page.locator('.recedit').count() === 0, rowHasNew: await page.locator(`table.donetbl tbody tr:has-text("${fixedAddr}")`).count(),
    mock: await page.evaluate(id => window.__mockApi.listRequests().then(L => { const r = L.find(x => x.id === id); return { addr: r.addr, status: r.status, price: r.record.price }; }), addrEditId.id) };
  await page.evaluate(([id, a]) => window.__mockApi.updateRequest(id, { addr: a }), [addrEditId.id, addrEditId.addr]);   // 원복
  await page.goto(base + '/#/requests'); await page.waitForTimeout(400); await expandPast();
  // 10. 로그아웃 → 홈 단지 카드(평형 등록된 단지만 활성) → 기사 가입 화면: Gmail 고정
  await page.click('.userchip button:has-text("로그아웃")'); await page.waitForTimeout(400);
  out.homeCards = await page.locator('.apt-card').evaluateAll(cs => cs.map(c => ({ name: c.querySelector('.an').textContent, sub: c.querySelector('.as').textContent, off: c.disabled })));
  await shot('11-home-two-apts');
  await page.click('.home-login'); await page.waitForTimeout(300);
  await page.click('.switch button:has-text("기사 가입")'); await page.waitForTimeout(200);
  out.gmailSuffix = await page.textContent('.gmailwrap .suffix');
  await page.fill('.gmailwrap input', 'Hong.Gil@naver.com'); out.gmailTyped = await page.inputValue('.gmailwrap input');
  out.signupNote = (await page.textContent('.authform .note:last-of-type')).slice(0, 60);
  out.header = await page.textContent('header').then(s => s.replace(/\s+/g, ' ').slice(0, 60));
  out.title = await page.title();
  out.errors = errors;
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
