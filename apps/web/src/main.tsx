import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/index.css';

function App(): React.JSX.Element {
  return <main className="p-4 text-text">Exit_Pass</main>;
}

const root = document.getElementById('root');
if (root === null) {
  throw new Error('Root element #root not found');
}
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
