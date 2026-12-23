const form = document.querySelector('#mandateLoginForm');
const password = document.querySelector('#password');
const passwordToggle = document.querySelector('#passwordToggle');
const message = document.querySelector('#loginMessage');

document.querySelector('#year').textContent = new Date().getFullYear();

passwordToggle.addEventListener('click', () => {
  const isHidden = password.type === 'password';
  password.type = isHidden ? 'text' : 'password';
  passwordToggle.textContent = isHidden ? 'Hide' : 'Show';
  passwordToggle.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
});

message.textContent = sessionStorage.getItem('mandateLoginError') || '';
sessionStorage.removeItem('mandateLoginError');
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  message.textContent = 'Signing in...';
  try {
    const { auth, destination, ready } = window.mandateAuth;
    await ready;
    const credential = await auth.signInWithEmailAndPassword(document.querySelector('#email').value.trim(), password.value);
    window.CMBTabSession.grant(credential.user);
    window.location.href = await destination(credential.user);
  } catch (error) {
    message.textContent = error.code?.startsWith('auth/') ? 'Unable to sign in. Check your email and password and try again.' : error.message;
  } finally { button.disabled = false; }
});
