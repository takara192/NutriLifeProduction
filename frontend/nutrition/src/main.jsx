import { NutriConfirmationHost } from "../../web/src/nutri-controls";
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './index.css';
import './App.css';
import './DiaryPage.css';
import './MealAiPage.css';
import App from './App.jsx';
import MealAiPage from './MealAiPage.jsx';
import DiaryPage from './DiaryPage.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/meal-ai" element={<MealAiPage />} />
        <Route path="/diary" element={<DiaryPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <NutriConfirmationHost />
    </BrowserRouter>
  </StrictMode>,
);
