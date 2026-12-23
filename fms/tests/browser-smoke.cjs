// Run with PLAYWRIGHT_MODULE pointing to an installed playwright/core package.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const base = process.env.FMS_TEST_URL || 'http://127.0.0.1:8765';
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, headless: true });
  const context = await browser.newContext();
  await context.route('https://www.gstatic.com/firebasejs/**', route => route.fulfill({ body: '', contentType: 'application/javascript' }));
  await context.route('**/hrms/js/firebase-client.js*', route => route.fulfill({ body: '', contentType: 'application/javascript' }));
  await context.addInitScript(() => {
    const departments = ['Operations','Finance','Human Resources','Information Technology','Compliance'].map((name,index)=>({id:index===0?'ops':'dept'+index,name,active:true}));
    const entries = [];
    const access = { status:'active', apps:['fms'], roles:{fms:'staff'} };
    const doc = row => ({ id:'staff1', data:()=>row });
    const query = name => ({ where(){return this;}, doc(){return {get:async()=>doc({user_type:'staff'})};}, get:async()=>({ size:1,empty:false,docs:[doc(name==='app_access'?access:{name:'Test Staff',email:'staff@example.test',user_type:'staff'})] }) });
    const auth = { currentUser:{uid:'test',email:'staff@example.test'}, onAuthStateChanged(fn){setTimeout(()=>fn(this.currentUser),0);}, signInWithEmailAndPassword:async()=>({user:{uid:'test',email:'staff@example.test'}}), signOut:async()=>{} };
    const api = async ({action,...data}) => {
      window.testCalls.push({action,...data});
      if(action==='departments'||action==='supportList') return { departments: departments.map(d=>({quotaBytes:2*1024**3,usedBytes:1024**2,...d})), totalBytes:50*1024**3, allocatedBytes:2*1024**3 };
      if(action==='unlock') { if(data.password!=='Department123!') throw Object.assign(new Error('Incorrect department password.'),{code:'functions/permission-denied'}); return {department:departments[0],token:'token',expiresAt:Date.now()+7200000,canChangePassword:true}; }
      if(action==='list') return {entries:entries.filter(row=>data.trash?row.trashed:(!row.trashed&&row.parentId===(data.parentId||null))),cursor:null};
      if(['rename','move','trash','restore'].includes(action)){const row=entries.find(item=>item.id===data.entryId);if(data.action==='rename'||action==='rename')row.name=data.name;if(action==='move')row.parentId=data.parentId;if(action==='trash')row.trashed=true;if(action==='restore')row.trashed=false;return{};}
      if(action==='createFolder'){entries.push({id:'folder'+entries.length,name:data.name,type:'folder',parentId:data.parentId||null,createdAt:new Date().toISOString(),createdByName:'Test Staff'});return{};}
      if(action==='upload'){entries.push({id:'file'+entries.length,name:data.name,type:'file',parentId:data.parentId,size:7,createdAt:new Date().toISOString(),createdByName:'Test Staff'});return{};}
      if(action==='stats')return{files:entries.filter(r=>r.type==='file'&&!r.trashed).length,folders:entries.filter(r=>r.type==='folder'&&!r.trashed).length,bytes:7,usedBytes:1.7*1024**3,quotaBytes:2*1024**3};
      if(action==='recent'){const f=entries.filter(r=>r.type==='file'&&!r.trashed);return{entries:f.map(r=>({id:r.id,name:r.name,createdAt:r.createdAt,trail:entries.filter(x=>x.id===r.parentId).map(x=>({id:x.id,name:x.name}))}))};}
      if(action==='download')return{name:'report.txt',base64:btoa('content')};
      if(action==='saveDepartment'){departments.push({id:'finance',name:data.name,active:data.active});return{};}
      return{};
    };
    window.testCalls=[];
    const app={auth:()=>auth,firestore:()=>({collection:query}),functions:()=>({httpsCallable:()=>async data=>({data:await api(data)})})};
    window.firebase={apps:[app],app:()=>app,auth:()=>auth,functions:app.functions};
    window.firebaseDb=app.firestore();window.firebaseAuth=auth;window.firebaseReady=Promise.resolve();
  });
  const page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/fms/index.html');
  await page.locator('#splash').waitFor({state:'visible'});
  await page.screenshot({path:process.env.TEMP+'/fms-splash.png',animations:'disabled'});
  await page.locator('#splash').waitFor({state:'hidden'});
  assert.equal(await page.locator('.department-card .department-icon').count(),5);
  await page.screenshot({path:process.env.TEMP+'/fms-departments.png'});
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:process.env.TEMP+'/fms-departments-mobile.png'});
  await page.getByRole('button',{name:/Operations/}).click();
  assert.equal(await page.locator('#passwordDepartmentIcon .department-icon').count(),1);
  await page.locator('#departmentPassword').fill('wrong');await page.getByRole('button',{name:'Open department',exact:true}).click();
  await page.getByText('Incorrect department password.',{exact:true}).waitFor();
  await page.locator('#departmentPassword').fill('Department123!');await page.getByRole('button',{name:'Open department',exact:true}).click();
  await page.locator('#workspace').waitFor({state:'visible'});
  assert.equal(await page.locator('#uploadFiles').isDisabled(),true);
  assert.equal(await page.locator('#viewMode').inputValue(),'small');await page.locator('#viewMode').selectOption('details');
  await page.getByRole('button',{name:'+ New folder',exact:true}).click();await page.locator('#folderName').fill('Reports');await page.getByRole('button',{name:'Create folder',exact:true}).click();
  await page.locator('tr[data-id]',{hasText:'Reports'}).dblclick();await page.locator('#breadcrumbs [aria-current=page]',{hasText:'Reports'}).waitFor();
  await page.locator('#fileInput').setInputFiles({name:'report.txt',mimeType:'text/plain',buffer:Buffer.from('content')});
  await page.getByText('1 file uploaded.',{exact:true}).waitFor();
  await page.locator('#statCards').waitFor({state:'visible'});await page.locator('#quotaWarning').waitFor({state:'visible'});await page.locator('.recent-file').first().waitFor();await page.locator('.tree-name',{hasText:'Reports'}).waitFor();
  await page.setViewportSize({width:1280,height:800});await page.screenshot({path:process.env.TEMP+'/fms-workspace.png'});await page.locator('#themeToggle').click();await page.screenshot({path:process.env.TEMP+'/fms-workspace-dark.png'});await page.locator('#themeToggle').click();
  await page.locator('#viewMode').selectOption('large');await page.screenshot({path:process.env.TEMP+'/fms-workspace-large.png'});await page.locator('#viewMode').selectOption('details');await page.setViewportSize({width:390,height:844});
  await page.locator('tr[data-id]',{hasText:'report.txt'}).click();
  await page.getByRole('button',{name:'Rename',exact:true}).click();await page.locator('#renameName').fill('summary.txt');await page.locator('#renameForm [type=submit]').click();
  await page.locator('tr[data-id]',{hasText:'summary.txt'}).waitFor();
  await page.locator('#viewMode').selectOption('large');await page.locator('.grid-item',{hasText:'summary.txt'}).waitFor();await page.locator('#viewMode').selectOption('details');
  await page.locator('tr[data-id]',{hasText:'summary.txt'}).click();await page.getByRole('button',{name:'Delete',exact:true}).click();await page.locator('#confirmDialog[open]').waitFor();assert.equal(await page.locator('#confirmTitle').textContent(),'Move to Recycle bin?');await page.screenshot({path:process.env.TEMP+'/fms-confirm.png'});await page.locator('#confirmCancel').click();await page.locator('#confirmDialog[open]').waitFor({state:'detached'});assert.equal(await page.locator('tr[data-id]',{hasText:'summary.txt'}).count(),1);await page.getByRole('button',{name:'Delete',exact:true}).click();await page.locator('#confirmOk').click();
  await page.getByText('1 item moved to the Recycle bin.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Recycle bin',exact:true}).click();await page.getByRole('button',{name:'Back to files',exact:true}).waitFor();await page.locator('tr[data-id]',{hasText:'summary.txt'}).click();await page.getByRole('button',{name:'Restore',exact:true}).click();
  await page.getByText('1 item restored.',{exact:true}).waitFor();await page.getByRole('button',{name:'Back to files',exact:true}).click();await page.getByRole('button',{name:'Recycle bin',exact:true}).waitFor();
  await page.locator('tr[data-id]',{hasText:'summary.txt'}).click();  await page.getByRole('button',{name:'Change password',exact:true}).click();await page.locator('#currentPassword').fill('Department123!');await page.locator('#newPassword').fill('NewPassword456!');await page.locator('#confirmPassword').fill('Mismatch456!');await page.locator('#passwordChangeForm [type=submit]').click();await page.getByText('The new passwords do not match.',{exact:true}).waitFor();await page.locator('#cancelPasswordChange').click();
  await page.getByRole('button',{name:'Download',exact:true}).click();
  await page.getByRole('button',{name:'Lock & switch department',exact:true}).waitFor({state:'visible'});
  await page.waitForFunction(()=>!window.fmsIsBusy());
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:process.env.TEMP+'/fms-mobile.png',fullPage:true});
  await page.getByRole('button',{name:'Lock & switch department',exact:true}).click();await page.locator('#departmentView').waitFor({state:'visible'});
  await page.setViewportSize({width:1280,height:900});await page.goto(base+'/support/dashboard.html');await page.screenshot({path:process.env.TEMP+'/support-light.png'});await page.locator('#themeToggle').click();await page.screenshot({path:process.env.TEMP+'/support-dark.png'});await page.locator('[data-view=users]').hover();await page.locator('#themeToggle').click();await page.locator('[data-view=fms]').click();await page.locator('.fms-dept-card').first().waitFor();await page.screenshot({path:process.env.TEMP+'/support-fms.png'});
  await page.getByRole('button',{name:'+ Create department',exact:true}).click();
  await page.locator('[name=departmentName]').fill('Customer Service');await page.locator('[name=departmentPassword]').fill('Department123!');
  await page.getByRole('button',{name:'Save department',exact:true}).click();await page.locator('#fmsDepartmentList').getByText('Customer Service',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-access-app=fms]').count(),1);
  await page.goto(base+'/index.html');await page.locator('#openStaffLogin').click();await page.locator('#staffEmail').fill('staff@example.test');await page.locator('#staffPassword').fill('Staff123!');await page.locator('#staffLoginForm [type=submit]').click();
  await page.locator('#staffAppChoices a[data-app=fms]').waitFor({state:'visible'});
  assert.equal(await page.locator('#staffAppChoices a[data-app=fms]').getAttribute('href'),'fms/index.html');
  assert.deepEqual(errors,[]);
  console.log('PASS: login app access, department unlock/error, folders, upload, download, lock, mobile width, Support configuration.');
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
