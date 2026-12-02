import { TrustLegalDocument } from '../TrustLegalDocument';
import { SiteHeader } from '../../SiteHeader';
import { requestTheme } from '../../theme-server';
import { readTrustDocument } from '../../../lib/trust-legal-catalog';
import { readImportedTrustMetadata } from '../../../lib/trust-legal-imported';

export const metadata = { title: 'Политика конфиденциальности — Суфлёр' };
export default async function Page() {
  const document = readTrustDocument('privacy');
  const meta = readImportedTrustMetadata('privacy');
  return <><SiteHeader theme={await requestTheme()} /><TrustLegalDocument kind="privacy" displayTitle="Политика конфиденциальности" document={document} download={meta.download} /></>;
}
