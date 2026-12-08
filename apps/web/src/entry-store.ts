import { create } from "zustand";

export const AVATARS = [
  { id: "avatar-01", initials: "AL", label: "Analista" },
  { id: "avatar-02", initials: "VN", label: "Vanguarda" },
  { id: "avatar-03", initials: "ET", label: "Estrategista" },
  { id: "avatar-04", initials: "EX", label: "Explorador" },
] as const;

type EntryState = { nickname: string; avatarId: string; playerId: string | null; setNickname: (nickname: string) => void; setAvatarId: (avatarId: string) => void; setPlayerId: (playerId: string) => void; reset: () => void };
const initialState = { nickname: "", avatarId: AVATARS[0].id, playerId: null };
export const useEntryStore = create<EntryState>((set) => ({ ...initialState, setNickname: (nickname) => set({ nickname }), setAvatarId: (avatarId) => set({ avatarId }), setPlayerId: (playerId) => set({ playerId }), reset: () => set(initialState) }));
