import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RegistrationProblems } from './RegistrationProblems';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RegistrationProblems />
  </StrictMode>,
);
