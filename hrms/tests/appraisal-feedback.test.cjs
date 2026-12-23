const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const context={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../js/appraisal-review-summary.js'),'utf8'),context);
const api=context.window.HRAppraisalSummary;
const labels=['Areas of Strengths','Recommendation','Exceptional Achievements','Areas of Weakness/Job Improvement'];
test('both forms render all four feedback fields and safely restore saved text',()=>{
 for(const side of ['self','supervisor']){
  const html=api.feedbackForm(side,{strengths:'</textarea><script>bad()</script>'});
  for(const label of labels)assert.ok(html.includes(label));
  assert.equal((html.match(/<textarea /g)||[]).length,4);
  assert.ok(html.includes(`data-feedback-side="${side}"`));
  assert.ok(!html.includes('<script>'));assert.ok(html.includes('&lt;/textarea&gt;'));
 }
});
test('captures each side independently without mixing feedback',()=>{
 const values={self:{strengths:' Staff strength ',recommendation:'Staff recommendation',achievements:'Staff achievement',improvement:'Staff improvement'},supervisor:{strengths:' Supervisor strength '}};
 const root={querySelector(selector){const side=selector.includes('"self"')?'self':'supervisor';return {querySelector(field){const key=field.match(/"(.*?)"/)[1];return {value:values[side][key]||''};}};}};
 assert.deepEqual(JSON.parse(JSON.stringify(api.readFeedback(root,'self'))),{strengths:'Staff strength',recommendation:'Staff recommendation',achievements:'Staff achievement',improvement:'Staff improvement'});
 assert.equal(api.readFeedback(root,'supervisor').strengths,'Supervisor strength');
 assert.equal(api.readFeedback(root,'supervisor').achievements,'');
});
test('saved feedback displays for HR and staff with labels and escaped text; legacy records remain valid',()=>{
 assert.equal(api.feedbackDetails({}),'');
 const record={self_feedback:{strengths:'Staff <strength>',recommendation:'Promote',achievements:'Delivered',improvement:'Planning'},supervisor_feedback:{strengths:'Supervisor view'}};
 const html=api.renderRecord(record,{parameters:[]});
 for(const label of labels)assert.ok(html.includes(label));
 assert.ok(html.includes('Staff &lt;strength&gt;'));assert.ok(html.includes('Supervisor view'));
 assert.ok(!api.feedbackDetails(record,'self').includes('Supervisor view'));
});
