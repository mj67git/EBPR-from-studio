import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { PrintRenderView } from './PrintRenderView.tsx';
import { AuthProvider } from './auth/AuthContext.tsx';
import { AuthGate } from './auth/LoginScreen.tsx';
// Fonts are bundled (no Google Fonts request) so printing and server-side PDF work offline
import '@fontsource/vazirmatn/300.css';
import '@fontsource/vazirmatn/400.css';
import '@fontsource/vazirmatn/500.css';
import '@fontsource/vazirmatn/600.css';
import '@fontsource/vazirmatn/700.css';
import '@fontsource/vazirmatn/800.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import '@fontsource/jetbrains-mono/700.css';
import './index.css';

// `?render=pdf` is the chrome-less document view loaded by the server-side PDF renderer
const isPdfRender = new URLSearchParams(window.location.search).get('render') === 'pdf';

createRoot(document.getElementById('root')!).render(
  isPdfRender ? (
    <PrintRenderView />
  ) : (
    <AuthProvider>
      <AuthGate>
        <App />
      </AuthGate>
    </AuthProvider>
  )
);
