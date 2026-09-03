// 목업 모드 E2E: 기사 출동→시공 입력→저장→완료 처리, 관리자 목록 반영
const { chromium } = require('playwright');
const base = process.argv[2];
(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, timezoneId: 'Asia/Seoul' });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/#/'); await page.waitForTimeout(300);
  // 1. 기사 로그인 (실제 폼 사용)
  await page.fill('input[type=email]', 'kim@example.com'); await page.fill('input[type=password]', 'secret1');
  await page.click('button[type=submit]'); await page.waitForTimeout(400);
  const out = {};
  out.afterLogin = await page.textContent('.userchip span');
  // 2. 신청 목록에서 출동 시작
  await page.click('nav button >> nth=1'); await page.waitForTimeout(300);
  out.newCardsBefore = await page.locator('.req.st-신규').count();
  await page.click('.req.st-신규 >> text=출동 시작'); await page.waitForTimeout(300);
  out.newCardsAfter = await page.locator('.req.st-신규').count();
  out.workBadge = await page.textContent('nav button >> nth=0 >> .badge');
  // 3. 진행 중 → 시공 결과 입력
  await page.click('nav button >> nth=0'); await page.waitForTimeout(300);
  out.workCards = await page.locator('.req').count();
  await page.click('.req >> nth=0 >> text=시공 결과 입력'); await page.waitForTimeout(300);
  out.banner = await page.textContent('.banner .bk');
  out.addr = await page.inputValue('.form-card input[placeholder^="예:"]');
  // 4. 값 입력 + 사진 2장 (1x1 png 생성)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  // 수도만 시공: 난방 체크 해제
  await page.locator('.sys').nth(1).locator('input[type=checkbox]').uncheck();
  const inputs = page.locator('.sys').nth(0).locator('input[type=number]');
  await inputs.nth(0).fill('45'); await inputs.nth(1).fill('0.31');
  out.sysline = (await page.textContent('.sysline')).replace(/\s+/g, ' ');
  const files = page.locator('.sys').nth(0).locator('input[type=file]');
  await files.nth(0).setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: png });
  await files.nth(1).setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: png });
  await page.waitForTimeout(500);
  out.photos = await page.locator('.sys .ph img').count();
  await page.click('text=기록 저장'); await page.waitForTimeout(600);
  out.toast = await page.textContent('.toast');
  out.hash = page.url().split('#')[1];
  out.workCardsAfter = await page.locator('.req').count();
  // 5. 신청 목록에서 완료 확인
  await page.click('nav button >> nth=1'); await page.waitForTimeout(300);
  out.doneCards = await page.locator('.req.st-완료').count();
  // 6. 관리자 로그인 → 기록 목록에 새 기록
  await page.click('.userchip button'); await page.waitForTimeout(300);
  await page.fill('input[type=email]', 'admin@example.com'); await page.fill('input[type=password]', 'secret1');
  await page.click('button[type=submit]'); await page.waitForTimeout(400);
  await page.goto(base + '/#/records'); await page.waitForTimeout(500);
  out.recordCount = await page.textContent('#root .summary .m:first-child .v');
  out.firstRecord = await page.textContent('.rec >> nth=0 >> .r-addr');
  out.firstSpills = (await page.locator('.rec >> nth=0 >> .spill').allTextContents()).join(' | ');
  await page.click('.rec >> nth=0'); await page.waitForTimeout(400);
  out.detailClient = await page.locator('dt:has-text("신청자") + dd').textContent();
  // 7. 기사 관리에서 승인
  await page.goto(base + '/#/techs'); await page.waitForTimeout(400);
  await page.click('button:has-text("승인")'); await page.waitForTimeout(300);
  out.waitingAfterApprove = await page.locator('.tech.wait').count();
  out.errors = errors;
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
