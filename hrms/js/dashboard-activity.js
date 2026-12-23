(() => {
    let pendingRefresh=null, items=[], user=null, client=null, lastError='';
    window.HRDashboardActivity = { refresh: () => refresh(), ownsBadge: true };
    const esc=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const seenKey=()=>`hrhub_activity_seen_${user.id}`;
    function seen() { try {return Number(localStorage.getItem(seenKey()) || 0);} catch {return 0;} }
    function render() {
        const count=items.filter(item=>item.time>seen()).length;
        document.querySelectorAll('#topNotificationBadge,#notificationBadge').forEach(el=>{el.textContent=count;el.style.display=count?'grid':'none';el.classList.toggle('is-hidden',!count);});
        const body=document.getElementById('activityFeedBody');
        if(body && lastError) { body.textContent=lastError; return; }
        if(body) body.innerHTML=items.length ? items.map(item=>`<article style="padding:14px 0;border-bottom:1px solid #e5eee8"><strong style="font-size:13px;color:#166534">${esc(item.title)}</strong><p style="margin:5px 0;font-size:12px;color:#42584b">${esc(item.message)}</p><time style="font-size:10px;color:#718478">${esc(new Date(item.time).toLocaleString())}</time></article>`).join('') : '<p>No recent activity.</p>';
    }
    function refresh() {
        if(pendingRefresh) return pendingRefresh;
        pendingRefresh=loadActivity().finally(()=>{pendingRefresh=null;});
        return pendingRefresh;
    }
    async function loadActivity() {
        lastError='';
        try {
            client=window.supabaseClient || (typeof supabaseClient!=='undefined'?supabaseClient:null);
            if(!client && window.supabaseReady) client=await window.supabaseReady;
            if(!client) throw new Error('Connecting to notifications. Please try again.');
            if(!user) {
                const {data:{session}}=await client.auth.getSession(); if(!session) throw new Error('Please sign in again to view notifications.');
                const result=await client.from('staff').select('id,name,email,user_type,organization_id').ilike('email',session.user.email).single();
                if(result.error) throw result.error; user=result.data;
            }
            const queries=[client.from('notifications').select('id,title,message,created_at').eq('recipient_email',user.email.toLowerCase()).order('created_at',{ascending:false}).limit(40)];
            const sources=['leave_requests','appraisals','payslips','deposit_transactions','staff_kpi_progress'];
            for(const table of sources) {
                const query=client.from(table).select('*').eq('staff_id',user.id);
                queries.push(query.order('created_at',{ascending:false}).limit(40));
            }
            const results=await Promise.all(queries);
            if(results.every(result=>result.error)) throw new Error('Unable to load recent activity. Please try again.');
            items=(results[0].data || []).map(row=>({title:row.title,message:row.message,time:Date.parse(row.created_at)}));
            results.slice(1).forEach((result,index)=>{
                if(result.error) { console.warn('Activity source unavailable:',sources[index],result.error); return; }
                for(const row of result.data || []) {
                    if(index===2 && row.status && !['paid','disbursed','published','approved'].includes(String(row.status).toLowerCase())) continue;
                    const title=['Leave request','Performance review','Payslip available','Deposit transaction','KPI update'][index];
                    const timestamps=[row.created_at,row.updated_at,row.approved_at,row.rejected_at,row.hr_approved_at,row.supervisor_approved_at].map(Date.parse).filter(Number.isFinite);
                    items.push({title,message:`Your activity: ${row.leave_type || ''} ${String(row.status || 'submitted').replaceAll('_',' ')}`.trim(),time:Math.max(...timestamps)});
                }
            });
            items=items.filter(item=>Number.isFinite(item.time)).sort((a,b)=>b.time-a.time).slice(0,60);render();
        } catch(error) {
            console.warn('Activity feed:',error);
            lastError='Unable to load notifications. '+(error.message || 'Please try again.');
            render();
        }
    }
    document.addEventListener('click',async event=>{
        if(!event.target.closest('#topNotificationBtn,#staffNotificationMessages,[data-staff-notifications-trigger]')) return;
        event.preventDefault();event.stopImmediatePropagation();
        let dialog=document.getElementById('dashboardActivityDialog');
        if(!dialog) {
            dialog=document.createElement('dialog');dialog.id='dashboardActivityDialog';dialog.setAttribute('aria-label','Notifications');
            dialog.style.cssText='position:fixed;inset:0;margin:auto;width:min(560px,94vw);max-height:85vh;border:1px solid #dce5df;border-radius:16px;padding:0;background:white;box-shadow:0 24px 80px #102c2940';
            dialog.innerHTML='<header style="display:flex;justify-content:space-between;align-items:center;background:#166534;color:white;padding:18px 22px"><h2 style="font-size:19px;margin:0;color:white">Notifications</h2><button type="button" aria-label="Close notifications" style="background:transparent;border:0;color:white;font-size:26px;cursor:pointer">&times;</button></header><div id="activityFeedBody" style="padding:8px 22px;overflow:auto;max-height:65vh">Loading recent activity...</div>';
            dialog.querySelector('button').onclick=()=>dialog.close();document.body.appendChild(dialog);
        }
        if(!dialog.open) dialog.showModal();
        await refresh();render();
        if(user && !lastError && items.length) {try{localStorage.setItem(seenKey(),String(Math.max(...items.map(item=>item.time))));}catch{} render();}
    },true);
    document.addEventListener('DOMContentLoaded',()=>{refresh();setInterval(refresh,30000);});
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden) refresh();});
})();
