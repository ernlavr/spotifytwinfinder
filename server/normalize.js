// Text normalization so "Düsseldorf", "dusseldorf" and "DÜSSELDORF " compare equal.

export function normalizeName(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // strip diacritics / combining marks
    .normalize('NFC')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ') // punctuation -> space (keeps non-latin scripts)
    .trim()
    .replace(/^the /, '')
    .replace(/\s+/g, ' ');
}
