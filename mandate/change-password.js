(() => {
  const trigger=document.createElement('button');
  trigger.type='button';trigger.className='mandate-password-button';trigger.textContent='Change Password';
  document.querySelector('.exit-link').before(trigger);
  const dialog=document.createElement('dialog');dialog.className='mandate-password-dialog';
  dialog.setAttribute('aria-labelledby','mandatePasswordTitle');
  dialog.innerHTML='<button type="button" class="password-close" aria-label="Close">&times;</button><h2 id="mandatePasswordTitle">Change Password</h2><p>Update your CMBank Intranet login password.</p><form><label>Current password<input name="current" type="password" autocomplete="current-password" required></label><label>New password<input name="next" type="password" autocomplete="new-password" minlength="8" required></label><label>Confirm new password<input name="confirm" type="password" autocomplete="new-password" minlength="8" required></label><button type="submit">Update Password</button><p class="password-message" role="status"></p></form>';
  document.body.append(dialog);
  const form=dialog.querySelector('form'),message=dialog.querySelector('.password-message');
  trigger.onclick=()=>{form.reset();message.textContent='';dialog.showModal();};
  dialog.querySelector('.password-close').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>form.reset());
  form.onsubmit=async event=>{
    event.preventDefault();
    if(form.next.value!==form.confirm.value){message.textContent='The new passwords do not match.';return;}
    const button=form.querySelector('[type=submit]');if(button.disabled)return;
    button.disabled=true;button.setAttribute('aria-busy','true');message.textContent='';
    try{
      await window.firebaseReady;
      const user=firebase.auth().currentUser;
      if(!user)throw new Error('Please sign in again.');
      await user.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(user.email,form.current.value));
      await user.updatePassword(form.next.value);
      form.reset();
      message.textContent='Password changed successfully.';
      try{await firebase.functions().httpsCallable('completePasswordChange')({});}catch(error){message.textContent='Password changed. Sign in again to confirm your account setup.';}
    }catch(error){message.textContent=error.code==='auth/wrong-password'||error.code==='auth/invalid-credential'?'Current password is incorrect.':error.message||'Unable to change password.';}
    finally{button.disabled=false;button.removeAttribute('aria-busy');}
  };
})();
