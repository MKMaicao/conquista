"use client";

import { LOBBY_SOCKET_EVENTS, ROOM_COLOR_IDS, type LobbyColorChangedBroadcast, type LobbyConnectionChangedPayload, type LobbyErrorPayload, type LobbyMatchStartedPayload, type LobbyPlayer, type LobbyPlayerJoinedPayload, type LobbyPlayerLeftPayload, type LobbyReadyChangedBroadcast, type LobbySeatChangedBroadcast, type LobbySettingsChangedBroadcast, type LobbyMapChangedBroadcast, type LobbyState, type LobbyStatePayload, type RoomColorId, type RoomSettings } from "@conquista/shared";
import { Badge, Button, ConnectionStatus, Modal, PlayerSlot, Toast, type ConnectionState } from "@conquista/ui";
import { io } from "socket.io-client";
import { useEffect, useMemo, useRef, useState } from "react";
import { API_URL, createInviteLink } from "./lobby-api";

const colorLabels: Record<RoomColorId, string> = { cyan: "Ciano", green: "Verde", yellow: "Amarelo", orange: "Laranja", red: "Vermelho", purple: "Roxo", blue: "Azul", pink: "Rosa" };

function toStatus(status: LobbyPlayer["status"]): "connected" | "disconnected" | "afk" {
  if (status === "CONNECTED") return "connected";
  if (status === "AFK") return "afk";
  return "disconnected";
}

export function LobbyRoom({ initialRoom, onLeave, onMatchStarted, viewerPlayerId }: { initialRoom: LobbyState; onLeave?: () => void; onMatchStarted?: (matchId: string) => void; viewerPlayerId?: string }) {
  const [room, setRoom] = useState(initialRoom);
  const roomRef = useRef(initialRoom);
  const socketRef = useRef<ReturnType<typeof io> | null>(null);
  const [colorPlayerId, setColorPlayerId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [inviteStatus, setInviteStatus] = useState<"idle" | "copied" | "shared" | "error">("idle");
  const [notice, setNotice] = useState<string | null>(null);
  const [matchStarted, setMatchStarted] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>("reconnecting");
  const players = room.players;
  const participants = players.filter((player) => player.seat !== null);
  const spectators = players.filter((player) => player.role === "SPECTATOR");
  const allReady = participants.length >= 2 && participants.every((player) => player.ready);
  const selectedPlayer = players.find((player) => player.id === colorPlayerId);
  const effectiveViewerId = viewerPlayerId ?? initialRoom.hostPlayerId;
  const isHost = effectiveViewerId === room.hostPlayerId;
  const settings = room.settings;
  const visibility = room.visibility;
  const viewerRole = isHost ? "HOST" : "PLAYER";
  const occupiedColors = useMemo(() => new Set(players.filter((player) => player.id !== colorPlayerId).map((player) => player.colorId).filter((color): color is RoomColorId => color !== null)), [players, colorPlayerId]);

  useEffect(() => { roomRef.current = room; }, [room]);
  useEffect(() => {
    const socket = io(API_URL, { withCredentials: true, autoConnect: false });
    socketRef.current = socket;
    const patchPlayer = (playerId: string, patch: Partial<LobbyPlayer>, revision: number) => setRoom((current) => revision < current.revision ? current : { ...current, revision, players: current.players.map((player) => player.id === playerId ? { ...player, ...patch } : player) });
    const onConnect = () => { setConnection("connected"); socket.emit(LOBBY_SOCKET_EVENTS.JOIN, { roomId: initialRoom.roomId }); };
    const onDisconnect = () => setConnection("reconnecting");
    const onConnectError = () => setConnection("offline");
    const onState = ({ state }: LobbyStatePayload) => setRoom(state);
    const onSeat = ({ playerId, seat, revision }: LobbySeatChangedBroadcast) => patchPlayer(playerId, { seat }, revision);
    const onColor = ({ playerId, colorId, revision }: LobbyColorChangedBroadcast) => patchPlayer(playerId, { colorId }, revision);
    const onReady = ({ playerId, ready, revision }: LobbyReadyChangedBroadcast) => patchPlayer(playerId, { ready }, revision);
    const onConnection = ({ playerId, status, revision }: LobbyConnectionChangedPayload) => patchPlayer(playerId, { status }, revision);
    const onSettings = ({ settings, revision }: LobbySettingsChangedBroadcast) => setRoom((current) => revision < current.revision ? current : { ...current, settings, revision });
    const onMap = ({ selectedMapId, revision }: LobbyMapChangedBroadcast) => setRoom((current) => revision < current.revision ? current : { ...current, selectedMapId, revision });
    const onJoined = ({ player, revision }: LobbyPlayerJoinedPayload) => setRoom((current) => revision < current.revision ? current : { ...current, revision, players: [...current.players.filter((item) => item.id !== player.id), player] });
    const onLeft = ({ playerId, revision }: LobbyPlayerLeftPayload) => setRoom((current) => revision < current.revision ? current : { ...current, revision, players: current.players.filter((player) => player.id !== playerId) });
    const onStarted = ({ matchId, revision }: LobbyMatchStartedPayload) => { setRoom((current) => ({ ...current, revision: Math.max(current.revision, revision) })); setMatchStarted(true); if (matchId) onMatchStarted?.(matchId); else setNotice("A partida iniciou, mas o servidor não informou seu identificador."); };
    const onError = (error: LobbyErrorPayload) => { console.error("Lobby action failed", error); setNotice(error.message); };
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on(LOBBY_SOCKET_EVENTS.STATE, onState);
    socket.on(LOBBY_SOCKET_EVENTS.SEAT_CHANGED, onSeat);
    socket.on(LOBBY_SOCKET_EVENTS.COLOR_CHANGED, onColor);
    socket.on(LOBBY_SOCKET_EVENTS.READY_CHANGED, onReady);
    socket.on(LOBBY_SOCKET_EVENTS.CONNECTION_CHANGED, onConnection);
    socket.on(LOBBY_SOCKET_EVENTS.SETTINGS_CHANGED, onSettings);
    socket.on(LOBBY_SOCKET_EVENTS.MAP_CHANGED, onMap);
    socket.on(LOBBY_SOCKET_EVENTS.PLAYER_JOINED, onJoined);
    socket.on(LOBBY_SOCKET_EVENTS.PLAYER_LEFT, onLeft);
    socket.on(LOBBY_SOCKET_EVENTS.MATCH_STARTED, onStarted);
    socket.on(LOBBY_SOCKET_EVENTS.ERROR, onError);
    socket.connect();
    return () => { socket.off(); socket.disconnect(); socketRef.current = null; };
  }, [initialRoom.roomId, onMatchStarted]);

  function emitMutation(event: string, payload: Record<string, unknown> = {}) { socketRef.current?.emit(event, { actionId: crypto.randomUUID(), expectedRevision: roomRef.current.revision, ...payload }); }
  function updatePlayer(_playerId: string, patch: Partial<LobbyPlayer>) {
    if ("ready" in patch) emitMutation(LOBBY_SOCKET_EVENTS.READY_CHANGED, { ready: patch.ready });
    else if ("colorId" in patch) emitMutation(LOBBY_SOCKET_EVENTS.COLOR_CHANGED, { colorId: patch.colorId });
    else if ("seat" in patch) emitMutation(LOBBY_SOCKET_EVENTS.SEAT_CHANGED, { seat: patch.seat });
  }
  function updateSetting<K extends keyof RoomSettings>(key: K, value: RoomSettings[K]) { emitMutation(LOBBY_SOCKET_EVENTS.SETTINGS_CHANGED, { settings: { [key]: value } }); }
  function setVisibility() { setNotice("A visibilidade é definida na criação desta sala."); }
  async function getInviteUrl() { return (await createInviteLink(room.roomId)).inviteUrl; }
  async function copyInvite(nextStatus: "copied" | "shared" = "copied") { try { await navigator.clipboard.writeText(await getInviteUrl()); setInviteStatus(nextStatus); } catch { setInviteStatus("error"); } }
  async function shareInvite() { try { const inviteUrl = await getInviteUrl(); if (navigator.share) { await navigator.share({ title: "Sala Conquista", text: `Entre na sala ${room.roomCode}`, url: inviteUrl }); setInviteStatus("shared"); } else { await navigator.clipboard.writeText(inviteUrl); setInviteStatus("shared"); } } catch { setInviteStatus("error"); } }

  const notReady = participants.filter((player) => !player.ready).length;
  const blockedReason = matchStarted ? "A partida está começando…" : participants.length < 2 ? "São necessários pelo menos 2 participantes sentados." : notReady > 0 ? `Aguardando ${notReady} ${notReady === 1 ? "participante ficar pronto" : "participantes ficarem prontos"}.` : viewerRole === "HOST" ? "Todos prontos. Você pode iniciar a partida." : "Todos prontos. Aguardando o anfitrião iniciar.";

  return <main className="lobby-shell">
    <div className="lobby-backdrop" aria-hidden="true" />
    <header className="lobby-header">
      <div className="lobby-heading"><span className="eyebrow">{participants.length}/8 participantes</span><h1>Sala de operações</h1></div>
      <div className="lobby-header__tools">
        <div className="map-name-chip"><span>Mapa</span><strong>Clássico</strong></div>
        <div className="room-code-card"><span>Código</span><strong>{initialRoom.roomCode}</strong></div>
        <button type="button" className="settings-button" aria-label="Abrir configurações da sala" onClick={() => setSettingsOpen(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z" /><path d="m19.4 15 .1.1 1.2 2.1-2.1 2.1-2.1-1.2-.2-.1a8 8 0 0 1-2.1 1.2V22h-3v-2.4a8 8 0 0 1-2.1-1.2l-.2.1-2.1 1.2-2.1-2.1L4.5 15v-.2a8 8 0 0 1-1.1-2.1H1v-3h2.4a8 8 0 0 1 1.1-2.1v-.2L3.3 5.3l2.1-2.1L8 4.5h.2a8 8 0 0 1 2.1-1.1V1h3v2.4a8 8 0 0 1 2.1 1.1h.2l2.1-1.2 2.1 2.1L18.5 8v.2a8 8 0 0 1 1.1 2.1H22v3h-2.4a8 8 0 0 1-1.2 2.1Z" /></svg><span>Configurações</span></button>
      </div>
    </header>
    <section className="lobby-layout">
      <section className="seats-panel" aria-labelledby="seats-title">
        <h2 id="seats-title" className="visually-hidden">Assentos</h2>
        <div className="seat-grid" role="list" aria-label="Oito assentos da sala">{Array.from({ length: 8 }, (_, index) => { const seat = index + 1; const player = players.find((item) => item.seat === seat); const closed = room.closedSeats.includes(seat); return <SeatCard key={seat} seat={seat} roomCode={initialRoom.roomCode} player={player} closed={closed} editable={player?.id === effectiveViewerId} onColor={() => player && setColorPlayerId(player.id)} onReady={() => player && updatePlayer(player.id, { ready: !player.ready })} />; })}</div>
        <div className="lobby-actions"><div className="invite-actions"><Button variant="secondary" size="sm" onClick={() => void copyInvite()}>Copiar convite</Button><Button variant="ghost" size="sm" onClick={() => void shareInvite()}>Compartilhar</Button>{inviteStatus !== "idle" && <span role="status" className={inviteStatus === "error" ? "is-error" : undefined}>{inviteStatus === "copied" ? "Convite copiado." : inviteStatus === "shared" ? "Convite compartilhado." : "Não foi possível copiar o convite."}</span>}</div></div>
      </section>
      <aside className="lobby-sidebar">
        <section className="lobby-side-block" aria-labelledby="spectators-title"><h2 id="spectators-title">{`Espectadores · ${spectators.length}`}</h2><div className="spectator-list">{spectators.length ? spectators.map((player) => <PlayerSlot key={player.id} nickname={player.nickname} avatarFallback="ES" status={toStatus(player.status)} role="Espectador" />) : <p>Nenhum espectador na sala.</p>}</div><p className="capacity-note">Com os oito assentos ocupados, quem chegar entra como espectador e acompanha sem jogar.</p></section>
        <section className="lobby-side-block" aria-labelledby="rules-title"><h2 id="rules-title">Regras da campanha</h2><dl className="rules-summary"><div><dt>Vitória</dt><dd>{settings.victoryMode === "DOMINATION" ? "Dominação" : "Objetivos secretos"}</dd></div><div><dt>Turno</dt><dd>{Math.round(settings.turnDurationSeconds / 60)} min</dd></div><div><dt>Antártida</dt><dd>{settings.antarcticaEnabled ? "Ativada" : "Desativada"}</dd></div><div><dt>Sala</dt><dd>{visibility === "PUBLIC" ? "Pública" : "Privada"}</dd></div></dl><button type="button" className="text-link" onClick={() => setSettingsOpen(true)}>{viewerRole === "HOST" ? "Alterar regras" : "Ver todas as regras"}</button></section>
      </aside>
    </section>
    <footer className="lobby-footer">
      <div className="lobby-footer__left">{onLeave && <Button variant="ghost" onClick={() => { socketRef.current?.emit(LOBBY_SOCKET_EVENTS.LEAVE); onLeave(); }}>Sair da sala</Button>}<ConnectionStatus state={connection} /></div>
      <div className="lobby-footer__start"><p id="start-reason" className={allReady ? "is-ready" : undefined}>{blockedReason}</p>{viewerRole === "HOST" && <span className="start-button-wrap"><Button size="lg" aria-describedby="start-reason" disabled={!allReady || matchStarted} onClick={() => emitMutation(LOBBY_SOCKET_EVENTS.START_REQUESTED)}>{matchStarted ? "Partida iniciada" : "Jogar agora"}</Button></span>}</div>
    </footer>
    {notice && <div className="lobby-toast"><Toast tone="warning" onDismiss={() => setNotice(null)}>{notice}</Toast></div>}
    <Modal open={settingsOpen} onOpenChange={setSettingsOpen} title="Configurações da sala" description={viewerRole === "HOST" ? "Defina as regras antes de iniciar." : "Regras definidas pelo anfitrião."}><RoomSettingsPanel settings={settings} visibility={visibility} editable={viewerRole === "HOST"} onSetting={updateSetting} onVisibility={setVisibility} /></Modal>
    <Modal open={selectedPlayer !== undefined} onOpenChange={(open) => !open && setColorPlayerId(null)} size="sm" title="Escolha sua cor" description={`Cor de ${selectedPlayer?.nickname ?? "jogador"} no mapa e na sala. Cores já usadas ficam indisponíveis.`}><div className="color-picker">{ROOM_COLOR_IDS.map((color) => <button key={color} aria-label={`Escolher cor ${colorLabels[color]}`} disabled={occupiedColors.has(color)} className="color-swatch" style={{ "--swatch": `var(--cq-player-${color})` } as React.CSSProperties} onClick={() => { if (colorPlayerId) updatePlayer(colorPlayerId, { colorId: color }); setColorPlayerId(null); }}><span aria-hidden="true" />{colorLabels[color]}</button>)}</div></Modal>
  </main>;
}

function SeatCard({ seat, roomCode, player, closed, editable, onColor, onReady }: { seat: number; roomCode: string; player: LobbyPlayer | undefined; closed: boolean; editable: boolean; onColor: () => void; onReady: () => void }) {
  if (!player) return <article role="listitem" className={`seat-card seat-card--empty${closed ? " seat-card--closed" : ""}`} aria-label={`Assento ${seat}: ${closed ? "fechado" : "disponível"}`}><span className="seat-number">{String(seat).padStart(2, "0")}</span><div className="empty-seat-icon" aria-hidden="true">{closed ? "×" : "+"}</div><strong>{closed ? "Assento fechado" : "Vaga disponível"}</strong><small>{closed ? "Indisponível nesta sala" : <>Convide com o código <b>{roomCode}</b></>}</small></article>;
  const connection = toStatus(player.status);
  return <article role="listitem" className={`seat-card${player.ready ? " is-ready" : ""}${editable ? " is-viewer" : ""}`} aria-label={`Assento ${seat}: ${player.nickname}`} style={{ "--player-color": player.colorId ? `var(--cq-player-${player.colorId})` : "var(--cq-bone-dim)" } as React.CSSProperties}><span className="seat-number">{String(seat).padStart(2, "0")}</span><PlayerSlot nickname={player.nickname} avatarFallback={player.avatarId.slice(-2)} {...(player.colorId ? { colorId: player.colorId } : {})} status={connection} role={player.role === "HOST" ? "Anfitrião" : editable ? "Você" : "Participante"} /><div className="seat-card__controls">{editable ? <><button type="button" onClick={onReady} aria-label={`${player.ready ? "Marcar como não pronto" : "Marcar como pronto"}: ${player.nickname}`} className={player.ready ? undefined : "is-primary"}>{player.ready ? "Cancelar pronto" : "Ficar pronto"}</button><button type="button" onClick={onColor} aria-label={`Trocar cor de ${player.nickname}`}>Trocar cor</button></> : <Badge status={player.ready ? "ready" : "neutral"}>{player.ready ? "Pronto" : "Não pronto"}</Badge>}{!player.colorId && <span className="seat-card__hint">Sem cor</span>}</div></article>;
}

function RoomSettingsPanel({ settings, visibility, editable, onSetting, onVisibility }: { settings: RoomSettings; visibility: LobbyState["visibility"]; editable: boolean; onSetting: <K extends keyof RoomSettings>(key: K, value: RoomSettings[K]) => void; onVisibility: (value: LobbyState["visibility"]) => void }) {
  const toggles: Array<{ key: keyof Pick<RoomSettings, "antarcticaEnabled" | "capitalsEnabled" | "fortressesEnabled" | "aerialBombardmentEnabled" | "aerialTransportEnabled">; label: string }> = [{ key: "antarcticaEnabled", label: "Antártida" }, { key: "capitalsEnabled", label: "Capitais" }, { key: "fortressesEnabled", label: "Fortalezas" }, { key: "aerialBombardmentEnabled", label: "Bombardeio aéreo" }, { key: "aerialTransportEnabled", label: "Transporte aéreo" }];
  return <div className="settings-list"><div className="setting-static"><span>Mapa</span><strong>Clássico</strong></div><label>Modo de vitória<select disabled={!editable} value={settings.victoryMode} onChange={(event) => onSetting("victoryMode", event.target.value as RoomSettings["victoryMode"])}><option value="SECRET_OBJECTIVES">Objetivos Secretos</option><option value="DOMINATION">Dominação</option></select></label>{toggles.map(({ key, label }) => <label className="setting-toggle" key={key}><span>{label}</span><input type="checkbox" disabled={!editable} checked={settings[key]} onChange={(event) => onSetting(key, event.target.checked)} /></label>)}<label>Duração do turno<select disabled={!editable} value={settings.turnDurationSeconds} onChange={(event) => onSetting("turnDurationSeconds", Number(event.target.value))}><option value={120}>2 minutos</option><option value={180}>3 minutos</option><option value={300}>5 minutos</option></select></label><label>Visibilidade<select disabled={!editable} value={visibility} onChange={(event) => onVisibility(event.target.value as LobbyState["visibility"])}><option value="PUBLIC">Pública</option><option value="PRIVATE">Privada</option></select></label></div>;
}
