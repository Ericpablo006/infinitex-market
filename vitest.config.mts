import { defineConfig } from 'vitest/config';
import path from 'node:path';
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
  resolve: { alias: { 'server-only': path.resolve(import.meta.dirname, 'tests/stubs/empty.ts'), '@': path.resolve(import.meta.dirname, 'src') } },
});
