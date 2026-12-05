/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
    plugins: [react()],
    server: {
        port: 3000,
        open: true,
    },
    preview: {
        port: 3000,
    },
    build: {
        outDir: 'build',
        // three alone is ~700kB minified, a single bundle above the default warning limit is expected
        chunkSizeWarningLimit: 2000,
    },
    test: {
        globals: true,
        environment: 'node',
        include: ['src/**/*.{test,spec}.{ts,tsx}'],
    },
});
