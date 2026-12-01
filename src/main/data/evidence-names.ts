function portableName(originalName: string, type: string, suffix = ''): string {
  let stem = originalName.normalize('NFC');
  if (stem.toLowerCase().endsWith(`.${type}`)) stem = stem.slice(0, -type.length - 1);
  stem = stem.replace(/[<>:"/\\|?*]|\p{Cc}|\p{Cf}/gu, '_').replace(/^[. ]+|[. ]+$/gu, '');
  if (!stem) stem = 'evidence';
  const device = stem.normalize('NFKC').split('.')[0].trim();
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]|CONIN\$|CONOUT\$|CLOCK\$)$/iu.test(device)) stem = `_${stem}`;
  const budget = 180 - Buffer.byteLength(`${suffix}.${type}`);
  let bounded = '';
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(stem)) {
    if (Buffer.byteLength(bounded + segment) > budget) break;
    bounded += segment;
  }
  return `${bounded.replace(/[. ]+$/gu, '') || 'evidence'}${suffix}.${type}`;
}

export function assignEvidenceName(originalName: string, type: string, occupied: ReadonlySet<string>): string {
  const name = portableName(originalName, type);
  if (!occupied.has(name.toLowerCase())) return name;
  for (let number = 2; Number.isSafeInteger(number); number++) {
    const candidate = portableName(originalName, type, ` (${number})`);
    if (!occupied.has(candidate.toLowerCase())) return candidate;
  }
  throw new Error('No unique evidence filename is available. Existing evidence has not been replaced.');
}

export function validateEvidenceNames(entries: Iterable<{ packageId: string; originalName: string; type: string }>) {
  const years = new Map<string, Set<string>>();
  for (const entry of entries) {
    const names = years.get(entry.packageId) ?? new Set<string>();
    if (assignEvidenceName(entry.originalName, entry.type, names) !== entry.originalName) {
      throw new Error('An assigned evidence filename is unsafe or duplicates another filename in its year. Preserve the dataset and repair the evidence names before retrying; no evidence was omitted.');
    }
    names.add(entry.originalName.toLowerCase());
    years.set(entry.packageId, names);
  }
}
