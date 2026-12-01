/**
 * AOMI mark: an "A" whose crossbar is the rim of a bowl (food + POS in one shape).
 * Pure SVG so it works offline, prints, and scales for icons.
 */
export function AomiMark({ className = "size-8", title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} role={title ? "img" : undefined} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <rect width="32" height="32" rx="9" fill="var(--brand, #e2582b)" />
      <path d="M10.2 16.5 16 6.2l5.8 10.3" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M5.8 16.5h20.4a10.2 9.2 0 0 1-20.4 0Z" fill="#fff" />
    </svg>
  );
}

/** Mark + "AOMI" wordmark; `product` adds the product name in brand colour (e.g. "Eats"). */
export function AomiWordmark({ product, className = "" }: { product?: string; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-extrabold tracking-tight whitespace-nowrap ${className}`}>
      <AomiMark className="size-[30px] shrink-0" />
      <span>
        AOMI
        {product && (
          <>
            {" "}
            <span className="font-bold text-brand">{product}</span>
          </>
        )}
      </span>
    </span>
  );
}
