// Support is independent of HR dashboard roles. Only the assignment endpoint revokes it.
function preserveSupportAccess(row, existing = {}) {
  const enabled = typeof existing.support_enabled === 'boolean'
    ? existing.support_enabled
    : String(existing.user_type || '').toLowerCase() === 'support'
      || row.support_enabled === true || String(row.user_type || '').toLowerCase() === 'support';
  const ordinaryRole = row.user_type === 'support'
    ? (existing.user_type && existing.user_type !== 'support' ? existing.user_type : 'staff')
    : row.user_type;
  return { ...row, support_enabled: enabled, user_type: enabled ? 'support' : ordinaryRole };
}
module.exports = { preserveSupportAccess };
