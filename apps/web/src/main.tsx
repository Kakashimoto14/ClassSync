import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { router } from './routes/router';
import { registerServiceWorker } from './lib/register-service-worker';
import './styles.css';
import './entrance.css';
import './calendar.css';

// One "Pause motion" choice for the overview, sign-in and every workspace.
try {
  if (localStorage.getItem('classsync.landing-motion') === 'paused')
    document.documentElement.dataset.motion = 'paused';
} catch {
  // Storage can be blocked; motion then follows the device setting alone.
}

const queryClient = new QueryClient({
  // Cached tabs stay available for 15 minutes, so a revisit paints at once and refreshes behind.
  defaultOptions: { queries: { retry: 1, staleTime: 30_000, gcTime: 900_000 } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
import './ux-workflows.css';
import './class-session.css';
import './operational-ui.css';

import './components/layout/app-shell.css';
import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './workspace-elevation.css';

registerServiceWorker();
