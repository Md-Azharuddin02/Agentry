import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import App from './App';
import '@fontsource-variable/geist/index.css';
import '@fontsource-variable/geist-mono/index.css';
import './tokens.css';
import './styles.css';
import './components/ui/ui.css';
import './pages/pages.css';
import './components/automation/automation.css';
import './components/dashboard/dashboard.css';
import './components/settings/settings.css';
import './components/streamer/streamer.css';

const root = document.getElementById('root');
if (!root) throw new Error('index.html is missing #root');

// This kind of router can hold a page that has unsaved changes. The routes themselves are in App.
const router = createBrowserRouter([{ path: '*', element: <App /> }]);

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
