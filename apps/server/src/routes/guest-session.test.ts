import { describe, expect, it } from "vitest";
import { SESSION_COOKIE_NAME } from "../session/cookie.js";
import { buildTestApp } from "../test-utils/build-test-app.js";

describe("POST /v1/guest-session", () => {
  it("cria uma sessão de convidado e define o cookie httpOnly assinado", async () => {
    const app = buildTestApp();

    const response = await app.inject({
      method: "POST",
      url: "/v1/guest-session",
      payload: { nickname: "Comandante", avatarId: "avatar-01" },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.nickname).toBe("Comandante");
    expect(body.avatarId).toBe("avatar-01");
    expect(typeof body.playerId).toBe("string");

    const setCookie = response.cookies.find((cookie) => cookie.name === SESSION_COOKIE_NAME);
    expect(setCookie).toBeDefined();
    expect(setCookie?.httpOnly).toBe(true);
    expect(setCookie?.path).toBe("/");

    await app.close();
  });

  it("rejeita apelido vazio com 400", async () => {
    const app = buildTestApp();

    const response = await app.inject({
      method: "POST",
      url: "/v1/guest-session",
      payload: { nickname: "", avatarId: "avatar-01" },
    });

    expect(response.statusCode).toBe(400);

    await app.close();
  });
});
