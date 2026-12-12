import Link from "next/link";

/** Shared layout for the 404 and error pages: AOMI mark, title, message, actions. */
export function ErrorScreen({ icon, title, body, children }: { icon: string; title: string; body: string; children: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <div className="card w-full max-w-md p-8 text-center">
        <div className="text-5xl" aria-hidden>{icon}</div>
        <h1 className="mt-4 text-2xl font-extrabold">{title}</h1>
        <p className="mt-2 text-sm text-muted">{body}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">{children}</div>
        <Link href="/" className="mt-8 inline-block text-xs font-bold text-muted">AOMI</Link>
      </div>
    </main>
  );
}
