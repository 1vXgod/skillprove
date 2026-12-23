import Link from "next/link";
import { LanguageMenu, ThemeMenu } from "../shell/preference-menus";
import { Logo } from "../ui";

export type LegalBlock =
  | { kind: "text"; text: string }
  | { kind: "list"; items: string[] }
  | { kind: "email"; address: string }
  | { kind: "link"; href: string; label: string };

export type LegalSection = { id: string; title: string; blocks: LegalBlock[] };

const LINK = "break-all text-accent underline-offset-4 hover:underline";

/**
 * The frame of the public information pages (/privacy, /delete-account): the landing page's
 * header without its sign-in buttons, one readable column, and a footer. Rendered on the server
 * with no API calls, so it works signed out and without the API. The text comes from the
 * caller, already translated.
 */
export function LegalPage({ title, intro, updated, sections, related, footer }: { title: string; intro: string; updated: string; sections: LegalSection[]; related?: { href: string; label: string }; footer: string }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <header className="sticky top-0 z-[var(--sp-z-sticky)] border-b border-border/60 bg-surface/80 backdrop-blur-xl">
        <div className="mx-auto flex h-[var(--sp-header-height)] w-full max-w-[var(--sp-content-max-width)] items-center gap-2 px-4 sm:px-6">
          <Link href="/" className="rounded-md">
            <Logo size="sm" />
          </Link>
          <div className="ml-auto flex items-center gap-1">
            <LanguageMenu />
            <ThemeMenu />
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-4 py-12 sm:px-6 sm:py-16">
        <div className="flex flex-col gap-3">
          <h1 className="type-h1 text-foreground">{title}</h1>
          <p className="type-caption text-muted-foreground">{updated}</p>
          <p className="type-body-large text-muted-foreground">{intro}</p>
        </div>

        {sections.map((section) => (
          <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="flex flex-col gap-3 border-t border-border/60 pt-8">
            <h2 id={`${section.id}-title`} className="type-h3 text-foreground">
              {section.title}
            </h2>
            {section.blocks.map((block, index) => (
              <Block key={index} block={block} />
            ))}
          </section>
        ))}

        {related && (
          <p className="border-t border-border/60 pt-8 type-body">
            <Link href={related.href} className={LINK}>
              {related.label}
            </Link>
          </p>
        )}
      </main>

      <footer className="border-t border-border/60 bg-surface/60">
        <div className="mx-auto flex w-full max-w-[var(--sp-content-max-width)] items-center justify-between gap-4 px-4 py-6 sm:px-6">
          <Logo size="sm" />
          <p className="type-body-small text-muted-foreground">{footer}</p>
        </div>
      </footer>
    </div>
  );
}

function Block({ block }: { block: LegalBlock }) {
  switch (block.kind) {
    case "text":
      return <p className="type-body text-foreground">{block.text}</p>;
    case "list":
      return (
        <ul className="flex list-disc flex-col gap-2 pl-5 type-body text-foreground marker:text-muted-foreground">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );
    case "email":
      return (
        <p className="type-label">
          <a href={`mailto:${block.address}`} className={LINK}>
            {block.address}
          </a>
        </p>
      );
    case "link":
      return (
        <p className="type-body">
          <Link href={block.href} className={LINK}>
            {block.label}
          </Link>
        </p>
      );
  }
}
