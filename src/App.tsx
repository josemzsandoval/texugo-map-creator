import { lazy, Suspense } from 'react';

import { Spinner } from '@/components/ui/Spinner';
import { HomePage } from '@/features/home/HomePage';
import { useRoute } from '@/router';

// The editor carries MapLibre and deck.gl: load it only when it is opened.
const ComposerPage = lazy(() =>
  import('@/features/composer/ComposerPage').then((m) => ({ default: m.ComposerPage })),
);

export function App() {
  const route = useRoute();
  if (route === 'home') return <HomePage />;
  return (
    <Suspense
      fallback={
        <div className="flex h-dvh items-center justify-center bg-sunken text-fg-subtle">
          <Spinner className="h-8 w-8" />
        </div>
      }
    >
      <ComposerPage />
    </Suspense>
  );
}
