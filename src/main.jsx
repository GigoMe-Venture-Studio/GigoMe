import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App.jsx';
import { AppErrorBoundary } from './components/ErrorBoundary.jsx';
import { initLang } from './lib/i18n.js';
// Schibsted Grotesk (body) and Poppins 500/600/700 (headings, nav, buttons,
// pay), served from our own site (no request to Google Fonts).
import '@fontsource-variable/schibsted-grotesk/wght.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import './styles/site.css';
import './styles/auth.css';
import './styles/header.css';
import './styles/jobs.css';
import './styles/examples.css';
import './styles/monogram.css';
import './styles/logos.css';
import './styles/home.css';
import './styles/feedback.css';
import './styles/account.css';
import './styles/employer.css';
import './styles/admin.css';
import './styles/error.css';
import './styles/legal.css';
import './styles/signup.css';
import './styles/info.css';
import './styles/preferences.css';

// The remembered language first (Italian is a separate download), then the site.
initLang().finally(() => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <BrowserRouter>
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      </BrowserRouter>
    </StrictMode>
  );
});
