import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The server tests start a whole database first, which is slow on a busy computer
  test: { hookTimeout: 30_000 },
});
