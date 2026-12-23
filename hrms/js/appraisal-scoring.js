(function(root){
    function average(rows) {
        if(typeof rows==='string'){try{rows=JSON.parse(rows);}catch{return null;}}
        const levels={poor:1,fair:2,average:3,good:4,'very good':4,outstanding:5};
        const items=(Array.isArray(rows)?rows:[]).map(row=>{
            if(!row)return null;
            const raw=row.rating_score ?? row.rating;
            const numeric=raw===null||raw===undefined||raw===''?NaN:Number(raw);
            const score=Number.isFinite(numeric)?numeric:levels[String(row.rating_label||row.rating||'').trim().toLowerCase()];
            return {score,weight:Number(row.weight)};
        }).filter(row=>row&&Number.isFinite(row.score)&&row.score>=1&&row.score<=5);
        if(!items.length)return null;
        const weighted=items.every(row=>Number.isFinite(row.weight)&&row.weight>0);
        return items.reduce((sum,row)=>sum+row.score*(weighted?row.weight:1),0)/items.reduce((sum,row)=>sum+(weighted?row.weight:1),0);
    }
    function aggregate(self,supervisor){
        if(self==null||supervisor==null||self===''||supervisor==='')return null;
        self=Number(self);supervisor=Number(supervisor);
        return Number.isFinite(self)&&Number.isFinite(supervisor)&&self>=1&&self<=5&&supervisor>=1&&supervisor<=5?Number((((self+supervisor)/2)*20).toFixed(2)):null;
    }
    function aggregateRows(row){return aggregate(average(row?.self_rating),average(row?.supervisor_rating));}
    root.HRAppraisalScoring={average,aggregate,aggregateRows};
    if(typeof module!=='undefined'&&module.exports)module.exports=root.HRAppraisalScoring;
})(typeof window!=='undefined'?window:globalThis);
