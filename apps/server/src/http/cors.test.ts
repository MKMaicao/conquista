import { describe, expect, it } from "vitest";
import { buildTestApp } from "../test-utils/build-test-app.js";

const PRODUCTION_LIKE_ORIGIN = "https://conquista.example.com";

describe("CORS (Iteração 3.3 — confirmação de que produção não usa curinga)", () => {
  it("reflete a origem configurada (não *) e permite credenciais para essa origem", async () => {
    const app = buildTestApp({ webAppUrl: PRODUCTION_LIKE_ORIGIN });
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/guest-session",
        headers: { origin: PRODUCTION_LIKE_ORIGIN },
        payload: { nickname: "Teste", avatarId: "avatar-01" },
      });

      expect(response.headers["access-control-allow-origin"]).toBe(PRODUCTION_LIKE_ORIGIN);
      expect(response.headers["access-control-allow-origin"]).not.toBe("*");
      expect(response.headers["access-control-allow-credentials"]).toBe("true");
    } finally {
      await app.close();
    }
  });

  it("nunca reflete a origem enviada pelo cliente: sempre responde com a origem fixa configurada", async () => {
    // Uma vulnerabilidade comum de CORS é "refletir" qualquer Origin recebida (equivalente, na
    // prática, a um curinga com credenciais). Como configuramos uma string fixa (não uma
    // função), o fastify/cors nunca ecoa a Origin de um cliente arbitrário — o navegador do
    // atacante é quem bloqueia a leitura da resposta, pois a origem retornada não bate com a
    // dele. Confirmamos aqui que o valor nunca muda para acompanhar uma Origin arbitrária.
    const app = buildTestApp({ webAppUrl: PRODUCTION_LIKE_ORIGIN });
    try {
      const response = await app.inject({
        method: "POST",
        url: "/v1/guest-session",
        headers: { origin: "https://outro-site-qualquer.example.com" },
        payload: { nickname: "Teste", avatarId: "avatar-01" },
      });

      expect(response.headers["access-control-allow-origin"]).toBe(PRODUCTION_LIKE_ORIGIN);
      expect(response.headers["access-control-allow-origin"]).not.toBe(
        "https://outro-site-qualquer.example.com",
      );
    } finally {
      await app.close();
    }
  });
});
