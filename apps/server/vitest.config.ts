import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      all: true,
      include: ['src/**/*.ts'],
      exclude: [
        'src/index.ts',
        'src/infrastructure/db/**',
        'src/infrastructure/repositories/PgGameRepository.ts',
        'src/domain/repositories/**',
      ],
      reporter: ['text', 'json-summary'],
      thresholds: {
        statements: 65,
        branches: 55,
        functions: 80,
        lines: 65,
      },
    },
  },
});
