import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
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

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
