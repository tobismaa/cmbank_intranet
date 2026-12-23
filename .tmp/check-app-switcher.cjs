const {chromium}=require('C:/Users/USER/AppData/Local/npm-cache/_npx/e41f203b7505f1fb/node_modules/playwright-core');
const fs=require('fs'), assert=require('assert');
(async()=>{
 const browser=await chromium.launch({headless:true});const page=await browser.newPage();
 await page.route('**/*',r=>r.request().url().includes('app-switcher.js')?r.fulfill({contentType:'text/javascript',body:fs.readFileSync('app-switcher.js','utf8')}):r.fulfill({contentType:'text/html',body:'<html><body><h1>Dashboard</h1></body></html>'}));
 await page.goto('http://workspace.test/nested/e_voucher/dashboard.html');
 await page.evaluate(()=>{
   window.accessRows=[{status:'active',apps:['voucher','hr','mandate'],roles:{voucher:'requester',hr:'staff',mandate:'compliance',assets:'staff'}}];window.profile={user_type:'staff'};window.fail=false;
   const db={collection:name=>({where:()=>({get:async()=>{if(window.fail)throw Error('offline');return {docs:window.accessRows.map(row=>({data:()=>row}))}}}),doc:()=>({get:async()=>({data:()=>name==='user_profiles'?window.profile:undefined})})})};
   window.firebase={apps:[{}],app:()=>({firestore:()=>db,auth:()=>({onAuthStateChanged:cb=>{window.authChange=cb;cb({uid:'abc',email:'staff@example.test'})}})})};
 });
 await page.addScriptTag({url:'http://workspace.test/nested/app-switcher.js'});
 await page.getByRole('button',{name:'Switch apps'}).click();
 await page.getByRole('link',{name:/HR HIVE/}).waitFor();
 assert.equal(await page.locator('#cmb-app-switcher a').count(),3);
 assert.equal(await page.locator('[data-app=mandate]').getAttribute('href'),'http://workspace.test/nested/mandate/compliance-dashboard.html');
 assert.equal(await page.locator('[data-app=voucher]').getAttribute('aria-current'),'true');
 assert.equal(await page.locator('[data-app=assets]').count(),0);
 await page.keyboard.press('Escape');assert.equal(await page.getByRole('dialog').isVisible(),false);
 await page.evaluate(()=>{window.accessRows=[{status:'active',apps:['voucher'],roles:{voucher:'requester'}}]});
 await page.getByRole('button',{name:'Switch apps'}).click();await page.waitForTimeout(100);assert.equal(await page.locator('#cmb-app-switcher a').count(),1);
 await page.keyboard.press('Escape');await page.evaluate(()=>window.accessRows[0].status='suspended');await page.getByRole('button',{name:'Switch apps'}).click();
 await page.getByText('Your application access is inactive. Contact Support.').waitFor();assert.equal(await page.locator('#cmb-app-switcher a').count(),0);
 await page.keyboard.press('Escape');await page.evaluate(()=>{window.accessRows=[]});await page.getByRole('button',{name:'Switch apps'}).click();await page.getByText('No applications are enabled for you. Contact Support.').waitFor();
 await page.setViewportSize({width:320,height:640});const bounds=await page.getByRole('dialog').boundingBox();assert(bounds.x>=0&&bounds.x+bounds.width<=320);
 await page.evaluate(()=>window.authChange(null));assert.equal(await page.getByRole('dialog').isVisible(),false);assert.equal(await page.getByRole('button',{name:'Switch apps'}).isVisible(),false);
 await browser.close();console.log('PASS assigned-app filtering, role routes, nested hosting, current app, Escape, refreshed revocation, inactive/empty access, mobile containment and sign-out.');
})().catch(e=>{console.error(e);process.exitCode=1});
