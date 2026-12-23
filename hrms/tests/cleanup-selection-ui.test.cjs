const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
for(const [prefix,title,confirmation] of [['hr','Hr','DELETE HR DATA'],['voucher','Voucher','DELETE E-VOUCHER DATA']]){
 test(`${prefix}: selection gates preview and changing it invalidates deletion`,async()=>{
  const elements=new Map();
  const el=id=>{if(!elements.has(id))elements.set(id,{value:'',disabled:false,textContent:'',children:[],replaceChildren(){this.children=[];},append(row){this.children.push(row);},addEventListener(event,fn){this[event]=fn;},classList:{add(){}}});return elements.get(id);};
  const checks=[{value:'first',checked:false},{value:'second',checked:false}],all={},clear={};
  const badges=checks.map(input=>({dataset:{cleanupCount:input.value},textContent:''}));
  const selection=el(prefix+'CleanupSelection');
  selection.querySelector=s=>s==='[data-select-all]'?all:clear;
  selection.querySelectorAll=s=>s==='[data-cleanup-count]'?badges:s==='input:checked'?checks.filter(c=>c.checked):checks;
  const calls=[];
  const context={document:{getElementById:el,createElement:()=>({style:{}})},window:{addEventListener(){},firebaseReady:Promise.resolve()},firebase:{functions:()=>({httpsCallable:()=>async data=>{calls.push(data);if(data.action==='counts')return {data:{counts:{first:1234,second:0}}};return {data:{jobId:'job',collections:data.collections,counts:Object.fromEntries(data.collections.map(n=>[n,1])),total:data.collections.length}};}})}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,`../../super-admin/${prefix}-cleanup.js`),'utf8'),context);
  await el('open'+title+'Cleanup').onclick();
  assert.equal(badges[0].textContent,'1,234');assert.equal(badges[1].textContent,'0');
  assert.equal(calls.shift().action,'counts');
  assert.equal(el('preview'+title+'Cleanup').disabled,true);
  checks[0].checked=true;selection.change();
  assert.equal(el('preview'+title+'Cleanup').disabled,false);
  const loading=el('preview'+title+'Cleanup').onclick();
  assert.equal(selection.disabled,true);
  await loading;
  assert.deepEqual(Array.from(calls[0].collections),['first']);assert.equal(selection.disabled,false);
  el(prefix+'CleanupConfirmation').value=confirmation;el(prefix+'CleanupConfirmation').oninput();
  assert.equal(el('execute'+title+'Cleanup').disabled,false);
  checks[1].checked=true;selection.change();
  assert.equal(el('execute'+title+'Cleanup').disabled,true);assert.equal(el(prefix+'CleanupCounts').children.length,0);
  clear.onclick();assert.equal(el('preview'+title+'Cleanup').disabled,true);
  all.onclick();assert.equal(checks.every(c=>c.checked),true);
 });
}
