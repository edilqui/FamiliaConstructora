import { defineConfig } from 'vitest/config';

// Las cuentas dependen del día: se prueban con la hora de Colombia en cualquier computador
process.env.TZ = 'America/Bogota';

export default defineConfig({
  test: { include: ['src/**/*.test.ts'], setupFiles: ['src/test/setup.ts'] },
});
