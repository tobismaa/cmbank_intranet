const test = require('node:test');
const assert = require('node:assert/strict');
const { publicAppLink } = require('../firebase-functions/public-links');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

for (const base of ['https://example.com/hrms/', 'https://example.com/']) {
  test(`email links use the public app at ${base}`, () => {
    for (const input of [
      'http://127.0.0.1:5500/hrms/login.html',
      'http://localhost:5500/login.html',
      'http://[::1]:5500/hrms/login.html',
      '',
      'javascript:alert(1)',
      'file:///tmp/login.html',
      'https://other.example/unrelated'
    ]) assert.equal(publicAppLink(input, base), `${base}login.html`, input);
    assert.equal(publicAppLink('http://127.0.0.1:5500/hrms/staff/staff-leave.html?tab=pending#requests', base), `${base}staff/staff-leave.html?tab=pending#requests`);
    assert.equal(publicAppLink(`${base}staff/staff-appraisal.html`, base), `${base}staff/staff-appraisal.html`);
  });
}

test('browser notification links ignore the local development origin', () => {
  const window = { location: { origin: 'http://127.0.0.1:5500' } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../js/notifications.js'), 'utf8'), { window, URL });
  const link = window.HRNotify.getAppLink;
  assert.equal(link(), 'https://app.cmbankrsa.com/');
  assert.equal(link('http://127.0.0.1:5500/hrms/login.html'), link());
  assert.equal(link('staff/staff-leave.html'), 'https://app.cmbankrsa.com/');
  assert.equal(link('javascript:alert(1)'), link());
});

test('all server email templates open central login even when an old HR link is supplied', () => {
 const source=fs.readFileSync(path.join(__dirname,'../firebase-functions/index.js'),'utf8');
 const start=source.indexOf('function escapeHtml(value)');
 const end=source.indexOf('async function sendWithResend',start);
 const context={PUBLIC_APP_BASE_URL:'https://app.cmbankrsa.com/'};
 vm.createContext(context);
 vm.runInContext(source.slice(start,end),context);
 for(const key of ['appraisal_cycle_started','appraisal_finalized','leave_approved','staff_welcome','intranet_welcome']){
  const result=context.notificationTemplate(key,{action_url:'https://app.cmbankrsa.com/hrms/login.html'});
  assert.ok(JSON.stringify(result).includes('https://app.cmbankrsa.com/'));
  assert.ok(!JSON.stringify(result).includes('/hrms/login.html'));
 }
});
