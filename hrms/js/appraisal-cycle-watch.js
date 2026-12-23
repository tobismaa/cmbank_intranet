// Refresh open workspaces when HR finishes withdrawing an appraisal cycle.
(function () {
    async function watch() {
        const client = await window.firebaseReady;
        const { data: { session } } = await client.auth.getSession();
        if (!session?.user?.id && !session?.user?.email) return;
        const user = window.firebaseAuth?.currentUser;
        if (!user) return;
        const db = window.firebaseDb;
        const profile = (await db.collection('user_profiles').doc(user.uid).get()).data() || {};
        let organizationId = profile.organization_id;
        if (organizationId == null && profile.staff_id) organizationId = (await db.collection('staff').doc(String(profile.staff_id)).get()).data()?.organization_id;
        if (organizationId == null && user.email) {
            const staff = await db.collection('staff').where('email','==',user.email).limit(1).get();
            organizationId = staff.docs[0]?.data()?.organization_id;
        }
        if (organizationId == null) return;
        let initial = true;
        const stop = db.collection('appraisal_cycle_cancellations').where('organization_id','==',organizationId).onSnapshot(snapshot => {
            if (initial) { initial = false; return; }
            if (snapshot.docChanges().some(change => change.type !== 'removed' && ['cancelled','ended'].includes(change.doc.data().status))) window.location.reload();
        }, error => console.warn('Cycle cancellation refresh unavailable:',error));
        window.addEventListener('pagehide', stop, {once:true});
    }
    watch().catch(error=>console.warn('Cycle cancellation refresh unavailable:',error));
})();
