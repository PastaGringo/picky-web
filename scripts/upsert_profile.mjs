#!/usr/bin/env node

// Upsert /pub/picky-app/profile.json for a given pubkey via Pubky client
// Creates /pub/ and /pub/picky-app/ on 404 before retrying, mirroring web logic
// Usage:
//   node scripts/upsert_profile.mjs <pubkey> '<json>'
//   node scripts/upsert_profile.mjs <pubkey> path/to/profile.json
// Env (optional):
//   HTTP_RELAY=https://httprelay.pubky.app/link
//   PKARR_RELAYS=["https://pkarr.pubky.app","https://pkarr.pubky.org"]

import fs from 'node:fs/promises';
import QRCode from 'qrcode';

const parseDataArg = async (arg) => {
  // Try to read as file path, fallback to inline JSON
  try {
    const buf = await fs.readFile(arg);
    return JSON.parse(String(buf));
  } catch (_) {
    try {
      return JSON.parse(arg);
    } catch (e) {
      console.error('Second argument must be a JSON string or a path to a JSON file');
      process.exit(1);
    }
  }
};

const ensureDirs = async (client, pubkeyZ32) => {
  const pubFolderUrl = `pubky://${pubkeyZ32}/pub/`;
  const appFolderUrl = `pubky://${pubkeyZ32}/pub/picky-app/`;

  const putDir = async (url) => {
    const res = await client.fetch(url, {
      method: 'PUT',
      headers: new Headers({ 'Content-Type': 'application/x-directory' }),
      body: ''
    });
    if (!res.ok && res.status !== 409) {
      throw new Error(`Failed to create directory ${url}, status: ${res.status}`);
    }
  };

  await putDir(pubFolderUrl);
  await putDir(appFolderUrl);
};

const main = async () => {
  const [, , pubkey, dataArg] = process.argv;
  if (!pubkey || !dataArg) {
    console.error('Usage: node scripts/upsert_profile.mjs <pubkey> <json|path>');
    process.exit(1);
  }

  const data = await parseDataArg(dataArg);

  const RAW_HTTP_RELAY = process.env.HTTP_RELAY || 'https://httprelay.pubky.app/link';
  const HTTP_RELAY = RAW_HTTP_RELAY.replace(/\/+$/, '').endsWith('/link')
    ? RAW_HTTP_RELAY.replace(/\/+$/, '')
    : `${RAW_HTTP_RELAY.replace(/\/+$/, '')}/link`;
  const PKARR_RELAYS = process.env.PKARR_RELAYS ? JSON.parse(process.env.PKARR_RELAYS) : [
    'https://pkarr.pubky.app',
    'https://pkarr.pubky.org'
  ];

  const { Client, PublicKey } = await import('@synonymdev/pubky');
  const client = new Client({
    pkarr: { relays: PKARR_RELAYS, requestTimeout: null },
    userMaxRecordAge: null
  });

  // Authenticate with Pubky Ring to get /pub/picky-app/:rw capability
  const CAPABILITIES = '/pub/picky-app/:rw';
  console.log('\nAuthorize this script in Pubky Ring to allow writing your profile.');
  const authReq = client.authRequest(HTTP_RELAY, CAPABILITIES);
  const authUrl = String(authReq.url());
  console.log('Scan or open this URL to approve:', authUrl);
  try {
    const qr = await QRCode.toString(authUrl, { type: 'terminal', small: true });
    console.log('\n' + qr);
  } catch (e) {
    console.warn('QR generation failed, fallback to raw URL only.');
  }
  console.log('(Tip: open the URL on a device with Pubky Ring installed)');
  try {
    const resp = await authReq.response();
    console.log('Auth approved for pubkey:', resp?.z32?.() || '[ok]');
  } catch (e) {
    console.error('Auth was not approved or failed:', e.message || e);
    process.exit(2);
  }

  const pk = PublicKey.from(pubkey);
  const url = `pubky://${pk.z32()}/pub/picky-app/profile.json`;
  console.log(`Upserting profile: ${url}`);

  try {
    const bodyBlob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    let res = await client.fetch(url, {
      method: 'PUT',
      headers: new Headers({ 'Content-Type': 'application/json' }),
      body: bodyBlob
    });

    if (!res.ok) {
      if (res.status === 404) {
        console.log('Got 404 on PUT profile, creating /pub/ and /pub/picky-app/ then retry...');
        await ensureDirs(client, pk.z32());
        const retryBlob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        res = await client.fetch(url, {
          method: 'PUT',
          headers: new Headers({ 'Content-Type': 'application/json' }),
          body: retryBlob
        });
        if (!res.ok) throw new Error(`PUT after retry failed: ${res.status}`);
      } else {
        throw new Error(`PUT failed: ${res.status}`);
      }
    }

    console.log('Profile upsert OK');
    process.exit(0);
  } catch (e) {
    console.error('Upsert error:', e.message || e);
    process.exit(2);
  }
};

main();
