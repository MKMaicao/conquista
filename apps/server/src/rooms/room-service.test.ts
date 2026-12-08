import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DomainError } from "./errors.js";
import { InMemoryRoomRepository } from "./room-repository.js";
import { RoomService } from "./room-service.js";

function guest(id: string) {
  return { playerId: id, nickname: `Jogador ${id}`, avatarId: "avatar-01" };
}

async function setUpRoomWithTwoPlayers() {
  const service = new RoomService(new InMemoryRoomRepository());
  const room = await service.createRoom(guest("host"), {
    visibility: "PUBLIC",
    selectedMapId: "classic",
  });
  const withGuest = await service.joinRoom(guest("g2"), room.roomCode, false);
  return { service, room: withGuest };
}

describe("RoomService", () => {
  it("cria a sala com o host no assento 1 e configurações padrão mescladas com o patch", async () => {
    const service = new RoomService(new InMemoryRoomRepository());

    const room = await service.createRoom(guest("host"), {
      visibility: "PUBLIC",
      selectedMapId: "classic",
      settings: { antarcticaEnabled: true },
    });

    expect(room.players).toHaveLength(1);
    expect(room.players[0]?.role).toBe("HOST");
    expect(room.players[0]?.seat).toBe(1);
    expect(room.settings.antarcticaEnabled).toBe(true);
    expect(room.settings.victoryMode).toBe("SECRET_OBJECTIVES");
  });

  it("rejeita mapa não suportado", async () => {
    const service = new RoomService(new InMemoryRoomRepository());

    await expect(
      service.createRoom(guest("host"), { visibility: "PUBLIC", selectedMapId: "desconhecido" }),
    ).rejects.toThrow(DomainError);
  });

  it("é idempotente quando o mesmo jogador tenta entrar duas vezes", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const room = await service.createRoom(guest("host"), {
      visibility: "PUBLIC",
      selectedMapId: "classic",
    });

    const first = await service.joinRoom(guest("g2"), room.roomCode, false);
    const second = await service.joinRoom(guest("g2"), room.roomCode, false);

    expect(first.revision).toBe(second.revision);
    expect(second.players).toHaveLength(2);
  });

  it("preenche os 8 assentos e depois só aceita espectadores", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    let room = await service.createRoom(guest("host"), {
      visibility: "PUBLIC",
      selectedMapId: "classic",
    });

    for (let i = 2; i <= 8; i += 1) {
      room = await service.joinRoom(guest(`g${i}`), room.roomCode, false);
    }
    expect(room.players).toHaveLength(8);

    await expect(service.joinRoom(guest("g9"), room.roomCode, false)).rejects.toThrow(DomainError);

    const withSpectator = await service.joinRoom(guest("g9"), room.roomCode, true);
    const spectator = withSpectator.players.find((p) => p.id === "g9");
    expect(spectator?.role).toBe("SPECTATOR");
    expect(spectator?.seat).toBeNull();
  });

  it("lança ROOM_NOT_FOUND para código inexistente", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    await expect(service.joinRoom(guest("g1"), "ZZZZZZ", false)).rejects.toThrow(DomainError);
  });

  it("gera link de convite contendo o código da sala", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const room = await service.createRoom(guest("host"), {
      visibility: "PUBLIC",
      selectedMapId: "classic",
    });

    const link = await service.buildInviteLink(room.roomId, "http://localhost:3000");
    expect(link).toBe(`http://localhost:3000/join/${room.roomCode}`);
  });

  it("muda o assento de um jogador e libera o assento anterior", async () => {
    const { service, room } = await setUpRoomWithTwoPlayers();

    const updated = await service.changeSeat("g2", room.roomId, randomUUID(), room.revision, 5);
    const player = updated.players.find((p) => p.id === "g2");

    expect(player?.seat).toBe(5);
    expect(updated.revision).toBe(room.revision + 1);
  });

  it("rejeita assento já ocupado", async () => {
    const { service, room } = await setUpRoomWithTwoPlayers();
    await expect(
      service.changeSeat("g2", room.roomId, randomUUID(), room.revision, 1),
    ).rejects.toThrow(DomainError);
  });

  it("impede o anfitrião de ficar sem assento", async () => {
    const { service, room } = await setUpRoomWithTwoPlayers();
    await expect(
      service.changeSeat("host", room.roomId, randomUUID(), room.revision, null),
    ).rejects.toThrow(DomainError);
  });

  it("libera assento e cor ao virar espectador", async () => {
    const { service, room } = await setUpRoomWithTwoPlayers();
    const withColor = await service.changeColor(
      "g2",
      room.roomId,
      randomUUID(),
      room.revision,
      "blue",
    );

    const updated = await service.changeSeat(
      "g2",
      room.roomId,
      randomUUID(),
      withColor.revision,
      null,
    );
    const player = updated.players.find((p) => p.id === "g2");

    expect(player?.role).toBe("SPECTATOR");
    expect(player?.seat).toBeNull();
    expect(player?.colorId).toBeNull();
  });

  it("rejeita cor duplicada e aceita cor livre", async () => {
    const { service, room } = await setUpRoomWithTwoPlayers();
    const withHostColor = await service.changeColor(
      "host",
      room.roomId,
      randomUUID(),
      room.revision,
      "cyan",
    );

    await expect(
      service.changeColor("g2", room.roomId, randomUUID(), withHostColor.revision, "cyan"),
    ).rejects.toThrow(DomainError);

    const updated = await service.changeColor(
      "g2",
      room.roomId,
      randomUUID(),
      withHostColor.revision,
      "red",
    );
    expect(updated.players.find((p) => p.id === "g2")?.colorId).toBe("red");
  });

  it("rejeita revisão desatualizada (stale revision)", async () => {
    const { service, room } = await setUpRoomWithTwoPlayers();
    await service.changeReady("g2", room.roomId, randomUUID(), room.revision, true);

    await expect(
      service.changeReady("g2", room.roomId, randomUUID(), room.revision, true),
    ).rejects.toThrow(DomainError);
  });

  it("rejeita reenvio do mesmo actionId (idempotência)", async () => {
    const { service, room } = await setUpRoomWithTwoPlayers();
    const actionId = randomUUID();

    await service.changeReady("g2", room.roomId, actionId, room.revision, true);
    await expect(
      service.changeReady("host", room.roomId, actionId, room.revision, true),
    ).rejects.toThrow(DomainError);
  });

  it("só o anfitrião pode alterar configurações e mapa", async () => {
    const { service, room } = await setUpRoomWithTwoPlayers();

    await expect(
      service.changeSettings("g2", room.roomId, randomUUID(), room.revision, {
        antarcticaEnabled: true,
      }),
    ).rejects.toThrow(DomainError);

    const updated = await service.changeSettings("host", room.roomId, randomUUID(), room.revision, {
      antarcticaEnabled: true,
    });
    expect(updated.settings.antarcticaEnabled).toBe(true);
  });

  it("bloqueia início sem participantes suficientes ou sem todos prontos", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const room = await service.createRoom(guest("host"), {
      visibility: "PUBLIC",
      selectedMapId: "classic",
    });

    await expect(
      service.requestStart("host", room.roomId, randomUUID(), room.revision),
    ).rejects.toThrow(DomainError);

    const withGuest = await service.joinRoom(guest("g2"), room.roomCode, false);
    await expect(
      service.requestStart("host", room.roomId, randomUUID(), withGuest.revision),
    ).rejects.toThrow(DomainError);

    const hostReady = await service.changeReady(
      "host",
      room.roomId,
      randomUUID(),
      withGuest.revision,
      true,
    );
    const guestReady = await service.changeReady(
      "g2",
      room.roomId,
      randomUUID(),
      hostReady.revision,
      true,
    );

    const started = await service.requestStart(
      "host",
      room.roomId,
      randomUUID(),
      guestReady.revision,
    );
    expect(started.revision).toBe(guestReady.revision + 1);
  });

  it("não transfere a anfitrionança na hora — aguarda o prazo de tolerância (Iteração 3.3)", async () => {
    const { service, room } = await setUpRoomWithTwoPlayers();

    const updated = await service.setConnectionStatus(room.roomId, "host", "DISCONNECTED");

    // Continua host imediatamente após desconectar: veja room-service-host-grace.test.ts para
    // a transferência de fato após HOST_GRACE_PERIOD_MS sem reconexão.
    expect(updated?.hostPlayerId).toBe("host");
    expect(updated?.players.find((p) => p.id === "host")?.status).toBe("DISCONNECTED");
  });

  it("mantém o host quando não há outro participante conectado", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const room = await service.createRoom(guest("host"), {
      visibility: "PUBLIC",
      selectedMapId: "classic",
    });

    const updated = await service.setConnectionStatus(room.roomId, "host", "DISCONNECTED");

    expect(updated?.hostPlayerId).toBe("host");
    expect(updated?.players[0]?.status).toBe("DISCONNECTED");
  });
});
