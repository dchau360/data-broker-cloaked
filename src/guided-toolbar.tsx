import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { GuidedToolbar } from './components/guided/GuidedToolbar';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GuidedToolbar />
  </StrictMode>,
);
