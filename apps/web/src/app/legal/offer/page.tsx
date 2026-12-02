import { TrustLegalDocument } from '../TrustLegalDocument';
import { SiteHeader } from '../../SiteHeader';
import { requestTheme } from '../../theme-server';
import { readTrustDocument } from '../../../lib/trust-legal-catalog';
import { readImportedTrustMetadata } from '../../../lib/trust-legal-imported';

export const metadata = { title: 'Публичная оферта — Суфлёр' };
export default async function Page() {
  const document = readTrustDocument('offer');
  const meta = readImportedTrustMetadata('offer');
  return <><SiteHeader theme={await requestTheme()} /><TrustLegalDocument kind="offer" displayTitle="Публичная оферта" document={document} download={meta.download} /></>;
}
