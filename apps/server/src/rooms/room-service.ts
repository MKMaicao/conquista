import {
  DEFAULT_ROOM_SETTINGS,
  MAX_SEATS,
  MIN_PARTICIPANTS_TO_START,
  mergeRoomSettings,
  type CreateRoomRequest,
  type LobbyPlayer,
  type LobbyPlayerConnectionStatus,
  type LobbyPlayerRole,
  type LobbyState,
  type RoomColorId,
  type RoomSettingsPatch,
} from "@conquista/shared";
import { generateRoomCode, generateRoomId } from "../security/tokens.js";
import { DomainError } from "./errors.js";
import type { RoomRepository } from "./room-repository.js";

const SUPPORTED_MAP_IDS = ["classic"];
const MAX_ROOM_CODE_ATTEMPTS = 20;
const HOST_SEAT = 1;

/** Tempo que o anfitrião tem para reconectar antes de perder o cargo (Iteração 3.3). */
export const HOST_GRACE_PERIOD_MS = 60_000;

function isSeatedParticipant(player: LobbyPlayer): boolean {
  return player.role === "HOST" || player.role === "PLAYER";
}

export interface GuestIdentity {
  playerId: string;
  nickname: string;
  avatarId: string;
}

function assertSupportedMap(mapId: string): void {
  if (!SUPPORTED_MAP_IDS.includes(mapId)) {
    throw new DomainError("INVALID_PAYLOAD", `Mapa desconhecido: ${mapId}`);
  }
}

async function generateUniqueRoomCode(repository: RoomRepository): Promise<string> {
  for (let attempt = 0; attempt < MAX_ROOM_CODE_ATTEMPTS; attempt += 1) {
    const code = generateRoomCode();
    if (!(await repository.codeExists(code))) {
      return code;
    }
  }
  throw new Error("Não foi possível gerar um código de sala único");
}

function findFirstOpenSeat(room: LobbyState): number | null {
  const occupied = new Set(
    room.players.map((player) => player.seat).filter((seat): seat is number => seat !== null),
  );
  const closed = new Set(room.closedSeats);
  for (let seat = 1; seat <= MAX_SEATS; seat += 1) {
    if (!occupied.has(seat) && !closed.has(seat)) {
      return seat;
    }
  }
  return null;
}

export class RoomService {
  private readonly pendingHostTransfers = new Map<string, NodeJS.Timeout>();
  private onHostGraceTransfer?: (room: LobbyState) => void;

  constructor(
    private readonly repository: RoomRepository,
    private readonly hostGraceMs: number = HOST_GRACE_PERIOD_MS,
  ) {}

  /** Chamado quando o cargo de anfitrião é transferido automaticamente após o prazo de tolerância. */
  setHostGraceTransferListener(listener: (room: LobbyState) => void): void {
    this.onHostGraceTransfer = listener;
  }

  async createRoom(host: GuestIdentity, request: CreateRoomRequest): Promise<LobbyState> {
    assertSupportedMap(request.selectedMapId);

    const hostPlayer: LobbyPlayer = {
      id: host.playerId,
      nickname: host.nickname,
      avatarId: host.avatarId,
      seat: HOST_SEAT,
      colorId: null,
      role: "HOST",
      status: "CONNECTED",
      ready: false,
    };

    const room: LobbyState = {
      roomId: generateRoomId(),
      roomCode: await generateUniqueRoomCode(this.repository),
      revision: 0,
      hostPlayerId: host.playerId,
      visibility: request.visibility,
      players: [hostPlayer],
      closedSeats: [],
      selectedMapId: request.selectedMapId,
      settings: mergeRoomSettings(DEFAULT_ROOM_SETTINGS, request.settings ?? {}),
    };

    await this.repository.save(room);
    return room;
  }

  async joinRoom(
    guest: GuestIdentity,
    roomCode: string,
    asSpectator: boolean,
  ): Promise<LobbyState> {
    const room = await this.repository.findByCode(roomCode);
    if (!room) {
      throw new DomainError("ROOM_NOT_FOUND", "Sala não encontrada");
    }

    const existingPlayer = room.players.find((player) => player.id === guest.playerId);
    if (existingPlayer) {
      return room;
    }

    const seat = asSpectator ? null : findFirstOpenSeat(room);
    if (!asSpectator && seat === null) {
      throw new DomainError("ROOM_FULL", "Sala sem assentos disponíveis; entre como espectador");
    }

    const newPlayer: LobbyPlayer = {
      id: guest.playerId,
      nickname: guest.nickname,
      avatarId: guest.avatarId,
      seat,
      colorId: null,
      role: asSpectator ? "SPECTATOR" : "PLAYER",
      status: "CONNECTED",
      ready: false,
    };

    const updated: LobbyState = {
      ...room,
      players: [...room.players, newPlayer],
      revision: room.revision + 1,
    };

    await this.repository.save(updated);
    return updated;
  }

  async getRoom(roomId: string): Promise<LobbyState> {
    const room = await this.repository.findById(roomId);
    if (!room) {
      throw new DomainError("ROOM_NOT_FOUND", "Sala não encontrada");
    }
    return room;
  }

  async buildInviteLink(roomId: string, webAppUrl: string): Promise<string> {
    const room = await this.getRoom(roomId);
    return new URL(`/join/${room.roomCode}`, webAppUrl).toString();
  }

  requireMember(room: LobbyState, playerId: string): LobbyPlayer {
    const player = room.players.find((candidate) => candidate.id === playerId);
    if (!player) {
      throw new DomainError("UNAUTHORIZED", "Jogador não pertence a esta sala");
    }
    return player;
  }

  private requireHost(room: LobbyState, playerId: string): void {
    if (room.hostPlayerId !== playerId) {
      throw new DomainError("NOT_HOST", "Somente o anfitrião pode realizar esta ação");
    }
  }

  /** Garante revisão em dia e descarta reenvios do mesmo actionId (idempotência). */
  private async guardMutation(
    room: LobbyState,
    actionId: string,
    expectedRevision: number,
  ): Promise<void> {
    if (expectedRevision !== room.revision) {
      throw new DomainError(
        "STALE_REVISION",
        `Revisão esperada ${expectedRevision}, mas a atual é ${room.revision}`,
      );
    }
    if (await this.repository.hasProcessedAction(room.roomId, actionId)) {
      throw new DomainError("DUPLICATE_ACTION", "Esta ação já foi processada");
    }
  }

  async changeSeat(
    playerId: string,
    roomId: string,
    actionId: string,
    expectedRevision: number,
    seat: number | null,
  ): Promise<LobbyState> {
    const room = await this.getRoom(roomId);
    await this.guardMutation(room, actionId, expectedRevision);
    const player = this.requireMember(room, playerId);

    if (player.role === "HOST" && seat === null) {
      throw new DomainError("INVALID_PAYLOAD", "O anfitrião não pode ficar sem assento nesta ação");
    }

    if (seat !== null) {
      if (room.closedSeats.includes(seat)) {
        throw new DomainError("SEAT_CLOSED", "Este assento está fechado");
      }
      const occupant = room.players.find((p) => p.seat === seat && p.id !== playerId);
      if (occupant) {
        throw new DomainError("SEAT_TAKEN", "Este assento já está ocupado");
      }
    }

    const players = room.players.map((p) => {
      if (p.id !== playerId) return p;
      const role: LobbyPlayerRole =
        seat === null ? "SPECTATOR" : p.role === "SPECTATOR" ? "PLAYER" : p.role;
      const colorId = seat === null ? null : p.colorId;
      return { ...p, seat, role, colorId };
    });

    const updated: LobbyState = { ...room, players, revision: room.revision + 1 };
    await this.repository.save(updated, actionId);
    return updated;
  }

  async changeColor(
    playerId: string,
    roomId: string,
    actionId: string,
    expectedRevision: number,
    colorId: RoomColorId | null,
  ): Promise<LobbyState> {
    const room = await this.getRoom(roomId);
    await this.guardMutation(room, actionId, expectedRevision);
    const player = this.requireMember(room, playerId);

    if (player.role === "SPECTATOR" && colorId !== null) {
      throw new DomainError("INVALID_PAYLOAD", "Espectador não pode escolher uma cor");
    }
    if (colorId !== null) {
      const takenBy = room.players.find((p) => p.colorId === colorId && p.id !== playerId);
      if (takenBy) {
        throw new DomainError("COLOR_TAKEN", "Esta cor já está em uso");
      }
    }

    const players = room.players.map((p) => (p.id === playerId ? { ...p, colorId } : p));
    const updated: LobbyState = { ...room, players, revision: room.revision + 1 };
    await this.repository.save(updated, actionId);
    return updated;
  }

  async changeReady(
    playerId: string,
    roomId: string,
    actionId: string,
    expectedRevision: number,
    ready: boolean,
  ): Promise<LobbyState> {
    const room = await this.getRoom(roomId);
    await this.guardMutation(room, actionId, expectedRevision);
    this.requireMember(room, playerId);

    const players = room.players.map((p) => (p.id === playerId ? { ...p, ready } : p));
    const updated: LobbyState = { ...room, players, revision: room.revision + 1 };
    await this.repository.save(updated, actionId);
    return updated;
  }

  async changeSettings(
    playerId: string,
    roomId: string,
    actionId: string,
    expectedRevision: number,
    patch: RoomSettingsPatch,
  ): Promise<LobbyState> {
    const room = await this.getRoom(roomId);
    await this.guardMutation(room, actionId, expectedRevision);
    this.requireHost(room, playerId);

    const settings = mergeRoomSettings(room.settings, patch);
    const updated: LobbyState = { ...room, settings, revision: room.revision + 1 };
    await this.repository.save(updated, actionId);
    return updated;
  }

  async changeMap(
    playerId: string,
    roomId: string,
    actionId: string,
    expectedRevision: number,
    mapId: string,
  ): Promise<LobbyState> {
    const room = await this.getRoom(roomId);
    await this.guardMutation(room, actionId, expectedRevision);
    this.requireHost(room, playerId);
    assertSupportedMap(mapId);

    const updated: LobbyState = { ...room, selectedMapId: mapId, revision: room.revision + 1 };
    await this.repository.save(updated, actionId);
    return updated;
  }

  async requestStart(
    playerId: string,
    roomId: string,
    actionId: string,
    expectedRevision: number,
  ): Promise<LobbyState> {
    const room = await this.getRoom(roomId);
    await this.guardMutation(room, actionId, expectedRevision);
    this.requireHost(room, playerId);

    const participants = room.players.filter(isSeatedParticipant);
    if (participants.length < MIN_PARTICIPANTS_TO_START) {
      throw new DomainError(
        "NOT_ENOUGH_PARTICIPANTS",
        `São necessários ao menos ${MIN_PARTICIPANTS_TO_START} participantes para iniciar`,
      );
    }
    if (participants.some((p) => !p.ready)) {
      throw new DomainError(
        "PARTICIPANTS_NOT_READY",
        "Todos os participantes precisam estar prontos para iniciar",
      );
    }

    const updated: LobbyState = { ...room, revision: room.revision + 1 };
    await this.repository.save(updated, actionId);
    // A partir daqui a sala deixa a fase de lobby; nenhuma transferência de host pendente
    // deve mais disparar sozinha (Fase 4 assume o ciclo de vida da partida).
    this.cancelHostGrace(roomId);
    return updated;
  }

  /**
   * Escolhe o próximo anfitrião pela ordem estável de entrada (ordem do array `players`,
   * que reflete a ordem de `joinRoom`), pulando o anfitrião atual e exigindo status
   * CONNECTED e assento ocupado. Retorna `undefined` se não houver candidato (sala sem
   * mais ninguém conectado) — nesse caso o anfitrião original é mantido.
   */
  private pickNextHost(players: LobbyPlayer[], currentHostId: string): LobbyPlayer | undefined {
    return players.find(
      (p) => p.id !== currentHostId && p.status === "CONNECTED" && isSeatedParticipant(p),
    );
  }

  private cancelHostGrace(roomId: string): void {
    const timer = this.pendingHostTransfers.get(roomId);
    if (timer) {
      clearTimeout(timer);
      this.pendingHostTransfers.delete(roomId);
    }
  }

  /** Agenda a transferência do host caso ele não reconecte dentro do prazo de tolerância. */
  private scheduleHostGrace(roomId: string, hostPlayerId: string): void {
    // Cancela qualquer temporizador anterior antes de criar outro: nunca deve haver mais de
    // um temporizador pendente por sala (evita transferências duplicadas).
    this.cancelHostGrace(roomId);
    const timer = setTimeout(() => {
      this.pendingHostTransfers.delete(roomId);
      void this.finalizeHostGrace(roomId, hostPlayerId);
    }, this.hostGraceMs);
    timer.unref?.();
    this.pendingHostTransfers.set(roomId, timer);
  }

  private async finalizeHostGrace(roomId: string, hostPlayerIdAtSchedule: string): Promise<void> {
    const room = await this.repository.findById(roomId);
    if (!room) return; // sala foi encerrada/removida enquanto o temporizador corria.
    if (room.hostPlayerId !== hostPlayerIdAtSchedule) return; // já não é mais host (ex.: saiu voluntariamente).

    const hostPlayer = room.players.find((p) => p.id === hostPlayerIdAtSchedule);
    if (!hostPlayer || hostPlayer.status !== "DISCONNECTED") return; // reconectou a tempo.

    const nextHost = this.pickNextHost(room.players, hostPlayerIdAtSchedule);
    if (!nextHost) return; // sala sem outro jogador conectado: mantém o anfitrião original.

    const players = room.players.map((p) => {
      if (p.id === nextHost.id) return { ...p, role: "HOST" as const };
      if (p.id === hostPlayerIdAtSchedule) return { ...p, role: "PLAYER" as const };
      return p;
    });
    const updated: LobbyState = {
      ...room,
      players,
      hostPlayerId: nextHost.id,
      revision: room.revision + 1,
    };
    await this.repository.save(updated);
    this.onHostGraceTransfer?.(updated);
  }

  /** Não usa actionId/expectedRevision: é disparado pelo próprio servidor ao conectar/desconectar o socket. */
  async setConnectionStatus(
    roomId: string,
    playerId: string,
    status: LobbyPlayerConnectionStatus,
  ): Promise<LobbyState | undefined> {
    const room = await this.repository.findById(roomId);
    if (!room) return undefined;

    const player = room.players.find((p) => p.id === playerId);
    if (!player || player.status === status) return room;

    const players = room.players.map((p) => (p.id === playerId ? { ...p, status } : p));
    const updated: LobbyState = { ...room, players, revision: room.revision + 1 };
    await this.repository.save(updated);

    if (playerId === room.hostPlayerId) {
      if (status === "DISCONNECTED") {
        // Não transfere na hora: dá ao anfitrião HOST_GRACE_PERIOD_MS para reconectar
        // (cobre F5 e quedas curtas de rede) antes de promover o próximo jogador.
        this.scheduleHostGrace(roomId, playerId);
      } else if (status === "CONNECTED") {
        // Reconectou dentro do prazo: cancela a transferência pendente, continua host.
        this.cancelHostGrace(roomId);
      }
    }

    return updated;
  }

  /** Saída voluntária ("Sair da sala"/desistir): transfere o host imediatamente, sem tolerância. */
  async leaveRoom(playerId: string, roomId: string): Promise<LobbyState | undefined> {
    const room = await this.repository.findById(roomId);
    if (!room) return undefined;
    const player = room.players.find((p) => p.id === playerId);
    if (!player) return room;

    this.cancelHostGrace(roomId);

    let hostPlayerId = room.hostPlayerId;
    let players = room.players.map((p) =>
      p.id === playerId ? { ...p, status: "DISCONNECTED" as const } : p,
    );

    if (playerId === room.hostPlayerId) {
      const nextHost = this.pickNextHost(players, playerId);
      if (nextHost) {
        hostPlayerId = nextHost.id;
        players = players.map((p) => {
          if (p.id === nextHost.id) return { ...p, role: "HOST" as const };
          if (p.id === playerId) return { ...p, role: "PLAYER" as const };
          return p;
        });
      }
    }

    const updated: LobbyState = { ...room, players, hostPlayerId, revision: room.revision + 1 };
    await this.repository.save(updated);
    return updated;
  }

  /** Limpa qualquer temporizador de tolerância pendente para a sala (ex.: sala encerrada). */
  closeRoom(roomId: string): void {
    this.cancelHostGrace(roomId);
  }

  /** Limpa todos os temporizadores pendentes (ex.: desligamento do processo). */
  closeAllPendingHostTransfers(): void {
    for (const roomId of this.pendingHostTransfers.keys()) {
      this.cancelHostGrace(roomId);
    }
  }
}
