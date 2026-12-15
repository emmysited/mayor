import { useRef, useState, type FormEvent } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  RotateCcw,
  Save,
  Send,
  Sparkles,
} from 'lucide-react';
import type { Contact, MessageRecord } from '../types';
import { formatShortDate, normalizeUgandaPhone } from '../lib/phone';
import { extractFirstPhone } from '../lib/contactImport';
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

function getCleanedPhone(rawPhone: string): string {
  return extractFirstPhone(rawPhone) || normalizeUgandaPhone(rawPhone);
}

function buildWhatsAppUrl(rawPhone: string, messageText: string): string | null {
  const cleaned = getCleanedPhone(rawPhone);
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (digitsOnly.length < 9) return null;
  return `https://wa.me/${digitsOnly}?text=${encodeURIComponent(messageText)}`;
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

  // Per-batch WhatsApp send progress
  const [sentIds, setSentIds] = useState<string[]>([]);
  const [recordedBatchKey, setRecordedBatchKey] = useState<string | null>(null);
  const recordingBatchRef = useRef(false);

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

  const trimmedBody = body.trim();
  const currentBatchKey = `${effectiveGroup}::${trimmedBody}`;
  const isSameBatch = recordedBatchKey === currentBatchKey;

  const sentSet = new Set(sentIds);
  const sentCount = recipients.filter((c) => sentSet.has(c.id)).length;
  const nextUnsent = recipients.find((c) => !sentSet.has(c.id)) || null;
  const nextUnsentUrl =
    nextUnsent && trimmedBody ? buildWhatsAppUrl(nextUnsent.phone, trimmedBody) : null;

  function handleGroupChange(nextGroup: string) {
    setSelectedGroup(nextGroup);
    setSentIds([]);
    setRecordedBatchKey(null);
  }

  function handleBodyChange(nextBody: string) {
    setBody(nextBody);
    if (sentIds.length > 0 || recordedBatchKey !== null) {
      setSentIds([]);
      setRecordedBatchKey(null);
    }
  }

  async function recordBatchIfNeeded() {
    if (!trimmedBody || isSameBatch || recordingBatchRef.current) return;

    recordingBatchRef.current = true;
    setRecordedBatchKey(currentBatchKey);

    try {
      const supabase = await getSupabase();
      const { error } = await supabase.from('messages').insert({
        grp: effectiveGroup,
        channel: 'WhatsApp',
        body: trimmedBody,
        recipient_count: recipients.length,
      });

      if (error) throw new Error(error.message);
      await onMessagesUpdated();
    } catch (err) {
      setRecordedBatchKey(null);
      onToast(
        'error',
        err instanceof Error
          ? err.message
          : 'Could not save this batch to the message log.',
      );
    } finally {
      recordingBatchRef.current = false;
    }
  }

  function handleSendToContact(contact: Contact) {
    if (!trimmedBody) {
      onToast('error', 'Write a message first.');
      return;
    }

    setSentIds((prev) => (prev.includes(contact.id) ? prev : [...prev, contact.id]));
    void recordBatchIfNeeded();
  }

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
        handleBodyChange(res.text);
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
    if (!trimmedBody) {
      onToast('error', 'Write a message first.');
      return;
    }

    setSaving(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase.from('messages').insert({
        grp: effectiveGroup,
        channel: 'WhatsApp',
        body: trimmedBody,
        recipient_count: recipients.length,
      });

      if (error) throw new Error(error.message);

      setBody('');
      setSentIds([]);
      setRecordedBatchKey(null);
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

  const progressPct =
    recipients.length > 0 ? Math.round((sentCount / recipients.length) * 100) : 0;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201b]">
          Messages
        </h1>
        <p className="text-sm text-[#5f6d66] mt-1">
          Write a community update and send it through WhatsApp contact by contact.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Compose Card */}
        <form
          onSubmit={handleSaveMessage}
          className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#14201b]">
            1. Write message
          </h2>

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
              onChange={(e) => handleGroupChange(e.target.value)}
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
              onChange={(e) => handleBodyChange(e.target.value)}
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
              className="min-h-[44px] px-4 py-2 rounded-xl border border-[#e2e8e4] bg-white hover:bg-[#f4f6f5] text-[#14201b] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-4 h-4" aria-hidden="true" />
              )}
              Save to log
            </button>
          </div>
        </form>

        {/* Send on WhatsApp Card */}
        <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-[#14201b]">
                2. Send on WhatsApp
              </h2>
              <p className="text-sm text-[#5f6d66] mt-0.5">
                WhatsApp opens for each person. Press send in WhatsApp.
              </p>
            </div>

            <div className="text-sm font-bold text-[#0b3d2e] bg-[#eaf3ee] px-3 py-1.5 rounded-xl tabular-nums shrink-0">
              {sentCount} of {recipients.length} sent
            </div>
          </div>

          {recipients.length > 0 && (
            <div className="space-y-3">
              <div className="h-2 rounded-full bg-[#eaf3ee] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#12624a] transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {nextUnsent ? (
                  trimmedBody && nextUnsentUrl ? (
                    <a
                      href={nextUnsentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => handleSendToContact(nextUnsent)}
                      className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#c9992f] hover:bg-[#b58724] text-[#241a02] font-bold text-sm inline-flex items-center gap-2 transition-colors no-underline"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                      Send next ({nextUnsent.name})
                      <ExternalLink className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        onToast(
                          'error',
                          !trimmedBody
                            ? 'Write a message first.'
                            : 'This contact does not have a valid phone number.',
                        )
                      }
                      className="min-h-[46px] px-5 py-2.5 rounded-xl bg-[#c9992f] hover:bg-[#b58724] text-[#241a02] font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Send className="w-4 h-4" aria-hidden="true" />
                      Send next ({nextUnsent.name})
                    </button>
                  )
                ) : (
                  <div className="min-h-[44px] px-4 py-2 rounded-xl bg-[#d6efe2] text-[#14653f] text-sm font-bold inline-flex items-center gap-2">
                    <Check className="w-4 h-4" aria-hidden="true" />
                    All {recipients.length} sent
                  </div>
                )}

                {sentCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setSentIds([]);
                      setRecordedBatchKey(null);
                    }}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-[#e2e8e4] bg-white hover:bg-[#f4f6f5] text-xs font-semibold text-[#5f6d66] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Reset progress
                  </button>
                )}
              </div>
            </div>
          )}

          {loading ? (
            <div className="space-y-2.5">
              <div className="h-14 rounded-xl bg-[#f4f6f5] animate-pulse" />
              <div className="h-14 rounded-xl bg-[#f4f6f5] animate-pulse" />
            </div>
          ) : recipients.length === 0 ? (
            <div className="rounded-xl bg-[#f4f6f5] p-5 text-center text-sm text-[#5f6d66]">
              No reachable contacts in this group. Opted-out contacts are excluded automatically.
            </div>
          ) : (
            <div className="max-h-[420px] overflow-y-auto divide-y divide-[#e2e8e4] border border-[#e2e8e4] rounded-xl">
              {recipients.map((contact) => {
                const isSent = sentSet.has(contact.id);
                const cleanedPhone = getCleanedPhone(contact.phone);
                const waUrl = trimmedBody
                  ? buildWhatsAppUrl(contact.phone, trimmedBody)
                  : null;

                return (
                  <div
                    key={contact.id}
                    className={`px-3.5 py-3 flex items-center justify-between gap-3 ${
                      isSent ? 'bg-[#f8fbf9]' : 'bg-white'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-[#14201b] truncate">
                          {contact.name}
                        </span>
                        {isSent && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#d6efe2] text-[#14653f] px-2 py-0.5 text-xs font-bold">
                            <Check className="w-3 h-3" aria-hidden="true" />
                            Sent
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#5f6d66] tabular-nums mt-0.5">
                        {cleanedPhone} · {contact.grp}
                      </div>
                    </div>

                    {waUrl ? (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => handleSendToContact(contact)}
                        className={`min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold inline-flex items-center gap-1.5 shrink-0 no-underline transition-colors ${
                          isSent
                            ? 'border border-[#e2e8e4] bg-white hover:bg-[#eaf3ee] text-[#12624a]'
                            : 'bg-[#0b3d2e] hover:bg-[#12624a] text-white'
                        }`}
                      >
                        {isSent ? 'Resend' : 'Send'}
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onToast(
                            'error',
                            !trimmedBody
                              ? 'Write a message first.'
                              : 'This contact does not have a valid phone number.',
                          )
                        }
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0b3d2e] hover:bg-[#12624a] text-white text-sm font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        Send
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Saved Messages History */}
      <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs">
        <h2 className="font-display text-lg font-bold text-[#14201b] mb-1">
          Message history
        </h2>
        <p className="text-sm text-[#5f6d66] mb-4">
          Batches and drafts recorded in your office log.
        </p>

        {loading ? (
          <div className="space-y-3">
            <div className="h-20 rounded-xl bg-[#f4f6f5] animate-pulse" />
            <div className="h-20 rounded-xl bg-[#f4f6f5] animate-pulse" />
          </div>
        ) : messages.length === 0 ? (
          <div className="rounded-xl bg-[#f4f6f5] p-6 text-center text-sm text-[#5f6d66]">
            No messages logged yet.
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
  );
}
