import { useState, type FormEvent } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import type { FeedbackItem, FeedbackStatus } from '../types';
import { formatShortDate } from '../lib/phone';
import { getSupabase } from '../lib/supabase';

interface InboxPageProps {
  feedback: FeedbackItem[];
  loading: boolean;
  onFeedbackUpdated: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

type StatusFilter = 'All' | FeedbackStatus;

const STATUS_BADGE: Record<FeedbackStatus, string> = {
  New: 'bg-[#fbefcf] text-[#7a5a08]',
  'In progress': 'bg-[#dbe9f7] text-[#1d5fa8]',
  Resolved: 'bg-[#d6efe2] text-[#14653f]',
};

export function InboxPage({
  feedback,
  loading,
  onFeedbackUpdated,
  onToast,
}: InboxPageProps) {
  const [filter, setFilter] = useState<StatusFilter>('All');
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newWard, setNewWard] = useState('');
  const [newTopic, setNewTopic] = useState('Roads');
  const [newMessage, setNewMessage] = useState('');
  const [adding, setAdding] = useState(false);

  const counts = {
    All: feedback.length,
    New: feedback.filter((f) => f.status === 'New').length,
    'In progress': feedback.filter((f) => f.status === 'In progress').length,
    Resolved: feedback.filter((f) => f.status === 'Resolved').length,
  };

  const visible = feedback.filter(
    (item) => filter === 'All' || item.status === filter,
  );

  async function handleAddFeedback(e: FormEvent) {
    e.preventDefault();
    const cleanName = newName.trim();
    const cleanMessage = newMessage.trim();
    if (!cleanName || !cleanMessage) {
      onToast('error', 'Please enter the resident name and message.');
      return;
    }

    setAdding(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase.from('feedback').insert({
        name: cleanName,
        ward: newWard.trim() || null,
        topic: newTopic.trim() || 'Other',
        message: cleanMessage,
        status: 'New',
      });

      if (error) throw new Error(error.message);

      setNewName('');
      setNewWard('');
      setNewTopic('Roads');
      setNewMessage('');
      setShowAddForm(false);
      await onFeedbackUpdated();
      onToast('success', 'Feedback item added to the inbox.');
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not add feedback item.',
      );
    } finally {
      setAdding(false);
    }
  }

  async function handleStatusChange(id: string, status: FeedbackStatus) {
    setBusyId(id);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase
        .from('feedback')
        .update({ status })
        .eq('id', id);

      if (error) throw new Error(error.message);
      await onFeedbackUpdated();
      onToast('success', `Marked ${status.toLowerCase()}.`);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not update status.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleSendReply(item: FeedbackItem) {
    const trimmed = replyText.trim();
    if (!trimmed) {
      onToast('error', 'Please write a reply first.');
      return;
    }

    setBusyId(item.id);
    try {
      const supabase = await getSupabase();
      const nextStatus: FeedbackStatus =
        item.status === 'New' ? 'In progress' : item.status;

      const { error } = await supabase
        .from('feedback')
        .update({ reply: trimmed, status: nextStatus })
        .eq('id', item.id);

      if (error) throw new Error(error.message);
      setReplyingId(null);
      setReplyText('');
      await onFeedbackUpdated();
      onToast('success', `Reply saved for ${item.name}.`);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not save reply.',
      );
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201b]">
            Inbox
          </h1>
          <p className="text-sm text-[#5f6d66] mt-1">
            Resident requests and feedback handled by the Mayor&apos;s office.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddForm((v) => !v)}
          className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#0b3d2e] hover:bg-[#12624a] text-white font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {showAddForm ? (
            <>
              <X className="w-4 h-4" aria-hidden="true" />
              Cancel
            </>
          ) : (
            <>
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add feedback
            </>
          )}
        </button>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleAddFeedback}
          className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#14201b]">
            Log feedback by hand
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="fb-name"
                className="block text-xs font-semibold text-[#5f6d66] mb-1"
              >
                Resident name
              </label>
              <input
                id="fb-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Full name"
                disabled={adding}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="fb-ward"
                className="block text-xs font-semibold text-[#5f6d66] mb-1"
              >
                Ward / area
              </label>
              <input
                id="fb-ward"
                type="text"
                value={newWard}
                onChange={(e) => setNewWard(e.target.value)}
                placeholder="e.g. Ward 2"
                disabled={adding}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="fb-topic"
                className="block text-xs font-semibold text-[#5f6d66] mb-1"
              >
                Topic
              </label>
              <select
                id="fb-topic"
                value={newTopic}
                onChange={(e) => setNewTopic(e.target.value)}
                disabled={adding}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm"
              >
                {['Roads', 'Water', 'Health', 'Security', 'Sanitation', 'Education', 'Other'].map(
                  (topic) => (
                    <option key={topic} value={topic}>
                      {topic}
                    </option>
                  ),
                )}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="fb-message"
              className="block text-xs font-semibold text-[#5f6d66] mb-1"
            >
              Message
            </label>
            <textarea
              id="fb-message"
              rows={3}
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              placeholder="Write what the resident reported or asked..."
              disabled={adding}
              className="w-full p-3 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={adding}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#c9992f] hover:bg-[#b58724] text-[#241a02] font-bold text-sm inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {adding && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              Save to inbox
            </button>
          </div>
        </form>
      )}

      {/* Filter buttons */}
      <div className="flex flex-wrap gap-2">
        {(['All', 'New', 'In progress', 'Resolved'] as StatusFilter[]).map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setFilter(status)}
            className={`min-h-[42px] px-4 py-2 rounded-full text-sm font-semibold border transition-colors tabular-nums cursor-pointer ${
              filter === status
                ? 'bg-[#eaf3ee] border-[#12624a] text-[#0b3d2e]'
                : 'bg-white border-[#e2e8e4] text-[#5f6d66] hover:text-[#14201b]'
            }`}
          >
            {status} · {counts[status]}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="h-32 rounded-2xl bg-white border border-[#e2e8e4] animate-pulse" />
          <div className="h-32 rounded-2xl bg-white border border-[#e2e8e4] animate-pulse" />
        </div>
      ) : visible.length === 0 ? (
        <div className="bg-white border border-[#e2e8e4] rounded-2xl p-8 text-center shadow-xs">
          <h2 className="font-display text-lg font-bold text-[#14201b]">
            {feedback.length === 0 ? 'Inbox is empty' : `No ${filter.toLowerCase()} items`}
          </h2>
          <p className="text-sm text-[#5f6d66] mt-1">
            {feedback.length === 0
              ? 'No resident feedback has been logged yet. Use "Add feedback" to record an item by hand.'
              : 'Try switching to another filter above.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((item) => {
            const isReplying = replyingId === item.id;
            const isBusy = busyId === item.id;

            return (
              <article
                key={item.id}
                className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-base text-[#14201b]">{item.name}</div>
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#5f6d66] mt-0.5 tabular-nums">
                      {item.ward && <span>{item.ward}</span>}
                      {item.ward && item.topic && <span aria-hidden="true">·</span>}
                      {item.topic && (
                        <span className="font-semibold text-[#12624a]">{item.topic}</span>
                      )}
                      {(item.ward || item.topic) && <span aria-hidden="true">·</span>}
                      <span>{formatShortDate(item.created_at)}</span>
                    </div>
                  </div>

                  <span
                    className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${
                      STATUS_BADGE[item.status] || 'bg-[#f4f6f5] text-[#14201b]'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>

                <p className="text-sm text-[#14201b] mt-3 leading-relaxed whitespace-pre-line">
                  {item.message}
                </p>

                {item.reply && (
                  <div className="mt-3 rounded-xl bg-[#eaf3ee] px-3.5 py-2.5 text-sm text-[#14201b]">
                    <span className="font-semibold text-[#0b3d2e]">Office reply: </span>
                    {item.reply}
                  </div>
                )}

                {isReplying ? (
                  <div className="mt-4 space-y-2.5">
                    <textarea
                      aria-label={`Reply to ${item.name}`}
                      rows={3}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write a clear, polite reply..."
                      disabled={isBusy}
                      className="w-full p-3 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm"
                    />
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSendReply(item)}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0b3d2e] hover:bg-[#12624a] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        {isBusy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                        Save reply
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setReplyingId(null);
                          setReplyText('');
                        }}
                        className="min-h-[42px] px-4 py-2 rounded-xl border border-[#e2e8e4] text-sm font-semibold text-[#5f6d66] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2 mt-4">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setReplyingId(item.id);
                        setReplyText(item.reply || '');
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0b3d2e] hover:bg-[#12624a] text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {item.reply ? 'Edit reply' : 'Reply'}
                    </button>

                    {item.status !== 'In progress' && item.status !== 'Resolved' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusChange(item.id, 'In progress')}
                        className="min-h-[42px] px-4 py-2 rounded-xl border border-[#e2e8e4] bg-white hover:bg-[#eaf3ee] text-[#12624a] text-sm font-semibold cursor-pointer disabled:opacity-60"
                      >
                        Mark in progress
                      </button>
                    )}

                    {item.status !== 'Resolved' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleStatusChange(item.id, 'Resolved')}
                        className="min-h-[42px] px-4 py-2 rounded-xl border border-[#e2e8e4] bg-white hover:bg-[#eaf3ee] text-[#12624a] text-sm font-semibold cursor-pointer disabled:opacity-60"
                      >
                        Mark resolved
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
