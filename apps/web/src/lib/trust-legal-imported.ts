import { createHash } from 'node:crypto';
import edition from './trust-legal-documents.json';

export type ImportedLegalKind = 'offer' | 'privacy';
type Block = { type: 'paragraph'; text: string } | { type: 'list'; items: string[] };
type Section = { heading: string; paragraphs: string[]; blocks: Block[] };

/** The prepared edition remains separate from the documents accepted at checkout. */
export function readPreparedTrustDocument(kind: ImportedLegalKind) {
  const source = edition.documents[kind];
  const sections: Section[] = [];
  for (const paragraph of source.paragraphs.slice(4)) {
    if (paragraph.style === 'Heading2') {
      sections.push({ heading: paragraph.text, paragraphs: [], blocks: [] });
      continue;
    }
    const section = sections.at(-1);
    if (!section) throw new Error('Legal source must start with a section heading');
    section.paragraphs.push(paragraph.text);
    if (paragraph.list) {
      const last = section.blocks.at(-1);
      if (last?.type === 'list') last.items.push(paragraph.text);
      else section.blocks.push({ type: 'list', items: [paragraph.text] });
    } else section.blocks.push({ type: 'paragraph', text: paragraph.text });
  }
  const document = { kind, path: '/legal/' + kind, version: edition.version,
    effectiveAt: edition.effectiveAt as string | null, title: source.paragraphs[0]!.text,
    preamble: source.paragraphs.slice(1, 4).map(paragraph => paragraph.text), sections };
  return { ...document, digest: createHash('sha256').update(JSON.stringify(document)).digest('hex') };
}

export function readPreparedTrustMetadata(kind: ImportedLegalKind) {
  const download = edition.documents[kind].download;
  return { sourceRevisionDate: edition.sourceRevisionDate, publicationDate: edition.publishedAt as string | null,
    download: { href: download.href, filename: download.filename,
      sizeLabel: `${Math.ceil(download.sizeBytes / 1024)} КБ` } };
}
