import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type { Contact } from '../types';
import { isValidInternationalPhone, normalizeUgandaPhone } from '../lib/phone';
import {
  formatContactName,
  hasUnreadableCharacters,
  parseContactsFromFile,
  parseContactsFromPastedText,
  type ParsedImportResult,
  type SkippedImportRow,
} from '../lib/contactImport';
import { getSupabase } from '../lib/supabase';

interface ContactsPageProps {
  contacts: Contact[];
  loading: boolean;
  selectedIds: string[];
  onChangeSelectedIds: (ids: string[]) => void;
  onMessageSelected: () => void;
  onContactsUpdated: () => Promise<void>;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

interface ImportSummaryState {
  sourceLabel: string;
  addedCount: number;
  duplicatesSkipped: number;
  groupsUpdated: number;
  skippedRows: SkippedImportRow[];
  insertedIds: string[];
  revertedGroups: Array<{ id: string; previousGrp: string }>;
}

const IMPORT_BATCH_SIZE = 500;

export function ContactsPage({
  contacts,
  loading,
  selectedIds,
  onChangeSelectedIds,
  onMessageSelected,
  onContactsUpdated,
  onToast,
}: ContactsPageProps) {
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [grp, setGrp] = useState('');
  const [saving, setSaving] = useState(false);

  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [importSummary, setImportSummary] = useState<ImportSummaryState | null>(null);
  const [showSkipped, setShowSkipped] = useState(false);
  const [undoing, setUndoing] = useState(false);

  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pastedText, setPastedText] = useState('');

  const [bulkBusy, setBulkBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState('All');

  const groups = Array.from(new Set(contacts.map((c) => c.grp || 'General'))).sort();
  const activeGroupFilter =
    groupFilter !== 'All' && !groups.includes(groupFilter) ? 'All' : groupFilter;

  const trimmedQuery = query.trim().toLowerCase();
  const visible = contacts.filter((c) => {
    const matchesGroup = activeGroupFilter === 'All' || c.grp === activeGroupFilter;
    const matchesQuery =
      !trimmedQuery ||
      `${c.name} ${c.phone} ${c.grp}`.toLowerCase().includes(trimmedQuery);
    return matchesGroup && matchesQuery;
  });

  const visibleIds = visible.map((c) => c.id);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const validSelectedCount = selectedIds.filter((id) =>
    contacts.some((c) => c.id === id),
  ).length;

  const reachableSelectedCount = selectedIds.filter((id) =>
    contacts.some((c) => c.id === id && !c.opted_out),
  ).length;

  async function handleAddContact(e: FormEvent) {
    e.preventDefault();
    const cleanName = formatContactName(name);
    const normalizedPhone = normalizeUgandaPhone(phone);
    const cleanGroup = grp.trim() || 'General';

    if (!cleanName) {
      onToast('error', 'Enter a contact name.');
      return;
    }
    if (hasUnreadableCharacters(cleanName) || hasUnreadableCharacters(cleanGroup)) {
      onToast('error', 'Contact name or group contains unreadable characters.');
      return;
    }
    if (!isValidInternationalPhone(normalizedPhone)) {
      onToast('error', 'Enter a valid phone number (e.g. 0772 123 456 or +256772123456).');
      return;
    }
    if (contacts.some((c) => c.phone === normalizedPhone)) {
      onToast('error', 'That phone number is already in your contacts.');
      return;
    }

    setSaving(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase.from('contacts').insert({
        name: cleanName,
        phone: normalizedPhone,
        grp: cleanGroup,
        opted_out: false,
      });
      if (error) throw new Error(error.message);

      setName('');
      setPhone('');
      setGrp('');
      await onContactsUpdated();
      onToast('success', `${cleanName} added (${normalizedPhone}).`);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not add contact.',
      );
    } finally {
      setSaving(false);
    }
  }

  async function executeImmediateImport(parsed: ParsedImportResult) {
    const existingByPhone = new Map<string, Contact>();
    for (const c of contacts) {
      existingByPhone.set(c.phone, c);
    }

    const seenInFile = new Set<string>();
    const toInsert: Array<{
      name: string;
      phone: string;
      grp: string;
      opted_out: boolean;
    }> = [];
    const groupUpdates = new Map<
      string,
      { id: string; previousGrp: string; nextGrp: string }
    >();
    let duplicatesSkipped = 0;

    for (const row of parsed.rows) {
      if (
        !row.name ||
        !row.phone ||
        hasUnreadableCharacters(row.name) ||
        hasUnreadableCharacters(row.phone)
      ) {
        continue;
      }

      if (seenInFile.has(row.phone)) {
        duplicatesSkipped++;
        continue;
      }
      seenInFile.add(row.phone);

      const existing = existingByPhone.get(row.phone);
      if (existing) {
        duplicatesSkipped++;
        const shouldUpdateGroup =
          row.grp !== existing.grp &&
          (row.hasExplicitGroup ||
            existing.grp === 'Imported' ||
            existing.grp === 'General');
        if (shouldUpdateGroup) {
          groupUpdates.set(existing.id, {
            id: existing.id,
            previousGrp: existing.grp,
            nextGrp: row.grp,
          });
        }
        continue;
      }

      toInsert.push({
        name: row.name,
        phone: row.phone,
        grp: row.grp,
        opted_out: false,
      });
    }

    const updateList = Array.from(groupUpdates.values());
    const totalOps = toInsert.length + updateList.length;

    if (totalOps === 0 && parsed.skippedRows.length === 0) {
      onToast('info', 'No contacts found to import.');
      return;
    }

    const supabase = await getSupabase();
    const insertedIds: string[] = [];
    const revertedGroups: Array<{ id: string; previousGrp: string }> = [];
    let processed = 0;

    if (toInsert.length > 0) {
      setImportProgress({
        done: 0,
        total: totalOps,
        label: 'Adding contacts...',
      });

      for (let i = 0; i < toInsert.length; i += IMPORT_BATCH_SIZE) {
        const batch = toInsert.slice(i, i + IMPORT_BATCH_SIZE);
        const { data, error } = await supabase
          .from('contacts')
          .insert(batch)
          .select('id');

        if (error) {
          throw new Error(error.message);
        }

        if (data) {
          for (const item of data) {
            if (item && typeof item.id === 'string') {
              insertedIds.push(item.id);
            }
          }
        }

        processed += batch.length;
        setImportProgress({
          done: processed,
          total: totalOps,
          label: `Added ${processed.toLocaleString()} of ${toInsert.length.toLocaleString()} contacts...`,
        });
      }
    }

    if (updateList.length > 0) {
      const UPDATE_CHUNK = 25;
      for (let i = 0; i < updateList.length; i += UPDATE_CHUNK) {
        const chunk = updateList.slice(i, i + UPDATE_CHUNK);
        const results = await Promise.all(
          chunk.map(async (u) => {
            const { error } = await supabase
              .from('contacts')
              .update({ grp: u.nextGrp })
              .eq('id', u.id);
            return { u, error };
          }),
        );

        for (const res of results) {
          if (res.error) throw new Error(res.error.message);
          revertedGroups.push({
            id: res.u.id,
            previousGrp: res.u.previousGrp,
          });
        }

        processed += chunk.length;
        setImportProgress({
          done: processed,
          total: totalOps,
          label: 'Updating groups on existing contacts...',
        });
      }
    }

    await onContactsUpdated();

    setImportSummary({
      sourceLabel: parsed.sourceLabel,
      addedCount: insertedIds.length,
      duplicatesSkipped,
      groupsUpdated: revertedGroups.length,
      skippedRows: parsed.skippedRows,
      insertedIds,
      revertedGroups,
    });
    setShowSkipped(false);
    setShowPasteBox(false);
    setPastedText('');
  }

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    setImportProgress({ done: 0, total: 1, label: 'Reading file...' });

    try {
      const parsed = await parseContactsFromFile(file);
      await executeImmediateImport(parsed);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not import this file.',
      );
    } finally {
      setImporting(false);
      setImportProgress(null);
      e.target.value = '';
    }
  }

  async function handleImportPasted() {
    setImporting(true);
    setImportProgress({ done: 0, total: 1, label: 'Reading pasted rows...' });

    try {
      const parsed = parseContactsFromPastedText(pastedText);
      await executeImmediateImport(parsed);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not import pasted text.',
      );
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  }

  async function handleUndoImport() {
    if (!importSummary) return;
    const { insertedIds, revertedGroups } = importSummary;
    if (insertedIds.length === 0 && revertedGroups.length === 0) return;

    setUndoing(true);
    try {
      const supabase = await getSupabase();

      for (let i = 0; i < insertedIds.length; i += IMPORT_BATCH_SIZE) {
        const batch = insertedIds.slice(i, i + IMPORT_BATCH_SIZE);
        const { error } = await supabase.from('contacts').delete().in('id', batch);
        if (error) throw new Error(error.message);
      }

      const UPDATE_CHUNK = 25;
      for (let i = 0; i < revertedGroups.length; i += UPDATE_CHUNK) {
        const chunk = revertedGroups.slice(i, i + UPDATE_CHUNK);
        const results = await Promise.all(
          chunk.map((item) =>
            supabase
              .from('contacts')
              .update({ grp: item.previousGrp })
              .eq('id', item.id),
          ),
        );
        for (const r of results) {
          if (r.error) throw new Error(r.error.message);
        }
      }

      const removedCount = insertedIds.length;
      setImportSummary(null);
      setShowSkipped(false);
      await onContactsUpdated();
      onToast(
        'info',
        `Import undone. ${removedCount} ${removedCount === 1 ? 'contact' : 'contacts'} removed.`,
      );
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not undo this import.',
      );
    } finally {
      setUndoing(false);
    }
  }

  function formatSummarySentence(summary: ImportSummaryState): string {
    const parts: string[] = [
      `${summary.addedCount.toLocaleString()} ${summary.addedCount === 1 ? 'contact' : 'contacts'} added`,
    ];
    if (summary.duplicatesSkipped > 0) {
      const groupNote =
        summary.groupsUpdated > 0
          ? ` (${summary.groupsUpdated.toLocaleString()} ${summary.groupsUpdated === 1 ? 'group' : 'groups'} updated)`
          : '';
      parts.push(
        `${summary.duplicatesSkipped.toLocaleString()} ${summary.duplicatesSkipped === 1 ? 'duplicate' : 'duplicates'} skipped${groupNote}`,
      );
    }
    if (summary.skippedRows.length > 0) {
      parts.push(
        `${summary.skippedRows.length.toLocaleString()} ${summary.skippedRows.length === 1 ? 'row' : 'rows'} skipped (no valid phone number)`,
      );
    }
    return parts.join(', ');
  }

  function toggleOne(id: string) {
    if (selectedIds.includes(id)) {
      onChangeSelectedIds(selectedIds.filter((item) => item !== id));
    } else {
      onChangeSelectedIds([...selectedIds, id]);
    }
  }

  function toggleAllVisible() {
    if (allVisibleSelected) {
      const visibleSet = new Set(visibleIds);
      onChangeSelectedIds(selectedIds.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...visibleIds]);
      onChangeSelectedIds(Array.from(merged));
    }
  }

  async function handleToggleOptOut(contact: Contact) {
    setBulkBusy(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase
        .from('contacts')
        .update({ opted_out: !contact.opted_out })
        .eq('id', contact.id);
      if (error) throw new Error(error.message);
      await onContactsUpdated();
      onToast(
        'success',
        contact.opted_out
          ? `${contact.name} marked subscribed.`
          : `${contact.name} marked opted out.`,
      );
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not update contact.',
      );
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleRemoveOne(contact: Contact) {
    setBulkBusy(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase
        .from('contacts')
        .delete()
        .eq('id', contact.id);
      if (error) throw new Error(error.message);
      onChangeSelectedIds(selectedIds.filter((id) => id !== contact.id));
      await onContactsUpdated();
      onToast('success', `${contact.name} removed.`);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not remove contact.',
      );
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkOptOut(optedOut: boolean) {
    if (validSelectedCount === 0) return;
    setBulkBusy(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase
        .from('contacts')
        .update({ opted_out: optedOut })
        .in('id', selectedIds);
      if (error) throw new Error(error.message);
      await onContactsUpdated();
      onToast(
        'success',
        optedOut
          ? `${validSelectedCount} contacts marked opted out.`
          : `${validSelectedCount} contacts resubscribed.`,
      );
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not update selected contacts.',
      );
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkRemove() {
    if (validSelectedCount === 0) return;
    setBulkBusy(true);
    try {
      const supabase = await getSupabase();
      const { error } = await supabase
        .from('contacts')
        .delete()
        .in('id', selectedIds);
      if (error) throw new Error(error.message);
      onChangeSelectedIds([]);
      await onContactsUpdated();
      onToast('success', `${validSelectedCount} contacts removed.`);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not remove selected contacts.',
      );
    } finally {
      setBulkBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#14201b]">
            Contacts
          </h1>
          <p className="text-sm text-[#5f6d66] mt-1">
            Upload any Excel, CSV, ODS, or text list—or paste directly from Excel.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept=".xlsx,.xls,.csv,.txt,.ods"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            disabled={importing || undoing}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#c9992f] hover:bg-[#b58724] text-[#241a02] font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {importing ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="w-4 h-4" aria-hidden="true" />
            )}
            Import file
          </button>

          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            disabled={importing || undoing}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#e2e8e4] bg-white hover:bg-[#eaf3ee] text-[#12624a] font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <ClipboardPaste className="w-4 h-4" aria-hidden="true" />
            Paste from Excel
          </button>
        </div>
      </div>

      {/* Paste from Excel Box */}
      {showPasteBox && (
        <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-bold text-[#14201b]">
                Paste contacts from Excel
              </h2>
              <p className="text-sm text-[#5f6d66]">
                Copy columns from Excel or Google Sheets and paste them below.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowPasteBox(false)}
              aria-label="Close paste box"
              className="min-w-[40px] min-h-[40px] rounded-xl border border-[#e2e8e4] grid place-items-center text-[#5f6d66] cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <textarea
            rows={6}
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            placeholder={'Name\tPhone\tWard\nJane Namukasa\t0772 123 456\tWard 1\nSamuel Okello\t782998877\tWard 2'}
            disabled={importing}
            aria-label="Paste contact rows from Excel"
            className="w-full p-3.5 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm font-mono"
          />

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={importing || !pastedText.trim()}
              onClick={() => void handleImportPasted()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0b3d2e] hover:bg-[#12624a] text-white font-semibold text-sm inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {importing && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              Import pasted list
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={() => {
                setShowPasteBox(false);
                setPastedText('');
              }}
              className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#e2e8e4] bg-white text-sm font-semibold text-[#5f6d66] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </section>
      )}

      {/* Batch Import Progress */}
      {importProgress && (
        <section
          aria-live="polite"
          className="bg-white border border-[#12624a] rounded-2xl p-4 shadow-xs space-y-2"
        >
          <div className="flex items-center justify-between gap-3 text-sm font-semibold text-[#0b3d2e]">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              {importProgress.label}
            </span>
            <span className="tabular-nums text-xs text-[#5f6d66]">
              {Math.min(
                100,
                Math.round(
                  (importProgress.done / Math.max(importProgress.total, 1)) * 100,
                ),
              )}
              %
            </span>
          </div>
          <div className="h-2.5 rounded-full bg-[#eaf3ee] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#12624a] transition-all duration-200"
              style={{
                width: `${Math.min(
                  100,
                  Math.round(
                    (importProgress.done / Math.max(importProgress.total, 1)) * 100,
                  ),
                )}%`,
              }}
            />
          </div>
        </section>
      )}

      {/* Post-Import Summary */}
      {importSummary && !importProgress && (
        <section
          aria-label="Import summary"
          className="bg-[#eaf3ee] border border-[#12624a]/30 rounded-2xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[#12624a]">
                Import finished · {importSummary.sourceLabel}
              </div>
              <p className="text-base font-bold text-[#14201b] mt-0.5 tabular-nums">
                {formatSummarySentence(importSummary)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setImportSummary(null);
                setShowSkipped(false);
              }}
              aria-label="Dismiss import summary"
              className="min-w-[38px] min-h-[38px] rounded-xl bg-white/80 border border-[#cde2d6] grid place-items-center text-[#5f6d66] cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {(importSummary.insertedIds.length > 0 ||
              importSummary.revertedGroups.length > 0) && (
              <button
                type="button"
                disabled={undoing}
                onClick={() => void handleUndoImport()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-white border border-[#cde2d6] hover:bg-[#fef2f2] hover:border-[#fecaca] text-sm font-semibold text-[#b42318] inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {undoing ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                )}
                Undo import
              </button>
            )}

            {importSummary.skippedRows.length > 0 && (
              <button
                type="button"
                onClick={() => setShowSkipped((v) => !v)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-white border border-[#cde2d6] text-sm font-semibold text-[#0b3d2e] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {showSkipped ? (
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                )}
                {showSkipped ? 'Hide' : 'See'} skipped rows ({importSummary.skippedRows.length})
              </button>
            )}
          </div>

          {showSkipped && importSummary.skippedRows.length > 0 && (
            <div className="max-h-60 overflow-y-auto rounded-xl bg-white border border-[#cde2d6] divide-y divide-[#e2e8e4]">
              {importSummary.skippedRows.map((row, idx) => (
                <div
                  key={`${row.sheetName}-${row.rowNumber}-${idx}`}
                  className="px-3.5 py-2.5 text-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#14201b] tabular-nums">
                      {row.sheetName} · Row {row.rowNumber}
                    </span>
                    <span className="text-xs font-medium text-[#b42318]">
                      {row.reason}
                    </span>
                  </div>
                  <div className="text-xs text-[#5f6d66] mt-0.5 break-all">
                    {row.rawText}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Add Contact Card */}
      <form
        onSubmit={handleAddContact}
        className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs"
      >
        <h2 className="font-display text-lg font-bold text-[#14201b] mb-3">
          Add a contact
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label
              htmlFor="ct-name"
              className="block text-xs font-semibold text-[#5f6d66] mb-1"
            >
              Name
            </label>
            <input
              id="ct-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full name"
              disabled={saving}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="ct-phone"
              className="block text-xs font-semibold text-[#5f6d66] mb-1"
            >
              Phone (+256)
            </label>
            <input
              id="ct-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0772 123 456"
              disabled={saving}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm"
            />
          </div>

          <div>
            <label
              htmlFor="ct-group"
              className="block text-xs font-semibold text-[#5f6d66] mb-1"
            >
              Group
            </label>
            <input
              id="ct-group"
              type="text"
              list="civic-group-list"
              value={grp}
              onChange={(e) => setGrp(e.target.value)}
              placeholder="e.g. Ward 1"
              disabled={saving}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm"
            />
            <datalist id="civic-group-list">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0b3d2e] hover:bg-[#12624a] text-white font-semibold text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
          >
            {saving ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <UserPlus className="w-4 h-4" aria-hidden="true" />
            )}
            Add contact
          </button>
        </div>
      </form>

      {/* Search, Filter & Directory */}
      <section className="bg-white border border-[#e2e8e4] rounded-2xl p-5 shadow-xs space-y-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#14201b]">
            Find and manage contacts
          </h2>
          <p className="text-sm text-[#5f6d66] mt-0.5">
            Search, filter by group, or tick contacts to opt out, remove, or message.
          </p>
        </div>

        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name, phone, or group"
          aria-label="Search contacts"
          className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border-[1.5px] border-[#e2e8e4] bg-white text-sm"
        />

        {/* Group filter chips */}
        <div className="flex flex-wrap gap-2">
          {['All', ...groups].map((g) => {
            const count =
              g === 'All'
                ? contacts.length
                : contacts.filter((c) => c.grp === g).length;
            return (
              <button
                key={g}
                type="button"
                onClick={() => setGroupFilter(g)}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-full text-sm font-semibold border transition-colors tabular-nums cursor-pointer ${
                  activeGroupFilter === g
                    ? 'bg-[#eaf3ee] border-[#12624a] text-[#0b3d2e]'
                    : 'bg-white border-[#e2e8e4] text-[#5f6d66] hover:text-[#14201b]'
                }`}
              >
                {g} · {count}
              </button>
            );
          })}
        </div>

        {/* Bulk action toolbar */}
        {validSelectedCount > 0 && (
          <div className="rounded-xl bg-[#eaf3ee] border border-[#cde2d6] p-3 flex flex-wrap items-center gap-2.5">
            <span className="text-sm font-bold text-[#0b3d2e] mr-auto tabular-nums">
              {validSelectedCount} selected
            </span>

            <button
              type="button"
              disabled={bulkBusy || reachableSelectedCount === 0}
              onClick={onMessageSelected}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#c9992f] hover:bg-[#b58724] text-[#241a02] font-bold text-sm cursor-pointer disabled:opacity-50"
            >
              Message ({reachableSelectedCount})
            </button>

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkOptOut(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#e2e8e4] bg-white hover:bg-[#f4f6f5] text-[#14201b] text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              Mark opted out
            </button>

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkOptOut(false)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#e2e8e4] bg-white hover:bg-[#f4f6f5] text-[#12624a] text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              Resubscribe
            </button>

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkRemove()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#fecaca] bg-white hover:bg-[#fef2f2] text-[#b42318] text-sm font-semibold cursor-pointer disabled:opacity-50"
            >
              Remove
            </button>
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            <div className="h-14 rounded-xl bg-[#f4f6f5] animate-pulse" />
            <div className="h-14 rounded-xl bg-[#f4f6f5] animate-pulse" />
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-xl bg-[#f4f6f5] p-6 text-center text-sm text-[#5f6d66]">
            {contacts.length === 0
              ? 'No contacts yet. Add one above, upload an Excel/CSV/ODS/TXT file, or paste directly from Excel.'
              : 'No contacts match your search or selected group.'}
          </div>
        ) : (
          <>
            {/* Select all shown bar */}
            <div className="flex items-center justify-between text-xs text-[#5f6d66] tabular-nums pb-1 border-b border-[#e2e8e4]">
              <label className="inline-flex items-center gap-2.5 min-h-[40px] cursor-pointer font-semibold text-[#14201b]">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleAllVisible}
                  className="w-5 h-5 accent-[#0b3d2e] rounded"
                />
                Select all shown ({visible.length})
              </label>
              <span>{contacts.filter((c) => !c.opted_out).length} subscribed total</span>
            </div>

            {/* Desktop table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="text-left text-xs text-[#5f6d66] border-b border-[#e2e8e4]">
                    <th className="py-2.5 pr-3 w-10"></th>
                    <th className="py-2.5 px-2 font-semibold">Name</th>
                    <th className="py-2.5 px-2 font-semibold">Phone</th>
                    <th className="py-2.5 px-2 font-semibold">Group</th>
                    <th className="py-2.5 px-2 font-semibold">Status</th>
                    <th className="py-2.5 pl-2 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#e2e8e4]">
                  {visible.map((contact) => {
                    const checked = selectedIds.includes(contact.id);
                    return (
                      <tr key={contact.id} className="hover:bg-[#f9fbfa]">
                        <td className="py-2.5 pr-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleOne(contact.id)}
                            aria-label={`Select ${contact.name}`}
                            className="w-5 h-5 accent-[#0b3d2e] rounded cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-2 font-semibold text-[#14201b]">
                          {contact.name}
                        </td>
                        <td className="py-2.5 px-2 text-[#14201b] tabular-nums">
                          {contact.phone}
                        </td>
                        <td className="py-2.5 px-2 text-[#5f6d66]">{contact.grp}</td>
                        <td className="py-2.5 px-2">
                          <span
                            className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${
                              contact.opted_out
                                ? 'bg-[#f3d9d6] text-[#b42318]'
                                : 'bg-[#d6efe2] text-[#14653f]'
                            }`}
                          >
                            {contact.opted_out ? 'Opted out' : 'Subscribed'}
                          </span>
                        </td>
                        <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={bulkBusy}
                              onClick={() => void handleToggleOptOut(contact)}
                              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-[#e2e8e4] bg-white hover:bg-[#eaf3ee] text-xs font-semibold text-[#12624a] cursor-pointer"
                            >
                              {contact.opted_out ? 'Resubscribe' : 'Opt out'}
                            </button>
                            <button
                              type="button"
                              disabled={bulkBusy}
                              onClick={() => void handleRemoveOne(contact)}
                              aria-label={`Remove ${contact.name}`}
                              className="min-h-[38px] min-w-[38px] rounded-lg border border-[#e2e8e4] bg-white hover:bg-[#fef2f2] text-[#b42318] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile touch list */}
            <div className="md:hidden divide-y divide-[#e2e8e4]">
              {visible.map((contact) => {
                const checked = selectedIds.includes(contact.id);
                return (
                  <div key={contact.id} className="py-3.5 flex items-start gap-3">
                    <label className="min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleOne(contact.id)}
                        aria-label={`Select ${contact.name}`}
                        className="w-5 h-5 accent-[#0b3d2e] rounded"
                      />
                    </label>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#14201b] truncate">
                          {contact.name}
                        </span>
                        <span
                          className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold shrink-0 ${
                            contact.opted_out
                              ? 'bg-[#f3d9d6] text-[#b42318]'
                              : 'bg-[#d6efe2] text-[#14653f]'
                          }`}
                        >
                          {contact.opted_out ? 'Opted out' : 'Subscribed'}
                        </span>
                      </div>
                      <div className="text-sm text-[#5f6d66] tabular-nums mt-0.5">
                        {contact.phone} · {contact.grp}
                      </div>

                      <div className="flex flex-wrap gap-2 mt-2.5">
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => void handleToggleOptOut(contact)}
                          className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#e2e8e4] bg-white text-xs font-semibold text-[#12624a] cursor-pointer"
                        >
                          {contact.opted_out ? 'Resubscribe' : 'Opt out'}
                        </button>
                        <button
                          type="button"
                          disabled={bulkBusy}
                          onClick={() => void handleRemoveOne(contact)}
                          className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-[#e2e8e4] bg-white text-xs font-semibold text-[#b42318] cursor-pointer"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
