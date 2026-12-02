import { TrustLegalDocument } from '../TrustLegalDocument';
import { SiteHeader } from '../../SiteHeader';
import { requestTheme } from '../../theme-server';
import { readTrustDocument } from '../../../lib/trust-legal-catalog';
import { readPreparedTrustDocument, readPreparedTrustMetadata } from '../../../lib/trust-legal-imported';

export const metadata = { title: readTrustDocument('privacy').title + ' — Суфлёр' };
export default async function Page() {
  const prepared = readPreparedTrustDocument('privacy');
  const meta = readPreparedTrustMetadata('privacy');
  return <><SiteHeader theme={await requestTheme()} /><TrustLegalDocument kind="privacy" displayTitle="Политика конфиденциальности" document={prepared} download={meta.download} publicationDate={meta.publicationDate ?? undefined} /></>;
}
