import Link from "next/link";
import { cn } from "../../lib/cn";

/** A quiet "Privacy policy" link to the public /privacy page, for footers and below forms. The caller translates the label. */
export function PrivacyLink({ label, className }: { label: string; className?: string }) {
  return (
    <Link href="/privacy" className={cn("type-body-small text-muted-foreground underline-offset-4 hover:text-foreground hover:underline", className)}>
      {label}
    </Link>
  );
}
