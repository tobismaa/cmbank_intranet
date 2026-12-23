import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
initializeApp({ credential: applicationDefault(), projectId: process.env.FIREBASE_PROJECT_ID || 'hrhub-b943c' });

const users = [];
let pageToken;
do {
  const page = await getAuth().listUsers(1000, pageToken);
  users.push(...page.users.filter(user => user.email && !user.disabled));
  pageToken = page.pageToken;
} while (pageToken);

const apiKey = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyAHYSPoLYzx0YG4MZ2sd3BmoL8hCUF6fcw';
let sent = 0;
for (const user of users) {
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${apiKey}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ requestType: 'PASSWORD_RESET', email: user.email })
  });
  if (!response.ok) throw new Error(`Password reset failed for ${user.email}: ${await response.text()}`);
  sent += 1;
  console.log(`Sent: ${user.email}`);
}
console.log(`Password reset emails sent: ${sent}`);
