/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * GitHub Pages serves the app at https://deprojected.github.io/globe/, the build (and its preview) use that base path
 * the dev server keeps / , so http://localhost:3000/ still works
 * files in public/ are referenced through AssetUtil.url, which adds the base path
 */
const PAGES_BASE = '/globe/';

export default defineConfig(({ command, isPreview }) => ({
    base: command === 'build' || isPreview ? PAGES_BASE : '/',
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
        // tests use the globals (describe, it, expect) and do not import them from 'vitest': an import could load a second copy of vitest's runner, and the tests then failed now and then with "Cannot read properties of undefined (reading 'config')"
        globals: true,
        environment: 'node',
        include: ['src/**/*.{test,spec}.{ts,tsx}'],
    },
}));
