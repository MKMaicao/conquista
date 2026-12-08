import type { LobbyState } from "@conquista/shared";

export interface RoomRepository {
  /** Persiste a sala; se `processedActionId` for informado, registra a ação como processada na mesma operação. */
  save(room: LobbyState, processedActionId?: string): Promise<void>;
  findById(roomId: string): Promise<LobbyState | undefined>;
  findByCode(roomCode: string): Promise<LobbyState | undefined>;
  codeExists(roomCode: string): Promise<boolean>;
  hasProcessedAction(roomId: string, actionId: string): Promise<boolean>;
}

export class InMemoryRoomRepository implements RoomRepository {
  private readonly roomsById = new Map<string, LobbyState>();
  private readonly roomIdByCode = new Map<string, string>();
  private readonly processedActionsByRoom = new Map<string, Set<string>>();

  async save(room: LobbyState, processedActionId?: string): Promise<void> {
    this.roomsById.set(room.roomId, room);
    this.roomIdByCode.set(room.roomCode, room.roomId);
    if (processedActionId) {
      const seen = this.processedActionsByRoom.get(room.roomId) ?? new Set<string>();
      seen.add(processedActionId);
      this.processedActionsByRoom.set(room.roomId, seen);
    }
  }

  async findById(roomId: string): Promise<LobbyState | undefined> {
    return this.roomsById.get(roomId);
  }

  async findByCode(roomCode: string): Promise<LobbyState | undefined> {
    const roomId = this.roomIdByCode.get(roomCode);
    return roomId ? this.roomsById.get(roomId) : undefined;
  }

  async codeExists(roomCode: string): Promise<boolean> {
    return this.roomIdByCode.has(roomCode);
  }

  async hasProcessedAction(roomId: string, actionId: string): Promise<boolean> {
    return this.processedActionsByRoom.get(roomId)?.has(actionId) ?? false;
  }
}
