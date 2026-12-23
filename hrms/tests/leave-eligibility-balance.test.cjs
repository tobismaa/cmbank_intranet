const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const dates=require('../js/leave-dates');
const sidebar=fs.readFileSync(path.join(__dirname,'../staff/staff-sidebar.js'),'utf8');
test('gender eligibility covers full names, abbreviations and legacy flags',()=>{
 for(const staff of [{gender:'Male'},{gender:' m '},{sex:'male'},{male:true}]){assert.equal(dates.eligible(staff,'Maternity'),false);assert.equal(dates.eligible(staff,'Paternity'),true);}
 for(const staff of [{gender:'Female'},{gender:'F'},{sex:'female'},{female:true}]){assert.equal(dates.eligible(staff,'Paternity'),false);assert.equal(dates.eligible(staff,'Maternity'),true);}
 assert.equal(dates.eligible({gender:'male'},'Casual'),true);
});
test('balance warning handles exact balance, zero, excess and correction',()=>{
 assert.equal(dates.balanceMessage(5,5,'Casual'),'');
 assert.match(dates.balanceMessage(6,5,'Casual'),/6.*Casual.*5/);
 assert.match(dates.balanceMessage(1,0,'Paternity'),/balance of 0/);
 assert.equal(dates.balanceMessage(4,5,'Casual'),'');
 assert.equal(dates.balanceMessage('',5,'Casual'),'');
 assert.equal(dates.balanceMessage(5,null,'Casual'),'');
});
test('dashboard leave input immediately warns and blocks excess days, then clears on correction',()=>{
 const fields={};
 for(const id of ['leaveApplyForm','leaveApplyStart','leaveApplyDays','leaveApplyEnd','leaveApplyResume','leaveApplyType','leaveApplyBalanceMessage','leaveApplySubmit'])fields[id]={dataset:{},value:'',listeners:{},addEventListener(type,fn){this.listeners[type]=fn;},setCustomValidity(value){this.error=value;},setAttribute(){}};
 const modal={_leaveBalances:{Casual:5},querySelector:selector=>fields[selector.slice(1)]};
 const context=vm.createContext({HRLeaveDates:dates});
 vm.runInContext(sidebar.slice(sidebar.indexOf('    function bindLeaveApplyForm('),sidebar.indexOf('    function bindLeaveOverviewTriggers(')),context);
 context.bindLeaveApplyForm(modal);
 fields.leaveApplyType.value='Casual';fields.leaveApplyStart.value='2026-10-19';fields.leaveApplyDays.value='6';
 fields.leaveApplyDays.listeners.input();
 assert.match(fields.leaveApplyBalanceMessage.textContent,/balance of 5/);assert.equal(fields.leaveApplySubmit.disabled,true);assert.ok(fields.leaveApplyDays.error);
 fields.leaveApplyDays.value='5';fields.leaveApplyDays.listeners.input();
 assert.equal(fields.leaveApplyBalanceMessage.textContent,'');assert.equal(fields.leaveApplySubmit.disabled,false);assert.equal(fields.leaveApplyEnd.value,'2026-10-23');
});
test('dashboard cards show Casual and the correct parental leave',()=>{
 const cards={innerHTML:'',querySelectorAll:()=>[]};
 const modal={querySelector:selector=>selector==='#leaveOverviewCards'?cards:null};
 const context=vm.createContext({HRLeaveDates:dates,escapeHtml:String});
 vm.runInContext(sidebar.slice(sidebar.indexOf('    function renderLeaveOverview('),sidebar.indexOf('    async function openLeaveApplyModal(')),context);
 for(const [gender,shown,hidden] of [['male','Paternity','Maternity'],['female','Maternity','Paternity']]){
  context.renderLeaveOverview(modal,{gender},[],{Paternity:10});
  assert.ok(cards.innerHTML.includes(shown+' Leave'));assert.ok(!cards.innerHTML.includes(hidden+' Leave'));assert.ok(cards.innerHTML.includes('Casual Leave'));assert.ok(!cards.innerHTML.includes('Sick Leave'));
 }
});
