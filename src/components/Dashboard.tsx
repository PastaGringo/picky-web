'use client';

import { useState, useRef, useEffect } from 'react';
import { createPickyFolder, uploadImage, listImages, deleteImage, getProfile, updateProfile, resolveHomeserverInfo, getImageBlob, checkPickyFolderExists, deletePickyFolder } from '@/services/pubky.js';

export interface UserSession {
  pubkey: string;
  userProfile: any;
  pickyAppExists: boolean | undefined;
  capabilities: string;
  obtainedAt: number;
  lastSync: number;
}

interface DashboardProps {
  session: UserSession;
  onLogout: () => void;
}

export default function Dashboard({ session, onLogout }: DashboardProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'images' | 'settings'>('overview');
  const [sessionState, setSessionState] = useState(session);
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [images, setImages] = useState<any[]>([]);
  const [isLoadingImages, setIsLoadingImages] = useState(false);
  const [deletingImage, setDeletingImage] = useState<string | null>(null);
  const [profile, setProfile] = useState<{ name?: string; bio?: string } | null>(null);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileSaveSuccess, setProfileSaveSuccess] = useState<string | null>(null);
  const [folderDeleteSuccess, setFolderDeleteSuccess] = useState<string | null>(null);
  const [isResolvingHS, setIsResolvingHS] = useState(false);
  const [isDeletingFolder, setIsDeletingFolder] = useState(false);
  const [hsInfo, setHsInfo] = useState<{ homeserverKey?: string; pkarrRelays?: string[]; addresses?: any[]; port?: number; error?: string } | null>(null);
  // Debug: localStorage session visibility
  const [debugSessionRaw, setDebugSessionRaw] = useState<string>('');
  const [debugSessionParsed, setDebugSessionParsed] = useState<any>(null);
  const [debugMismatch, setDebugMismatch] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Map of image name -> object URL for blob previews
  const [thumbUrls, setThumbUrls] = useState<Record<string, string>>({});

  // This is crucial: it synchronizes the internal state of the Dashboard
  // with the session prop passed from the parent component (page.tsx).
  // Without this, the dashboard would not update when the user logs in.
  useEffect(() => {
    setSessionState(session);
  }, [session]);

  // Auto-load data when switching tabs
  useEffect(() => {
    if (!sessionState) return;
    if (activeTab === 'settings' && !isLoadingProfile) {
      fetchProfile();
    }
    if (activeTab === 'images' && !isLoadingImages) {
      fetchImages();
    }
  }, [activeTab, sessionState]);

  // Re-check folder existence after (re)login to fix stale false values from previous sessions.
  const hasCheckedFolderRef = useRef(false);
  useEffect(() => {
    let canceled = false;
    const check = async () => {
      if (!sessionState) return;
      if (hasCheckedFolderRef.current) return;
      hasCheckedFolderRef.current = true;
      try {
        const res = await checkPickyFolderExists(sessionState);
        if (canceled) return;
        if (res.success && typeof res.exists === 'boolean') {
          if (sessionState.pickyAppExists !== res.exists) {
            const updated = { ...sessionState, pickyAppExists: res.exists, lastSync: Date.now() };
            setSessionState(updated);
            try { localStorage.setItem('session', JSON.stringify(updated)); } catch {}
          }
        }
      } catch {}
    };
    check();
    return () => { canceled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionState?.pubkey]);

  // Auto-clear profile success message after a short delay
  useEffect(() => {
    if (!profileSaveSuccess) return;
    const t = setTimeout(() => setProfileSaveSuccess(null), 3000);
    return () => clearTimeout(t);
  }, [profileSaveSuccess]);

  // Helpers: debug session storage
  const readStorageSession = () => {
    try {
      const raw = typeof window !== 'undefined' ? localStorage.getItem('session') || '' : '';
      setDebugSessionRaw(raw);
      if (!raw) {
        setDebugSessionParsed(null);
        setDebugMismatch('No session in localStorage');
        return;
      }
      const parsed = JSON.parse(raw);
      setDebugSessionParsed(parsed);
      // Compare with in-memory session
      const diffs: string[] = [];
      if (parsed?.pubkey !== sessionState?.pubkey) diffs.push('different pubkey');
      if (parsed?.capabilities !== sessionState?.capabilities) diffs.push('different capabilities');
      if (typeof parsed?.obtainedAt !== 'number') diffs.push('missing/invalid obtainedAt');
      if (typeof parsed?.lastSync !== 'number') diffs.push('missing/invalid lastSync');
      setDebugMismatch(diffs.length ? diffs.join(', ') : null);
    } catch (e: any) {
      setDebugSessionParsed(null);
      setDebugMismatch('Invalid JSON in localStorage.session');
    }
  };

  // Fetch blobs for current images and build object URLs for thumbnails
  useEffect(() => {
    let canceled = false;
    const loadThumbs = async () => {
      if (!sessionState) return;
      const newMap: Record<string, string> = {};
      for (const img of images) {
        const name = img?.name;
        if (!name) continue;
        try {
          const res = await getImageBlob(sessionState, name);
          if (canceled) return;
          if (res.success && res.blob) {
            newMap[name] = URL.createObjectURL(res.blob);
          }
        } catch {}
      }
      if (!canceled) {
        // Revoke previous URLs that are no longer used
        Object.entries(thumbUrls).forEach(([k, url]) => {
          if (!newMap[k]) URL.revokeObjectURL(url);
        });
        setThumbUrls(newMap);
      }
    };
    loadThumbs();
    return () => {
      canceled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images, sessionState]);

  const handleDebugRefresh = () => {
    readStorageSession();
  };

  const handleDebugCopy = async () => {
    try {
      await navigator.clipboard.writeText(debugSessionRaw || '');
      alert('Session copied to clipboard');
    } catch (e) {
      console.error('Clipboard error', e);
    }
  };

  const handleLoadFromStorage = () => {
    try {
      if (!debugSessionRaw) return;
      const parsed = JSON.parse(debugSessionRaw);
      // Basic shape enforcement
      const updated = {
        pubkey: parsed.pubkey || sessionState?.pubkey,
        userProfile: sessionState?.userProfile ?? null,
        pickyAppExists: typeof parsed.pickyAppExists === 'boolean' ? parsed.pickyAppExists : sessionState?.pickyAppExists,
        capabilities: parsed.capabilities || sessionState?.capabilities,
        obtainedAt: typeof parsed.obtainedAt === 'number' ? parsed.obtainedAt : Date.now(),
        lastSync: typeof parsed.lastSync === 'number' ? parsed.lastSync : (sessionState?.lastSync ?? Date.now()),
      } as typeof sessionState;
      setSessionState(updated);
      localStorage.setItem('session', JSON.stringify(updated));
      readStorageSession();
      alert('Session reloaded from localStorage');
    } catch (e) {
      alert('Unable to load session from localStorage');
    }
  };

  const handleClearStorage = () => {
    try {
      localStorage.removeItem('session');
      readStorageSession();
      alert('localStorage.session removed');
    } catch {}
  };

  const handleDeletePickyFolder = async () => {
    if (!sessionState) return;
    const confirmed = window.confirm('This action will permanently delete the "picky-app" folder (profile + images) from your Pubky profile. Confirm?');
    if (!confirmed) return;
    try {
      setIsDeletingFolder(true);
      const res = await deletePickyFolder(sessionState);
      if (res.success) {
        // Update session and persist
        const updated = { ...sessionState, pickyAppExists: false, lastSync: Date.now() };
        setSessionState(updated);
        try { localStorage.setItem('session', JSON.stringify(updated)); } catch {}
        // Clear UI state related to contents
        setImages([]);
        Object.values(thumbUrls).forEach(url => URL.revokeObjectURL(url));
        setThumbUrls({});
        setFolderDeleteSuccess('picky-app folder deleted.');
        setTimeout(() => setFolderDeleteSuccess(null), 3000);
      } else {
        alert(`Deletion failed: ${res.error || 'unknown error'}`);
      }
    } finally {
      setIsDeletingFolder(false);
    }
  };

  useEffect(() => {
    // Populate debug panel on mount and when switching to settings
    if (activeTab === 'settings') {
      readStorageSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const fetchImages = async () => {
    if (!sessionState) return;
    setIsLoadingImages(true);
    const result = await listImages(sessionState);
    if (result.success) {
      setImages(result.images || []);
      if (typeof result.folderExists === 'boolean') {
        const updated = { ...sessionState, pickyAppExists: result.folderExists, lastSync: Date.now() };
        setSessionState(updated);
        try { localStorage.setItem('session', JSON.stringify(updated)); } catch {}
      }
    } else {
      console.error('Failed to list images:', result.error);
      alert(`Error retrieving images: ${result.error}`);
    }
    setIsLoadingImages(false);
  };

  const fetchProfile = async () => {
    if (!sessionState) return;
    setIsLoadingProfile(true);
    const result = await getProfile(sessionState);
    if (result.success) {
      setProfile(result.profile || { name: '', bio: '' });
    } else {
      console.error('Failed to fetch profile:', result.error);
      alert(`Error fetching profile: ${result.error}`);
    }
    setIsLoadingProfile(false);
  };

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleString('en-US');
  };

  const handleResolveHomeserver = async () => {
    if (!sessionState) return;
    try {
      setIsResolvingHS(true);
      const res = await resolveHomeserverInfo(sessionState);
      if (res.success) {
        setHsInfo({ homeserverKey: res.homeserverKey, pkarrRelays: res.pkarrRelays });
      } else {
        setHsInfo({ error: res.error });
      }
    } catch (e: any) {
      setHsInfo({ error: e?.message || String(e) });
    } finally {
      setIsResolvingHS(false);
    }
  };

  const truncatePubkey = (pubkey: string | undefined) => {
    if (!pubkey) {
      return '...';
    }
    return `${pubkey.substring(0, 16)}...${pubkey.substring(pubkey.length - 8)}`;
  };

  const handleCreateFolder = async () => {
    if (sessionState.pickyAppExists) {
      // If folder exists, maybe switch to the images tab?
      setActiveTab('images');
      return;
    }

    setIsCreatingFolder(true);
    const result = await createPickyFolder(sessionState);

    if (result.success) {
      const updatedSession = { ...sessionState, pickyAppExists: true };
      setSessionState(updatedSession);
      // Persist using the unified key required by .windsurfrules
      localStorage.setItem('session', JSON.stringify(updatedSession));
      alert('Picky folder created successfully!');
    } else {
      console.error('Failed to create Picky folder:', result.error);
      alert(`Error creating folder: ${result.error}`);
    }

    setIsCreatingFolder(false);
  };

  const handleUploadButtonClick = () => {
    // Trigger the hidden file input
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!sessionState.pickyAppExists) {
        alert('Please create the Picky folder first before uploading images.');
        return;
    }

    setIsUploading(true);
    const result = await uploadImage(sessionState, file);

    if (result.success) {
      alert(`Image "${file.name}" uploaded successfully!`);
      // Refresh images after upload
      fetchImages();
    } else {
      console.error('Failed to upload image:', result.error);
      alert(`Error uploading image: ${result.error}`);
    }

    // Reset file input value to allow re-uploading the same file
    if(fileInputRef.current) {
        fileInputRef.current.value = '';
    }

    setIsUploading(false);
  };



  useEffect(() => {
    if (sessionState) {
      fetchProfile();
      fetchImages();
    }
  }, [sessionState]);

  const handleDeleteImage = async (imageName: string) => {
    if (!sessionState) return;

    const confirmed = window.confirm(`Are you sure you want to delete the image "${imageName}"?`);
    if (!confirmed) return;

    setDeletingImage(imageName);
    const result = await deleteImage(sessionState, imageName);
    if (result.success) {
      fetchImages();
      // Clean up object URL for this image if present
      if (thumbUrls[imageName]) {
        URL.revokeObjectURL(thumbUrls[imageName]);
        const { [imageName]: _, ...rest } = thumbUrls;
        setThumbUrls(rest);
      }
    } else {
      alert(`Error deleting image: ${result.error}`);
    }
    setDeletingImage(null);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionState || !profile) return;

    setIsSavingProfile(true);
    const result = await updateProfile(sessionState, profile);
    if (result.success) {
      setProfileSaveSuccess('Profile updated successfully.');
    } else {
      alert(`Error updating profile: ${result.error}`);
    }
    setIsSavingProfile(false);
  };

  return (
    <div className="min-h-screen bg-gray-900">
      {/* Header */}
      <header className="bg-gray-800 shadow-sm border-b border-gray-700">
        <div className="dashboard-container">
          <div className="flex justify-between items-center py-4">
            <div className="flex items-center space-x-4">
              <h1 className="text-2xl font-bold text-white">Picky</h1>
              <span className="text-sm text-gray-400">Pubky Image Manager</span>
            </div>
            <div className="flex items-center space-x-4">
              <div className="text-sm text-gray-300">
                👤 {truncatePubkey(session.pubkey)}
              </div>
              <a
                href={`/u/${session.pubkey}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
                title="Open public profile and gallery in a new tab"
              >
                Public profile
              </a>
              <button
                onClick={onLogout}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 hover:bg-red-700 rounded-md transition-colors"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav className="bg-gray-800 border-b border-gray-700">
        <div className="dashboard-container">
          <div className="flex space-x-8">
            {[
              { id: 'overview', label: 'Overview', icon: '📊' },
              { id: 'images', label: 'Images', icon: '🖼️' },
              { id: 'settings', label: 'Settings', icon: '⚙️' }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center space-x-2 py-4 px-1 border-b-2 font-medium text-sm transition-colors ${
                  activeTab === tab.id
                    ? 'border-blue-400 text-blue-400'
                    : 'border-transparent text-gray-400 hover:text-gray-200 hover:border-gray-500'
                }`}
              >
                <span>{tab.icon}</span>
                <span>{tab.label}</span>
              </button>
            ))}
          </div>
        </div>
      </nav>

      {/* Main Content */}
      <main className="py-8">
        <div className="dashboard-container">
          {/* Hidden file input for uploads */}
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelected}
            accept="image/*"
            className="hidden"
          />
          {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="bg-gray-800 rounded-lg shadow-lg border border-gray-700 p-6">
              <h2 className="text-lg font-semibold text-white mb-4">Account information</h2>
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 w-full">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">Public key</label>
                  <div className="bg-gray-700 p-3 rounded-md border border-gray-600">
                    <p className="text-sm text-gray-100 font-mono break-all">
                      {sessionState.pubkey}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">Picky folder</label>
                  <div>
                    <span className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-medium ${
                      sessionState.pickyAppExists 
                        ? 'bg-green-900 text-green-300 border border-green-700' 
                        : 'bg-yellow-900 text-yellow-300 border border-yellow-700'
                    }`}>
                      {sessionState.pickyAppExists ? '✅ Exists' : '⚠️ To create'}
                    </span>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-2">Last sync</label>
                  <div className="bg-gray-700 p-3 rounded-md border border-gray-600">
                    <p className="text-sm text-gray-100">
                      {formatDate(sessionState.lastSync)}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-gray-800 rounded-lg shadow-lg border border-gray-700 p-6">
              <h2 className="text-lg font-semibold text-white mb-6">Quick actions</h2>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 w-full">
                <button 
                  onClick={handleCreateFolder}
                  disabled={isCreatingFolder}
                  className="flex flex-col items-center justify-center space-y-3 p-6 border-2 border-dashed border-gray-600 rounded-lg hover:border-blue-400 hover:bg-gray-700 transition-all duration-200 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:border-gray-600 disabled:hover:bg-transparent"
                >
                  <span className="text-4xl group-hover:scale-110 transition-transform duration-200">📁</span>
                  <div className="text-center">
                    <span className="block text-sm font-semibold text-gray-100 group-hover:text-blue-400">
                      {isCreatingFolder 
                        ? 'Creating...'
                        : sessionState.pickyAppExists 
                          ? 'Go to images' 
                          : 'Create Picky folder'
                      }
                    </span>
                    <span className="block text-xs text-gray-400 mt-1">
                      {sessionState.pickyAppExists ? 'View your stored images' : 'Initialize your storage space'}
                    </span>
                  </div>
                </button>
                <button 
                  onClick={handleUploadButtonClick}
                  disabled={isUploading || !sessionState.pickyAppExists}
                  className="flex flex-col items-center justify-center space-y-3 p-6 border-2 border-dashed border-gray-600 rounded-lg hover:border-green-400 hover:bg-gray-700 transition-all duration-200 group disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:border-gray-600 disabled:hover:bg-transparent"
                >
                  <span className="text-4xl group-hover:scale-110 transition-transform duration-200">⬆️</span>
                  <div className="text-center">
                    <span className="block text-sm font-semibold text-gray-100 group-hover:text-green-400">
                      {isUploading ? 'Uploading...' : 'Upload images'}
                    </span>
                    <span className="block text-xs text-gray-400 mt-1">Add new images</span>
                  </div>
                </button>
                <button className="flex flex-col items-center justify-center space-y-3 p-6 border-2 border-dashed border-gray-600 rounded-lg hover:border-purple-400 hover:bg-gray-700 transition-all duration-200 group">
                  <span className="text-4xl group-hover:scale-110 transition-transform duration-200">🔄</span>
                  <div className="text-center">
                    <span className="block text-sm font-semibold text-gray-100 group-hover:text-purple-400">Sync</span>
                    <span className="block text-xs text-gray-400 mt-1">Update from homeserver</span>
                  </div>
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'images' && (
          <div className="bg-gray-800 rounded-lg shadow-lg border border-gray-700 p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Your images</h2>
              <button
                onClick={handleUploadButtonClick}
                disabled={isUploading || !sessionState.pickyAppExists}
                className="px-3 py-2 text-sm font-medium text-white bg-green-600 hover:bg-green-700 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isUploading ? 'Uploading…' : 'Upload an image'}
              </button>
            </div>
            
            {!sessionState.pickyAppExists ? (
              <div className="text-center py-12">
                <p className="text-gray-400">Create the Picky folder first to start managing your images.</p>
              </div>
            ) : isLoadingImages ? (
              <div className="text-center py-12">
                <p className="text-gray-300">Loading images...</p>
              </div>
            ) : images.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                {images.map((image) => (
                  <div key={image.name} className="relative aspect-square bg-gray-700 rounded-lg overflow-hidden border-2 border-transparent hover:border-blue-400 transition-all duration-200 group">
                    {thumbUrls[image.name] ? (
                      <img
                        src={thumbUrls[image.name]}
                        alt={image.name}
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-gray-400">Loading…</div>
                    )}
                    <div className="absolute bottom-0 left-0 right-0 bg-black bg-opacity-60 p-2 text-white text-xs truncate opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex justify-between items-center">
                      <span className="truncate">{image.name}</span>
                      <button 
                        onClick={(e) => { e.stopPropagation(); handleDeleteImage(image.name); }}
                        disabled={deletingImage === image.name}
                        className="text-red-500 hover:text-red-400 disabled:text-gray-500 p-1 rounded-full bg-black bg-opacity-50 hover:bg-opacity-75 transition-colors"
                      >
                        {deletingImage === image.name ? (
                          <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                        ) : (
                          <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-12">
                <p className="text-gray-400">No images found. Upload your first image!</p>
              </div>
            )}

          </div>
        )}

        {activeTab === 'settings' && (
          <div className="bg-gray-800 rounded-lg shadow-lg border border-gray-700 p-6">
            <h2 className="text-lg font-semibold text-white mb-4">Settings</h2>
            <div className="space-y-4">
              {folderDeleteSuccess && (
                <div className="rounded-md border border-green-500 bg-green-700/30 text-green-200 px-3 py-2">
                  {folderDeleteSuccess}
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-300">Granted capabilities</label>
                <p className="mt-1 text-sm text-gray-100 font-mono bg-gray-700 border border-gray-600 p-2 rounded">
                  {sessionState.capabilities}
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-300">Session created on</label>
                <p className="mt-1 text-sm text-gray-100">
                  {formatDate(sessionState.obtainedAt)}
                </p>
              </div>

              {/* Session (debug) */}
              <div className="mt-4 p-4 rounded border border-gray-600 bg-gray-750 bg-gray-700/60">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-semibold text-white">Session (debug)</h3>
                  <div className="flex gap-2">
                    <button onClick={handleDebugRefresh} className="px-2 py-1 text-xs bg-gray-600 text-white rounded hover:bg-gray-500">Refresh</button>
                    <button onClick={handleDebugCopy} className="px-2 py-1 text-xs bg-gray-600 text-white rounded hover:bg-gray-500">Copy</button>
                    <button onClick={handleLoadFromStorage} className="px-2 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-500">Load from storage</button>
                    <button onClick={handleClearStorage} className="px-2 py-1 text-xs bg-red-600 text-white rounded hover:bg-red-500">Clear</button>
                  </div>
                </div>
                <p className="text-xs text-gray-300 mb-1">Origin: <span className="font-mono">{typeof window !== 'undefined' ? window.location.origin : ''}</span></p>
                {debugMismatch ? (
                  <p className="text-xs text-yellow-400 mb-2">Differences: {debugMismatch}</p>
                ) : (
                  <p className="text-xs text-green-400 mb-2">Local session consistent</p>
                )}
                <div className="text-xs font-mono text-gray-100 bg-gray-800 border border-gray-700 rounded p-2 whitespace-pre-wrap break-words max-h-48 overflow-auto">
                  {debugSessionRaw || '(localStorage.session empty)'}
                </div>
              </div>

              <div className="pt-2 border-t border-gray-700">
                <label className="block text-sm font-medium text-gray-300 mb-2">Homeserver resolution (PKARR)</label>
                <div className="flex items-center gap-3">
                  <button
                    onClick={handleResolveHomeserver}
                    disabled={isResolvingHS}
                    className="px-3 py-1.5 text-sm font-medium text-white bg-gray-600 hover:bg-gray-500 rounded disabled:opacity-50"
                  >
                    {isResolvingHS ? 'Resolving…' : 'Resolve now'}
                  </button>
                  {hsInfo?.homeserverKey && (
                    <span className="text-sm text-gray-200 font-mono">{hsInfo.homeserverKey}</span>
                  )}
                  {hsInfo?.error && (
                    <span className="text-sm text-red-400">{hsInfo.error}</span>
                  )}
                </div>
                {hsInfo?.pkarrRelays && (
                  <p className="mt-2 text-xs text-gray-400">Relays PKARR: {hsInfo.pkarrRelays.join(', ')}</p>
                )}
                {hsInfo?.addresses && hsInfo.addresses.length > 0 && (
                  <div className="mt-3">
                    <p className="text-sm text-gray-300 mb-1">Resolved IP addresses</p>
                    <ul className="list-disc pl-5 space-y-1">
                      {hsInfo.addresses.map((a: any, idx: number) => (
                        <li key={idx} className="text-sm text-gray-200 font-mono">{String(a)}</li>
                      ))}
                    </ul>
                    {typeof (hsInfo as any).port !== 'undefined' && (
                      <p className="mt-2 text-xs text-gray-400">Port: {(hsInfo as any).port}</p>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Profile Management */}
            <div className="mt-8">
              <h3 className="text-md font-semibold text-white mb-3">Profile management</h3>
              <div className="bg-gray-700 border border-gray-600 rounded-lg p-6">
                {isLoadingProfile ? (
                  <p className="text-gray-300">Loading profile...</p>
                ) : profile ? (
                  <form onSubmit={handleSaveProfile} className="space-y-4">
                    {profileSaveSuccess && (
                      <div className="mb-2 rounded-md border border-green-500 bg-green-700/30 text-green-200 px-3 py-2">
                        {profileSaveSuccess}
                      </div>
                    )}
                    <div>
                      <label htmlFor="profileName" className="block text-sm font-medium text-gray-200">Name</label>
                      <input
                        type="text"
                        id="profileName"
                        value={profile.name || ''}
                        onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                        className="mt-1 block w-full bg-gray-800 border border-gray-600 rounded-md shadow-sm py-2 px-3 text-white focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="profileBio" className="block text-sm font-medium text-gray-200">Bio</label>
                      <textarea
                        id="profileBio"
                        rows={3}
                        value={profile.bio || ''}
                        onChange={(e) => setProfile({ ...profile, bio: e.target.value })}
                        className="mt-1 block w-full bg-gray-800 border border-gray-600 rounded-md shadow-sm py-2 px-3 text-white focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={fetchProfile}
                        disabled={isLoadingProfile}
                        className="px-3 py-2 text-sm font-medium text-white bg-gray-600 hover:bg-gray-700 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isLoadingProfile ? 'Reloading…' : 'Reload'}
                      </button>
                      <button
                        type="submit"
                        disabled={isSavingProfile}
                        className="px-4 py-2 font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {isSavingProfile ? 'Saving...' : 'Save profile'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <p className="text-gray-400">Unable to load profile.</p>
                )}
              </div>
            </div>

            {/* Danger Zone */}
            <div className="mt-8">
              <h3 className="text-md font-semibold text-white mb-3">Danger zone</h3>
              <div className="bg-gray-700 border border-gray-600 rounded-lg p-6">
                <p className="text-sm text-gray-300 mb-3">
                  Permanently delete the <span className="font-mono text-gray-100">/pub/picky-app</span> folder and all its data.
                </p>
                <button
                  type="button"
                  onClick={handleDeletePickyFolder}
                  disabled={isDeletingFolder}
                  className="inline-flex items-center gap-2 px-4 py-2 font-medium text-white bg-red-600 hover:bg-red-700 rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isDeletingFolder ? (
                    <>
                      <svg className="animate-spin h-4 w-4 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                      Deleting…
                    </>
                  ) : (
                    <>
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                      Delete picky-app folder
                    </>
                  )}
                </button>
                {!sessionState.pickyAppExists && (
                  <p className="mt-2 text-xs text-gray-400">The folder does not currently exist.</p>
                )}
              </div>
            </div>


          </div>
        )}
        </div>

        <input 
          type="file"
          ref={fileInputRef}
          onChange={handleFileSelected}
          className="hidden"
          accept="image/*"
        />
      </main>
    </div>
  );
}
