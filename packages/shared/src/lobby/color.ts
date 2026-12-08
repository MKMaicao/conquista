import { z } from "zod";

export const ROOM_COLOR_IDS = [
  "cyan",
  "green",
  "yellow",
  "orange",
  "red",
  "purple",
  "blue",
  "pink",
] as const;

export const RoomColorIdSchema = z.enum(ROOM_COLOR_IDS);

export type RoomColorId = z.infer<typeof RoomColorIdSchema>;
