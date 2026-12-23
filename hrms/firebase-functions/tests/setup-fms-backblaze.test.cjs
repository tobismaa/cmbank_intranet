'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PassThrough, Writable } = require('node:stream');
const { createPrompter, verify } = require('../scripts/setup-fms-backblaze.cjs');

test('terminal prompts retain labels, retry empty input and never echo the secret on Enter or history recall', async () => {
  const input = new PassThrough();
  let displayed = '';
  const output = new Writable({ write(chunk, encoding, done) { displayed += chunk.toString(); done(); } });
  const prompts = createPrompter(input, output);
  try {
    const id = prompts.required('Key ID');
    input.write('\r');
    await new Promise(resolve => setImmediate(resolve));
    input.write('test-id\r');
    assert.equal(await id, 'test-id');
    const secret = prompts.required('Application key (hidden)', true);
    input.write('fake-secret-for-test\r');
    assert.equal(await secret, 'fake-secret-for-test');
    const bucket = prompts.required('Bucket ID');
    input.write('\x1b[A');
    input.write('test-bucket\r');
    assert.equal(await bucket, 'test-bucket');
    assert.match(displayed, /Key ID is empty/);
    assert.match(displayed, /Application key \(hidden\): /);
    assert.match(displayed, /Bucket ID: /);
    assert.ok(!displayed.includes('fake-secret-for-test'));
  } finally { prompts.close(); }
});

test('bucket rejection explains bad_bucket_id without echoing upstream messages', async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return new Response(JSON.stringify({ accountId: 'account', authorizationToken: 'token', apiInfo: { storageApi: {
      apiUrl: 'https://example.test', allowed: { capabilities: ['listBuckets', 'readFiles', 'writeFiles', 'deleteFiles'] }
    } } }));
    return new Response(JSON.stringify({ code: 'bad_bucket_id', message: 'sensitive-submitted-value' }), { status: 400 });
  };
  await assert.rejects(verify({ keyId: 'test', applicationKey: 'fake', bucketId: 'wrong' }, fetchImpl), error => {
    assert.match(error.message, /bucket ID does not exist/);
    assert.ok(!error.message.includes('sensitive-submitted-value'));
    return true;
  });
  assert.equal(calls, 2);
});
