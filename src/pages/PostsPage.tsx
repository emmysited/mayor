import { PlusSquare } from 'lucide-react';
import type { AppTab, PostRecord } from '../types';
import { formatShortDate } from '../lib/phone';
import { TelegramPhoto } from '../components/TelegramPhoto';

interface PostsPageProps {
  posts: PostRecord[];
  loading: boolean;
  onNavigate: (tab: AppTab) => void;
}

export function PostsPage({ posts, loading, onNavigate }: PostsPageProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201b]">
            Posts
          </h1>
          <p className="text-sm text-[#5f6d66] mt-1">
            History of saved posts and archived photos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('create')}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#c9992f] hover:bg-[#b58724] text-[#241a02] font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <PlusSquare className="w-4 h-4" aria-hidden="true" />
          New post
        </button>
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="h-32 rounded-2xl bg-white border border-[#e2e8e4] animate-pulse" />
          <div className="h-32 rounded-2xl bg-white border border-[#e2e8e4] animate-pulse" />
        </div>
      ) : posts.length === 0 ? (
        <div className="bg-white border border-[#e2e8e4] rounded-2xl p-8 text-center shadow-xs">
          <h2 className="font-display text-lg font-bold text-[#14201b]">
            No posts yet
          </h2>
          <p className="text-sm text-[#5f6d66] mt-1 max-w-md mx-auto">
            Upload a photo on the New post page to generate captions and save your first update.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('create')}
            className="mt-4 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0b3d2e] hover:bg-[#12624a] text-white font-semibold text-sm cursor-pointer"
          >
            Create your first post
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => (
            <article
              key={post.id}
              className="bg-white border border-[#e2e8e4] rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row gap-4"
            >
              <TelegramPhoto
                fileId={post.photo_file_id}
                alt={post.title || 'Mayor office update'}
                className="w-full sm:w-48 aspect-[16/10] rounded-xl shrink-0"
              />

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5f6d66] tabular-nums mb-1">
                  <span>{formatShortDate(post.created_at)}</span>
                  {post.channels && post.channels.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#12624a]">
                        {post.channels.join(' · ')}
                      </span>
                    </>
                  )}
                </div>

                <h2 className="font-display text-lg font-bold text-[#14201b]">
                  {post.title || 'Community update'}
                </h2>

                <p className="text-sm text-[#14201b] mt-1.5 leading-relaxed whitespace-pre-line">
                  {post.caption}
                </p>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
