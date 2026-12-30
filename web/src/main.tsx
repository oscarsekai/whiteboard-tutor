import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/iansui/400.css';
import '../../player/player.css';
import './styles.css';
import { router } from './routes.tsx';

// server 就在這台電腦上：電腦沒有網路時照樣送，不等瀏覽器說連上網了
const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, networkMode: 'always' }, mutations: { networkMode: 'always' } } });
const root = document.getElementById('app');
if (root) createRoot(root).render(<StrictMode><QueryClientProvider client={queryClient}><RouterProvider router={router} /></QueryClientProvider></StrictMode>);
