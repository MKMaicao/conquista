import { describe, expect, it } from "vitest";
import { buildTestApp } from "../test-utils/build-test-app.js";

describe("GET /health", () => {
  it("returns status ok", async () => {
    const app = buildTestApp();

    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.status).toBe("ok");
    expect(typeof body.uptimeSeconds).toBe("number");
    expect(typeof body.timestamp).toBe("string");

    await app.close();
  });
});
