/* Built-in, organization-scoped analytics. No embedded reporting service. */
(function () {
    'use strict';
    const day = 86400000;
    const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
    const dateKey = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
    const stamp = value => value ? Date.parse(String(value).slice(0,10) + 'T00:00:00Z') : NaN;
    const inRange = (value, range) => stamp(value) >= range.from && stamp(value) <= range.to;
    const overlap = (start, end, range) => stamp(start) <= range.to && stamp(end) >= range.from;
    const money = value => new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0}).format(value);
    const count = value => new Intl.NumberFormat('en-NG',{maximumFractionDigits:2}).format(value);
    const number = value => Number.isFinite(Number(value)) ? Number(value) : 0;
    const sum = (rows, fn) => rows.reduce((total,row) => total + number(fn(row)),0);
    const pending = status => ['pending','draft','submitted','supervisor_completed'].includes(String(status || 'pending').toLowerCase());
    const joined = row => row.employment_date || row.date_employed || row.created_at;
    const department = row => row.department_name || (typeof row.department === 'string' ? row.department : row.department?.name) || 'Unassigned';
    const cycle = row => {
        if (row.period_start && row.period_end) return [row.period_start,row.period_end];
        const value = stamp(row.created_at || row.submitted_at);
        if (!Number.isFinite(value)) return [null,null];
        const d = new Date(value), y=d.getUTCFullYear(), m=Math.floor(d.getUTCMonth()/3)*3;
        return [new Date(Date.UTC(y,m,1)).toISOString().slice(0,10),new Date(Date.UTC(y,m+3,0)).toISOString().slice(0,10)];
    };
    const payPeriod = row => [new Date(Date.UTC(Number(row.year),Number(row.month)-1,1)).toISOString().slice(0,10),new Date(Date.UTC(Number(row.year),Number(row.month),0)).toISOString().slice(0,10)];
    const previous = range => ({from:range.from-(range.to-range.from+day),to:range.from-day});
    const leaveDays = (row,range) => Math.max(0,(Math.min(stamp(row.end_date),range.to)-Math.max(stamp(row.start_date),range.from))/day+1);
    window.HRAnalyticsMath = { inRange, overlap, previous, leaveDays, cycle };
    const dialog=document.getElementById('hrAnalytics');
    if (!dialog) return;
    const byId=id=>document.getElementById(id);
    let data=null, active='workforce', opener=null, loading=false;

    async function allRows(makeQuery) {
        const rows=[];
        for(let offset=0;;offset+=1000){
            const {data:page,error}=await makeQuery().range(offset,offset+999);
            if(error) throw error;
            rows.push(...(page||[]));
            if(!page || page.length<1000) return rows;
        }
    }
    async function related(table, ids) {
        const rows=[];
        for(let i=0;i<ids.length;i+=200){
            rows.push(...await allRows(()=>supabaseClient.from(table).select('*').in('staff_id',ids.slice(i,i+200)).order('id')));
        }
        return rows;
    }
    async function load() {
        if(loading)return;
        dialog.querySelectorAll('[data-ha-export]').forEach(button=>button.disabled=true);
        loading=true;data=null;byId('haContent').innerHTML='';byId('haStatus').textContent='Loading organization analytics?';
        try {
            if(!currentOrganization?.id)throw new Error('Your organization is still loading. Close analytics and try again.');
            const employees=await allRows(()=>supabaseClient.from('staff').select('*').eq('organization_id',currentOrganization.id).order('id'));
            const ids=employees.map(row=>row.id);
            const sources=['payslips','appraisals','leave_requests','staff_kpi_progress'];
            const results=await Promise.allSettled(sources.map(table=>related(table,ids)));
            data={employees,errors:{}};
            results.forEach((result,index)=>{const key=sources[index];data[key]=result.status==='fulfilled'?result.value:[];if(result.status==='rejected')data.errors[key]=true;});
            byId('haDepartment').innerHTML='<option value="">All departments</option>'+[...new Set(employees.map(department))].sort().map(name=>`<option value="${esc(name)}">${esc(name)}</option>`).join('');
            fillStaff();render();
        }catch(error){byId('haStatus').textContent=error.message||'Unable to load analytics. Close and reopen to retry.';}
        finally{loading=false;}
    }
    function fillStaff(){
        const dept=byId('haDepartment').value;
        byId('haStaff').innerHTML='<option value="">All staff</option>'+data.employees.filter(row=>!dept||department(row)===dept).map(row=>`<option value="${esc(row.id)}">${esc(row.name||row.full_name||row.email||'Staff')}</option>`).join('');
    }
    function presets(){
        const selected=byId('haPreset').value;if(selected==='custom')return;
        const now=new Date(),start=new Date(now.getFullYear(),selected==='year'?0:selected==='quarter'?Math.floor(now.getMonth()/3)*3:now.getMonth(),1);
        byId('haFrom').value=dateKey(start);byId('haTo').value=dateKey(now);
    }
    function table(title, headers, rows){return `<section class="ha-section"><h3>${esc(title)}</h3>${rows.length?`<table><thead><tr>${headers.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`:'<p class="ha-note">No records for the selected range and filters.</p>'}</section>`;}
    function card(label,value,prior,formatter=count){return `<div class="ha-card"><span>${esc(label)}</span><strong>${esc(formatter(value))}</strong><small>${prior===null?'Current snapshot':`Previous equivalent period: ${esc(formatter(prior))}`}</small></div>`;}
    const chartColors=['#275f43','#89a96b','#d5ad62','#669a98','#a490b4','#b97965','#b8c8a1','#6c8298'];
    function aggregate(rows,key,value=()=>1){const result=new Map();rows.forEach(row=>{const label=key(row);result.set(label,(result.get(label)||0)+number(value(row)));});return [...result].sort((a,b)=>String(a[0]).localeCompare(String(b[0])));}
    function monthly(rows,date,value=()=>1){return aggregate(rows,row=>String(date(row)||'').slice(0,7),value);}
    function chart(title,rows,type='bar',currency=false){
        rows=rows.filter(row=>row[0]&&Number.isFinite(Number(row[1])));
        if(type!=='line'&&rows.length>8)rows=[...rows.slice(0,7),['Other',sum(rows.slice(7),row=>row[1])]];
        const format=currency?money:count;
        const shell=body=>`<section class="ha-chart"><h3>${esc(title)}</h3>${body}</section>`;
        if(!rows.length||(type==='donut'&&!sum(rows,row=>row[1])))return shell('<div class="ha-chart-empty">No chart data for the selected filters.</div>');
        const total=sum(rows,row=>row[1]);
        const description=rows.map(([label,value])=>`${label}: ${format(value)}`).join('; ');
        let shapes='';
        if(type==='donut'){
            let offset=0;const circumference=2*Math.PI*78;
            shapes=rows.map(([label,value],index)=>{const segment=Math.max(0,value)/total*circumference;const markup=`<circle cx="250" cy="135" r="78" fill="none" stroke="${chartColors[index%chartColors.length]}" stroke-width="36" stroke-dasharray="${segment} ${circumference-segment}" stroke-dashoffset="${-offset}" transform="rotate(-90 250 135)"><title>${esc(label)}: ${esc(format(value))}</title></circle>`;offset+=segment;return markup;}).join('');
            shapes+=`<text x="250" y="133" text-anchor="middle" style="font-size:28px;font-weight:700;fill:#263e31">${esc(format(total))}</text><text x="250" y="154" text-anchor="middle">Total</text>`;
        }else{
            const max=Math.max(1,...rows.map(row=>row[1]));const left=62,right=476,top=20,bottom=220,width=right-left,height=bottom-top;
            for(let i=0;i<=4;i++){const y=bottom-height*i/4,value=max*i/4;const tick=currency?new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:2}).format(value):count(value);shapes+=`<line x1="${left}" x2="${right}" y1="${y}" y2="${y}" stroke="#e5eadc"/><text x="${left-10}" y="${y+4}" text-anchor="end">${esc(tick)}</text>`;}
            const points=rows.map(([label,value],i)=>({label,value,x:left+width*(i+.5)/rows.length,y:bottom-height*Math.max(0,value)/max}));
            if(type==='line')shapes+=`<path d="M ${points.map(point=>`${point.x} ${point.y}`).join(' L ')}" fill="none" stroke="#275f43" stroke-width="3" stroke-linejoin="round"/>`;
            points.forEach((point,i)=>{
                const tip=`<title>${esc(point.label)}: ${esc(format(point.value))}</title>`;
                shapes+=type==='line'?`<circle cx="${point.x}" cy="${point.y}" r="5" fill="#275f43" stroke="#fffefa" stroke-width="2">${tip}</circle>`:`<rect x="${point.x-width/rows.length*.32}" y="${point.y}" width="${width/rows.length*.64}" height="${bottom-point.y}" rx="4" fill="${chartColors[i%chartColors.length]}">${tip}</rect>`;
                if(i%Math.max(1,Math.ceil(rows.length/6))===0){const short=String(point.label).length>13?String(point.label).slice(0,11)+'...':point.label;shapes+=`<text x="${point.x}" y="243" text-anchor="middle">${esc(short)}</text>`;}
            });
        }
        const legend=type==='donut'?`<div class="ha-chart-legend">${rows.map(([label,value],i)=>`<span><i style="background:${chartColors[i%chartColors.length]}"></i>${esc(label)}: ${esc(format(value))}</span>`).join('')}</div>`:'';
        return shell(`<svg viewBox="0 0 500 270" role="img" aria-label="${esc(title+': '+description)}"><title>${esc(title)}</title><desc>${esc(description)}</desc>${shapes}</svg>${legend}`);
    }
    function group(rows,key){const map=new Map();rows.forEach(row=>{const label=key(row);map.set(label,(map.get(label)||0)+1);});return [...map].sort((a,b)=>b[1]-a[1]);}
    function unavailable(keys){const failed=keys.filter(key=>data.errors[key]);return failed.length?'<p class="ha-note" role="alert">Some records could not be loaded. Close and reopen analytics to retry. No totals are shown for unavailable sources.</p>':'';}
    function render(){
        if(!data)return;
        const range={from:stamp(byId('haFrom').value),to:stamp(byId('haTo').value)};
        if(!Number.isFinite(range.from)||!Number.isFinite(range.to)||range.from>range.to){byId('haStatus').textContent='Choose a valid date range: From must be on or before To.';byId('haContent').innerHTML='';return;}
        const prior=previous(range),dept=byId('haDepartment').value,staffId=byId('haStaff').value;
        const employees=data.employees.filter(row=>(!dept||department(row)===dept)&&(!staffId||String(row.id)===staffId));
        const ids=new Set(employees.map(row=>String(row.id))),staffMap=new Map(employees.map(row=>[String(row.id),row]));
        const owned=key=>data[key].filter(row=>ids.has(String(row.staff_id)));
        const name=row=>{const member=staffMap.get(String(row.staff_id));return member?.name||member?.full_name||member?.email||'Staff';};
        byId('haStatus').textContent=`${byId('haFrom').value} to ${byId('haTo').value} | Compared with ${new Date(prior.from).toISOString().slice(0,10)} to ${new Date(prior.to).toISOString().slice(0,10)}`;
        let content='';
        if(active==='workforce'){
            const added=r=>employees.filter(row=>inRange(joined(row),r));
            content='<div class="ha-cards">'+card('Current staff records',employees.length,null)+card('Staff additions',added(range).length,added(prior).length)+card('Current departments',new Set(employees.map(department)).size,null)+'</div>';
            content+='<div class="ha-chart-grid">'+chart('Staff additions by department',group(added(range),department),'donut')+chart('Staff additions by month',monthly(added(range),joined),'line')+'</div>';
            content+=table('Staff additions',['Staff','Department','Employment / account date'],added(range).map(row=>[row.name||row.email,department(row),String(joined(row)||'').slice(0,10)]));
            content+='<p class="ha-note">Additions use employment date, or account creation when unavailable. Department filters use current assignments. Historical headcount and turnover require dated employment and exit records.</p>';
        }
        if(active==='salary'){
            content+=unavailable(['payslips']);
            if(!data.errors.payslips){
                const slips=r=>owned('payslips').filter(row=>row.year&&row.month&&overlap(...payPeriod(row),r));
                const now=slips(range),before=slips(prior),gross=row=>number(row.basic_salary??row.basic)+number(row.allowances_total);
                content+='<div class="ha-cards">'+card('Gross payroll',sum(now,gross),sum(before,gross),money)+card('Deductions',sum(now,row=>row.deductions_total),sum(before,row=>row.deductions_total),money)+card('Net payroll',sum(now,row=>row.net_pay),sum(before,row=>row.net_pay),money)+'</div>';
                content+='<div class="ha-chart-grid">'+chart('Net payroll by month',aggregate(now,row=>`${row.year}-${String(row.month).padStart(2,'0')}`,row=>row.net_pay),'line',true)+chart('Payroll components',[['Basic pay',sum(now,row=>row.basic_salary??row.basic)],['Allowances',sum(now,row=>row.allowances_total)],['Deductions',sum(now,row=>row.deductions_total)]],'bar',true)+'</div>';
                content+=table('Salary overview',['Staff','Payroll period','Basic','Allowances','Deductions','Net pay'],now.map(row=>[name(row),`${row.year}-${String(row.month).padStart(2,'0')}`,money(row.basic_salary??row.basic??0),money(row.allowances_total||0),money(row.deductions_total||0),money(row.net_pay||0)]));
                content+='<p class="ha-note">Uses saved payslips, not current salary estimates. Whole payroll months that overlap the selected range are included; partial months are not prorated.</p>';
            }
        }
        if(active==='performance'){
            content+=unavailable(['appraisals','staff_kpi_progress']);
            if(!data.errors.appraisals){
                const records=r=>owned('appraisals').filter(row=>overlap(...cycle(row),r));
                const now=records(range),before=records(prior),complete=rows=>rows.filter(row=>String(row.status).toLowerCase()==='completed');
                const avg=rows=>{const scores=complete(rows).filter(row=>window.HRAppraisalScoring.aggregateRows(row)!==null);return scores.length?sum(scores,row=>window.HRAppraisalScoring.aggregateRows(row))/scores.length:null;};
                content+='<div class="ha-cards">'+card('Appraisal cycles',now.length,before.length)+card('Completed appraisals',complete(now).length,complete(before).length)+card('Average aggregate',avg(now),avg(before),value=>value===null?'N/A':`${count(value)}/100`)+'</div>';
                const rated=complete(now).filter(row=>window.HRAppraisalScoring.aggregateRows(row)!==null);
                const bands=[['Below 40',0,40],['40-59',40,60],['60-79',60,80],['80-100',80,101]].map(([label,min,max])=>[label,rated.filter(row=>window.HRAppraisalScoring.aggregateRows(row)>=min&&window.HRAppraisalScoring.aggregateRows(row)<max).length]);
                content+='<div class="ha-chart-grid">'+chart('Appraisal status',group(now,row=>String(row.status||'pending').replace(/_/g,' ')),'donut')+chart('Final score distribution',rated.length?bands:[])+'</div>';
                content+=table('Appraisals',['Staff','Cycle start','Cycle end','Status','Aggregate /100'],now.map(row=>[name(row),...cycle(row),row.status,window.HRAppraisalScoring.aggregateRows(row)===null?'N/A':`${count(window.HRAppraisalScoring.aggregateRows(row))}/100`]));
            }
            if(!data.errors.staff_kpi_progress){const kpis=owned('staff_kpi_progress').filter(row=>overlap(row.period_start,row.period_end,range));content+=table('KPI and deposit targets',['Staff','Parameter','Target','Actual','Status'],kpis.map(row=>[name(row),row.parameter_name||row.kpi_name,row.target_value,row.current_value,row.status||'?']));}
            content+='<p class="ha-note">Includes appraisal cycles and KPI periods overlapping the range. Final scores are the saved HR results; changing current weights does not rewrite historical ratings.</p>';
        }
        if(active==='leave'){
            content+=unavailable(['leave_requests']);
            if(!data.errors.leave_requests){
                const approved=r=>owned('leave_requests').filter(row=>String(row.status).toLowerCase()==='approved'&&overlap(row.start_date,row.end_date,r));
                const now=approved(range),before=approved(prior);
                content+='<div class="ha-cards">'+card('Approved requests overlapping range',now.length,before.length)+card('Approved leave calendar days',sum(now,row=>leaveDays(row,range)),sum(before,row=>leaveDays(row,prior)))+card('Employees on approved leave',new Set(now.map(row=>row.staff_id)).size,new Set(before.map(row=>row.staff_id)).size)+'</div>';
                content+='<div class="ha-chart-grid">'+chart('Approved leave days by type',aggregate(now,row=>row.leave_type||'Other',row=>leaveDays(row,range)),'donut')+chart('Leave days by department',aggregate(now,row=>department(staffMap.get(String(row.staff_id))||{}),row=>leaveDays(row,range)))+'</div>';
                content+=table('Leave in selected range',['Staff','Type','From','To','Calendar days in range'],now.map(row=>[name(row),row.leave_type,row.start_date,row.end_date,leaveDays(row,range)]));
            }
            content+='<p class="ha-note">Leave is clipped to the selected range. Calendar days include weekends and holidays. Attendance and absence rates are unavailable because no attendance source is connected.</p>';
        }
        if(active==='movement'){
            const exits=employees.filter(row=>inRange(row.exit_date||row.termination_date,range));
            content+='<div class="ha-chart-grid">'+chart('Recorded exits by month',monthly(exits,row=>row.exit_date||row.termination_date),'line')+chart('Recorded exits by department',group(exits,department),'donut')+'</div>';
            content+=table('Recorded exits',['Staff','Department','Exit date'],exits.map(row=>[row.name||row.email,department(row),row.exit_date||row.termination_date]));
            content+='<p class="ha-note">Only dated exit records are included. Promotions, transfers, and role changes currently overwrite staff details; a dated movement history is needed to report those changes accurately.</p>';
        }
        if(active==='pending'){
            content+=unavailable(['leave_requests','appraisals']);
            if(!data.errors.leave_requests){const leaves=owned('leave_requests').filter(row=>pending(row.status)&&inRange(row.created_at,range));content+=chart('Pending leave by type',group(leaves,row=>row.leave_type||'Other'));content+=table('Leave requests awaiting action',['Staff','Submitted','Leave dates','Status'],leaves.map(row=>[name(row),String(row.created_at||'').slice(0,10),`${row.start_date} to ${row.end_date}`,row.status]));}
            if(!data.errors.appraisals){const reviews=owned('appraisals').filter(row=>pending(row.status)&&overlap(...cycle(row),range));content+=chart('Pending appraisals by stage',group(reviews,row=>String(row.status||'pending').replace(/_/g,' ')));content+=table('Appraisals awaiting action',['Staff','Cycle start','Cycle end','Status'],reviews.map(row=>[name(row),...cycle(row),row.status]));}
            content+='<p class="ha-note">Shows current pending status for leave requests submitted in the range and appraisal cycles overlapping it. Historical approval backlogs and payroll approvals need dated approval records.</p>';
        }
        byId('haContent').innerHTML=content;
        dialog.querySelectorAll('[data-ha-export]').forEach(button=>button.disabled=button.dataset.exporting==='true');
    }
    function captureSection() {
        const root=byId('haContent');
        return {
            title:dialog.querySelector(`[data-ha-tab="${active}"]`).textContent.trim(),
            cards:[...root.querySelectorAll('.ha-card')].map(card=>({label:card.querySelector('span')?.textContent||'',value:card.querySelector('strong')?.textContent||'',comparison:card.querySelector('small')?.textContent||''})),
            charts:[...root.querySelectorAll('.ha-chart')].map(chart=>({title:chart.querySelector('h3').textContent,svg:chart.querySelector('svg')?.outerHTML||null,legend:[...chart.querySelectorAll('.ha-chart-legend span')].map(item=>item.textContent.trim()).join(' | '),description:chart.querySelector('svg')?.getAttribute('aria-label')||chart.querySelector('.ha-chart-empty')?.textContent||''})),
            tables:[...root.querySelectorAll('.ha-section')].map(section=>({title:section.querySelector('h3')?.textContent||'',headers:[...section.querySelectorAll('thead th')].map(cell=>cell.textContent),rows:[...section.querySelectorAll('tbody tr')].map(row=>[...row.cells].map(cell=>cell.textContent)),empty:section.querySelector('.ha-note')?.textContent||''})),
            notes:[...root.querySelectorAll(':scope > .ha-note')].map(note=>note.textContent)
        };
    }
    window.HRAnalyticsExportSource={capture(scope='current'){
        if(!data||loading)throw new Error('Wait for analytics to finish loading before exporting.');
        const from=stamp(byId('haFrom').value),to=stamp(byId('haTo').value);
        if(!Number.isFinite(from)||!Number.isFinite(to)||from>to)throw new Error('Select a valid date range before exporting.');
        const original=active,sections=[];
        const keys=scope==='all'?[...dialog.querySelectorAll('[data-ha-tab]')].map(tab=>tab.dataset.haTab):[active];
        try{for(const key of keys){active=key;render();sections.push(captureSection());}}
        finally{active=original;render();}
        const selected=id=>byId(id).selectedOptions[0]?.textContent||'';
        return {organization:currentOrganization?.name||'HR Analytics',from:byId('haFrom').value,to:byId('haTo').value,department:selected('haDepartment'),staff:selected('haStaff'),comparison:byId('haStatus').textContent,sections};
    }};
    document.getElementById('openHrAnalytics')?.addEventListener('click',()=>{opener=document.activeElement;dialog.showModal();dialog.querySelector('.ha-scroll').scrollTop=0;presets();load();});
    dialog.querySelector('[data-ha-close]').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>opener?.focus());
    byId('haPreset').addEventListener('change',()=>{presets();render();});
    ['haFrom','haTo'].forEach(id=>byId(id).addEventListener('change',()=>{byId('haPreset').value='custom';}));
    byId('haDepartment').addEventListener('change',()=>{if(data)fillStaff();});
    byId('haFilters').addEventListener('submit',event=>{event.preventDefault();render();});
    dialog.querySelectorAll('[data-ha-tab]').forEach(button=>button.addEventListener('click',()=>{active=button.dataset.haTab;dialog.querySelectorAll('[data-ha-tab]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab===button)));render();}));
})();
