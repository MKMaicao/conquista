import type { LobbyPlayer } from "./player.js";
import type { LobbyState } from "./room.js";
import { DEFAULT_ROOM_SETTINGS } from "./settings.js";

const mockPlayers: LobbyPlayer[] = [
  {
    id: "player-1",
    nickname: "Comandante Silva",
    avatarId: "avatar-01",
    seat: 1,
    colorId: "cyan",
    role: "HOST",
    status: "CONNECTED",
    ready: true,
  },
  {
    id: "player-2",
    nickname: "General Rocha",
    avatarId: "avatar-02",
    seat: 2,
    colorId: "red",
    role: "PLAYER",
    status: "CONNECTED",
    ready: true,
  },
  {
    id: "player-3",
    nickname: "Almirante Costa",
    avatarId: "avatar-03",
    seat: 3,
    colorId: "green",
    role: "PLAYER",
    status: "DISCONNECTED",
    ready: false,
  },
  {
    id: "player-4",
    nickname: "Major Andrade",
    avatarId: "avatar-04",
    seat: 4,
    colorId: "yellow",
    role: "PLAYER",
    status: "AFK",
    ready: true,
  },
  {
    id: "player-5",
    nickname: "Coronel Nunes",
    avatarId: "avatar-05",
    seat: null,
    colorId: null,
    role: "SPECTATOR",
    status: "CONNECTED",
    ready: false,
  },
];

export const mockLobbyState: LobbyState = {
  roomId: "room-mock-001",
  roomCode: "7XQ9K2",
  revision: 4,
  hostPlayerId: "player-1",
  visibility: "PUBLIC",
  players: mockPlayers,
  closedSeats: [8],
  selectedMapId: "classic",
  settings: DEFAULT_ROOM_SETTINGS,
};
