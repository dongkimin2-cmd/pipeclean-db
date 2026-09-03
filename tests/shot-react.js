// usage: node shot-react.js <baseUrl> <outdir>
const { chromium } = require('playwright');
const [,, base, out] = process.argv;
const SCENES = [
  ['login',        null,      '/',            null],
  ['pending',      'pending', '/',            null],
  ['tech-work',    'tech',    '/work',        null],
  ['tech-req',     'tech',    '/requests',    null],
  ['tech-form',    'tech',    '/work',        async p => { await p.click('text=시공 결과 입력'); await p.waitForTimeout(300); }],
  ['admin-new',    'admin',   '/new',         null],
  ['admin-req',    'admin',   '/requests',    null],
  ['admin-reqedit','admin',   '/requests',    async p => { await p.click('.req >> nth=1 >> text=수정'); await p.waitForTimeout(300); }],
  ['admin-records','admin',   '/records',     null],
  ['admin-detail', 'admin',   '/records/h3',  null],
  ['admin-edit',   'admin',   '/records/h1',  async p => { await p.click('button:has-text("수정")'); await p.waitForTimeout(300); await p.fill('.sys >> nth=0 >> .ntu .c input', '60'); }],
  ['admin-techs',  'admin',   '/techs',       null],
  ['admin-confirm','admin',   '/requests',    async p => { await p.click('.req >> nth=0 >> text=삭제'); await p.waitForTimeout(300); }],
];
(async () => {
  const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1194/chrome-linux/chrome' });
  for (const [name, role, path, act] of SCENES) {
    for (const [w, tag] of [[400, 'm'], [1280, 'pc']]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: w < 900 ? 860 : 900 }, timezoneId: 'Asia/Seoul' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(base + '/#' + path); await page.waitForTimeout(400);
      if (role) { await page.evaluate(r => window.__mockLogin(r), role); await page.waitForTimeout(400); await page.goto(base + '/#' + path); await page.waitForTimeout(500); }
      if (act) await act(page);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${out}/${name}_${tag}.png`, fullPage: true });
      if (errors.length) console.log(name, tag, 'ERRORS:', errors);
      await ctx.close();
    }
  }
  await browser.close(); console.log('done');
})();
