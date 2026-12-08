import {
  boolean,
  char,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  timestamp,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const guestSessions = pgTable("guest_sessions", {
  playerId: uuid("player_id").primaryKey(),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  nickname: varchar("nickname", { length: 24 }).notNull(),
  avatarId: varchar("avatar_id", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const rooms = pgTable("rooms", {
  roomId: uuid("room_id").primaryKey(),
  roomCode: char("room_code", { length: 6 }).notNull().unique(),
  revision: integer("revision").notNull(),
  hostPlayerId: uuid("host_player_id").notNull(),
  visibility: varchar("visibility", { length: 8 }).notNull(),
  selectedMapId: varchar("selected_map_id", { length: 64 }).notNull(),
  closedSeats: jsonb("closed_seats").notNull().$type<number[]>(),
  settings: jsonb("settings").notNull().$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const roomPlayers = pgTable(
  "room_players",
  {
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.roomId, { onDelete: "cascade" }),
    playerId: uuid("player_id").notNull(),
    nickname: varchar("nickname", { length: 24 }).notNull(),
    avatarId: varchar("avatar_id", { length: 64 }).notNull(),
    seat: integer("seat"),
    colorId: varchar("color_id", { length: 16 }),
    role: varchar("role", { length: 16 }).notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    ready: boolean("ready").notNull().default(false),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.roomId, table.playerId] })],
);

export const roomProcessedActions = pgTable(
  "room_processed_actions",
  {
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.roomId, { onDelete: "cascade" }),
    actionId: uuid("action_id").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.roomId, table.actionId] })],
);

export const matches = pgTable("matches", {
  matchId: uuid("match_id").primaryKey(),
  // Uma sala só pode ter uma partida (impede criar duas partidas para a mesma sala).
  roomId: uuid("room_id")
    .notNull()
    .unique()
    .references(() => rooms.roomId, { onDelete: "cascade" }),
  mapId: varchar("map_id", { length: 64 }).notNull(),
  revision: integer("revision").notNull(),
  phase: varchar("phase", { length: 32 }).notNull(),
  activePlayerId: uuid("active_player_id"),
  turnOrder: jsonb("turn_order").notNull().$type<string[]>(),
  settings: jsonb("settings").notNull().$type<Record<string, unknown>>(),
  // Fase 5 — turno terrestre, ataque e conquista.
  turnNumber: integer("turn_number").notNull().default(0),
  turnDeadline: timestamp("turn_deadline", { withTimezone: true }),
  pendingConquest: jsonb("pending_conquest").$type<Record<string, unknown> | null>(),
  winnerId: uuid("winner_id"),
  // Fase 6 — cartas normais (seção 12): posição global da próxima troca, monte de compra
  // (ordem importa — índice 0 é o topo) e descarte, só preenchidos na cópia autoritativa.
  tradeIndex: integer("trade_index").notNull().default(0),
  cardDeck: jsonb("card_deck").notNull().default([]).$type<{ id: string; symbol: string }[]>(),
  cardDiscardPile: jsonb("card_discard_pile")
    .notNull()
    .default([])
    .$type<{ id: string; symbol: string }[]>(),
  // Fase 7 — objetivos secretos, vitória e encerramento (seção 15): motivo/alvo/momento do
  // encerramento formal, sempre nascendo e morrendo junto com winnerId.
  victoryReason: varchar("victory_reason", { length: 16 }),
  winningObjectiveId: varchar("winning_objective_id", { length: 8 }),
  victoryAt: timestamp("victory_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const matchPlayers = pgTable(
  "match_players",
  {
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.matchId, { onDelete: "cascade" }),
    playerId: uuid("player_id").notNull(),
    nickname: varchar("nickname", { length: 24 }).notNull(),
    avatarId: varchar("avatar_id", { length: 64 }).notNull(),
    colorId: varchar("color_id", { length: 16 }).notNull(),
    turnOrder: integer("turn_order").notNull(),
    status: varchar("status", { length: 16 }).notNull(),
    isEliminated: boolean("is_eliminated").notNull().default(false),
    troopsToPlace: integer("troops_to_place").notNull().default(0),
    hasConfirmedInitialDistribution: boolean("has_confirmed_initial_distribution")
      .notNull()
      .default(false),
    // Fase 5: reforços de bônus regional ainda não colocados, por regionId (seção 9).
    regionReinforcements: jsonb("region_reinforcements")
      .notNull()
      .default({})
      .$type<Record<string, number>>(),
    // Fase 6 — cartas normais (seção 12): mão privada do jogador; cardCount nunca é
    // persistido à parte, é sempre derivado de hand.length na hidratação.
    hand: jsonb("hand").notNull().default([]).$type<{ id: string; symbol: string }[]>(),
    hasConqueredThisTurn: boolean("has_conquered_this_turn").notNull().default(false),
    // Fase 7 — objetivos secretos (seção 15): null quando a partida usa Dominação (sem
    // objetivos). Guarda o objeto MatchObjective inteiro (id, alvo de M09, meta congelada,
    // progresso) — sempre completo aqui; a redação por viewer acontece só na rede.
    objective: jsonb("objective").$type<Record<string, unknown> | null>(),
    // Quem eliminou este jogador — só para desambiguar a alternativa de M09 (seção 15).
    eliminatedByPlayerId: uuid("eliminated_by_player_id"),
  },
  (table) => [primaryKey({ columns: [table.matchId, table.playerId] })],
);

export const matchTerritories = pgTable(
  "match_territories",
  {
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.matchId, { onDelete: "cascade" }),
    territoryId: varchar("territory_id", { length: 16 }).notNull(),
    ownerId: uuid("owner_id"),
    troopCount: integer("troop_count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.matchId, table.territoryId] })],
);

export const matchLogEntries = pgTable(
  "match_log_entries",
  {
    id: uuid("id").primaryKey(),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.matchId, { onDelete: "cascade" }),
    type: varchar("type", { length: 64 }).notNull(),
    message: varchar("message", { length: 500 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

export const matchProcessedActions = pgTable(
  "match_processed_actions",
  {
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.matchId, { onDelete: "cascade" }),
    actionId: uuid("action_id").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.matchId, table.actionId] })],
);
