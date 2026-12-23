const test=require('node:test'),assert=require('node:assert/strict');
const scoring=require('../js/appraisal-scoring');
test('existing saved totals cannot override equal self and supervisor average',()=>{
 const row={final_rating:3.9,self_rating:[{rating:3.5,weight:100}],supervisor_rating:[{rating:4.05,weight:100}]};
 assert.equal(scoring.aggregateRows(row),75.5);
});
test('retains parameter weights and requires both assessments',()=>{
 const row={self_rating:[{rating:5,weight:25},{rating:3,weight:75}],supervisor_rating:[{rating:4,weight:100}]};
 assert.equal(scoring.aggregateRows(row),75);
 assert.equal(scoring.aggregateRows({...row,supervisor_rating:[]}),null);
 assert.equal(scoring.aggregateRows({final_rating:5}),null);
 assert.equal(scoring.aggregate(null,4),null);
});
test('supports legacy JSON ratings and labels',()=>{
 assert.equal(scoring.aggregateRows({self_rating:'[{"rating_label":"Good","weight":100}]',supervisor_rating:[{rating_label:'Average',weight:100}]}),70);
});
