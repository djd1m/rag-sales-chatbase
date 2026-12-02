import { readTrustDocument, listTrustDocumentLinks, type TrustDocumentKind } from '../../lib/trust-legal-catalog';
import { LegalPrintButton } from './LegalPrintButton';
import styles from './trust-legal-document.module.css';

type LegalSection = {
  heading: string;
  paragraphs: readonly string[];
  blocks?: readonly (
    | { type: 'paragraph'; text: string }
    | { type: 'list'; items: readonly string[] }
  )[];
};

type TrustLegalDocumentProps = {
  kind: TrustDocumentKind;
  displayTitle?: string;
  document?: { title: string; version: string; effectiveAt: string | null; sections: readonly LegalSection[]; preamble?: readonly string[] };
  download?: { href: string; filename: string; sizeLabel?: string };
  sourceRevisionDate?: string;
  publicationDate?: string;
};

const dateFormatter = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeZone: 'UTC' });

function DocumentDate({ value }: { value: string }) {
  return <time dateTime={value}>{dateFormatter.format(new Date(value))}</time>;
}

function LegalText({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s]+|[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,})/g).map((part, index) => {
    if (!/^(https?:\/\/|[\w.+-]+@)/.test(part)) return part;
    const address = part.replace(/[.,;:!?)]*$/, '');
    const href = address.includes('://') ? address : 'mailto:' + address;
    return <span key={index}><a href={href}>{address}</a>{part.slice(address.length)}</span>;
  })}</>;
}

function Contents({ sections }: { sections: readonly LegalSection[] }) {
  return <ol className={styles.contentsList}>
    {sections.map((section, index) => <li key={`${index}-${section.heading}`}>
      <a href={`#section-${index + 1}`}>{section.heading}</a>
    </li>)}
  </ol>;
}

export function TrustLegalDocument({ kind, displayTitle, document: suppliedDocument, download, sourceRevisionDate, publicationDate }: TrustLegalDocumentProps) {
  const document = suppliedDocument ?? readTrustDocument(kind);
  const sections: readonly LegalSection[] = document.sections;
  const otherDocuments = listTrustDocumentLinks().filter(item => item.kind !== kind);

  return <main className={styles.document}>
    <nav className={styles.breadcrumb} aria-label="Путь к документу">
      <a href="/">На главную</a>
    </nav>

    <div className={styles.layout}>
      <aside className={styles.desktopContents}>
        <nav aria-label="Содержание документа">
          <p className={styles.contentsTitle}>Содержание</p>
          <Contents sections={sections} />
          <a className={styles.backToTop} href="#document-title">К началу документа</a>
        </nav>
      </aside>

      <article className={styles.article} aria-labelledby="document-title">
        <header className={styles.documentHeader}>
          <h1 id="document-title" tabIndex={-1}>{displayTitle ?? document.title}</h1>
          {displayTitle && <p className={styles.fullTitle}>{document.title}</p>}
          <p className={styles.edition}>Редакция {document.version}</p>
          <dl className={styles.metadata}>
            {sourceRevisionDate && <div>
              <dt>Дата редакции</dt>
              <dd><DocumentDate value={sourceRevisionDate} /></dd>
            </div>}
            {publicationDate && <div>
              <dt>Опубликовано</dt>
              <dd><DocumentDate value={publicationDate} /></dd>
            </div>}
            {document.effectiveAt && <div>
              <dt>Действует с</dt>
              <dd><DocumentDate value={document.effectiveAt} /></dd>
            </div>}
          </dl>
          {!document.effectiveAt && <p className="notice" role="note">Подготовленная редакция. Дата вступления в силу ещё не утверждена.</p>}
          {'preamble' in document && document.preamble?.map((text, index) => <p className={styles.edition} key={index}><LegalText text={text} /></p>)}
          <div className={styles.actions}>
            {download && <a className="button secondary" href={download.href} download={download.filename}>
              Скачать DOCX{download.sizeLabel && <span className={styles.fileSize}> · {download.sizeLabel}</span>}
            </a>}
            <LegalPrintButton />
          </div>
        </header>

        <details className={styles.mobileContents}>
          <summary>Содержание документа</summary>
          <nav aria-label="Содержание документа">
            <Contents sections={sections} />
          </nav>
        </details>

        <div className={styles.body}>
          {sections.map((section, sectionIndex) => <section key={`${sectionIndex}-${section.heading}`}>
            <h2 id={`section-${sectionIndex + 1}`} tabIndex={-1}>{section.heading}</h2>
            {section.blocks
              ? section.blocks.map((block, blockIndex) => block.type === 'list'
                ? <ul key={blockIndex}>{block.items.map((item, itemIndex) => <li key={itemIndex}><LegalText text={item} /></li>)}</ul>
                : <p key={blockIndex}><LegalText text={block.text} /></p>)
              : section.paragraphs.map((paragraph, paragraphIndex) => <p key={paragraphIndex}><LegalText text={paragraph} /></p>)}
          </section>)}
        </div>

        <footer className={styles.documentFooter}>
          <p className={styles.support}>Есть вопрос по документу? <a href="/support">Связаться с поддержкой</a></p>
          <nav aria-label="Другие документы сервиса">
            <h2>Другие документы</h2>
            <ul className={styles.relatedLinks}>
              {otherDocuments.map(item => <li key={item.kind}><a href={item.path}>{item.title}</a></li>)}
            </ul>
          </nav>
        </footer>
      </article>
    </div>
  </main>;
}
