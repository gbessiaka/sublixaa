// Affiché immédiatement pendant le chargement d'une page de l'espace connecté
export default function Loading() {
  return (
    <div className="animate-pulse space-y-6" aria-busy="true">
      <div className="space-y-2">
        <div className="h-8 w-64 rounded-xl bg-muted" />
        <div className="h-4 w-96 max-w-full rounded-lg bg-muted" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-32 rounded-3xl bg-muted" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="h-72 rounded-3xl bg-muted lg:col-span-2" />
        <div className="h-72 rounded-3xl bg-muted" />
      </div>
    </div>
  );
}
