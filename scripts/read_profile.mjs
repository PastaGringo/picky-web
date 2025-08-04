#!/usr/bin/env node

// Simple script to read /pub/picky-app/profile.json for a given pubkey via Pubky client
// Usage:
//   node scripts/read_profile.mjs <pubkey>
// Env (optional):
//   HTTP_RELAY=https://httprelay.pubky.app/link
//   PKARR_RELAYS=["https://pkarr.pubky.app","https://pkarr.pubky.org"]

const main = async () => {
  const [, , pubkey] = process.argv;
  if (!pubkey) {
    console.error('Usage: node scripts/read_profile.mjs <pubkey>');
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

  // Reading a public file does not require auth, but path is namespaced under the user's homeserver
  const pk = PublicKey.from(pubkey);
  const url = `pubky://${pk.z32()}/pub/picky-app/profile.json`;
  console.log(`Reading profile: ${url}`);

  try {
    const res = await client.fetch(url);
    if (res.status === 404) {
      console.log('Profile: null (not found)');
      process.exit(0);
    }
    if (!res.ok) {
      console.error(`Error: status ${res.status}`);
      process.exit(2);
    }
    const json = await res.json();
    console.log(JSON.stringify(json, null, 2));
  } catch (e) {
    console.error('Fetch error:', e.message || e);
    process.exit(3);
  }
};

main();
