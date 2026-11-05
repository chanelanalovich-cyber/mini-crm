import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// SPA на Vercel: deep-links типа /tasks/:id обязаны отдавать index.html —
// это же правило продублировано в vercel.json
export default defineConfig({
  plugins: [react()],
});
