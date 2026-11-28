import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

try {
  const nativeFetch = window.fetch?.bind(window);
  let activeFetch = nativeFetch;
  Object.defineProperty(window, 'fetch', {
    configurable: true,
    enumerable: true,
    get() {
      return activeFetch;
    },
    set(nextFetch) {
      if (typeof nextFetch === 'function') {
        activeFetch = nextFetch;
      }
    },
  });
} catch {
  // Ignore if already locked by environment
}

createRoot(document.getElementById('root')!).render(<App />);
