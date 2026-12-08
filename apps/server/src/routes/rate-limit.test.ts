import { describe, expect, it } from "vitest";
import { buildTestApp } from "../test-utils/build-test-app.js";

describe("rate limit", () => {
  it("responde 429 após exceder o limite configurado para /v1/guest-session", async () => {
    const app = buildTestApp({
      rateLimit: {
        guestSession: { max: 2, timeWindowMs: 60_000 },
        createRoom: { max: 100, timeWindowMs: 60_000 },
        joinRoom: { max: 100, timeWindowMs: 60_000 },
      },
    });

    const payload = { nickname: "Comandante", avatarId: "avatar-01" };
    const first = await app.inject({ method: "POST", url: "/v1/guest-session", payload });
    const second = await app.inject({ method: "POST", url: "/v1/guest-session", payload });
    const third = await app.inject({ method: "POST", url: "/v1/guest-session", payload });

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);
    expect(third.statusCode).toBe(429);

    await app.close();
  });
});
