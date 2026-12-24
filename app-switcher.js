(() => {
  'use strict';
  if (document.getElementById('cmb-app-switcher')) return;
  const base = new URL('.', document.currentScript.src);
  const catalog = {
    hr: {name:'HR', icon:'HR', routes:{staff:'hrms/staff/staff-dashboard.html',hr:'hrms/hr/hr-dashboard.html'}},
    mandate: {name:'Mandate', icon:'MD', routes:{cso:'mandate/cso-dashboard.html',compliance:'mandate/compliance-dashboard.html'}},
  };
  const host = document.createElement('div'); host.id='cmb-app-switcher';
  const root = host.attachShadow({mode:'open'});
  root.innerHTML = `<style>
    :host{font:14px/1.5 'Segoe UI',sans-serif;color:#123c2b}
    *{box-sizing:border-box}button,a{font:inherit}button{cursor:pointer}
    :host{display:block;margin:6px 10px;flex-shrink:0}
    :host([hidden]){display:none}
    .launcher{position:static;width:100%;border:1px solid #65b98d;border-radius:10px;padding:10px 13px;background:linear-gradient(135deg,#0b6244,#17805a);color:#fff;display:flex;align-items:center;gap:9px;font-size:12px;line-height:1.2;font-weight:700;text-align:left;box-shadow:0 5px 14px #062d1e30;transition:background .18s,box-shadow .18s,transform .18s}
    .launcher:hover{background:linear-gradient(135deg,#0a704c,#1a9368);box-shadow:0 7px 16px #062d1e45;transform:translateY(-1px)}
    .launcher span{font-size:17px;line-height:1}
    .launcher[hidden]{display:none}button:focus-visible,a:focus-visible{outline:3px solid #d8b45b;outline-offset:3px}
    dialog{width:min(340px,calc(100vw - 24px));max-height:calc(100dvh - 32px);margin:auto;padding:14px;border:1px solid #cfe2d6;border-radius:14px;background:linear-gradient(155deg,#edf7f0,#fff 45%);color:#123c2b;box-shadow:0 18px 60px #06281f40;overflow:auto}
    dialog::backdrop{background:#06281f66;backdrop-filter:blur(3px)}
    header{display:flex;justify-content:space-between;align-items:center;gap:10px}h2{font-size:16px;line-height:1.25;margin:0;font-weight:700}.close{display:grid;place-items:center;flex-shrink:0;border:1px solid #d9e7df;background:#fff;border-radius:7px;width:28px;height:28px;font-size:20px;line-height:1;color:#446353}.close:hover{background:#e8f1eb}
    p{color:#617369;margin:4px 0 12px;font-size:11px;line-height:1.4}.choices{display:grid;gap:6px}a{display:flex;align-items:center;gap:9px;padding:8px 10px;text-decoration:none;border:1px solid #e0eae3;border-radius:9px;background:#fff;color:#123c2b;transition:background .15s,border-color .15s}a:hover{background:#f0f8f3;border-color:#79ae90}a[aria-current]{background:#eaf5ee;border-color:#88b99b}
    .icon{display:grid;place-items:center;flex-shrink:0;width:30px;height:30px;border-radius:8px;background:#0f513b;color:#fff;font-weight:700;font-size:10px;letter-spacing:.03em}.label{flex:1;min-width:0}strong,small{display:block}strong{font-size:12px;line-height:1.35}small{font-size:10px;line-height:1.3;color:#64756b;text-transform:capitalize;overflow-wrap:anywhere}.current{padding:2px 6px;border-radius:5px;background:#d6ebdd;font-size:9px;font-weight:600;color:#17613d}.retry{padding:6px 10px;font-size:12px;border:1px solid #137a52;background:white;border-radius:7px;color:#0f513b}
    @media print{:host{display:none}}
    :host([compact]){display:inline-flex;align-items:center;margin:0 6px;align-self:center}
    :host([compact]) .launcher{width:auto;white-space:nowrap;padding:7px 12px;border-radius:999px;font-size:12px;gap:7px}
    :host([compact]) .launcher .glyph{font-size:15px}
    :host([compact]) .launcher .txt{font-size:12px}
    @media(max-width:900px){:host([compact]) .launcher .txt{display:none}:host([compact]) .launcher{padding:8px 10px}:host([compact]){margin:0 3px}}
  </style><button class="launcher" hidden aria-haspopup="dialog" aria-label="Switch App"><span class="glyph" aria-hidden="true">&#8862;</span><span class="txt">Switch App</span></button><dialog aria-labelledby="switch-title"><header><h2 id="switch-title">Your apps</h2><button class="close" aria-label="Close app switcher">&times;</button></header><p>Switch between the workspaces enabled for you.</p><div class="choices" aria-live="polite"></div></dialog>`;
  const sidebar = document.querySelector('#sidebar, .sidebar, aside');
  const logoutSelector = '.logout-btn, #logout, #signOut, .logout-button, [onclick*="logout("]';
  const sidebarLogout = sidebar?.querySelector(logoutSelector);
  const footer = sidebar?.querySelector('.sidebar-footer');
  const pageLogout = document.querySelector(logoutSelector);
  if (sidebarLogout) sidebarLogout.before(host);
  else if (footer) footer.prepend(host);
  else if (sidebar) sidebar.append(host);
  else if (pageLogout) pageLogout.before(host);
  else (document.querySelector('header, nav') || document.body).append(host);
  if (host.closest('.ref-top-icons, .ref-top-nav, .hr-mobile-brand, header')) host.setAttribute('compact', '');
  host.hidden = true;
  const launcher=root.querySelector('.launcher'), dialog=root.querySelector('dialog'), choices=root.querySelector('.choices');
  let adapter, user, sequence=0;
  root.querySelector('.close').onclick=()=>dialog.close();
  dialog.addEventListener('click',event=>{if(event.target===dialog){const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();}});
  dialog.addEventListener('close',()=>launcher.focus());
  function message(text){choices.replaceChildren();const p=document.createElement('p');p.textContent=text;choices.append(p);}
  function link(key, config, role, route){
    const a=document.createElement('a');a.href=new URL(route,base).href;
    const icon=document.createElement('span');icon.className='icon';icon.textContent=config.icon;icon.setAttribute('aria-hidden','true');
    const label=document.createElement('span');label.className='label';const title=document.createElement('strong');title.textContent=config.name;const detail=document.createElement('small');detail.textContent=role.replaceAll('_',' ');label.append(title,detail);a.append(icon,label);
    const appFolder=new URL(route.split('/')[0]+'/',base).pathname;
    if(location.pathname.startsWith(appFolder)){a.setAttribute('aria-current','true');const current=document.createElement('span');current.className='current';current.textContent='Current';a.append(current);}
    a.dataset.app=key; choices.append(a);
  }
  async function refresh(){
    const request=++sequence, signedIn=user;
    message('Loading your apps...');
    try{
      if(!signedIn)throw new Error('Please sign in to see your apps.');
      const [records, profile]=await Promise.all([adapter.byEmail('app_access',signedIn.email),adapter.byId('user_profiles',signedIn.uid)]);
      let access=records;
      if(access.length!==1){
        const ids=[...new Set([profile?.staff_id,signedIn.uid].filter(Boolean))];
        for(const id of ids){const row=await adapter.byId('app_access',id);if(row){access=[row];break;}}
      }
      if(access.length>1)throw new Error('Contact Support to confirm your application access.');
      const row=access[0];
      if(row && row.status!=='active')throw new Error('Your application access is inactive. Contact Support.');
      if(request!==sequence||user?.uid!==signedIn.uid)return;
      choices.replaceChildren();
      for(const [key,config] of Object.entries(catalog)){
        if(['voucher','assets','fms'].includes(key))continue;
        const role=row?.roles?.[key]||(key==='hr'?'staff':undefined),route=config.routes[role];
        if(row?.apps?.includes(key)&&route)link(key,config,role,route);
      }
      if(profile?.user_type==='support')link('support',{name:'Support Desk',icon:'SD'},'support','support/dashboard.html');
      if(profile?.user_type==='super_admin')link('super-admin',{name:'Super Admin',icon:'SA'},'super_admin','super-admin/dashboard.html');
      if(!choices.children.length)message('No applications are enabled for you. Contact Support.');
    }catch(error){
      if(request!==sequence)return;
      message(error.message?.startsWith('Contact Support')||error.message?.startsWith('Your application')?error.message:'Unable to load your apps. Please try again.');
      const retry=document.createElement('button');retry.className='retry';retry.textContent='Try again';retry.onclick=refresh;choices.append(retry);
    }
  }
  launcher.onclick=()=>{dialog.showModal();refresh();};
  async function initialise(){
    if(window.firebase?.apps?.length){
      const app=window.firebase.app();
      if(!app.firestore){
        await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src=`https://www.gstatic.com/firebasejs/${window.firebase.SDK_VERSION}/firebase-firestore-compat.js`;script.onload=resolve;script.onerror=reject;document.head.append(script);});
      }
      const db=app.firestore();
      adapter={byEmail:async(name,email)=>(await db.collection(name).where('email','==',email).get()).docs.map(d=>d.data()),byId:async(name,id)=>(await db.collection(name).doc(id).get()).data()};
      app.auth().onAuthStateChanged(setUser);
    }else{
      const {sharedAuth,sharedDb}=await import(new URL('shared-app-session.js?v=20261016-idle-logout',base).href);
      const {onAuthStateChanged}=await import('https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js');
      const {collection,query,where,getDocs,doc,getDoc}=await import('https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js');
      adapter={byEmail:async(name,email)=>(await getDocs(query(collection(sharedDb,name),where('email','==',email)))).docs.map(d=>d.data()),byId:async(name,id)=>(await getDoc(doc(sharedDb,name,id))).data()};
      onAuthStateChanged(sharedAuth,setUser);
    }
  }
  function setUser(next){user=next;++sequence;choices.replaceChildren();host.hidden=!next;launcher.hidden=!next;if(dialog.open)dialog.close();}
  initialise().catch(error=>console.warn('App switcher could not initialise:',error));
})();
