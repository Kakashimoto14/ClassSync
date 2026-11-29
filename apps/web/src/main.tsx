import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { router } from './routes/router';
import { registerServiceWorker } from './lib/register-service-worker';
import './styles.css';
import './entrance.css';
import './calendar.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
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

registerServiceWorker();
