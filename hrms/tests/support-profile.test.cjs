const test = require('node:test');
const assert = require('node:assert/strict');
const { preserveSupportAccess } = require('../firebase-functions/support-profile');
test('HR role changes retain a separately assigned Support permission', () => {
  const result = preserveSupportAccess({ user_type: 'hr', staff_id: 'staff-1' }, { support_enabled: true });
  assert.equal(result.user_type, 'support');
  assert.equal(result.support_enabled, true);
  assert.equal(result.staff_id, 'staff-1');
});
test('existing legacy Support accounts survive staff role updates', () => {
  assert.equal(preserveSupportAccess({ user_type: 'staff' }, { user_type: 'support' }).user_type, 'support');
});
test('explicit revocation wins over delayed old staff data', () => {
  const result = preserveSupportAccess({ user_type: 'support', support_enabled: true }, { support_enabled: false, user_type: 'staff' });
  assert.equal(result.support_enabled, false);
  assert.equal(result.user_type, 'staff');
});
test('ordinary HR users do not gain Support', () => {
  assert.deepEqual(preserveSupportAccess({ user_type: 'hr' }), { user_type: 'hr', support_enabled: false });
});
