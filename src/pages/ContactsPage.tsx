import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Loader2, Trash2, Upload, UserPlus } from 'lucide-react';
import type { Contact } from '../types';
import { isValidInternationalPhone, normalizeUgandaPhone } from '../lib/phone';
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
    const cleanName = name.trim();
    const normalizedPhone = normalizeUgandaPhone(phone);
    const cleanGroup = grp.trim() || 'General';

    if (!cleanName) {
      onToast('error', 'Enter a contact name.');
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

  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setImporting(true);
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/);
      const existingPhones = new Set(contacts.map((c) => c.phone));
      const toInsert: Array<{ name: string; phone: string; grp: string; opted_out: boolean }> = [];

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        const parts = line
          .split(/[,;\t]/)
          .map((part) => part.trim().replace(/^["']|["']$/g, ''));

        if (parts.length < 2) continue;

        // Skip common header rows
        if (
          parts[0].toLowerCase() === 'name' &&
          parts[1].toLowerCase().includes('phone')
        ) {
          continue;
        }

        const rowName = parts[0];
        const rowPhone = normalizeUgandaPhone(parts[1]);
        const rowGroup = parts[2] || 'Imported';

        if (!rowName || !isValidInternationalPhone(rowPhone)) continue;
        if (existingPhones.has(rowPhone)) continue;

        existingPhones.add(rowPhone);
        toInsert.push({
          name: rowName,
          phone: rowPhone,
          grp: rowGroup,
          opted_out: false,
        });
      }

      if (toInsert.length === 0) {
        onToast('info', 'No new valid contacts found. Format: name, phone, group');
        return;
      }

      const supabase = await getSupabase();
      const { error } = await supabase.from('contacts').insert(toInsert);
      if (error) throw new Error(error.message);

      await onContactsUpdated();
      onToast('success', `${toInsert.length} contacts imported.`);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Could not import this file.',
      );
    } finally {
      setImporting(false);
      e.target.value = '';
    }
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
            Community phone numbers saved in international format (+256).
          </p>
        </div>

        <div>
          <input
            ref={importInputRef}
            type="file"
            accept=".csv,.txt"
            onChange={handleImportFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            disabled={importing}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#e2e8e4] bg-white hover:bg-[#eaf3ee] text-[#12624a] font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {importing ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="w-4 h-4" aria-hidden="true" />
            )}
            Import list
          </button>
        </div>
      </div>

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
              ? 'No contacts yet. Add one above or import a CSV/TXT list (name, phone, group).'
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
