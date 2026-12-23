(function(root) {
    const levelKey = value => value == null ? '' : String(value);
    async function deletePolicy(db, organizationId, year, levelId) {
        if (organizationId == null || !Number.isInteger(Number(year))) throw new Error('Select a valid leave policy.');
        const matches = row => String(row.organization_id) === String(organizationId)
            && Number(row.year) === Number(year) && levelKey(row.payroll_level_id) === levelKey(levelId);
        const snapshot = await db.collection('leave_entitlements').where('organization_id','==',organizationId).get();
        const records = snapshot.docs.filter(doc=>matches(doc.data()));
        if (!records.length) throw new Error('This policy was not found. Refresh the policy list and try again.');
        let deleted = 0;
        for (let offset=0;offset<records.length;offset+=200) {
            deleted += await db.runTransaction(async tx=>{
                const current = await Promise.all(records.slice(offset,offset+200).map(doc=>tx.get(doc.ref)));
                let count = 0;
                current.forEach(doc=>{if(doc.exists && matches(doc.data())) { tx.delete(doc.ref); count++; }});
                return count;
            });
        }
        if (!deleted) throw new Error('This policy changed before deletion. Refresh the list and try again.');
        return deleted;
    }
    root.HRLeavePolicyActions = {deletePolicy};
    if(typeof module!=='undefined'&&module.exports)module.exports={deletePolicy};
})(typeof window!=='undefined'?window:globalThis);
