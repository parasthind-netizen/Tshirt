'use client';
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center px-6 text-center">
      <div>
        <h1>This page didn’t load</h1>
        <p className="mt-2 text-muted">Anything you already submitted is safe.</p>
        <button className="btn btn-primary mt-6" onClick={reset}>Try again</button>
      </div>
    </main>
  );
}
