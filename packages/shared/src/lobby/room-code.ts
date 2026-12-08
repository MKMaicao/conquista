import { z } from "zod";

/**
 * Alfabeto do código de sala: maiúsculas e dígitos, sem 0/O/1/I/L,
 * que são visualmente confundíveis entre si.
 */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const ROOM_CODE_LENGTH = 6;

const roomCodePattern = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

export const RoomCodeSchema = z
  .string()
  .length(ROOM_CODE_LENGTH)
  .regex(roomCodePattern, "Código de sala inválido");

export type RoomCode = z.infer<typeof RoomCodeSchema>;
