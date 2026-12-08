import { roomPlayers, roomProcessedActions, rooms, type Database } from "@conquista/db";
import {
  LobbyStateSchema,
  type LobbyPlayer,
  type LobbyPlayerConnectionStatus,
  type LobbyPlayerRole,
  type LobbyState,
  type RoomColorId,
  type RoomSettings,
  type RoomVisibility,
} from "@conquista/shared";
import { and, eq } from "drizzle-orm";
import type { RoomRepository } from "./room-repository.js";

type RoomRow = typeof rooms.$inferSelect;
type RoomPlayerRow = typeof roomPlayers.$inferSelect;

function toLobbyState(roomRow: RoomRow, playerRows: RoomPlayerRow[]): LobbyState {
  const state: LobbyState = {
    roomId: roomRow.roomId,
    roomCode: roomRow.roomCode,
    revision: roomRow.revision,
    hostPlayerId: roomRow.hostPlayerId,
    visibility: roomRow.visibility as RoomVisibility,
    players: playerRows.map((row): LobbyPlayer => ({
      id: row.playerId,
      nickname: row.nickname,
      avatarId: row.avatarId,
      seat: row.seat,
      colorId: row.colorId as RoomColorId | null,
      role: row.role as LobbyPlayerRole,
      status: row.status as LobbyPlayerConnectionStatus,
      ready: row.ready,
    })),
    closedSeats: roomRow.closedSeats,
    selectedMapId: roomRow.selectedMapId,
    settings: roomRow.settings as RoomSettings,
  };

  return LobbyStateSchema.parse(state);
}

function toRoomRow(room: LobbyState): typeof rooms.$inferInsert {
  return {
    roomId: room.roomId,
    roomCode: room.roomCode,
    revision: room.revision,
    hostPlayerId: room.hostPlayerId,
    visibility: room.visibility,
    selectedMapId: room.selectedMapId,
    closedSeats: room.closedSeats,
    settings: room.settings,
    updatedAt: new Date(),
  };
}

function toPlayerRow(roomId: string, player: LobbyPlayer): typeof roomPlayers.$inferInsert {
  return {
    roomId,
    playerId: player.id,
    nickname: player.nickname,
    avatarId: player.avatarId,
    seat: player.seat,
    colorId: player.colorId,
    role: player.role,
    status: player.status,
    ready: player.ready,
  };
}

export class DrizzlePostgresRoomRepository implements RoomRepository {
  constructor(private readonly db: Database) {}

  async save(room: LobbyState, processedActionId?: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { roomId, ...updatable } = toRoomRow(room);
      await tx
        .insert(rooms)
        .values({ roomId, ...updatable })
        .onConflictDoUpdate({ target: rooms.roomId, set: updatable });

      await tx.delete(roomPlayers).where(eq(roomPlayers.roomId, room.roomId));
      if (room.players.length > 0) {
        await tx.insert(roomPlayers).values(room.players.map((p) => toPlayerRow(room.roomId, p)));
      }

      if (processedActionId) {
        await tx
          .insert(roomProcessedActions)
          .values({ roomId: room.roomId, actionId: processedActionId })
          .onConflictDoNothing();
      }
    });
  }

  async findById(roomId: string): Promise<LobbyState | undefined> {
    const [roomRow] = await this.db.select().from(rooms).where(eq(rooms.roomId, roomId)).limit(1);
    if (!roomRow) return undefined;

    const playerRows = await this.db
      .select()
      .from(roomPlayers)
      .where(eq(roomPlayers.roomId, roomId));

    return toLobbyState(roomRow, playerRows);
  }

  async findByCode(roomCode: string): Promise<LobbyState | undefined> {
    const [roomRow] = await this.db
      .select()
      .from(rooms)
      .where(eq(rooms.roomCode, roomCode))
      .limit(1);
    if (!roomRow) return undefined;
    return this.findById(roomRow.roomId);
  }

  async codeExists(roomCode: string): Promise<boolean> {
    const [row] = await this.db
      .select({ roomId: rooms.roomId })
      .from(rooms)
      .where(eq(rooms.roomCode, roomCode))
      .limit(1);
    return !!row;
  }

  async hasProcessedAction(roomId: string, actionId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ actionId: roomProcessedActions.actionId })
      .from(roomProcessedActions)
      .where(
        and(eq(roomProcessedActions.roomId, roomId), eq(roomProcessedActions.actionId, actionId)),
      )
      .limit(1);
    return !!row;
  }
}
