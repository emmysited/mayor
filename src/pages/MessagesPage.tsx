import { useState, type FormEvent } from 'react';
import { Loader2, Send, Sparkles } from 'lucide-react';
import type { Contact, MessageRecord } from '../types';
import { formatShortDate } from '../lib/phone';
import { apiFetch, getSupabase } from '../lib/supabase';

interface MessagesPageProps {
  contacts: Contact[];
  messages: MessageRecord[];
  selectedContactIds: string[];
  loading: boolean;
  onMessagesUpdated: () => Promise<void>;
  onClearSelectedContacts: () => void;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function MessagesPage({
  contacts,
  messages,
  selectedContactIds,
  loading,
  onMessagesUpdated,
  onClearSelectedContacts,
  onToast,
}: MessagesPageProps) {
  const groups = Array.from(new Set(contacts.map((c) => c.grp || 'General'))).sort();

  const hasSelectedContacts = selectedContactIds.some((id) =>
    contacts.some((c) => c.id === id && !c.opted_out),
  );

  const [selectedGroup, setSelectedGroup] = useState<string>(
    hasSelectedContacts ? 'Selected contacts' : 'All groups',
  );
  const [body, setBody] = useState('');
  const [assisting, setAssisting] = useState(false);
  const [saving, setSaving] = useState(false);

  const effectiveGroup =
    selectedGroup === 'Selected contacts' && !hasSelectedContacts
      ? 'All groups'
      : selectedGroup;

  const recipients = contacts.filter((c) => {
    if (c.opted_out) return false;
    if (effectiveGroup === 'All groups') return true;
    if (effectiveGroup === 'Selected contacts') {
      return selectedContactIds.includes(c.id);
    }
    return c.grp === effectiveGroup;
  });

  const groupOptions = [
    'All groups',
    ...(hasSelectedContacts ? ['Selected contacts'] : []),
    ...groups,
  ];

  async function handleHelpWrite() {
    setAssisting(true);
    try {
      const res = await apiFetch<{ text: string }>('/api/messages/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft: body.trim(),
          group: effectiveGroup,
        }),
      });
      if (res.text) {
        setBody(res.text);
        onToast('success', 'Message suggestion ready. Review and edit as needed.');
      }
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not reach writing assistant.',
      );
    } finally {
      setAssisting(false);
    }
  }

  async function handleSaveMessage(e: FormEvent) {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed) {
      onToast('error', 'Write a message first.');
      return;
    }

    setSaving(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase.from('messages').insert({
        grp: effectiveGroup,
        channel: 'WhatsApp',
        body: trimmed,
        recipient_count: recipients.length,
      });

      if (error) throw new Error(error.message);

      setBody('');
      if (effectiveGroup === 'Selected contacts') {
        onClearSelectedContacts();
        setSelectedGroup('All groups');
      }
      await onMessagesUpdated();
      onToast(
        'success',
        `Message saved for ${recipients.length} ${recipients.length === 1 ? 'person' : 'people'}.`,
      );
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not save message.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201b]">
          Messages
        </h1>
        <p className="text-sm text-[#5f6d66] mt-1">
          Prepare community updates for WhatsApp groups.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Compose Card */}
        <form
          onSubmit={handleSaveMessage}
          className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-[#14201b]">
              New message
            </h2>
          </div>

          <p className="text-sm font-medium text-[#7a5a08] bg-[#fbefcf] rounded-xl px-3.5 py-2.5">
            WhatsApp sending will be connected later.
          </p>

          <div>
            <label
              htmlFor="msg-group"
              className="block text-xs font-semibold text-[#5f6d66] mb-1.5"
            >
              Choose a group
            </label>
            <select
              id="msg-group"
              value={effectiveGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              disabled={saving}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm"
            >
              {groupOptions.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <p className="text-xs text-[#12624a] font-semibold mt-1.5 tabular-nums">
              {recipients.length}{' '}
              {recipients.length === 1 ? 'person' : 'people'} will receive this
              (opted-out contacts are excluded).
            </p>
          </div>

          <div>
            <label
              htmlFor="msg-body"
              className="block text-xs font-semibold text-[#5f6d66] mb-1.5"
            >
              Message
            </label>
            <textarea
              id="msg-body"
              rows={5}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write your community update here..."
              disabled={saving || assisting}
              className="w-full p-3.5 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm leading-relaxed"
            />
            <div className="text-xs text-[#5f6d66] mt-1 tabular-nums">
              {body.length} characters
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              disabled={assisting || saving}
              onClick={() => void handleHelpWrite()}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#e2e8e4] bg-white hover:bg-[#eaf3ee] text-[#12624a] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {assisting ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              )}
              Help me write it
            </button>

            <button
              type="submit"
              disabled={saving || assisting}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#c9992f] hover:bg-[#b58724] text-[#241a02] text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-4 h-4" aria-hidden="true" />
              )}
              Save message ({recipients.length})
            </button>
          </div>
        </form>

        {/* Saved Messages History */}
        <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
          <h2 className="font-display text-lg font-bold text-[#14201b] mb-1">
            Saved messages
          </h2>
          <p className="text-sm text-[#5f6d66] mb-4">
            Messages recorded in your office log.
          </p>

          {loading ? (
            <div className="space-y-3">
              <div className="h-20 rounded-xl bg-[#f4f6f5] animate-pulse" />
              <div className="h-20 rounded-xl bg-[#f4f6f5] animate-pulse" />
            </div>
          ) : messages.length === 0 ? (
            <div className="rounded-xl bg-[#f4f6f5] p-6 text-center text-sm text-[#5f6d66]">
              No messages saved yet.
            </div>
          ) : (
            <div className="divide-y divide-[#e2e8e4]">
              {messages.map((msg) => (
                <div key={msg.id} className="py-3.5 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-[#5f6d66] tabular-nums mb-1">
                    <span>{formatShortDate(msg.created_at)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#12624a]">{msg.grp}</span>
                    <span aria-hidden="true">·</span>
                    <span>{msg.channel}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {msg.recipient_count}{' '}
                      {msg.recipient_count === 1 ? 'recipient' : 'recipients'}
                    </span>
                  </div>
                  <p className="text-sm text-[#14201b] leading-relaxed whitespace-pre-line">
                    {msg.body}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
