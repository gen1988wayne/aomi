/** Shown instantly while a tab loads, so taps feel immediate. */
export default function Loading() {
  return (
    <div data-loading aria-busy="true" className="animate-pulse">
      <div className="mb-4 h-8 w-48 rounded-lg bg-soft" />
      <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,240px),1fr))]">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-28 rounded-[14px] bg-soft" />
        ))}
      </div>
    </div>
  );
}
