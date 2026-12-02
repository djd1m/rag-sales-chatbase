'use client';

export function LegalPrintButton() {
  return <button className="secondary" type="button" onClick={() => window.print()}>Распечатать</button>;
}
