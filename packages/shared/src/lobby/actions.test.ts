import { describe, expect, it } from "vitest";
import { ChangeReadyActionSchema, MutableActionEnvelopeSchema } from "./actions.js";

describe("MutableActionEnvelopeSchema", () => {
  it("exige actionId em formato UUID", () => {
    const action = { actionId: "nao-e-uuid", expectedRevision: 0 };
    expect(() => MutableActionEnvelopeSchema.parse(action)).toThrow();
  });

  it("rejeita expectedRevision negativo", () => {
    const action = { actionId: "3fa85f64-5717-4562-b3fc-2c963f66afa6", expectedRevision: -1 };
    expect(() => MutableActionEnvelopeSchema.parse(action)).toThrow();
  });

  it("aceita um envelope válido", () => {
    const action = { actionId: "3fa85f64-5717-4562-b3fc-2c963f66afa6", expectedRevision: 2 };
    expect(() => MutableActionEnvelopeSchema.parse(action)).not.toThrow();
  });
});

describe("ChangeReadyActionSchema", () => {
  it("aceita a extensão do envelope com o campo ready", () => {
    const action = {
      actionId: "3fa85f64-5717-4562-b3fc-2c963f66afa6",
      expectedRevision: 2,
      ready: true,
    };
    expect(() => ChangeReadyActionSchema.parse(action)).not.toThrow();
  });
});
