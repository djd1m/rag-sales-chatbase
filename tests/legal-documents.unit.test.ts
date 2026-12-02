import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import source from '../docs/legal/2026-12-02.0/source-paragraphs.json';
import replacements from '../docs/legal/2026-12-02.0/approved-replacements.json';
import edition from '../apps/web/src/lib/trust-legal-documents.json';
import { readPreparedTrustDocument, readPreparedTrustMetadata } from '../apps/web/src/lib/trust-legal-imported';
import { readTrustDocument } from '../apps/web/src/lib/trust-legal-catalog';
import { TrustLegalDocument } from '../apps/web/src/app/legal/TrustLegalDocument';

const cases = [
  { kind: 'offer', paragraphs: 74, headings: 14, listItems: 5, lists: 1, edits: 3,
    originalSha: 'eecc20197269ec3066b6f8a14768afa1bc1a1a843ef7af54f4027c5965d683cf' },
  { kind: 'privacy', paragraphs: 85, headings: 12, listItems: 22, lists: 4, edits: 4,
    originalSha: 'b310aefa05511e1864158c42da5befdf7f64863ac1cf018a5f3e1d3e91f8188a' },
] as const;

// React SSR escapes text before inserting it into HTML. Strip only emitted tags,
// then decode entities; decoding first could mistake literal legal text for markup.
function textContent(markup: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return markup.replace(/<[^>]*>/g, '').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (whole, entity: string) => {
    if (entity.startsWith('#')) return String.fromCodePoint(entity[1]?.toLowerCase() === 'x'
      ? Number.parseInt(entity.slice(2), 16) : Number.parseInt(entity.slice(1), 10));
    return entities[entity.toLowerCase()] ?? whole;
  });
}

function blocks(markup: string): string[] {
  return [...markup.matchAll(/<(h1|h2|p|li)\b[^>]*>([\s\S]*?)<\/\1>/g)].map(match => textContent(match[2]!));
}

function renderPrepared(kind: 'offer' | 'privacy'): string {
  const metadata = readPreparedTrustMetadata(kind);
  return renderToStaticMarkup(createElement(TrustLegalDocument, {
    kind, document: readPreparedTrustDocument(kind), ...metadata,
    publicationDate: metadata.publicationDate ?? undefined,
  }));
}

describe('supplied legal documents: text fidelity and inactive edition', () => {
  it('records all 159 original paragraphs and exactly seven approved edits', () => {
    expect(source.offer.paragraphs.length + source.privacy.paragraphs.length).toBe(159);
    expect(replacements).toHaveLength(7);
    expect(new Set(replacements.map(edit => `${edit.document}:${edit.index}`)).size).toBe(7);
    expect(replacements.every(edit => ['offer', 'privacy'].includes(edit.document) && edit.reason.length > 0)).toBe(true);
  });

  for (const fixture of cases) {
    const { kind } = fixture;

    it(`${kind}: changes only the approved text and preserves every paragraph, heading and list item`, () => {
      const original = source[kind].paragraphs;
      const edits = replacements.filter(edit => edit.document === kind);
      expect(source[kind].sha256).toBe(fixture.originalSha);
      expect(original).toHaveLength(fixture.paragraphs);
      expect(edits).toHaveLength(fixture.edits);
      for (const edit of edits) {
        expect(original[edit.index]?.text, `source paragraph ${edit.index}`).toBe(edit.old);
        expect(edit.new).not.toBe(edit.old);
      }
      const approved = original.map((paragraph, index) => {
        const edit = edits.find(item => item.index === index);
        return { ...paragraph, text: edit?.new ?? paragraph.text };
      });
      expect(edition.documents[kind].paragraphs).toEqual(approved);
      expect(approved.filter(paragraph => paragraph.style === 'Heading2')).toHaveLength(fixture.headings);
      expect(approved.filter(paragraph => paragraph.list)).toHaveLength(fixture.listItems);
      expect(approved.some(paragraph => /[\[\]]/.test(paragraph.text))).toBe(false);
    });

    it(`${kind}: the downloaded DOCX has the recorded bytes, size and stable local address`, () => {
      const { download } = edition.documents[kind];
      expect(download.href).toBe(`/legal/${edition.version}/sufler-${kind}.docx`);
      expect(download.filename).toBe(`sufler-${kind}.docx`);
      const bytes = readFileSync(resolve('apps/web/public', download.href.slice(1)));
      expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
      expect(bytes.length).toBe(download.sizeBytes);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(download.sha256);
    });

    it(`${kind}: SSR displays the complete supplied document in order with semantic lists and usable links`, () => {
      const markup = renderPrepared(kind);
      const header = markup.match(/<article\b[^>]*>[\s\S]*?<header\b[^>]*>([\s\S]*?)<\/header>/)?.[1];
      expect(header).toBeDefined();
      const paragraphs = edition.documents[kind].paragraphs;
      const preamble = new Set(paragraphs.slice(0, 4).map(paragraph => paragraph.text));
      const rendered = blocks(header!).filter(text => preamble.has(text));
      const sections = [...markup.matchAll(/<section\b[^>]*>([\s\S]*?)<\/section>/g)].map(match => match[1]!);
      expect(sections).toHaveLength(fixture.headings);
      for (const section of sections) rendered.push(...blocks(section));
      expect(rendered).toEqual(paragraphs.map(paragraph => paragraph.text));

      const lists = sections.flatMap(section => [...section.matchAll(/<ul\b[^>]*>([\s\S]*?)<\/ul>/g)]);
      expect(lists).toHaveLength(fixture.lists);
      const listItems = lists.flatMap(list => [...list[1]!.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)]);
      expect(listItems.map(item => textContent(item[1]!))).toEqual(paragraphs.filter(paragraph => paragraph.list).map(paragraph => paragraph.text));

      const hrefs = [...markup.matchAll(/\bhref="([^"]*)"/g)].map(match => textContent(match[1]!));
      expect(hrefs).toContain(edition.documents[kind].download.href);
      expect(hrefs).toContain('mailto:vs.solod@yandex.ru');
      expect(hrefs).toContain('https://t.me/vssolodovnikov');
      for (const href of hrefs) {
        expect(href).not.toMatch(/^(?:javascript:|data:|\/\/)/i);
        const url = new URL(href, 'https://legal-render.invalid');
        expect(['https:', 'mailto:']).toContain(url.protocol);
        expect(url.username + url.password).toBe('');
        if (href.startsWith('#')) expect(markup).toContain(`id="${href.slice(1)}"`);
      }
    });
  }

  it('keeps the prepared edition inactive and does not replace the currently accepted offer or privacy policy', () => {
    expect(edition.effectiveAt).toBeNull();
    expect(edition.publishedAt).toBeNull();
    for (const { kind } of cases) {
      const accepted = readTrustDocument(kind);
      expect(accepted.version).toBe('2026-11-25.1');
      expect(accepted.effectiveAt).toBe('2026-11-25');
      expect(readPreparedTrustDocument(kind).effectiveAt).toBeNull();
      expect(readPreparedTrustDocument(kind).version).not.toBe(accepted.version);
      const prepared = renderPrepared(kind);
      expect(prepared).toContain('Подготовленная редакция. Дата вступления в силу ещё не утверждена.');
      expect(prepared).not.toContain('<dt>Действует с</dt>');
      expect(prepared).not.toContain('<dt>Опубликовано</dt>');
      expect(readTrustDocument(kind)).toEqual(accepted);
      const active = renderToStaticMarkup(createElement(TrustLegalDocument, { kind }));
      expect(active).toContain('Редакция 2026-11-25.1');
      expect(active).not.toContain('Подготовленная редакция.');
      expect(active).not.toContain(`/legal/${edition.version}/`);
    }
  });

  it('escapes markup in document text and links only supported contact schemes', () => {
    const unsafe = '<img src=x onerror=alert(1)> javascript:alert(1) data:text/html,<script>alert(1)</script>';
    const text = `${unsafe} https://sufler.site/pricing?from=terms&view=full. vs.solod@yandex.ru`;
    const markup = renderToStaticMarkup(createElement(TrustLegalDocument, {
      kind: 'offer', document: { title: 'Проверка', version: 'test', effectiveAt: null,
        sections: [{ heading: 'Контакты', paragraphs: [text] }] },
    }));
    expect(markup).not.toMatch(/<(?:img|script)\b/i);
    expect(markup).not.toMatch(/href="(?:javascript|data):/i);
    expect(markup).toContain('&lt;img');
    expect(textContent(markup)).toContain(text);
    expect(markup).toContain('href="https://sufler.site/pricing?from=terms&amp;view=full"');
    expect(markup).toContain('href="mailto:vs.solod@yandex.ru"');
  });
});
