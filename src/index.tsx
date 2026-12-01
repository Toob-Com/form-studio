import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ProjectProvider } from './context/ProjectContext';
import './i18n';
import './styles/app.css';

const root = ReactDOM.createRoot(document.getElementById('root') as HTMLElement);
root.render(
  <React.StrictMode>
    <ProjectProvider>
      <App />
    </ProjectProvider>
  </React.StrictMode>
);
