import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { UpdateNotifier } from './components/UpdateNotifier';
import './index.css';

if ('serviceWorker' in navigator) {
  let notified = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || notified) return;
    notified = true;
    window.dispatchEvent(new CustomEvent('insurehub:update-available'));
  });
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((reg) => {
      reg.update().catch(() => {});
    });
  }).catch(() => {});
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <UpdateNotifier />
  </React.StrictMode>
);
