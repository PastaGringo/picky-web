// Load config from Next.js environment variables (same as pubky-app)
const TESTNET = process.env.NEXT_PUBLIC_TESTNET?.toLowerCase() === 'true';
// Normalize relay: remove trailing slashes and ensure '/link' suffix
const RAW_HTTP_RELAY = process.env.NEXT_PUBLIC_HTTP_RELAY || 'https://httprelay.pubky.app/link';
const HTTP_RELAY = (() => {
  let r = RAW_HTTP_RELAY.replace(/\/+$/, '');
  if (!/\/link$/.test(r)) r = `${r}/link`;
  return r;
})();
const PKARR_RELAYS = process.env.NEXT_PUBLIC_PKARR_RELAYS ? 
  JSON.parse(process.env.NEXT_PUBLIC_PKARR_RELAYS) : 
  ['https://pkarr.pubky.app', 'https://pkarr.pubky.org'];
const CAPABILITIES = ('/pub/picky-app/:rw').trim();

const HTTP_NEXUS = process.env.NEXT_PUBLIC_HTTP_NEXUS || 'https://nexus.pubky.app/';

// Global client variable
let client = null;

// Initialize client only on client side
const initClient = async () => {
  if (typeof window === 'undefined') {
    throw new Error('Pubky client can only be initialized on client side');
  }

  if (!client) {
    const { Client } = await import('@synonymdev/pubky');
    client = new Client({
          pkarr: {
            relays: PKARR_RELAYS,
            requestTimeout: null
          },
          userMaxRecordAge: null
        });

  }
  
  return client;
};

// Client initialization function for compatibility
export function initPubkyClient() {
  return initClient();
}

// Helper: get a homeserver-scoped client from a user pubkey
async function getHomeserverFor(session) {
  const clientInstance = await initClient();
  const { PublicKey } = await import('@synonymdev/pubky');
  const userPk = PublicKey.from(session.pubkey);
  return clientInstance.getHomeserver(userPk);
}

// Expose resolver info for UI diagnostics
export async function resolveHomeserverInfo(session) {
  if (!session || !session.pubkey) {
    return { success: false, error: 'Invalid session or missing pubkey.' };
  }
  try {
    const homeserver = await getHomeserverFor(session);
    let addresses = [];
    let port = undefined;

    try {
      // Try common methods that may exist on the homeserver object
      if (typeof homeserver.addresses === 'function') {
        const a = await homeserver.addresses();
        if (Array.isArray(a)) addresses = a;
      } else if (typeof homeserver.addrs === 'function') {
        const a = await homeserver.addrs();
        if (Array.isArray(a)) addresses = a;
      }
      // Fallback common fields
      if (!addresses.length && Array.isArray(homeserver.addresses)) {
        addresses = homeserver.addresses;
      }
      if (!addresses.length && Array.isArray(homeserver.addrs)) {
        addresses = homeserver.addrs;
      }
      if (!addresses.length && typeof homeserver.addr === 'string') {
        addresses = [homeserver.addr];
      }
      if (typeof homeserver.port === 'number') {
        port = homeserver.port;
      }
      if (!port && typeof homeserver.getPort === 'function') {
        port = await homeserver.getPort();
      }
    } catch (e) {
      console.warn('Homeserver address probing failed softly:', e);
    }

    return { success: true, homeserverKey: homeserver.z32(), pkarrRelays: PKARR_RELAYS, addresses, port };
  } catch (error) {
    console.error('❌ Error resolving homeserver:', error);
    return { success: false, error: error.message };
  }
}

// Quick existence check for the picky-app folder for the authenticated user
export async function checkPickyFolderExists(session) {
  if (!session || !session.pubkey) {
    return { success: false, error: 'Invalid session or missing pubkey.' };
  }
  try {
    const clientInstance = await initClient();
    const url = `pubky://${session.pubkey}/pub/picky-app/`;
    const urlWithTs = `${url}?t=${Date.now()}`;
    const response = await clientInstance.fetch(urlWithTs, {
      method: 'GET',
      headers: new Headers({ 'Accept': 'application/json', 'Cache-Control': 'no-cache' }),
      credentials: 'include'
    });
    if (response.status === 404) {
      return { success: true, exists: false };
    }
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    return { success: true, exists: true };
  } catch (error) {
    console.error('❌ Error checking picky folder existence:', error);
    return { success: false, error: error.message };
  }
}

// ==========================
// Public (unauthenticated) readers by pubkey only
// ==========================
export async function listPublicImages(pubkey) {
  if (!pubkey) return { success: false, error: 'pubkey manquante.' };
  const url = `pubky://${pubkey}/pub/picky-app/`;
  const urlWithTs = `${url}?t=${Date.now()}`;
  try {
    const clientInstance = await initClient();
    const response = await clientInstance.fetch(urlWithTs, {
      method: 'GET',
      headers: new Headers({ 'Accept': 'application/json', 'Cache-Control': 'no-cache' }),
      credentials: 'include'
    });

    if (response.status === 404) {
      return { success: true, images: [] };
    }
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const ab = await response.arrayBuffer();
    const text = new TextDecoder().decode(new Uint8Array(ab));
    const trimmed = text.trim();
    let entries = [];
    if (trimmed.length) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) entries = parsed;
        else if (parsed && typeof parsed === 'object') {
          const candidates = [parsed.files, parsed.entries, parsed.items];
          const firstArray = candidates.find(a => Array.isArray(a));
          entries = firstArray || [];
        }
      } catch {
        entries = trimmed.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      }
    }

    const sanitizeFilename = (input) => {
      try {
        let s = String(input || '');
        s = s.split('?')[0].split('#')[0];
        if (s.startsWith('pubky://')) {
          const withoutScheme = s.replace(/^pubky:\/\//, '');
          const slashIdx = withoutScheme.indexOf('/');
          s = slashIdx >= 0 ? withoutScheme.slice(slashIdx) : '';
        }
        const parts = s.split('/').filter(Boolean);
        const last = parts.length ? parts[parts.length - 1] : s;
        try { return decodeURIComponent(last); } catch { return last; }
      } catch { return ''; }
    };

    const normalized = entries
      .map(item => {
        if (typeof item === 'string') return { name: sanitizeFilename(item) };
        if (item && typeof item.name === 'string') return { name: sanitizeFilename(item.name) };
        return null;
      })
      .filter(Boolean);

    const imageFiles = normalized.filter(file => /\.(jpg|jpeg|png|gif|webp)$/i.test(file.name));
    return { success: true, images: imageFiles, folderExists: true };
  } catch (error) {
    console.error('❌ Error listing public images:', error);
    return { success: false, error: error.message };
  }
}

export async function getPublicImageBlob(pubkey, imageName) {
  if (!pubkey) return { success: false, error: 'pubkey manquante.' };
  if (!imageName) return { success: false, error: 'imageName manquant.' };
  const sanitize = (input) => {
    try {
      let s = String(input || '');
      s = s.split('?')[0].split('#')[0];
      if (s.startsWith('pubky://')) {
        const withoutScheme = s.replace(/^pubky:\/\//, '');
        const slashIdx = withoutScheme.indexOf('/');
        s = slashIdx >= 0 ? withoutScheme.slice(slashIdx) : '';
      }
      const parts = s.split('/').filter(Boolean);
      const last = parts.length ? parts[parts.length - 1] : s;
      try { return decodeURIComponent(last); } catch { return last; }
    } catch { return ''; }
  };
  const safeName = sanitize(imageName);
  const url = `pubky://${pubkey}/pub/picky-app/${encodeURIComponent(safeName)}`;
  const urlWithTs = `${url}?t=${Date.now()}`;
  try {
    const clientInstance = await initClient();
    const response = await clientInstance.fetch(urlWithTs, {
      method: 'GET',
      headers: new Headers({ 'Cache-Control': 'no-cache' }),
      credentials: 'include'
    });
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }
    const contentType = response.headers.get('Content-Type') || undefined;
    const ab = await response.arrayBuffer();
    const blob = new Blob([new Uint8Array(ab)], { type: contentType || 'application/octet-stream' });
    return { success: true, blob };
  } catch (error) {
    console.error('❌ Error fetching public image blob:', error);
    return { success: false, error: error.message };
  }
}

export async function getPublicProfile(pubkey) {
  if (!pubkey) return { success: false, error: 'pubkey manquante.' };
  const url = `pubky://${pubkey}/pub/picky-app/profile.json`;
  const urlWithTs = `${url}?t=${Date.now()}`;
  try {
    const clientInstance = await initClient();
    const response = await clientInstance.fetch(urlWithTs, {
      method: 'GET',
      headers: new Headers({ 'Accept': 'application/json', 'Cache-Control': 'no-cache' }),
      credentials: 'include'
    });
    if (response.status === 404) return { success: true, profile: null };
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    const ab = await response.arrayBuffer();
    const text = new TextDecoder().decode(new Uint8Array(ab));
    try {
      const profile = JSON.parse(text);
      return { success: true, profile };
    } catch (e) {
      const preview = text.slice(0, 200);
      throw new Error(`Invalid JSON in profile.json: ${e?.message || e}. Preview: ${preview}`);
    }
  } catch (error) {
    console.error('❌ Error fetching public profile:', error);
    return { success: false, error: error.message };
  }
}

// Simplified generateAuthUrl (same as pubky-app)
export async function generateAuthUrl() {
  try {
    console.log('🚀 Creating auth request with relay:', HTTP_RELAY);
    console.log('🔑 Using capabilities:', CAPABILITIES || '[EMPTY]');
    
    const clientInstance = await initClient();
    const authRequest = clientInstance.authRequest(HTTP_RELAY, CAPABILITIES);
    const url = String(authRequest.url());
    
    console.log('🔗 Generated auth URL:', url);
    
    return {
      url,
      promise: authRequest.response()
    };
  } catch (error) {
    console.error('❌ Error generating auth URL:', error);
    throw error;
  }
}

export async function loginWithAuthUrl(pubkey) {
  try {
    console.log('🔐 Starting login process for pubkey:', pubkey);

    // Create a minimal session object with just the pubkey
    const session = {
      pubkey,
      capabilities: CAPABILITIES,
      obtainedAt: Date.now(),
      lastSync: Date.now(),
      pickyAppExists: undefined
    };

    localStorage.setItem('session', JSON.stringify(session));
    console.log('✅ Login successful, complete session created:', session);

    return { success: true, session };

  } catch (error) {
    console.error('❌ Login error:', error);
    return { success: false, error: error.message };
  }
}

export async function createPickyFolder(session) {
  if (!session || !session.pubkey) {
    return { success: false, error: 'Invalid session or missing pubkey.' };
  }

  const homeserver = await getHomeserverFor(session);
  const url = `pubky://${session.pubkey}/pub/picky-app/`;
  console.log(`🚀 Attempting to create folder via client: ${url}`);

  try {
    const clientInstance = await initClient();
    // 1) Pre-check: if folder already exists, return success (idempotent)
    try {
      const checkUrl = `${url}?t=${Date.now()}`;
      const head = await clientInstance.fetch(checkUrl, {
        method: 'GET',
        headers: new Headers({ 'Accept': 'application/json', 'Cache-Control': 'no-cache' }),
        credentials: 'include'
      });
      if (head.ok) {
        console.log('ℹ️ Picky folder already exists (pre-check).');
        return { success: true };
      }
    } catch (e) {
      // Soft fail, proceed to PUT
      console.warn('Pre-check existence failed softly, proceeding to PUT:', e?.message || e);
    }
    const response = await clientInstance.fetch(url, {
        method: 'PUT',
        headers: new Headers({ 'Content-Type': 'application/x-directory' }),
        body: '',
        credentials: 'include'
    });

    // 409 Conflict is okay, it means the folder already exists.
    if (!response.ok && response.status !== 409) {
      // 2) Post-check in case the server returns 500 but folder actually exists
      try {
        const checkUrl2 = `${url}?t=${Date.now()}`;
        const check = await clientInstance.fetch(checkUrl2, {
          method: 'GET',
          headers: new Headers({ 'Accept': 'application/json', 'Cache-Control': 'no-cache' }),
          credentials: 'include'
        });
        if (check.ok) {
          console.log('⚠️ PUT returned non-ok, but folder exists. Treating as success.');
          return { success: true };
        }
      } catch (_) {
        // ignore and throw original error below
      }
      throw new Error(`Direct PUT error (${response.status})`);
    }

    console.log('✅ Picky folder created or already exists.');
    return { success: true };
  } catch (error) {
    console.error('❌ Error creating picky folder:', error);
    return { success: false, error: error.message };
  }
}

export async function deletePickyFolder(session) {
  if (!session || !session.pubkey) {
    return { success: false, error: 'Invalid session or missing pubkey.' };
  }
  const baseUrl = `pubky://${session.pubkey}/pub/picky-app/`;
  const clientInstance = await initClient();
  const tryDeleteFolder = async () => {
    const resp = await clientInstance.fetch(baseUrl, { method: 'DELETE', credentials: 'include' });
    if (resp.status === 404) return { ok: true, alreadyGone: true };
    return { ok: resp.ok, status: resp.status };
  };
  const verifyGone = async () => {
    const check = await clientInstance.fetch(`${baseUrl}?t=${Date.now()}`, {
      method: 'GET',
      headers: new Headers({ 'Accept': 'application/json', 'Cache-Control': 'no-cache' }),
      credentials: 'include'
    });
    return check.status === 404;
  };
  try {
    // 1) Direct DELETE on folder
    let first = await tryDeleteFolder();
    if (first.ok) return { success: true };
    // 2) If failed, attempt to delete known files inside, then retry
    // Read directory listing (robust parse similar to listImages but without filtering)
    let entries = [];
    try {
      const listResp = await clientInstance.fetch(`${baseUrl}?t=${Date.now()}`, {
        method: 'GET',
        headers: new Headers({ 'Accept': 'application/json', 'Cache-Control': 'no-cache' }),
        credentials: 'include'
      });
      if (listResp.ok) {
        const ab = await listResp.arrayBuffer();
        const text = new TextDecoder().decode(new Uint8Array(ab));
        const trimmed = text.trim();
        if (trimmed.length) {
          try {
            const parsed = JSON.parse(trimmed);
            if (Array.isArray(parsed)) entries = parsed;
            else if (parsed && typeof parsed === 'object') {
              const candidates = [parsed.files, parsed.entries, parsed.items];
              const firstArray = candidates.find(a => Array.isArray(a));
              entries = firstArray || [];
            }
          } catch {
            entries = trimmed.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
          }
        }
      }
    } catch (_) {
      // ignore listing failure, continue with best-effort
    }
    // sanitize -> basenames
    const sanitize = (input) => {
      try {
        let s = String(input || '');
        s = s.split('?')[0].split('#')[0];
        if (s.startsWith('pubky://')) {
          const withoutScheme = s.replace(/^pubky:\/\//, '');
          const slashIdx = withoutScheme.indexOf('/');
          s = slashIdx >= 0 ? withoutScheme.slice(slashIdx) : '';
        }
        const parts = s.split('/').filter(Boolean);
        const last = parts.length ? parts[parts.length - 1] : s;
        try { return decodeURIComponent(last); } catch { return last; }
      } catch { return ''; }
    };
    const files = entries.map(e => (typeof e === 'string' ? sanitize(e) : sanitize(e?.name))).filter(Boolean);
    // Ensure profile.json is included even if listing failed
    if (!files.includes('profile.json')) files.push('profile.json');
    // Delete files one by one (best-effort)
    for (const name of files) {
      try {
        const safeName = encodeURIComponent(name);
        const url = `${baseUrl}${safeName}`;
        await clientInstance.fetch(url, { method: 'DELETE', credentials: 'include' });
      } catch (_) {}
    }
    // Retry deleting the folder
    const second = await tryDeleteFolder();
    if (second.ok || await verifyGone()) {
      return { success: true };
    }
    return { success: false, error: `Unable to delete folder (status ${second.status || 'unknown'})` };
  } catch (error) {
    console.error('❌ Error deleting picky folder:', error);
    return { success: false, error: error.message };
  }
}

export async function uploadImage(session, file) {
  if (!session || !session.pubkey) {
    return { success: false, error: 'Invalid session or missing pubkey.' };
  }

  const homeserver = await getHomeserverFor(session);
  const safeName = encodeURIComponent(file.name);
  const url = `pubky://${session.pubkey}/pub/picky-app/${safeName}`;
  console.log(`🚀 Attempting to upload image via client: ${url}`);

  try {
    const clientInstance = await initClient();
    const response = await clientInstance.fetch(url, {
        method: 'PUT',
        headers: new Headers({ 'Content-Type': file.type }),
        body: file,
        credentials: 'include'
    });

    if (!response.ok) {
      throw new Error(`Direct PUT error (${response.status})`);
    }

    console.log('✅ Image uploaded successfully!');
    return { success: true, url: url };
  } catch (error) {
    console.error('❌ Error uploading image:', error);
    return { success: false, error: error.message };
  }
}

export async function listImages(session) {
  if (!session || !session.pubkey) {
    return { success: false, error: 'Invalid session or missing pubkey.' };
  }

  const homeserver = await getHomeserverFor(session);
  const url = `pubky://${session.pubkey}/pub/picky-app/`;
  const urlWithTs = `${url}?t=${Date.now()}`;

  try {
    // Use the root client for fetch (homeserver.fetch may not exist in some builds)
    const clientInstance = await initClient();
    const response = await clientInstance.fetch(urlWithTs, {
      method: 'GET',
      headers: new Headers({ 'Accept': 'application/json', 'Cache-Control': 'no-cache' }),
      credentials: 'include'
    });

    if (response.status === 404) {
      // The directory doesn't exist, return an empty list with folderExists=false.
      return { success: true, images: [], folderExists: false };
    }

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    // Some homeservers may return an empty body or non-JSON when no files exist.
    // Be resilient: read as text and attempt JSON.parse; if it fails, try to parse as newline list.
    const ab = await response.arrayBuffer();
    const text = new TextDecoder().decode(new Uint8Array(ab));
    const trimmed = text.trim();
    let entries = [];
    if (trimmed.length === 0) {
      entries = [];
    } else {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          entries = parsed;
        } else if (parsed && typeof parsed === 'object') {
          // Common shapes returned by various homeservers
          const candidates = [parsed.files, parsed.entries, parsed.items];
          const firstArray = candidates.find(a => Array.isArray(a));
          entries = firstArray || [];
        } else {
          entries = [];
        }
      } catch (_e) {
        // Try newline-separated plain text listing as a fallback
        const lines = trimmed.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        entries = lines;
      }
    }

    // Helper to sanitize entries: extract basename, strip schemes/queries, decode
    const sanitizeFilename = (input) => {
      try {
        let s = String(input || '');
        // strip query/hash
        s = s.split('?')[0].split('#')[0];
        // remove pubky://<pk>/ prefix if present
        if (s.startsWith('pubky://')) {
          // take path portion after the authority
          const withoutScheme = s.replace(/^pubky:\/\//, '');
          const slashIdx = withoutScheme.indexOf('/');
          s = slashIdx >= 0 ? withoutScheme.slice(slashIdx) : '';
        }
        // take last path segment
        const parts = s.split('/').filter(Boolean);
        const last = parts.length ? parts[parts.length - 1] : s;
        // decode percent-encoding if any
        try { return decodeURIComponent(last); } catch { return last; }
      } catch { return ''; }
    };

    // Normalize to objects with a sanitized 'name' property regardless of server output shape
    const normalized = entries
      .map(item => {
        if (typeof item === 'string') return { name: sanitizeFilename(item) };
        if (item && typeof item.name === 'string') return { name: sanitizeFilename(item.name) };
        return null;
      })
      .filter(Boolean);

    // Filter to only include image files
    const imageFiles = normalized.filter(file => /\.(jpg|jpeg|png|gif|webp)$/i.test(file.name));

    return { success: true, images: imageFiles };
  } catch (error) {
    console.error('❌ Error listing images:', error);
    return { success: false, error: error.message };
  }
}

export async function deleteImage(session, imageName) {
  if (!session || !session.pubkey) {
    return { success: false, error: 'Invalid session or missing pubkey.' };
  }

  const homeserver = await getHomeserverFor(session);
  // Sanitize in case a full pubky:// URL or path is passed from the UI
  const sanitizeFilename = (input) => {
    try {
      let s = String(input || '');
      s = s.split('?')[0].split('#')[0];
      if (s.startsWith('pubky://')) {
        const withoutScheme = s.replace(/^pubky:\/\//, '');
        const slashIdx = withoutScheme.indexOf('/');
        s = slashIdx >= 0 ? withoutScheme.slice(slashIdx) : '';
      }
      const parts = s.split('/').filter(Boolean);
      const last = parts.length ? parts[parts.length - 1] : s;
      try { return decodeURIComponent(last); } catch { return last; }
    } catch { return ''; }
  };
  const safeName = encodeURIComponent(sanitizeFilename(imageName));
  const url = `pubky://${session.pubkey}/pub/picky-app/${safeName}`;
  console.log(`🚀 Attempting to delete image via client: ${url}`);

  try {
    const clientInstance = await initClient();
    const response = await clientInstance.fetch(url, { method: 'DELETE', credentials: 'include' });

    if (!response.ok) {
      throw new Error(`Direct DELETE error (${response.status})`);
    }

    console.log(`✅ Image "${imageName}" deleted successfully!`);
    return { success: true };

  } catch (error) {
    console.error('❌ Error deleting image:', error);
    return { success: false, error: error.message };
  }
}

// Fetch an image as a Blob from Pubky storage for thumbnail previews
export async function getImageBlob(session, imageName) {
  if (!session || !session.pubkey) {
    return { success: false, error: 'Invalid session or missing pubkey.' };
  }

  const sanitizeFilename = (input) => {
    try {
      let s = String(input || '');
      s = s.split('?')[0].split('#')[0];
      if (s.startsWith('pubky://')) {
        const withoutScheme = s.replace(/^pubky:\/\//, '');
        const slashIdx = withoutScheme.indexOf('/');
        s = slashIdx >= 0 ? withoutScheme.slice(slashIdx) : '';
      }
      const parts = s.split('/').filter(Boolean);
      const last = parts.length ? parts[parts.length - 1] : s;
      try { return decodeURIComponent(last); } catch { return last; }
    } catch { return ''; }
  };
  const safe = sanitizeFilename(imageName);

  const url = `pubky://${session.pubkey}/pub/picky-app/${encodeURIComponent(safe)}?t=${Date.now()}`;
  try {
    const clientInstance = await initClient();
    const response = await clientInstance.fetch(url, {
      method: 'GET',
      headers: new Headers({ 'Accept': 'image/*', 'Cache-Control': 'no-cache' }),
      credentials: 'include'
    });
    if (!response.ok) {
      return { success: false, error: `GET image failed (${response.status})` };
    }
    const ab = await response.arrayBuffer();
    const contentType = response.headers?.get ? response.headers.get('Content-Type') : undefined;
    const blob = new Blob([new Uint8Array(ab)], { type: contentType || 'application/octet-stream' });
    return { success: true, blob };
  } catch (error) {
    console.error('❌ Error fetching image blob:', error);
    return { success: false, error: error.message };
  }
}

export async function getProfile(session) {
  if (!session || !session.pubkey) {
    return { success: false, error: 'Invalid session or missing pubkey.' };
  }

  const homeserver = await getHomeserverFor(session);
  const url = `pubky://${session.pubkey}/pub/picky-app/profile.json`;
  // Bust caches from any intermediates by appending a timestamp query param
  const urlWithTs = `${url}?t=${Date.now()}`;

  try {
    // Use the root client for fetch (homeserver.fetch may not exist in some builds)
    const clientInstance = await initClient();
    const response = await clientInstance.fetch(urlWithTs, {
      method: 'GET',
      headers: new Headers({ 'Accept': 'application/json', 'Cache-Control': 'no-cache' }),
      credentials: 'include'
    });

    if (response.status === 404) {
      return { success: true, profile: null }; // Profile doesn't exist, which is a valid case
    }

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    // Be robust to incorrect content-type or extra bytes
    const ab = await response.arrayBuffer();
    const u8 = new Uint8Array(ab);
    const text = new TextDecoder().decode(u8);
    try {
      const profile = JSON.parse(text);
      return { success: true, profile };
    } catch (e) {
      const preview = text.slice(0, 200);
      throw new Error(`Invalid JSON in profile.json: ${e?.message || e}. Preview: ${preview}`);
    }
  } catch (error) {
    console.error('Failed to fetch profile:', error);
    return { success: false, error: error.message };
  }
}

export async function updateProfile(session, profileData) {
  if (!session || !session.pubkey) {
    return { success: false, error: 'Invalid session or missing pubkey.' };
  }

  const homeserver = await getHomeserverFor(session);
  const url = `pubky://${session.pubkey}/pub/picky-app/profile.json`;
  console.log(`🚀 Attempting to update profile via client: ${url}`);

  try {
    const clientInstance = await initClient();
    // Some builds of the client expect a binary/blob body; using Blob avoids
    // the FormData code path that triggers `arg0.append is not a function`.
    const jsonBlob = new Blob([JSON.stringify(profileData, null, 2)], { type: 'application/json' });
    const response = await clientInstance.fetch(url, {
      method: 'PUT',
      headers: new Headers({ 'Content-Type': 'application/json' }),
      body: jsonBlob,
      credentials: 'include'
    });

    if (!response.ok) {
      if (response.status === 404) {
        console.log('⚠️ Profile PUT failed with 404, creating /pub/ and /pub/picky-app/ then retry...');
        const pubFolderUrl = `pubky://${session.pubkey}/pub/`;
        const appFolderUrl = `pubky://${session.pubkey}/pub/picky-app/`;

        // Ensure /pub/ exists
        const clientInstance = await initClient();
        const mkdirPub = await clientInstance.fetch(pubFolderUrl, {
          method: 'PUT',
          headers: new Headers({ 'Content-Type': 'application/x-directory' }),
          body: '',
          credentials: 'include'
        });
        if (!mkdirPub.ok && mkdirPub.status !== 409) {
          throw new Error(`Failed to create /pub/ directory, status: ${mkdirPub.status}`);
        }

        // Ensure /pub/picky-app/ exists
        const mkdirApp = await clientInstance.fetch(appFolderUrl, {
          method: 'PUT',
          headers: new Headers({ 'Content-Type': 'application/x-directory' }),
          body: '',
          credentials: 'include'
        });
        if (!mkdirApp.ok && mkdirApp.status !== 409) {
          throw new Error(`Failed to create /pub/picky-app/ directory, status: ${mkdirApp.status}`);
        }

        console.log('✅ Required folders created or already exist. Retrying profile update...');
        // Retry the original request
        const retryBody = new Blob([JSON.stringify(profileData, null, 2)], { type: 'application/json' });
        const retryResponse = await clientInstance.fetch(url, {
            method: 'PUT',
            headers: new Headers({ 'Content-Type': 'application/json' }),
            body: retryBody,
            credentials: 'include'
        });

        if (!retryResponse.ok) {
          if (retryResponse.status === 401) {
            throw new Error('Unauthorized (401) after mkdir. Please re-login to grant /pub/picky-app/:rw');
          }
          throw new Error(`Direct PUT error after retry (${retryResponse.status})`);
        }

        return { success: true };
      }

      // If unauthorized on first attempt, do NOT re-auth here to avoid multiple QR scans.
      if (response.status === 401) {
        throw new Error('Unauthorized (401). Please re-login to grant /pub/picky-app/:rw');
      }

      throw new Error(`Direct PUT error (${response.status})`);
    }

    return { success: true };
  } catch (error) {
    console.error('❌ Error updating profile:', error);
    return { success: false, error: error.message };
  }
}
