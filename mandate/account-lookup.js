(() => {
  const number=document.getElementById('accountNumber'),name=document.getElementById('customerName');
  name.readOnly=true;name.placeholder='Filled automatically from account number';
  number.maxLength=10;number.pattern='[0-9]{10}';
  const message=document.createElement('small');message.setAttribute('role','status');message.className='account-lookup-message';number.after(message);
  const retry=document.createElement('button');retry.type='button';retry.textContent='Retry lookup';retry.hidden=true;retry.className='account-lookup-retry';message.after(retry);
  let generation=0,timer,verified='',pending;
  function reset(){generation++;clearTimeout(timer);verified='';pending=null;message.textContent='';message.classList.remove('is-loading');retry.hidden=true;}
  async function resolve(){
    const value=number.value.trim();
    if(verified===value&&name.value)return true;
    if(pending)return pending;
    if(!/^\d{10}$/.test(value)){message.textContent='Enter a 10-digit CMBank account number.';return false;}
    const version=generation;name.value='';retry.hidden=true;message.textContent='Checking account...';message.classList.add('is-loading');
    pending=(async()=>{try{
      await window.firebaseReady;
      const result=await firebase.functions().httpsCallable('resolveMandateAccount')({accountNumber:value});
      if(version!==generation||number.value.trim()!==value)return false;
      name.value=result.data.accountName;verified=value;message.textContent='Account name verified.';return true;
    }catch(error){if(version===generation){message.textContent=error.message||'Unable to look up account.';retry.hidden=false;}return false;}
    finally{if(version===generation){message.classList.remove('is-loading');pending=null;}}})();return pending;
  }
  number.addEventListener('input',()=>{number.value=number.value.replace(/[^0-9]/g,'').slice(0,10);reset();name.value='';if(/^\d{10}$/.test(number.value.trim()))timer=setTimeout(resolve,450);});
  document.getElementById('mandateForm').addEventListener('reset',reset);
  retry.onclick=()=>resolve();
  window.verifyMandateAccount=resolve;
})();
