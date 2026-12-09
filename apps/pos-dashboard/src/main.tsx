import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.js';
import './globals.css';

// Legacy superadmin sessions could leave xSalonId=0. tenantGuard now rejects
// `/salones/0/...`; clean it before any page builds a request URL.
const storedSalonId = localStorage.getItem('xSalonId');
if (storedSalonId !== null && !/^[1-9]\d*$/.test(storedSalonId)) {
  localStorage.removeItem('xSalonId');
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
