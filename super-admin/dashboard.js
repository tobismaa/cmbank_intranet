(async () => {
  try {
    await window.firebaseReady;
  } catch (error) {
    console.warn('Unable to initialise the Super Admin session:', error);
  }
})();

document.querySelector('#logout').addEventListener('click', async () => {
  try {
    await window.firebaseAuth?.signOut();
  } finally {
    location.replace('../index.html?login=1');
  }
});
