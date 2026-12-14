import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Check, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import type {
  AppTab,
  ChannelDispatchResult,
  PlatformCaptions,
  PostRecord,
  SocialPlatform,
} from '../types';
import { apiFetch, getSupabase } from '../lib/supabase';
import { preparePhotoForUpload } from '../lib/image';

interface NewPostPageProps {
  onPostSaved: (post: PostRecord) => void;
  onNavigate: (tab: AppTab) => void;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

const PLATFORMS: SocialPlatform[] = ['Facebook', 'Instagram', 'TikTok', 'X'];

const PLATFORM_KEY: Record<SocialPlatform, keyof PlatformCaptions> = {
  Facebook: 'facebook',
  Instagram: 'instagram',
  TikTok: 'tiktok',
  X: 'x',
};

export function NewPostPage({
  onPostSaved,
  onNavigate,
  onToast,
}: NewPostPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [generating, setGenerating] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [captions, setCaptions] = useState<PlatformCaptions>({
    facebook: '',
    instagram: '',
    tiktok: '',
    x: '',
  });
  const [hasCaptions, setHasCaptions] = useState(false);
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [activePlatform, setActivePlatform] = useState<SocialPlatform>('Facebook');
  const [selectedChannels, setSelectedChannels] = useState<SocialPlatform[]>([
    'Facebook',
    'Instagram',
    'TikTok',
    'X',
  ]);
  const [dispatchResults, setDispatchResults] = useState<ChannelDispatchResult[] | null>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function requestCaptions(file: File, staffNote: string) {
    setGenerating(true);
    setCaptionError(null);
    try {
      const formData = new FormData();
      formData.append('photo', file);
      if (staffNote.trim()) {
        formData.append('note', staffNote.trim());
      }

      const data = await apiFetch<PlatformCaptions>('/api/captions', {
        method: 'POST',
        body: formData,
      });

      setCaptions({
        facebook: data.facebook || '',
        instagram: data.instagram || '',
        tiktok: data.tiktok || '',
        x: data.x || '',
      });
      setHasCaptions(true);
      setActivePlatform('Facebook');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not write captions from this photo. You can write your own below.';
      setCaptionError(msg);
      onToast('error', msg);
      setHasCaptions(true);
    } finally {
      setGenerating(false);
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      onToast('error', 'Please choose a photo file only (JPEG, PNG, or WebP).');
      e.target.value = '';
      return;
    }

    if (file.size > 20 * 1024 * 1024) {
      onToast('error', 'Photo is too large. Please choose a photo under 20 MB.');
      e.target.value = '';
      return;
    }

    try {
      const prepared = await preparePhotoForUpload(file);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPhotoFile(prepared);
      setPreviewUrl(URL.createObjectURL(prepared));
      setDispatchResults(null);
      await requestCaptions(prepared, note);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'This photo could not be opened.',
      );
    }
  }

  function toggleChannel(channel: SocialPlatform) {
    setSelectedChannels((prev) =>
      prev.includes(channel)
        ? prev.filter((c) => c !== channel)
        : [...prev, channel],
    );
  }

  function updateCaption(value: string) {
    const key = PLATFORM_KEY[activePlatform];
    setCaptions((prev) => ({ ...prev, [key]: value }));
  }

  async function handlePublish() {
    if (!photoFile) {
      onToast('error', 'Please choose a photo first.');
      return;
    }
    if (selectedChannels.length === 0) {
      onToast('error', 'Pick at least one account to post to.');
      return;
    }

    const primaryCaption =
      captions.facebook.trim() ||
      captions[PLATFORM_KEY[selectedChannels[0]]].trim() ||
      captions.instagram.trim() ||
      captions.tiktok.trim() ||
      captions.x.trim();

    if (!primaryCaption) {
      onToast('error', 'Please write a caption before saving.');
      return;
    }

    setPublishing(true);
    try {
      // 1. Upload photo to private Telegram channel
      const formData = new FormData();
      formData.append('photo', photoFile);
      const photoRes = await apiFetch<{ file_id: string }>('/api/photo', {
        method: 'POST',
        body: formData,
      });

      if (!photoRes.file_id) {
        throw new Error('Photo upload did not return a file reference.');
      }

      // 2. Save post in Supabase
      const supabase = await getSupabase();
      const { data: inserted, error: insertError } = await supabase
        .from('posts')
        .insert({
          title: note.trim() || null,
          caption: primaryCaption,
          channels: selectedChannels,
          photo_file_id: photoRes.file_id,
        })
        .select('*')
        .single();

      if (insertError || !inserted) {
        throw new Error(insertError?.message || 'Could not save the post.');
      }

      // 3. Call centralized server-side social dispatch endpoint
      const dispatch = await apiFetch<{ results: ChannelDispatchResult[] }>(
        '/api/social/dispatch',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            postId: inserted.id,
            title: inserted.title,
            captions,
            channels: selectedChannels,
            photoFileId: photoRes.file_id,
          }),
        },
      );

      onPostSaved(inserted as PostRecord);
      setDispatchResults(dispatch.results);
      onToast('success', 'Post saved and photo archived.');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not publish this post. Please try again.';
      onToast('error', msg);
    } finally {
      setPublishing(false);
    }
  }

  function handleReset() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPhotoFile(null);
    setPreviewUrl(null);
    setNote('');
    setCaptions({ facebook: '', instagram: '', tiktok: '', x: '' });
    setHasCaptions(false);
    setSelectedChannels(['Facebook', 'Instagram', 'TikTok', 'X']);
    setDispatchResults(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  if (dispatchResults) {
    return (
      <div className="space-y-5">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201b]">
            Post saved
          </h1>
          <p className="text-sm text-[#5f6d66] mt-1">
            Your photo and captions have been saved to the office archive.
          </p>
        </div>

        <div className="bg-white border border-[#e2e8e4] rounded-2xl p-6 shadow-xs space-y-4">
          <h2 className="font-display text-lg font-bold text-[#14201b]">
            Selected accounts
          </h2>
          <div className="divide-y divide-[#e2e8e4]">
            {dispatchResults.map((item) => (
              <div key={item.channel} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 font-semibold text-[#14201b]">
                  <span className="w-6 h-6 rounded-full bg-[#d6efe2] text-[#14653f] grid place-items-center shrink-0">
                    <Check className="w-4 h-4" aria-hidden="true" />
                  </span>
                  {item.channel}
                </div>
                <span className="text-sm text-[#5f6d66]">{item.message}</span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={handleReset}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0b3d2e] hover:bg-[#12624a] text-white font-semibold text-sm cursor-pointer"
            >
              Create another post
            </button>
            <button
              type="button"
              onClick={() => onNavigate('posts')}
              className="min-h-[44px] px-5 py-2.5 rounded-xl border border-[#e2e8e4] bg-white hover:bg-[#eaf3ee] text-[#12624a] font-semibold text-sm cursor-pointer"
            >
              View saved posts
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeCaptionValue = captions[PLATFORM_KEY[activePlatform]];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201b]">
          New post
        </h1>
        <p className="text-sm text-[#5f6d66] mt-1">
          Choose a photo. Captions are drafted automatically for every platform.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <div className="space-y-5">
          {/* Step 1: Photo */}
          <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
            <h2 className="font-display text-lg font-bold text-[#14201b] mb-3">
              1. Photo
            </h2>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />

            {previewUrl && (
              <div className="mb-3 rounded-xl overflow-hidden border border-[#e2e8e4] bg-[#f4f6f5]">
                <img
                  src={previewUrl}
                  alt="Selected activity preview"
                  className="w-full aspect-[16/10] object-cover"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={generating || publishing}
              className="w-full min-h-[56px] px-4 py-5 rounded-xl border-2 border-dashed border-[#c7d4cd] bg-[#eaf3ee] hover:bg-[#dfeee6] text-[#12624a] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Camera className="w-5 h-5" aria-hidden="true" />
              {previewUrl ? 'Choose a different photo' : 'Tap to choose a photo'}
            </button>

            <label
              htmlFor="post-note"
              className="block text-xs font-semibold text-[#5f6d66] mt-4 mb-1.5"
            >
              What is this about? (optional)
            </label>
            <input
              id="post-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Mayor inspecting road repairs in Central Ward"
              disabled={publishing}
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm text-[#14201b]"
            />
          </section>

          {generating && (
            <div className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs flex items-center gap-3 text-sm text-[#5f6d66]">
              <Loader2 className="w-5 h-5 animate-spin text-[#12624a] shrink-0" aria-hidden="true" />
              <span>Looking at the photo and writing captions for each platform...</span>
            </div>
          )}

          {/* Step 2: Captions */}
          {hasCaptions && !generating && (
            <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
              <div className="flex items-center justify-between gap-2 mb-1">
                <h2 className="font-display text-lg font-bold text-[#14201b]">
                  2. Captions
                </h2>
                {photoFile && (
                  <button
                    type="button"
                    onClick={() => void requestCaptions(photoFile, note)}
                    disabled={generating || publishing}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-[#e2e8e4] text-xs font-semibold text-[#12624a] hover:bg-[#eaf3ee] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    Write again
                  </button>
                )}
              </div>
              <p className="text-sm text-[#5f6d66] mb-3">
                Select a platform tab to review and edit its caption.
              </p>

              {captionError && (
                <div
                  role="alert"
                  className="mb-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] px-3.5 py-2.5 text-xs text-[#991b1b]"
                >
                  {captionError}
                </div>
              )}

              <div className="flex flex-wrap gap-2 mb-3">
                {PLATFORMS.map((platform) => {
                  const active = activePlatform === platform;
                  return (
                    <button
                      key={platform}
                      type="button"
                      onClick={() => setActivePlatform(platform)}
                      className={`min-h-[42px] px-4 py-2 rounded-full text-sm font-semibold border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#eaf3ee] border-[#12624a] text-[#12624a]'
                          : 'bg-white border-[#e2e8e4] text-[#5f6d66] hover:text-[#14201b]'
                      }`}
                    >
                      {platform}
                    </button>
                  );
                })}
              </div>

              <textarea
                aria-label={`${activePlatform} caption`}
                value={activeCaptionValue}
                onChange={(e) => updateCaption(e.target.value)}
                rows={4}
                disabled={publishing}
                className="w-full p-3.5 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm text-[#14201b] leading-relaxed"
              />

              <div className="flex justify-between items-center mt-2 text-xs text-[#5f6d66] tabular-nums">
                <span>{activePlatform} caption</span>
                <span
                  className={
                    activePlatform === 'X' && activeCaptionValue.length > 240
                      ? 'text-[#b42318] font-semibold'
                      : ''
                  }
                >
                  {activeCaptionValue.length}
                  {activePlatform === 'X' ? ' / 240 characters' : ' characters'}
                </span>
              </div>
            </section>
          )}
        </div>

        {/* Step 3: Publish */}
        <div>
          {hasCaptions ? (
            <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
              <h2 className="font-display text-lg font-bold text-[#14201b] mb-1">
                3. Publish to
              </h2>
              <p className="text-sm text-[#5f6d66] mb-4">
                Tick the accounts to save for this update.
              </p>

              <div className="grid grid-cols-2 gap-2.5">
                {PLATFORMS.map((platform) => {
                  const checked = selectedChannels.includes(platform);
                  return (
                    <button
                      key={platform}
                      type="button"
                      onClick={() => toggleChannel(platform)}
                      disabled={publishing}
                      aria-pressed={checked}
                      className={`min-h-[48px] px-4 py-2.5 rounded-xl border-[1.5px] text-sm font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ${
                        checked
                          ? 'bg-[#eaf3ee] border-[#12624a] text-[#0b3d2e]'
                          : 'bg-white border-[#e2e8e4] text-[#5f6d66]'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-md border grid place-items-center shrink-0 ${
                          checked
                            ? 'bg-[#0b3d2e] border-[#0b3d2e] text-white'
                            : 'border-[#c7d4cd] bg-white'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                      </span>
                      <span>{platform}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => void handlePublish()}
                disabled={publishing || generating}
                className="w-full min-h-[50px] mt-5 px-5 py-3 rounded-xl bg-[#c9992f] hover:bg-[#b58724] text-[#241a02] font-bold text-base flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
              >
                {publishing ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
                    Saving photo and post...
                  </>
                ) : (
                  'Publish post'
                )}
              </button>
            </section>
          ) : (
            <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
              <div className="flex items-center gap-2 mb-2 text-[#12624a]">
                <Sparkles className="w-5 h-5" aria-hidden="true" />
                <h2 className="font-display text-lg font-bold text-[#14201b]">
                  How it works
                </h2>
              </div>
              <p className="text-sm text-[#5f6d66] leading-relaxed">
                Pick a photo from your phone or computer. CivicConnect inspects what is visible in the photo to write platform-specific captions for Facebook, Instagram, TikTok, and X. You can edit every line before saving.
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
