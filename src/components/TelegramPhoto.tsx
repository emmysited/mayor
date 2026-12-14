import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { apiUrl, getAccessToken } from '../lib/supabase';

interface TelegramPhotoProps {
  fileId: string | null | undefined;
  alt: string;
  className?: string;
}

export function TelegramPhoto({ fileId, alt, className = '' }: TelegramPhotoProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(fileId));
  const [failed, setFailed] = useState<boolean>(false);

  useEffect(() => {
    if (!fileId) {
      setSrc(null);
      setLoading(false);
      setFailed(false);
      return;
    }

    let active = true;
    let objectUrl: string | null = null;

    setLoading(true);
    setFailed(false);

    (async () => {
      try {
        const token = await getAccessToken();
        const res = await fetch(apiUrl(`/api/photo/${encodeURIComponent(fileId)}`), {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });
        if (!res.ok) throw new Error('Failed to load photo');
        const blob = await res.blob();
        objectUrl = URL.createObjectURL(blob);
        if (active) {
          setSrc(objectUrl);
          setLoading(false);
        } else {
          URL.revokeObjectURL(objectUrl);
        }
      } catch {
        if (active) {
          setFailed(true);
          setLoading(false);
        }
      }
    })();

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [fileId]);

  if (!fileId || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#eaf3ee] text-[#12624a] border border-[#e2e8e4] ${className}`}
        aria-label={alt}
      >
        <ImageOff className="w-6 h-6 opacity-70" aria-hidden="true" />
        <span className="text-xs mt-1 font-medium opacity-80">
          {failed ? 'Photo unavailable' : 'No photo'}
        </span>
      </div>
    );
  }

  if (loading || !src) {
    return (
      <div
        className={`animate-pulse bg-[#e2e8e4] ${className}`}
        aria-label={`Loading ${alt}`}
      />
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className={`object-cover ${className}`}
      onError={() => setFailed(true)}
    />
  );
}
