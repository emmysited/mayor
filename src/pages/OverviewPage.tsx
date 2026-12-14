import { ArrowRight, PlusSquare } from 'lucide-react';
import type { AppTab, Contact, FeedbackItem, PostRecord } from '../types';
import { formatShortDate } from '../lib/phone';

interface OverviewPageProps {
  posts: PostRecord[];
  feedback: FeedbackItem[];
  contacts: Contact[];
  loading: boolean;
  onNavigate: (tab: AppTab) => void;
}

export function OverviewPage({
  posts,
  feedback,
  contacts,
  loading,
  onNavigate,
}: OverviewPageProps) {
  const openFeedback = feedback.filter((item) => item.status !== 'Resolved');
  const reachableContacts = contacts.filter((c) => !c.opted_out);

  const channelCounts: Record<string, number> = {};
  for (const post of posts) {
    for (const ch of post.channels || []) {
      channelCounts[ch] = (channelCounts[ch] || 0) + 1;
    }
  }
  const channelEntries = Object.entries(channelCounts).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201b]">
            Good day, Mayor&apos;s Office
          </h1>
          <p className="text-sm text-[#5f6d66] mt-1">
            A live summary of your posts, resident inbox, and reachable contacts.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('create')}
          className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#c9992f] hover:bg-[#b58724] text-[#241a02] font-bold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <PlusSquare className="w-4 h-4" aria-hidden="true" />
          New post
        </button>
      </div>

      {/* Key Counts */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
          <div className="font-display text-3xl font-bold text-[#12624a] tabular-nums">
            {loading ? '—' : posts.length}
          </div>
          <div className="text-sm text-[#5f6d66] mt-1">Posts saved</div>
        </div>

        <div className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
          <div className="font-display text-3xl font-bold text-[#12624a] tabular-nums">
            {loading ? '—' : openFeedback.length}
          </div>
          <div className="text-sm text-[#5f6d66] mt-1">Open inbox items</div>
        </div>

        <div className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
          <div className="font-display text-3xl font-bold text-[#12624a] tabular-nums">
            {loading ? '—' : reachableContacts.length}
          </div>
          <div className="text-sm text-[#5f6d66] mt-1">Contacts that can be messaged</div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Needs attention */}
        <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-1">
            <h2 className="font-display text-lg font-bold text-[#14201b]">
              Needs your attention
            </h2>
            {openFeedback.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('inbox')}
                className="text-sm font-semibold text-[#12624a] hover:underline inline-flex items-center gap-1 min-h-[36px] px-2 cursor-pointer"
              >
                View all
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <p className="text-sm text-[#5f6d66] mb-4">
            Latest open resident feedback
          </p>

          {loading ? (
            <div className="space-y-3">
              <div className="h-16 rounded-xl bg-[#f4f6f5] animate-pulse" />
              <div className="h-16 rounded-xl bg-[#f4f6f5] animate-pulse" />
            </div>
          ) : openFeedback.length === 0 ? (
            <div className="rounded-xl bg-[#f4f6f5] p-5 text-center">
              <p className="text-sm text-[#5f6d66]">
                All caught up. No open inbox items right now.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('inbox')}
                className="mt-3 min-h-[40px] px-4 py-2 rounded-xl border border-[#e2e8e4] bg-white text-sm font-semibold text-[#12624a] hover:bg-[#eaf3ee] transition-colors cursor-pointer"
              >
                Open inbox
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#e2e8e4]">
              {openFeedback.slice(0, 4).map((item) => (
                <div key={item.id} className="py-3.5 first:pt-0 last:pb-0 flex items-start gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                      <span className="font-bold text-[#14201b]">{item.name}</span>
                      {item.ward && (
                        <>
                          <span className="text-[#5f6d66]" aria-hidden="true">·</span>
                          <span className="text-[#5f6d66]">{item.ward}</span>
                        </>
                      )}
                      {item.topic && (
                        <>
                          <span className="text-[#5f6d66]" aria-hidden="true">·</span>
                          <span className="text-[#12624a] font-medium">{item.topic}</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-[#14201b] mt-1 line-clamp-2">
                      {item.message}
                    </p>
                    <div className="text-xs text-[#5f6d66] mt-1 tabular-nums">
                      {item.status} · {formatShortDate(item.created_at)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('inbox')}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0b3d2e] hover:bg-[#12624a] text-white text-sm font-semibold shrink-0 cursor-pointer"
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Posts by account */}
        <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
          <h2 className="font-display text-lg font-bold text-[#14201b] mb-1">
            Posts by account
          </h2>
          <p className="text-sm text-[#5f6d66] mb-4">
            Accounts selected across your saved posts
          </p>

          {loading ? (
            <div className="space-y-3">
              <div className="h-10 rounded-xl bg-[#f4f6f5] animate-pulse" />
              <div className="h-10 rounded-xl bg-[#f4f6f5] animate-pulse" />
            </div>
          ) : channelEntries.length === 0 ? (
            <div className="rounded-xl bg-[#f4f6f5] p-5 text-center">
              <p className="text-sm text-[#5f6d66]">
                No posts saved yet. Add a photo to create your first post.
              </p>
              <button
                type="button"
                onClick={() => onNavigate('create')}
                className="mt-3 min-h-[40px] px-4 py-2 rounded-xl bg-[#0b3d2e] hover:bg-[#12624a] text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Create first post
              </button>
            </div>
          ) : (
            <div className="space-y-3.5">
              {channelEntries.map(([channel, count]) => {
                const pct = Math.max(8, Math.round((count / Math.max(posts.length, 1)) * 100));
                return (
                  <div key={channel}>
                    <div className="flex justify-between text-sm mb-1.5">
                      <span className="font-semibold text-[#14201b]">{channel}</span>
                      <span className="text-[#5f6d66] tabular-nums">
                        {count} {count === 1 ? 'post' : 'posts'}
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-[#eaf3ee] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#c9992f]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
