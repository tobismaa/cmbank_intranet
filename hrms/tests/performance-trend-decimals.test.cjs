const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../staff/staff-script.js'),'utf8');
test('trend preserves the same decimal aggregate as the overview and excludes unavailable scores',async()=>{
 const container={innerHTML:''};let plotted;
 const rows=[{created_at:'2026-01-01',status:'completed',performanceSummary:{total:75.5}},{created_at:'2026-04-01',status:'completed',performanceSummary:{total:75.55}},{created_at:'2026-07-01',status:'completed',performanceSummary:{total:null}}];
 const context={document:{getElementById:()=>container},console,window:{StaffPerformanceSummary:{attach:async()=>rows}},supabaseClient:{from:()=>({select(){return this},eq(){return this},order:async()=>({data:rows})})},getQuarterLabel:()=> 'Q1 2026',performanceChartStatus:()=>({bg:'',color:'',label:''}),renderPerformanceChartSvg:async values=>{plotted=values;return '<svg></svg>'}};
 vm.createContext(context);
 const start=source.indexOf('async function loadDashboardPerformanceChart('),end=source.indexOf('\nasync function ',start+20);
 vm.runInContext(source.slice(start,end),context);await context.loadDashboardPerformanceChart({id:'staff'});
 assert.deepEqual(Array.from(plotted,row=>row.value),[75.5,75.55]);
 assert.match(container.innerHTML,/75\.55\/100/);
});
