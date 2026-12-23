(() => {
  const sidebar=document.querySelector('.sidebar');
  const nav=sidebar?.querySelector('.sidebar-nav');
  const topbar=document.querySelector('.workspace-topbar');
  if(!sidebar||!nav||!topbar)return;
  nav.id='mandateMobileNavigation';
  const button=document.createElement('button');
  button.type='button';button.className='mandate-menu-button';
  button.setAttribute('aria-label','Open navigation');
  button.innerHTML='&#9776;';
  button.setAttribute('aria-controls',nav.id);button.setAttribute('aria-expanded','false');
  topbar.prepend(button);
  const overlay=document.createElement('div');overlay.className='mandate-sidebar-overlay';document.body.append(overlay);
  function close(){document.body.classList.remove('mandate-sidebar-open');button.setAttribute('aria-expanded','false');}
  button.addEventListener('click',()=>{const open=document.body.classList.toggle('mandate-sidebar-open');button.setAttribute('aria-expanded',String(open));});
  overlay.addEventListener('click',close);
  nav.addEventListener('click',event=>{if(event.target.closest('button,a'))close();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){close();if(matchMedia('(max-width:800px)').matches)button.focus();}});
})();
