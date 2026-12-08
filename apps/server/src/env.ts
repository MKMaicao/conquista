import { z } from "zod";

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    SERVER_PORT: z.coerce.number().int().positive().default(3001),
    SERVER_HOST: z.string().min(1).default("0.0.0.0"),
    LOG_LEVEL: z.string().min(1).default("info"),
    DATABASE_URL: z.string().min(1),
    COOKIE_SECRET: z.string().min(32),
    WEB_APP_URL: z.string().url().default("http://localhost:3000"),
    DISABLE_RATE_LIMIT: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
  })
  .superRefine((env, ctx) => {
    // Iteração 3.3: DISABLE_RATE_LIMIT existe só para desenvolvimento/testes locais (evita
    // esbarrar em limites de taxa ao rodar o mesmo fluxo repetidamente do mesmo IP). Nunca
    // pode chegar habilitada em produção — o servidor deve recusar a inicialização.
    if (env.NODE_ENV === "production" && env.COOKIE_SECRET.startsWith("replace-with")) {
      ctx.addIssue({
        code: "custom",
        path: ["COOKIE_SECRET"],
        message: "COOKIE_SECRET ainda é o valor de exemplo do .env.example. Gere um segredo real.",
      });
    }
    if (env.NODE_ENV === "production" && env.DISABLE_RATE_LIMIT) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["DISABLE_RATE_LIMIT"],
        message:
          "DISABLE_RATE_LIMIT=true não é permitido com NODE_ENV=production. " +
          "Essa flag existe somente para desenvolvimento e testes locais.",
      });
    }
  });

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Configuração de ambiente inválida:\n${details.join("\n")}`);
  }
  return parsed.data;
}
