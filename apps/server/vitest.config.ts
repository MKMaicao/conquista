import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Carrega o `.env` da raiz do monorepo (mesmo que `docker compose` e `pnpm dev` já usam) para
// dentro do processo do vitest quando a variável ainda não veio de outro lugar (CI, shell do
// usuário) — sem isso, `DATABASE_URL` nunca chega aos testes reais de Postgres
// (`drizzle-*-repository.test.ts`) a menos que alguém lembre de exportá-la manualmente antes de
// rodar `pnpm test`, e eles ficam pulados silenciosamente (`describe.skipIf(!databaseUrl)`).
// Zero dependências novas: só um parser de `.env` minimalista, suficiente para `CHAVE=valor`.
const here = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(here, "..", "..", ".env");
if (existsSync(rootEnvPath)) {
  for (const line of readFileSync(rootEnvPath, "utf-8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(trimmed);
    if (match && !(match[1]! in process.env)) process.env[match[1]!] = match[2];
  }
}

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Os testes de integração com Postgres real (drizzle-*-repository.test.ts) compartilham
    // o mesmo banco e as mesmas tabelas entre arquivos (ex.: matches referencia rooms via FK);
    // rodar arquivos de teste em paralelo faz um TRUNCATE de um arquivo derrubar linhas que
    // outro arquivo acabou de inserir. Sem DATABASE_URL esses testes são pulados de qualquer
    // forma, então serializar não custa nada no caminho comum (sem Postgres).
    fileParallelism: false,
  },
});
