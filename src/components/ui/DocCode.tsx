/**
 * A Latin document code inside Persian text, e.g. a form number: kept left to right and on one
 * line, so a narrow screen never breaks it at a hyphen and reverses its halves.
 */
export function DocCode({ children }: { children: string }) {
  return (
    <bdi dir="ltr" className="whitespace-nowrap">
      {children}
    </bdi>
  );
}
