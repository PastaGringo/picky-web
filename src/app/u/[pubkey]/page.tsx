"use client";

import { useEffect, useState, use } from "react";
import { listPublicImages, getPublicProfile, getPublicImageBlob } from "@/services/pubky.js";

interface PublicProfile {
  displayName?: string;
  bio?: string;
  avatar?: string; // optional future use
  [key: string]: any;
}

interface ImageItem { name: string }

export default function PublicUserPage({ params }: { params: Promise<{ pubkey: string }> }) {
  const { pubkey } = use(params);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [images, setImages] = useState<ImageItem[]>([]);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [pRes, iRes] = await Promise.all([
        getPublicProfile(pubkey),
        listPublicImages(pubkey)
      ]);
      if (pRes.success) setProfile(pRes.profile || null);
      else setError(pRes.error || "Profile error");

      if (iRes.success) setImages(iRes.images || []);
      else setError(iRes.error || "Images error");
    } catch (e: any) {
      setError(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pubkey]);

  // Load thumbnails when images change
  useEffect(() => {
    let canceled = false;
    const load = async () => {
      const map: Record<string, string> = {};
      for (const img of images) {
        try {
          const r = await getPublicImageBlob(pubkey, img.name);
          if (canceled) return;
          if (r.success && r.blob) {
            map[img.name] = URL.createObjectURL(r.blob);
          }
        } catch {}
      }
      if (!canceled) {
        // revoke previous
        Object.values(thumbs).forEach((u) => URL.revokeObjectURL(u));
        setThumbs(map);
      }
    };
    if (images.length) load(); else {
      // clear
      Object.values(thumbs).forEach((u) => URL.revokeObjectURL(u));
      setThumbs({});
    }
    return () => { canceled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [images]);

  return (
    <div className="min-h-screen">
      <div className="dashboard-container mx-auto py-8 md:py-10">
        <header className="mb-8">
          <h1 className="text-2xl font-semibold">Galerie publique</h1>
          <p className="text-gray-400 break-all mt-1">Utilisateur: {pubkey}</p>
        </header>

        {loading && (
          <div className="p-4 rounded bg-gray-800">Chargement…</div>
        )}
        {error && (
          <div className="p-4 rounded bg-red-900/40 border border-red-700 text-red-200 mb-4">{error}</div>
        )}

        <section className="mb-10">
          <h2 className="text-xl font-medium mb-3">Profil</h2>
          {!profile ? (
            <div className="p-4 rounded bg-gray-800 text-gray-300">Aucun profil public.</div>
          ) : (
            <div className="p-4 rounded bg-gray-800">
              {profile.displayName && (
                <div className="text-lg font-semibold">{profile.displayName}</div>
              )}
              {profile.bio && (
                <p className="text-gray-300 mt-2 whitespace-pre-wrap">{profile.bio}</p>
              )}
              {!profile.displayName && !profile.bio && (
                <div className="text-gray-400">Profil sans champs visibles.</div>
              )}
            </div>
          )}
        </section>

        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xl font-medium">Images</h2>
            <button
              onClick={fetchAll}
              className="px-3 py-1.5 rounded bg-gray-800 hover:bg-gray-700 border border-gray-700 text-sm"
            >
              Rafraîchir
            </button>
          </div>
          {images.length === 0 ? (
            <div className="p-4 rounded bg-gray-800 text-gray-300">Aucune image publique.</div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
              {images.map((img) => (
                <div key={img.name} className="relative aspect-square bg-gray-800 rounded overflow-hidden">
                  {thumbs[img.name] ? (
                    <img src={thumbs[img.name]} alt={img.name} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-gray-400">…</div>
                  )}
                  <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-xs p-1 truncate">{img.name}</div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
