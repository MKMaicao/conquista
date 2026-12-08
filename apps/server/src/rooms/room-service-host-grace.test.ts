import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InMemoryRoomRepository } from "./room-repository.js";
import { HOST_GRACE_PERIOD_MS, RoomService } from "./room-service.js";

function guest(id: string) {
  return { playerId: id, nickname: `Jogador ${id}`, avatarId: "avatar-01" };
}

async function setUpRoomWithTwoPlayers(service: RoomService) {
  const room = await service.createRoom(guest("host"), {
    visibility: "PUBLIC",
    selectedMapId: "classic",
  });
  return service.joinRoom(guest("g2"), room.roomCode, false);
}

describe("RoomService — período de tolerância do anfitrião (Iteração 3.3)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("F5/reconexão antes de 60s: cancela a transferência pendente e mantém o host", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const onTransfer = vi.fn();
    service.setHostGraceTransferListener(onTransfer);
    const room = await setUpRoomWithTwoPlayers(service);

    await service.setConnectionStatus(room.roomId, "host", "DISCONNECTED");
    await vi.advanceTimersByTimeAsync(HOST_GRACE_PERIOD_MS - 1_000);
    const reconnected = await service.setConnectionStatus(room.roomId, "host", "CONNECTED");

    expect(reconnected?.hostPlayerId).toBe("host");
    expect(reconnected?.players.find((p) => p.id === "host")?.status).toBe("CONNECTED");

    // Mesmo esperando bem além do prazo original, nenhuma transferência deve ocorrer:
    // o temporizador foi cancelado na reconexão.
    await vi.advanceTimersByTimeAsync(HOST_GRACE_PERIOD_MS * 2);
    const finalRoom = await service.getRoom(room.roomId);
    expect(finalRoom.hostPlayerId).toBe("host");
    expect(onTransfer).not.toHaveBeenCalled();
  });

  it("desconexão por mais de 60s: transfere para o próximo jogador e emite lobby:state", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const onTransfer = vi.fn();
    service.setHostGraceTransferListener(onTransfer);
    const room = await setUpRoomWithTwoPlayers(service);

    await service.setConnectionStatus(room.roomId, "host", "DISCONNECTED");

    // Ainda dentro do prazo: nada muda.
    await vi.advanceTimersByTimeAsync(HOST_GRACE_PERIOD_MS - 1);
    expect((await service.getRoom(room.roomId)).hostPlayerId).toBe("host");
    expect(onTransfer).not.toHaveBeenCalled();

    // Prazo esgotado sem reconexão: transfere.
    await vi.advanceTimersByTimeAsync(2);
    const updated = await service.getRoom(room.roomId);
    expect(updated.hostPlayerId).toBe("g2");
    expect(updated.players.find((p) => p.id === "g2")?.role).toBe("HOST");
    expect(updated.players.find((p) => p.id === "host")?.role).toBe("PLAYER");
    expect(onTransfer).toHaveBeenCalledTimes(1);
    expect(onTransfer).toHaveBeenCalledWith(expect.objectContaining({ hostPlayerId: "g2" }));
  });

  it("saída voluntária (sair da sala/desistir) transfere o host imediatamente, sem esperar o prazo", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const onTransfer = vi.fn();
    service.setHostGraceTransferListener(onTransfer);
    const room = await setUpRoomWithTwoPlayers(service);

    const updated = await service.leaveRoom("host", room.roomId);

    expect(updated?.hostPlayerId).toBe("g2");
    expect(updated?.players.find((p) => p.id === "g2")?.role).toBe("HOST");
    expect(updated?.players.find((p) => p.id === "host")?.status).toBe("DISCONNECTED");
    // A transferência foi imediata (via leaveRoom), não pelo temporizador de tolerância.
    expect(onTransfer).not.toHaveBeenCalled();

    // Não deve sobrar nenhum temporizador pendente para essa sala.
    await vi.advanceTimersByTimeAsync(HOST_GRACE_PERIOD_MS * 2);
    expect(onTransfer).not.toHaveBeenCalled();
  });

  it("reconexão depois da transferência: o antigo host não retoma o cargo automaticamente", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const room = await setUpRoomWithTwoPlayers(service);

    await service.setConnectionStatus(room.roomId, "host", "DISCONNECTED");
    await vi.advanceTimersByTimeAsync(HOST_GRACE_PERIOD_MS + 1);
    expect((await service.getRoom(room.roomId)).hostPlayerId).toBe("g2");

    const reconnected = await service.setConnectionStatus(room.roomId, "host", "CONNECTED");

    expect(reconnected?.hostPlayerId).toBe("g2");
    expect(reconnected?.players.find((p) => p.id === "host")?.status).toBe("CONNECTED");
    expect(reconnected?.players.find((p) => p.id === "host")?.role).toBe("PLAYER");
  });

  it("host desconectando mais de uma vez: cada desconexão agenda seu próprio prazo, sem duplicar temporizadores", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const onTransfer = vi.fn();
    service.setHostGraceTransferListener(onTransfer);
    const room = await setUpRoomWithTwoPlayers(service);

    // Primeira queda, reconecta a tempo.
    await service.setConnectionStatus(room.roomId, "host", "DISCONNECTED");
    await vi.advanceTimersByTimeAsync(10_000);
    await service.setConnectionStatus(room.roomId, "host", "CONNECTED");

    // Segunda queda, também reconecta a tempo — não deve haver nenhum temporizador da primeira
    // queda ainda pendente disparando por engano.
    await service.setConnectionStatus(room.roomId, "host", "DISCONNECTED");
    await vi.advanceTimersByTimeAsync(30_000);
    await service.setConnectionStatus(room.roomId, "host", "CONNECTED");
    await vi.advanceTimersByTimeAsync(HOST_GRACE_PERIOD_MS + 1_000);

    expect((await service.getRoom(room.roomId)).hostPlayerId).toBe("host");
    expect(onTransfer).not.toHaveBeenCalled();

    // Terceira queda, desta vez sem reconectar: só agora deve transferir, exatamente uma vez.
    await service.setConnectionStatus(room.roomId, "host", "DISCONNECTED");
    await vi.advanceTimersByTimeAsync(HOST_GRACE_PERIOD_MS + 1_000);

    expect((await service.getRoom(room.roomId)).hostPlayerId).toBe("g2");
    expect(onTransfer).toHaveBeenCalledTimes(1);
  });

  it("sala sem outro jogador conectado: mantém o host original mesmo após o prazo esgotar", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const onTransfer = vi.fn();
    service.setHostGraceTransferListener(onTransfer);
    const room = await service.createRoom(guest("host"), {
      visibility: "PUBLIC",
      selectedMapId: "classic",
    });

    await service.setConnectionStatus(room.roomId, "host", "DISCONNECTED");
    await vi.advanceTimersByTimeAsync(HOST_GRACE_PERIOD_MS + 1_000);

    const finalRoom = await service.getRoom(room.roomId);
    expect(finalRoom.hostPlayerId).toBe("host");
    expect(onTransfer).not.toHaveBeenCalled();
  });

  it("reinício do processo não remove o host persistido (não há temporizador sobrevivente para retomar)", async () => {
    const repository = new InMemoryRoomRepository();
    const beforeRestart = new RoomService(repository);
    const room = await setUpRoomWithTwoPlayers(beforeRestart);
    await beforeRestart.setConnectionStatus(room.roomId, "host", "DISCONNECTED");

    // Simula o processo morrendo de verdade: seus temporizadores em memória não sobrevivem
    // (em produção isso aconteceria sozinho ao encerrar o processo Node; aqui simulamos
    // descartando explicitamente o temporizador da instância "antiga").
    beforeRestart.closeAllPendingHostTransfers();

    // Uma nova instância de RoomService (processo reiniciado) nasce sem nenhum temporizador
    // pendente — pendingHostTransfers é só em memória, nunca persistido no banco.
    const afterRestart = new RoomService(repository);
    await vi.advanceTimersByTimeAsync(HOST_GRACE_PERIOD_MS * 5);

    const persisted = await afterRestart.getRoom(room.roomId);
    expect(persisted.hostPlayerId).toBe("host");
  });

  it("limpa o temporizador pendente quando a sala é encerrada", async () => {
    const service = new RoomService(new InMemoryRoomRepository());
    const onTransfer = vi.fn();
    service.setHostGraceTransferListener(onTransfer);
    const room = await setUpRoomWithTwoPlayers(service);

    await service.setConnectionStatus(room.roomId, "host", "DISCONNECTED");
    service.closeRoom(room.roomId);
    await vi.advanceTimersByTimeAsync(HOST_GRACE_PERIOD_MS + 1_000);

    expect((await service.getRoom(room.roomId)).hostPlayerId).toBe("host");
    expect(onTransfer).not.toHaveBeenCalled();
  });
});
