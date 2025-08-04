#!/usr/bin/env node

// Update /pub/picky-app/profile.json fields via Pubky client
// - Authenticates with Pubky Ring for capability /pub/picky-app/:rw
// - Reads existing profile (if any), merges fields, writes back as JSON
// - Creates /pub/ and /pub/picky-app/ if missing (handles 404 on first PUT)
//
// Usage examples:
//   node scripts/update_profile.mjs <pubkey> --name "Jane" --bio "Hello"
//   node scripts/update_profile.mjs <pubkey> --json '{"name":"Jane","bio":"Hi"}'
//   node scripts/update_profile.mjs <pubkey> --file path/to/profile.json
//
// Env (optional):
//   HTTP_RELAY=https://httprelay.pubky.app/link
//   PKARR_RELAYS=["https://pkarr.pubky.app","https://pkarr.pubky.org"]

import fs from 'node:fs/promises';
import QRCode from 'qrcode';

const parseArgs = (argv) => {
  const args = { _: [] };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        args[key] = next;
        i++;
      } else {
        args[key] = true;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
};

const readJsonFromFile = async (path) => JSON.parse(String(await fs.readFile(path)));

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

const getExistingProfile = async (client, url) => {
  const res = await client.fetch(url, {
    method: 'GET',
    headers: new Headers({ 'Accept': 'application/json' })
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GET failed: ${res.status}`);
  const buf = await res.arrayBuffer();
  const text = new TextDecoder().decode(buf);
  try {
    return JSON.parse(text);
  } catch (e) {
    console.warn('Warning: existing profile is not valid JSON. Overwriting. Preview:', text.slice(0, 120));
    return null;
  }
};

const buildPatch = async (args) => {
  if (args.json) {
    return JSON.parse(args.json);
  }
  if (args.file) {
    return await readJsonFromFile(args.file);
  }
  const patch = {};
  if (typeof args.name === 'string') patch.name = args.name;
  if (typeof args.bio === 'string') patch.bio = args.bio;
  return patch;
};

const main = async () => {
  const args = parseArgs(process.argv);
  const [pubkey] = args._;
  if (!pubkey) {
    console.error('Usage: node scripts/update_profile.mjs <pubkey> [--name <str>] [--bio <str>] [--json <json>] [--file <path>]');
    process.exit(1);
  }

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

  // Capabilities
  const CAPABILITIES = '/pub/picky-app/:rw';
  console.log('\nAuthorize this script in Pubky Ring to allow writing your profile.');
  const authReq = client.authRequest(HTTP_RELAY, CAPABILITIES);
  const authUrl = String(authReq.url());
  console.log('Scan or open this URL to approve:', authUrl);
  try {
    const qr = await QRCode.toString(authUrl, { type: 'terminal', small: true });
    console.log('\n' + qr);
  } catch {
    console.warn('QR generation failed, fallback to raw URL only.');
  }
  try {
    const resp = await authReq.response();
    console.log('Auth approved for pubkey:', resp?.z32?.() || '[ok]');
  } catch (e) {
    console.error('Auth was not approved or failed:', e.message || e);
    process.exit(2);
  }

  const pk = PublicKey.from(pubkey);
  const url = `pubky://${pk.z32()}/pub/picky-app/profile.json`;
  console.log(`\nUpdating profile at: ${url}`);

  const existing = await getExistingProfile(client, url);
  const patch = await buildPatch(args);
  if (!patch || Object.keys(patch).length === 0) {
    console.error('Nothing to update. Provide --name/--bio or --json/--file.');
    process.exit(1);
  }

  const updated = { ...(existing || {}), ...patch };

  try {
    const bodyBlob = new Blob([JSON.stringify(updated, null, 2)], { type: 'application/json' });
    let res = await client.fetch(url, {
      method: 'PUT',
      headers: new Headers({ 'Content-Type': 'application/json' }),
      body: bodyBlob
    });

    if (!res.ok) {
      if (res.status === 404) {
        console.log('Got 404 on PUT profile, creating /pub/ and /pub/picky-app/ then retry...');
        await ensureDirs(client, pk.z32());
        const retryBlob = new Blob([JSON.stringify(updated, null, 2)], { type: 'application/json' });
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

    console.log('Profile update OK');
    process.exit(0);
  } catch (e) {
    console.error('Update error:', e.message || e);
    process.exit(2);
  }
};

main();
