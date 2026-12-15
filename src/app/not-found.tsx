import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <h1>We can’t find that page</h1>
        <p className="mt-2 text-muted">It may have moved, or it isn’t yours to open.</p>
        <Link href="/" className="btn btn-primary mt-6">Go home</Link>
      </div>
    </main>
  );
}
