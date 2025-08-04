#!/usr/bin/env node
/*
  Debug script to inspect JSON retrieval from Pubky profile storage.
  Usage:
    pnpm run profile:debug <pubkey> [--list]

  - Fetches pubky://<pubkey>/pub/picky-app/profile.json
  - Prints status, headers, raw text, first bytes in hex
  - Attempts JSON.parse with clear error reporting
  - With --list, also lists pubky://<pubkey>/pub/picky-app/
*/

import { Client } from '@synonymdev/pubky';

const RAW_HTTP_RELAY = process.env.NEXT_PUBLIC_HTTP_RELAY || 'https://httprelay.pubky.app/link';
const HTTP_RELAY = (() => {
  let r = RAW_HTTP_RELAY.replace(/\/+$/, '');
  if (!/\/link$/.test(r)) r = `${r}/link`;
  return r;
})();
const PKARR_RELAYS = process.env.NEXT_PUBLIC_PKARR_RELAYS ?
  JSON.parse(process.env.NEXT_PUBLIC_PKARR_RELAYS) :
  ['https://pkarr.pubky.app', 'https://pkarr.pubky.org'];

function hexPreview(uint8, max = 32) {
  const slice = uint8.subarray(0, Math.min(uint8.length, max));
  return Array.from(slice).map(b => b.toString(16).padStart(2, '0')).join(' ');
}

function ensurePubkey(arg) {
  if (!arg || typeof arg !== 'string' || !/^[0-9a-z]{26,}$/.test(arg)) {
    console.error('❌ Pubkey manquante ou invalide. Exemple: w3ase343kdnbtp4y3x69qd1qyt8peyrdtkhf671ujucc9i8fge6y');
    process.exit(1);
  }
  return arg;
}

const [, , pkArg, ...rest] = process.argv;
const listFlag = rest.includes('--list');
const pubkey = ensurePubkey(pkArg);

const client = new Client({
  pkarr: { relays: PKARR_RELAYS, requestTimeout: null },
  userMaxRecordAge: null
});

async function fetchAndInspect(url, { acceptJson = false } = {}) {
  console.log(`\n🔗 GET ${url}`);
  const init = acceptJson
    ? { method: 'GET', headers: new Headers({ 'Accept': 'application/json' }) }
    : { method: 'GET' };
  const res = await client.fetch(url, init);
  console.log(`  ↳ status: ${res.status} ok: ${res.ok}`);
  const ct = res.headers.get('content-type');
  console.log(`  ↳ content-type: ${ct || '[none]'}`);

  const ab = await res.arrayBuffer();
  const u8 = new Uint8Array(ab);
  console.log(`  ↳ bytes: ${u8.length} [${hexPreview(u8)}${u8.length > 32 ? ' …' : ''}]`);

  let text = '';
  try {
    text = new TextDecoder().decode(u8);
    const preview = text.length > 300 ? text.slice(0, 300) + '…' : text;
    console.log('  ↳ text preview:');
    console.log('  ---');
    console.log(preview);
    console.log('  ---');
  } catch (e) {
    console.log('  ↳ text decode error:', e?.message || e);
  }

  try {
    const json = JSON.parse(text);
    console.log('  ✅ JSON parsed successfully:');
    console.log(json);
  } catch (e) {
    console.log('  ⚠️ JSON.parse failed:', e?.message || e);
  }

  return { res, text };
}

(async () => {
  try {
    console.log('🚀 Pubky debug fetch');
    console.log('   HTTP relay:', HTTP_RELAY);
    console.log('   PKARR relays:', PKARR_RELAYS.join(', '));

    const profileUrl = `pubky://${pubkey}/pub/picky-app/profile.json`;

    // 1) Without Accept
    await fetchAndInspect(profileUrl, { acceptJson: false });

    // 2) With Accept: application/json (some implementations care)
    await fetchAndInspect(profileUrl, { acceptJson: true });

    if (listFlag) {
      const listUrl = `pubky://${pubkey}/pub/picky-app/`;
      await fetchAndInspect(listUrl, { acceptJson: true });
    }

    console.log('\n✅ Done');
  } catch (err) {
    console.error('❌ Debug script error:', err?.message || err);
    process.exit(1);
  }
})();
