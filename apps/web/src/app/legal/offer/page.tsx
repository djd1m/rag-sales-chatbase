import { TrustLegalDocument } from '../TrustLegalDocument';
import { SiteHeader } from '../../SiteHeader';
import { requestTheme } from '../../theme-server';
import { readTrustDocument } from '../../../lib/trust-legal-catalog';
import { readPreparedTrustDocument, readPreparedTrustMetadata } from '../../../lib/trust-legal-imported';

export const metadata = { title: readTrustDocument('offer').title + ' — Суфлёр' };
export default async function Page() {
  const prepared = readPreparedTrustDocument('offer');
  const meta = readPreparedTrustMetadata('offer');
  return <><SiteHeader theme={await requestTheme()} /><TrustLegalDocument kind="offer" displayTitle="Публичная оферта" document={prepared} download={meta.download} publicationDate={meta.publicationDate ?? undefined} /></>;
}
