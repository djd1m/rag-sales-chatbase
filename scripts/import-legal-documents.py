#!/usr/bin/env python3
"""Import reviewed DOCX editions; preserve paragraphs/lists and record every edit.

Run with the private source directory and the explicitly chosen effective date.
Only the XML text nodes named in replacements are changed in the downloadable
copy. Source metadata and revision dates are kept distinct from publication.
"""
import argparse
import hashlib
from io import BytesIO
import json
import re
from pathlib import Path
import xml.etree.ElementTree as ET
from zipfile import ZipFile

W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
ROOT = Path(__file__).resolve().parents[1]


def paragraphs(xml):
    tree = ET.fromstring(xml)
    result = []
    for element in tree.findall(f'{W}body/{W}p'):
        text = ''.join(node.text or '' for node in element.iter(f'{W}t'))
        if not text:
            continue
        style = element.find(f'{W}pPr/{W}pStyle')
        num = element.find(f'{W}pPr/{W}numPr')
        result.append((element, {'text': text, 'style': style.get(f'{W}val') if style is not None else None,
                                 'list': num is not None}))
    return tree, result


def word_xml(tree, original):
    # Word's mc:Ignorable refers to namespace prefixes that ElementTree would
    # otherwise drop if no element uses them. Keep those declarations intact.
    namespaces = dict(item for _, item in ET.iterparse(BytesIO(original), events=('start-ns',)))
    for prefix, uri in namespaces.items():
        ET.register_namespace(prefix, uri)
    serialized = ET.tostring(tree, encoding='unicode')
    for prefix, uri in namespaces.items():
        name = 'xmlns:' + prefix if prefix else 'xmlns'
        if not re.search(r'\b' + re.escape(name) + r'=', serialized):
            tree.set(name, uri)
    return ET.tostring(tree, encoding='utf-8', xml_declaration=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('--published', required=True)
    publication = parser.add_mutually_exclusive_group(required=True)
    publication.add_argument('--effective')
    publication.add_argument('--draft', action='store_true', help='Prepare a review edition without assigning an effective date')
    parser.add_argument('--version', required=True)
    args = parser.parse_args()
    # Validate ISO dates before putting them in either document metadata or URLs.
    from datetime import date
    date.fromisoformat(args.published)
    if args.effective:
        date.fromisoformat(args.effective)
    if not args.version.startswith(args.published + '.') or not args.version.replace('.', '').replace('-', '').isdigit():
        raise ValueError('Version must be publication-date.number')
    replacements = json.loads((args.source / 'approved-replacements.json').read_text())
    output = ROOT / 'apps/web/public/legal' / args.version
    provenance = ROOT / 'docs/legal' / args.version
    if output.exists() or provenance.exists():
        raise ValueError('Edition already exists. Use a new version; published files are immutable.')
    output.mkdir(parents=True)
    provenance.mkdir(parents=True)
    documents, sources = {}, {}
    for kind in ('offer', 'privacy'):
        source = args.source / (kind + '.docx')
        source_bytes = source.read_bytes()
        with ZipFile(source) as archive:
            original_xml = archive.read('word/document.xml')
            tree, entries = paragraphs(original_xml)
            original = [dict(value) for _, value in entries]
            for edit in [r for r in replacements if r['document'] == kind]:
                element, value = entries[edit['index']]
                if value['text'] != edit['old']:
                    raise ValueError(f'Source changed: {kind} paragraph {edit["index"]}')
                nodes = list(element.iter(f'{W}t'))
                nodes[0].text = edit['new']
                for node in nodes[1:]:
                    node.text = ''
                value['text'] = edit['new']
            final = [value for _, value in entries]
            if any('[' in item['text'] or ']' in item['text'] for item in final):
                raise ValueError(f'Unresolved editorial placeholders: {kind}')
            filename = f'sufler-{kind}.docx'
            target = output / filename
            with ZipFile(target, 'w') as updated:
                for item in archive.infolist():
                    content = word_xml(tree, original_xml) if item.filename == 'word/document.xml' else archive.read(item.filename)
                    updated.writestr(item, content)
        with ZipFile(target) as verify:
            _, check = paragraphs(verify.read('word/document.xml'))
            if [value for _, value in check] != final:
                raise ValueError('Generated DOCX differs from HTML data')
        documents[kind] = {'paragraphs': final, 'download': {
            'href': f'/legal/{args.version}/{filename}', 'filename': filename,
            'sizeBytes': target.stat().st_size, 'sha256': hashlib.sha256(target.read_bytes()).hexdigest()}}
        sources[kind] = {'sha256': hashlib.sha256(source_bytes).hexdigest(), 'paragraphs': original}
    data = {'version': args.version, 'sourceRevisionDate': '2026-12-01',
            'preparedAt': args.published, 'publishedAt': None if args.draft else args.published,
            'effectiveAt': args.effective, 'documents': documents}
    (ROOT / 'apps/web/src/lib/trust-legal-documents.json').write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
    (provenance / 'source-paragraphs.json').write_text(json.dumps(sources, ensure_ascii=False, indent=2) + '\n')
    (provenance / 'approved-replacements.json').write_text(json.dumps(replacements, ensure_ascii=False, indent=2) + '\n')
    print(f'Imported {len(documents)} reviewed documents, edition {args.version}. DOCX and HTML paragraphs match.')


if __name__ == '__main__':
    main()
