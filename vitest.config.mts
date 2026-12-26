import {config} from 'dotenv';
import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vitest/config';

config({path: '.env.local'});

export default defineConfig({
  resolve: {
    alias: {'@': fileURLToPath(new URL('./src', import.meta.url))},
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    fileParallelism: false,
    globalSetup: ['./tests/global-setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/server/**', 'src/lib/**'],
      reporter: ['text', 'json-summary'],
      reportsDirectory: './coverage',
    },
  },
});
