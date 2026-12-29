(function(root){
    function group(rows, staffById, quarterOf, periodOf) {
        const groups=new Map();
        for(const row of rows){
            const q=quarterOf({...row,cycle_key:row.cancelled_cycle_key || row.cycle_key});if(!q)continue;
            const isIndividual=row.cancellation_scope==='individual';
            const key=(isIndividual?'individual-cancelled:':'cancelled:')+q.key,period=periodOf(q.year,q.quarter);
            const cycle=groups.get(key)||{key,cycleKey:q.key,isCancelled:true,isIndividual,quarter:'Q'+q.quarter,year:q.year,periodStart:period.start,periodEnd:period.end,rows:[],pending:0,supervisor:0,completed:0,ratings:[],cancelledAt:row.cancelled_at};
            if(String(row.cancelled_at||'')>String(cycle.cancelledAt||''))cycle.cancelledAt=row.cancelled_at;
            const scoring=root.HRAppraisalScoring || (typeof require==='function'?require('./appraisal-scoring.js'):null);
            const aggregate=scoring?.aggregateRows(row);
            const value=aggregate==null?null:aggregate/20;
            if(value!=null && value!=='' && Number.isFinite(Number(value)))cycle.ratings.push(Number(value));
            cycle.rows.push({...row,cycle_key:row.cancelled_cycle_key || row.cycle_key,_archived:true,staff:row.staff_snapshot||staffById.get(String(row.staff_id))||null,supervisor:row.supervisor_snapshot||staffById.get(String(row.supervisor_id))||null});
            groups.set(key,cycle);
        }
        return [...groups.values()];
    }
    root.HRAppraisalCycleHistory={group};if(typeof module!=='undefined'&&module.exports)module.exports={group};
})(typeof window!=='undefined'?window:globalThis);
