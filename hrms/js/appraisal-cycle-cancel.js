(function(root) {
    'use strict';
    function quarterKey(row) {
        for (const value of [row.cycle_key,row.cycle_name,row.appraisal_period]) {
            const label=String(value||'');
            const yearFirst=label.match(/(\d{4})\s*[- /]?\s*Q([1-4])/i);
            const quarterFirst=label.match(/Q([1-4])\s*[- /]?\s*(\d{4})/i);
            if(yearFirst||quarterFirst)return `${yearFirst?.[1]||quarterFirst[2]}-Q${yearFirst?.[2]||quarterFirst[1]}`;
        }
        const date=new Date(row.period_start||row.cycle_start||row.start_date||row.created_at||'');
        return Number.isNaN(date.getTime())?null:`${date.getUTCFullYear()}-Q${Math.floor(date.getUTCMonth()/3)+1}`;
    }
    const cancellationId=(org,key)=>encodeURIComponent(String(org))+'--'+key;
    async function cancel({db,organizationId,cycleKey,actorId,onProgress=()=>{}}) {
        if(!organizationId||!/^\d{4}-Q[1-4]$/.test(cycleKey))throw new Error('Select a valid organization and appraisal cycle.');
        const marker=db.collection('appraisal_cycle_cancellations').doc(cancellationId(organizationId,cycleKey));
        const cancelledAt=new Date().toISOString();
        await marker.set({organization_id:organizationId,cycle_key:cycleKey,status:'cancelling',started_at:cancelledAt,cancelled_by:actorId||null,last_error:null},{merge:true});
        const staff=await db.collection('staff').where('organization_id','==',organizationId).get();
        const staffSnapshots=new Map(staff.docs.map(doc=>{
            const row=doc.data(), fields=['name','surname','other_names','full_name','first_name','last_name','email','staff_number','employee_id','role','role_id','organization_id'];
            return [String(doc.id),{...Object.fromEntries(fields.filter(field=>row[field]!==undefined).map(field=>[field,row[field]])),id:doc.id}];
        }));
        const ids=[...new Set(staff.docs.flatMap(doc=>[doc.id,doc.data().id]).filter(id=>id!=null))];
        const staffIds=new Set(ids.map(String));
        const candidates=new Map();
        const direct=await db.collection('appraisals').where('organization_id','==',organizationId).get();
        direct.docs.forEach(doc=>candidates.set(doc.id,doc));
        for(let offset=0;offset<ids.length;offset+=30){
            const rows=await db.collection('appraisals').where('staff_id','in',ids.slice(offset,offset+30)).get();
            rows.docs.forEach(doc=>candidates.set(doc.id,doc));
        }
        const belongs=row=>row.organization_id!=null ? String(row.organization_id)===String(organizationId) : staffIds.has(String(row.staff_id));
        const records=[...candidates.values()].filter(doc=>belongs(doc.data())&&quarterKey(doc.data())===cycleKey);
        let withdrawn=0;
        try {
            for(let offset=0;offset<records.length;offset+=200){
                const chunk=records.slice(offset,offset+200);
                const count=await db.runTransaction(async tx=>{
                    const snapshots=await Promise.all(chunk.map(doc=>tx.get(doc.ref)));
                    let count=0;
                    for(const doc of snapshots){
                        if(!doc.exists)continue;
                        const row=doc.data();
                        if(!belongs(row)||quarterKey(row)!==cycleKey)continue;
                        tx.set(db.collection('cancelled_appraisals').doc(doc.id),{
                            ...row,staff_snapshot:row.staff_snapshot || staffSnapshots.get(String(row.staff_id)) || null,
                            supervisor_snapshot:row.supervisor_snapshot || staffSnapshots.get(String(row.supervisor_id)) || null,
                            original_appraisal_id:doc.id,organization_id:organizationId,
                            cancelled_cycle_key:cycleKey,cancelled_at:cancelledAt,cancelled_by:actorId||null
                        });
                        tx.delete(doc.ref);count++;
                    }
                    return count;
                });
                withdrawn+=count;
                onProgress({withdrawn,total:records.length});
            }
            await marker.set({status:'cancelled',completed_at:new Date().toISOString(),withdrawn_count:withdrawn,last_error:null},{merge:true});
        }catch(error){
            await marker.set({last_error:String(error.message||error),withdrawn_count:withdrawn},{merge:true}).catch(()=>{});
            throw new Error(`${withdrawn} appraisals withdrawn before cancellation stopped. Retry Cancel Cycle to retrieve the remaining appraisals. ${error.message||error}`);
        }
        // Replace the original in-app announcement so it no longer tells users to assess a cancelled cycle.
        let announcementWarning='';
        try {
            const notices=await db.collection('notifications').where('organization_id','==',organizationId).where('template_key','==','appraisal_cycle_started').get();
            const matches=notices.docs.filter(doc=>quarterKey({cycle_name:doc.data().payload?.cycle_label})===cycleKey);
            for(let offset=0;offset<matches.length;offset+=400){
                const batch=db.batch();
                matches.slice(offset,offset+400).forEach(doc=>batch.update(doc.ref,{title:'Appraisal cycle cancelled',message:`HR cancelled ${cycleKey}. Its appraisals have been withdrawn.`,payload:{...(doc.data().payload||{}),cycle_cancelled:true}}));
                await batch.commit();
            }
        }catch(error){announcementWarning='Appraisals were withdrawn, but the in-app announcement could not be updated.';}
        return {withdrawn,announcementWarning};
    }
    async function endCycle({db,organizationId,cycleKey,actorId,onProgress=()=>{}}) {
        if(!organizationId||!/^\d{4}-Q[1-4]$/.test(cycleKey))throw new Error('Select a valid cycle.');
        const marker=db.collection('appraisal_cycle_cancellations').doc(cancellationId(organizationId,cycleKey));
        await marker.set({organization_id:organizationId,cycle_key:cycleKey,status:'ending'},{merge:true});
        const staff=await db.collection('staff').where('organization_id','==',organizationId).get();
        const ids=[...new Set(staff.docs.flatMap(doc=>[doc.id,doc.data().id]).filter(Boolean))];
        const candidates=new Map();
        const direct=await db.collection('appraisals').where('organization_id','==',organizationId).get();
        direct.docs.forEach(doc=>candidates.set(doc.id,doc));
        for(let i=0;i<ids.length;i+=30){
            const result=await db.collection('appraisals').where('staff_id','in',ids.slice(i,i+30)).get();
            result.docs.forEach(doc=>candidates.set(doc.id,doc));
        }
        const belongs=row=>(row.organization_id!=null ? String(row.organization_id)===String(organizationId) : ids.map(String).includes(String(row.staff_id)))&&quarterKey(row)===cycleKey;
        const records=[...candidates.values()].filter(doc=>belongs(doc.data()));
        let closed=0;
        for(let i=0;i<records.length;i+=200){
            const chunk=records.slice(i,i+200);
            await db.runTransaction(async tx=>{
                const docs=await Promise.all(chunk.map(doc=>tx.get(doc.ref)));
                docs.forEach(doc=>{
                    if(!doc.exists||!belongs(doc.data())||doc.data().cycle_closed)return;
                    const row=doc.data();
                    tx.update(doc.ref,{status:'completed',status_before_cycle_end:row.status||'pending',cycle_closed:true,cycle_ended_at:new Date().toISOString(),cycle_ended_by:actorId||null});
                });
            });
            closed+=chunk.length;onProgress({closed,total:records.length});
        }
        await marker.set({status:'ended',ended_at:new Date().toISOString(),ended_by:actorId||null},{merge:true});
        return {closed};
    }
    function startBlockReason(status, cycleKey) {
        if (status === 'active') return `${cycleKey} is already active. Re-initiate individual appraisals from the cancelled appraisal list.`;
        if (status === 'cancelling') return `${cycleKey} is still being cancelled. Finish cancellation before starting it again.`;
        if (status === 'ending') return `${cycleKey} is still closing. Finish End Cycle and choose a different quarter.`;
        if (status === 'ended') return `${cycleKey} has already ended. Select an available quarter or a different year for the new cycle.`;
        return '';
    }
    async function createCycle({db,organizationId,cycleKey,rows}) {
        if (!organizationId || !/^\d{4}-Q[1-4]$/.test(cycleKey)) throw new Error('Select a valid organization and appraisal quarter.');
        for (const row of rows) {
            if (quarterKey(row) && quarterKey(row) !== cycleKey) throw new Error('The appraisal dates do not match the selected quarter. Choose the quarter again.');
            if (row.organization_id != null && String(row.organization_id) !== String(organizationId)) throw new Error('Appraisal organization does not match the selected organization.');
        }
        const marker=db.collection('appraisal_cycle_cancellations').doc(cancellationId(organizationId,cycleKey));
        for(let offset=0;offset<rows.length;offset+=300){
            const entries=rows.slice(offset,offset+300).map(row=>({ref:db.collection('appraisals').doc(),row}));
            await db.runTransaction(async tx=>{
                const cancellation=await tx.get(marker);
                const blocked = startBlockReason(cancellation.data()?.status, cycleKey);
                if (blocked) throw new Error(blocked);
                entries.forEach(({ref,row})=>tx.set(ref,row));
            });
        }
    }
    const api={endCycle,cancel,quarterKey,cancellationId,createCycle,startBlockReason};root.HRAppraisalCycleCancel=api;
    if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
