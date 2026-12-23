'use strict';
const readline = require('node:readline');
const { Writable } = require('node:stream');
const { spawn } = require('node:child_process');

async function verify(settings, fetchImpl = fetch) {
  async function request(url, options, stage) {
    let response;
    try { response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(30000) }); }
    catch { throw new Error(`${stage}: connection failed. Check your internet connection and retry.`); }
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      // Map known codes to local text; upstream messages can echo submitted values.
      const reasons = {
        bad_bucket_id: 'The bucket ID does not exist. Copy Bucket ID from the Backblaze bucket details, not the application key ID or bucket name.',
        invalid_bucket_id: 'Invalid bucket ID. Copy Bucket ID from the Backblaze bucket details.',
        unauthorized: 'This application key does not have access to the selected bucket.',
        bad_auth_token: 'The application key is invalid or revoked.',
        expired_auth_token: 'Authorization expired. Run setup again.'
      };
      throw new Error(`${stage}: HTTP ${response.status}. ${reasons[error.code] || 'Check the selected bucket ID and application key access.'}`);
    }
    try { return await response.json(); }
    catch { throw new Error(`${stage}: invalid response from Backblaze.`); }
  }
  const account = await request('https://api.backblazeb2.com/b2api/v4/b2_authorize_account', {
    headers: { Authorization: 'Basic ' + Buffer.from(settings.keyId + ':' + settings.applicationKey).toString('base64') }
  }, 'Key authorization');
  const api = account.apiInfo?.storageApi;
  if (!api?.apiUrl || !account.authorizationToken) throw new Error('Incomplete Backblaze authorization response.');
  const missing = ['listBuckets', 'readFiles', 'writeFiles', 'deleteFiles'].filter(cap => !api.allowed?.capabilities?.includes(cap));
  if (missing.length) throw new Error('The key needs these capabilities: ' + missing.join(', '));
  if (api.allowed.namePrefix && !'fms/'.startsWith(api.allowed.namePrefix)) throw new Error('The key prefix excludes FMS. Use an unrestricted prefix or fms/.');
  const result = await request(api.apiUrl + '/b2api/v4/b2_list_buckets', {
    method: 'POST', headers: { Authorization: account.authorizationToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId: account.accountId, bucketId: settings.bucketId })
  }, 'Bucket lookup');
  const bucket = result.buckets?.find(item => item.bucketId === settings.bucketId);
  if (!bucket) throw new Error('Bucket ID not found or not accessible. Enter its ID, not its name.');
  if (bucket.bucketType !== 'allPrivate') throw new Error('FMS requires a private Backblaze bucket.');
}

function save(settings) {
  return new Promise((resolve, reject) => {
    const args = ['--yes', 'firebase-tools', 'functions:secrets:set', 'FMS_BACKBLAZE_CONFIG', '--project', 'hrhub-b943c', '--data-file', '-', '--non-interactive'];
    // Only fixed arguments go through cmd.exe. Credentials travel through stdin.
    const child = process.platform === 'win32'
      ? spawn('cmd.exe', ['/d', '/s', '/c', 'npx.cmd ' + args.join(' ')], { stdio: ['pipe', 'inherit', 'inherit'] })
      : spawn('npx', args, { stdio: ['pipe', 'inherit', 'inherit'] });
    child.on('error', () => reject(new Error('Could not start the Firebase CLI. Check your Node.js installation.')));
    child.stdin.on('error', () => reject(new Error('Could not send configuration to the Firebase CLI.')));
    child.on('close', code => code === 0 ? resolve() : reject(new Error('Secret setup failed. Run npx.cmd firebase-tools login, then retry.')));
    child.stdin.end(JSON.stringify(settings));
  });
}

function createPrompter(input = process.stdin, terminalOutput = process.stdout) {
  let hidden = false;
  const output = new Writable({ write(chunk, encoding, done) { if (!hidden) terminalOutput.write(chunk, encoding); done(); } });
  const rl = readline.createInterface({ input, output, terminal: true });
  let cancelled = false;
  rl.on('SIGINT', () => { cancelled = true; rl.close(); });
  function question(label, secret) {
    return new Promise((resolve, reject) => {
      const onClose = () => reject(new Error('Setup cancelled.'));
      rl.once('close', onClose);
      hidden = false;
      rl.question(label + ': ', answer => {
        rl.removeListener('close', onClose);
        rl.history = [];
        // readline can redraw after this callback. Keep secret output muted
        // until the next question so Enter never reveals the completed key.
        if (secret) terminalOutput.write('\n');
        resolve(answer.trim());
      });
      hidden = secret;
    });
  }
  async function required(label, secret = false) {
    while (!cancelled) {
      const value = await question(label, secret);
      if (value && !/[\s\x00-\x1f\x7f]|\^V/i.test(value) && !/^\*+$/.test(value)) return value;
      terminalOutput.write(`${label} is empty or invalid. Paste the actual value with right-click or Shift+Insert.\n`);
    }
    throw new Error('Setup cancelled.');
  }
  return { required, close: () => rl.close() };
}

async function main() {
  if (!process.stdin.isTTY) throw new Error('Run this command in an interactive terminal.');
  const prompts = createPrompter();
  const settings = {};
  try {
    console.log('Configure private Backblaze storage for FMS. Press Ctrl+C to cancel.');
    console.log('Key permissions: listBuckets, readFiles, writeFiles, deleteFiles.');
    settings.keyId = await prompts.required('Backblaze application key ID');
    settings.applicationKey = await prompts.required('Backblaze application key (hidden)', true);
    console.log('Open your Backblaze bucket details and copy Bucket ID (not the key ID or bucket name).');
    settings.bucketId = await prompts.required('Private FMS bucket ID');
  } finally { prompts.close(); }
  try {
    console.log('Verifying key permissions and private bucket...');
    await verify(settings);
  } catch (error) { throw new Error(error.message + ' No configuration was saved.'); }
  console.log('Verified. Saving configuration to Secret Manager...');
  await save(settings);
  console.log('Backblaze configuration saved. Deploy fmsFiles next.');
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { verify, createPrompter };
