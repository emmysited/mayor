/**
 * Normalizes phone numbers into international format defaulting to Uganda (+256).
 */
export function normalizeUgandaPhone(raw: string): string {
  const cleaned = String(raw || '').trim().replace(/[^\d+]/g, '');
  if (!cleaned) return '';

  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1).replace(/\D/g, '');
    return digits ? `+${digits}` : '';
  }

  const digits = cleaned.replace(/\D/g, '');
  if (digits.startsWith('00')) {
    return `+${digits.slice(2)}`;
  }
  if (digits.startsWith('256')) {
    return `+${digits}`;
  }
  if (digits.startsWith('0')) {
    return `+256${digits.slice(1)}`;
  }
  if (digits.length === 9 && /^[347]/.test(digits)) {
    return `+256${digits}`;
  }
  return `+256${digits}`;
}

export function isValidInternationalPhone(phone: string): boolean {
  const normalized = normalizeUgandaPhone(phone);
  return /^\+\d{9,15}$/.test(normalized);
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}
