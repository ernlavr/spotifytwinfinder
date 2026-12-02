// Text normalization so "Beyoncé", "beyonce" and "BEYONCÉ " all count as the same artist.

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

// Track titles often carry noise: "(feat. X)", "- 2011 Remaster", "[Live]".
export function normalizeTitle(value) {
  const cleaned = String(value ?? '')
    .replace(/\s*[([](feat|ft|with|prod)\.?\s[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+.*(remaster|version|edit|mix|live|mono|stereo).*$/i, '')
    .replace(/\s*[([][^)\]]*(remaster|version|edit|live)[^)\]]*[)\]]/gi, '');
  return normalizeName(cleaned);
}

// Only the first credited artist is used when matching tracks.
export function primaryArtist(value) {
  const first = String(value ?? '').split(/,|&| x | feat\.? | ft\.? | with /i)[0];
  return normalizeName(first);
}
