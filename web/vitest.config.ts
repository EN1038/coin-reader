import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['scripts/stripe-security.vitest.ts'],
  },
  resolve: {
    alias: {
      // api/ uses extensionless imports (Vercel edge); resolve from repo root
      '@api': path.resolve(__dirname, '../api'),
    },
  },
  // TopupPage pulls React/router — allow importing pure helpers under test
  esbuild: {
    jsx: 'automatic',
  },
});

