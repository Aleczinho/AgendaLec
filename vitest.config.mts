import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

// Diretorios de auditoria/artefatos podem conter copias de testes de outros
// projetos; eles nao fazem parte da suire do AgendaLec. Mantem-se o alias e o
// plugin do vite.config.mts para que os testes resolvam os mesmos imports.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    exclude: ['**/node_modules/**', '**/dist/**', '**/.audit-dist/**', '**/.git/**'],
  },
})
