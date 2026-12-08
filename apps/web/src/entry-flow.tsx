"use client";

import { RoomCodeSchema, type LobbyState } from "@conquista/shared";
import { Button, LoadingState, MapCard } from "@conquista/ui";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AVATARS, useEntryStore } from "./entry-store";
import { createGuestSession, createLobbyRoom, getLobbyRoom, joinLobbyRoom, LobbyApiError } from "./lobby-api";
import { LobbyRoom } from "./lobby-room";
import { getMatch } from "./match-api";
import { MatchRoom } from "./match-room";

type Screen = "IDENTITY" | "ROOM_ACTION" | "MAP_SELECTION" | "LOBBY" | "MATCH";
type FriendlyError = "INVALID_CODE" | "ROOM_NOT_FOUND" | "ROOM_FULL" | null;
const errorMessages: Record<Exclude<FriendlyError, null>, string> = {
  INVALID_CODE: "Confira o código: ele deve ter seis caracteres válidos.",
  ROOM_NOT_FOUND: "Não encontramos essa sala. Confirme o código com quem enviou o convite.",
  ROOM_FULL: "Os oito assentos estão ocupados. Aguarde uma vaga ou entre como espectador mais tarde.",
};
const ROOM_STORAGE_KEY = "conquista.active-room";
type PersistedRoom = { roomId: string; playerId: string | null; matchId?: string };

function persistRoom(roomId: string, playerId: string | null, matchId?: string) {
  window.localStorage.setItem(ROOM_STORAGE_KEY, JSON.stringify({ roomId, playerId, ...(matchId ? { matchId } : {}) } satisfies PersistedRoom));
}

export function EntryFlow() {
  const { nickname, avatarId, playerId, setNickname, setAvatarId, setPlayerId } = useEntryStore();
  const [screen, setScreen] = useState<Screen>("IDENTITY");
  const [room, setRoom] = useState<LobbyState | null>(null);
  const [matchId, setMatchId] = useState<string | null>(null);
  const [roomName, setRoomName] = useState("Operação Horizonte");
  const [visibility, setVisibility] = useState<"PUBLIC" | "PRIVATE">("PRIVATE");
  const [roomCode, setRoomCode] = useState("");
  const [pendingAction, setPendingAction] = useState<"IDENTITY" | "CREATE" | "JOIN" | null>(null);
  const [error, setError] = useState<FriendlyError>(null);
  const [identityError, setIdentityError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState<"ROOM" | "MATCH" | null>(null);

  useEffect(() => {
    const stored = window.localStorage.getItem(ROOM_STORAGE_KEY);
    if (!stored) return;
    let persisted: PersistedRoom;
    try { persisted = JSON.parse(stored) as PersistedRoom; }
    catch { window.localStorage.removeItem(ROOM_STORAGE_KEY); return; }
    if (!persisted.roomId) { window.localStorage.removeItem(ROOM_STORAGE_KEY); return; }
    setRestoring(persisted.matchId ? "MATCH" : "ROOM");
    void getLobbyRoom(persisted.roomId).then(async ({ room: restoredRoom }) => {
      if (persisted.playerId) setPlayerId(persisted.playerId);
      setRoom(restoredRoom);
      if (persisted.matchId) {
        await getMatch(persisted.matchId);
        setMatchId(persisted.matchId);
        setScreen("MATCH");
      } else setScreen("LOBBY");
    }).catch(() => window.localStorage.removeItem(ROOM_STORAGE_KEY)).finally(() => setRestoring(null));
  }, [setPlayerId]);

  async function submitIdentity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedNickname = nickname.trim();
    if (trimmedNickname.length < 2) return;
    setIdentityError(null);
    setPendingAction("IDENTITY");
    try {
      const identity = await createGuestSession({ nickname: trimmedNickname, avatarId });
      setNickname(identity.nickname); setAvatarId(identity.avatarId); setPlayerId(identity.playerId); setScreen("ROOM_ACTION");
    } catch (requestError) {
      setIdentityError(requestError instanceof LobbyApiError ? requestError.message : "Não foi possível criar sua sessão. Tente novamente.");
    } finally { setPendingAction(null); }
  }

  async function createRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!roomName.trim()) return;
    setError(null); setPendingAction("CREATE");
    try {
      const response = await createLobbyRoom({ visibility, selectedMapId: "classic" });
      setRoom(response.room); persistRoom(response.room.roomId, playerId); setScreen("MAP_SELECTION");
    } catch { setError("ROOM_NOT_FOUND"); }
    finally { setPendingAction(null); }
  }

  async function joinRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedCode = roomCode.trim().toUpperCase();
    setRoomCode(normalizedCode); setError(null);
    if (!RoomCodeSchema.safeParse(normalizedCode).success) { setError("INVALID_CODE"); return; }
    setPendingAction("JOIN");
    try {
      const response = await joinLobbyRoom(normalizedCode);
      setRoom(response.room); persistRoom(response.room.roomId, playerId); setScreen("LOBBY");
    } catch (requestError) {
      setError(requestError instanceof LobbyApiError && requestError.code === "ROOM_FULL" ? "ROOM_FULL" : "ROOM_NOT_FOUND");
    } finally { setPendingAction(null); }
  }

  if (screen === "MATCH" && matchId) return <MatchRoom matchId={matchId} {...(playerId ? { viewerPlayerId: playerId } : {})} onReturnToLobby={() => { window.localStorage.removeItem(ROOM_STORAGE_KEY); setMatchId(null); setRoom(null); setScreen("ROOM_ACTION"); }} />;
  if (screen === "LOBBY" && room) return <LobbyRoom initialRoom={room} {...(playerId ? { viewerPlayerId: playerId } : {})} onMatchStarted={(startedMatchId) => { setMatchId(startedMatchId); persistRoom(room.roomId, playerId, startedMatchId); setScreen("MATCH"); }} onLeave={() => { window.localStorage.removeItem(ROOM_STORAGE_KEY); setRoom(null); setScreen("ROOM_ACTION"); }} />;
  if (screen === "MAP_SELECTION" && room) return <MapSelection onBack={() => setScreen("ROOM_ACTION")} onConfirm={() => { persistRoom(room.roomId, playerId); setScreen("LOBBY"); }} />;

  return <EntryShell variant={screen === "IDENTITY" ? "identity" : "rooms"}>
    {restoring ? <section className="entry-restoring"><LoadingState label={restoring === "MATCH" ? "Retomando sua partida…" : "Retornando à sala…"} /></section>
      : screen === "IDENTITY" ? <IdentityScreen nickname={nickname} avatarId={avatarId} pending={pendingAction === "IDENTITY"} error={identityError} onNickname={setNickname} onAvatar={setAvatarId} onSubmit={submitIdentity} />
      : <RoomActionScreen nickname={nickname} roomName={roomName} visibility={visibility} roomCode={roomCode} pending={pendingAction} error={error} onEdit={() => setScreen("IDENTITY")} onRoomName={setRoomName} onVisibility={setVisibility} onRoomCode={setRoomCode} onCreate={createRoom} onJoin={joinRoom} />}
  </EntryShell>;
}

/** Moldura comum às telas de entrada: fundo de mapa próprio, malha de coordenadas e marca. */
function EntryShell({ variant, children }: { variant: "identity" | "rooms" | "maps"; children: ReactNode }) {
  return <main className={`entry-shell entry-shell--${variant}`}>
    <div className="entry-backdrop" aria-hidden="true" />
    <header className="entry-topbar"><Brand /><span className="entry-topbar__meta">V1 · Mapa Clássico</span></header>
    {children}
  </main>;
}

function Brand() {
  return <div className="entry-brand"><span className="entry-brand__mark" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M16 2 29 9v14l-13 7L3 23V9z" /><path d="M21 11.5a6 6 0 1 0 0 9" /></svg></span><strong>Conquista</strong></div>;
}

function IdentityScreen({ nickname, avatarId, pending, error, onNickname, onAvatar, onSubmit }: { nickname: string; avatarId: string; pending: boolean; error: string | null; onNickname: (value: string) => void; onAvatar: (value: string) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <section className="entry-stage">
    <div className="entry-hero">
      <h1 className="entry-wordmark">Conquista</h1>
      <p>Estratégia territorial para até oito comandantes. Escolha um apelido e entre na sala de operações.</p>
    </div>
    <form onSubmit={onSubmit} className="entry-card entry-form" aria-label="Identificação">
      <label htmlFor="nickname">Apelido</label>
      <input id="nickname" value={nickname} onChange={(event) => onNickname(event.target.value)} minLength={2} maxLength={24} placeholder="Como devemos chamar você?" required autoComplete="nickname" />
      {error && <div role="alert" className="form-error"><strong>Não foi possível continuar.</strong><span>{error}</span></div>}
      <fieldset><legend>Insígnia</legend><div className="avatar-grid">{AVATARS.map((avatar) => <label key={avatar.id} className="avatar-choice"><input type="radio" name="avatar" value={avatar.id} checked={avatarId === avatar.id} onChange={() => onAvatar(avatar.id)} /><span className="avatar-choice__portrait" aria-hidden="true">{avatar.initials}</span><span>{avatar.label}</span></label>)}</div></fieldset>
      <Button type="submit" size="lg" disabled={nickname.trim().length < 2 || pending}>{pending ? "Conectando…" : "Continuar"}</Button>
      <p className="form-note">{nickname.trim().length < 2 ? "O apelido precisa de pelo menos 2 caracteres." : "Sessão de convidado — nenhum cadastro necessário."}</p>
    </form>
  </section>;
}

function RoomActionScreen({ nickname, roomName, visibility, roomCode, pending, error, onEdit, onRoomName, onVisibility, onRoomCode, onCreate, onJoin }: { nickname: string; roomName: string; visibility: "PUBLIC" | "PRIVATE"; roomCode: string; pending: "IDENTITY" | "CREATE" | "JOIN" | null; error: FriendlyError; onEdit: () => void; onRoomName: (value: string) => void; onVisibility: (value: "PUBLIC" | "PRIVATE") => void; onRoomCode: (value: string) => void; onCreate: (event: FormEvent<HTMLFormElement>) => void; onJoin: (event: FormEvent<HTMLFormElement>) => void }) {
  return <section className="room-stage">
    <header className="room-stage__header"><div><span className="eyebrow">BEM-VINDO, {nickname.toUpperCase()}</span><h1>Prepare sua próxima campanha.</h1></div><button type="button" className="text-action" onClick={onEdit}>Editar perfil</button></header>
    <div className="room-options">
      <form onSubmit={onCreate} className="command-option entry-form" aria-labelledby="create-room-title">
        <div className="command-option__head"><span className="command-option__icon" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M8 29V4" /><path d="M8 5h16l-4 5 4 5H8" /></svg></span><div><h2 id="create-room-title">Criar sala</h2><p>Você comanda a sala, escolhe o mapa e define as regras.</p></div></div>
        <label htmlFor="room-name">Nome da sala</label>
        <input id="room-name" value={roomName} onChange={(event) => onRoomName(event.target.value)} maxLength={40} required />
        <fieldset><legend>Visibilidade</legend><div className="segmented"><label><input type="radio" name="visibility" checked={visibility === "PRIVATE"} onChange={() => onVisibility("PRIVATE")} />Privada</label><label><input type="radio" name="visibility" checked={visibility === "PUBLIC"} onChange={() => onVisibility("PUBLIC")} />Pública</label></div></fieldset>
        <Button type="submit" size="lg" disabled={pending !== null}>{pending === "CREATE" ? "Criando sala…" : "Criar sala"}</Button>
      </form>
      <form onSubmit={onJoin} className="command-option entry-form" noValidate aria-labelledby="join-room-title">
        <div className="command-option__head"><span className="command-option__icon" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M13 5h13v22H13" /><path d="M4 16h15" /><path d="m14 11 5 5-5 5" /></svg></span><div><h2 id="join-room-title">Entrar em sala</h2><p>Use o código de seis caracteres enviado pelo anfitrião.</p></div></div>
        <label htmlFor="room-code">Código da sala</label>
        <input id="room-code" className="code-input" value={roomCode} onChange={(event) => onRoomCode(event.target.value.toUpperCase())} maxLength={6} placeholder="7XQ9K2" autoComplete="off" spellCheck={false} aria-describedby={error ? "room-error" : "room-code-hint"} aria-invalid={error !== null} />
        <p id="room-code-hint" className="form-note">Letras e números, sem espaços.</p>
        {error && <div id="room-error" role="alert" className="form-error"><strong>Não foi possível entrar.</strong><span>{errorMessages[error]}</span></div>}
        <Button type="submit" size="lg" variant="secondary" disabled={pending !== null}>{pending === "JOIN" ? "Localizando sala…" : "Entrar com código"}</Button>
      </form>
    </div>
  </section>;
}

export function MapSelection({ onBack, onConfirm }: { onBack: () => void; onConfirm: (mapId: string) => void }) {
  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const futureMaps = [{ id: "arctic-citadel", name: "Cidadela Boreal", description: "Fortificações sob o gelo.", meta: "Campanha futura", artVariant: "citadel" as const }, { id: "shattered-seas", name: "Mares Fraturados", description: "Rotas entre arquipélagos.", meta: "Campanha futura", artVariant: "archipelago" as const }];
  return <EntryShell variant="maps">
    <section className="map-selector">
      <header className="map-selector-header"><div><span className="eyebrow">Etapa 2 de 3</span><h1>SELECIONE O MAPA</h1></div><p>O mapa vale para toda a campanha e não muda depois que a partida começa.</p></header>
      <div className="map-card-grid" role="group" aria-label="Mapas disponíveis">
        <div className="map-card-grid__primary"><MapCard name="Clássico" description="O mundo dividido em seis continentes. Objetivos secretos, Dominação e cartas clássicas." meta={"2 a 8 jogadores\n71 territórios · 74 com Antártida"} badge="Disponível" selected={selectedMapId === "classic"} onSelect={() => setSelectedMapId("classic")} /></div>
        <div className="map-card-grid__future">{futureMaps.map((map) => <MapCard key={map.id} name={map.name} description={map.description} meta={map.meta} artVariant={map.artVariant} badge="Em breve" disabled />)}</div>
      </div>
      <footer className="map-selector-actions"><Button variant="ghost" onClick={onBack}>Voltar</Button><div><span role="status">{selectedMapId ? "Clássico selecionado." : "Selecione um mapa disponível para continuar."}</span><Button size="lg" disabled={!selectedMapId} onClick={() => selectedMapId && onConfirm(selectedMapId)}>Confirmar mapa</Button></div></footer>
    </section>
  </EntryShell>;
}
