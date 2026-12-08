"use client";

import {
  MATCH_SOCKET_EVENTS,
  OBJECTIVE_SUMMARIES,
  type AttackResolvedBroadcast,
  type CardGrantedBroadcast,
  type CardsTradedBroadcast,
  type DistributionCompletedPayload,
  type MatchErrorPayload,
  type MatchObjective,
  type MatchPlayer,
  type MatchState,
  type MatchStatePayload,
  type PlayerConfirmedBroadcast,
  type RoomSettings,
  type TroopsPlacedBroadcast,
} from "@conquista/shared";
import { tradeValueForIndex } from "@conquista/game-engine";
// Subcaminho só com os dados: o índice do pacote também exporta o carregador (node:fs).
import { REGION_BONUSES } from "@conquista/map-schema/dist/region-bonuses.js";
import { Badge, Button, ConnectionStatus, LoadingState, Modal, PhaseIndicator, Toast, type ConnectionState, type Status } from "@conquista/ui";
import { geoEqualEarth, geoGraticule, geoPath, select, zoom, zoomIdentity, type GeoPermissibleObjects, type ZoomBehavior, type ZoomTransform } from "d3";
import { io } from "socket.io-client";
import { useEffect, useMemo, useRef, useState } from "react";
import { API_URL } from "./lobby-api";
import { getMatch } from "./match-api";
import { AttackPanel } from "./attack-panel";
import { CombatFx, type CombatImpact } from "./combat-fx";
import { CardsPanel } from "./cards-panel";
import { ConquestMove } from "./conquest-move";
import { TroopStepper } from "./troop-stepper";

type TerritoryProperties = { code: string; name: string; label: [number, number]; region?: string };
type MapFeature = GeoJSON.Feature<GeoJSON.Geometry, TerritoryProperties>;
type MapData = GeoJSON.FeatureCollection<GeoJSON.Geometry, TerritoryProperties>;
type Connections = { territories: Array<{ code: string; neighbors: Array<{ code: string; type: "terrestre" | "marítima" }> }> };
type MapTransform = Pick<ZoomTransform, "x" | "y" | "k">;
type LabelMode = "hidden" | "contextual" | "automatic";

export const MAP_WIDTH = 1400;
export const MAP_HEIGHT = 680;
export const TERRITORY_LABEL_ZOOM_THRESHOLD = 1.35;
export const TERRITORY_LABEL_AUTO_REVEAL_ZOOM_THRESHOLD = 2.65;
export const TERRITORY_LABEL_ZOOM_HYSTERESIS = 0.12;
export const TERRITORY_LABEL_FADE_DURATION = 180;
export const TERRITORY_LABEL_MIN_FONT_SIZE = 9;
export const TERRITORY_LABEL_MAX_FONT_SIZE = 13;
export const TROOP_MARKER_RADIUS_PX = 16;
export const TROOP_MARKER_SELECTED_RADIUS_PX = 18;
export const TERRITORY_LABEL_COLLISION_DISTANCE = 52;
export const TERRITORY_LABEL_MARKER_GAP = 12;
export const TROOP_NUMBER_MIN_FONT_SIZE = 15;
export const TROOP_NUMBER_MAX_FONT_SIZE = 22;

/** Cores de jogador claras demais para número branco: o número passa a ser escuro com contorno claro. */
const LIGHT_PLAYER_COLORS = new Set(["yellow"]);

/**
 * Plaquetas de bônus regional desenhadas no próprio tabuleiro. Só a POSIÇÃO (lon/lat em mar
 * aberto, ao lado da região) e o acento de cor são apresentação; o valor vem do ruleset
 * (`REGION_BONUSES`, o mesmo que o servidor usa).
 */
const REGION_PLATES: Record<string, { name: string; at: [number, number]; accent: string; anchor?: "start" | "end" }> = {
  north_core: { name: "América do Norte", at: [-174, 40], accent: "#d9a441" },
  central_caribbean: { name: "América Central", at: [-128, 12], accent: "#c9733f" },
  south_america: { name: "América do Sul", at: [-122, -30], accent: "#6fae55" },
  europe: { name: "Europa", at: [-40, 47], accent: "#5f86d0" },
  north_africa: { name: "África do Norte", at: [-56, 23], accent: "#cf9a52" },
  sub_africa: { name: "África Subsaariana", at: [-24, -42], accent: "#b0603e" },
  asia_core: { name: "Ásia", at: [158, 48], accent: "#c4574c" },
  southeast_asia: { name: "Sudeste Asiático", at: [84, -8], accent: "#4fa79c", anchor: "end" },
  oceania: { name: "Oceania", at: [118, -44], accent: "#9273c9", anchor: "end" },
  antarctica: { name: "Antártida", at: [-40, -60], accent: "#9fb3c8" },
};

const TERRITORY_DISPLAY_NAME_OVERRIDES: Record<string, string> = {
  "Brasil e Paraguai": "Brasil",
  "Colômbia e Equador": "Colômbia",
  "Venezuela e Guianas": "Venezuela",
  "Indonésia e Timor-Leste": "Indonésia",
  "Hispaniola e Antilhas": "República Dominicana",
};

type TerritoryLabelOffset = { x: number; y: number; textAnchor?: "start" | "middle" | "end" };

// Screen-pixel offsets keep dense island and polar labels clear of fixed-size troop markers.
const TERRITORY_LABEL_OFFSETS_PX: Record<string, TerritoryLabelOffset> = {
  CAM: { x: -31, y: -30, textAnchor: "end" },
  CUBN: { x: -31, y: -29, textAnchor: "end" },
  JAM: { x: 31, y: 31, textAnchor: "start" },
  ANT: { x: 32, y: -30, textAnchor: "start" },
  SGP: { x: -31, y: -29, textAnchor: "end" },
  SUM: { x: -32, y: 31, textAnchor: "end" },
  IDN: { x: 32, y: -31, textAnchor: "start" },
  PNG: { x: 31, y: -30, textAnchor: "start" },
  NZL: { x: 31, y: 31, textAnchor: "start" },
  "ANT-A": { x: -32, y: -30, textAnchor: "end" },
  "ANT-B": { x: 0, y: -32, textAnchor: "middle" },
  "ANT-C": { x: 32, y: -30, textAnchor: "start" },
};

function getDisplayName(feature: MapFeature) {
  return TERRITORY_DISPLAY_NAME_OVERRIDES[feature.properties.name] ?? feature.properties.name;
}

export function MatchRoom({ matchId, viewerPlayerId, onReturnToLobby }: { matchId: string; viewerPlayerId?: string; onReturnToLobby?: () => void }) {
  const [match, setMatch] = useState<MatchState | null>(null);
  const matchRef = useRef<MatchState | null>(null);
  const socketRef = useRef<ReturnType<typeof io> | null>(null);
  const [mapData, setMapData] = useState<MapData | null>(null);
  const [connections, setConnections] = useState<Connections | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [amount, setAmount] = useState(1);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [attackResult, setAttackResult] = useState<AttackResolvedBroadcast | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [objectiveOpen, setObjectiveOpen] = useState(false);
  const [objectiveRevealed, setObjectiveRevealed] = useState(false);
  const [gameOverAnnounced, setGameOverAnnounced] = useState(false);
  const [cardsOpen, setCardsOpen] = useState(false);
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);
  const [tradePending, setTradePending] = useState(false);
  const [reinforcementSummaryOpen, setReinforcementSummaryOpen] = useState(false);
  const [attackPending, setAttackPending] = useState(false);
  const [conquestPending, setConquestPending] = useState(false);
  const [movementIds, setMovementIds] = useState<[string, string] | null>(null);
  const [lossPulseIds, setLossPulseIds] = useState<Set<string>>(new Set());
  // Iteração 8.3: impacto no tabuleiro. Só nasce do evento AO VIVO de ataque resolvido — um estado
  // recebido por reconexão não traz evento, então nenhum efeito antigo se repete.
  const [impact, setImpact] = useState<CombatImpact | null>(null);
  const [attackSeq, setAttackSeq] = useState(0);
  const [playersOpen, setPlayersOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>("reconnecting");
  const [mapTransform, setMapTransform] = useState<MapTransform>({ x: 0, y: 0, k: 1 });
  const [labelMode, setLabelMode] = useState<LabelMode>("hidden");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const mapGroupRef = useRef<SVGGElement | null>(null);
  const zoomBehaviorRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  useEffect(() => { matchRef.current = match; }, [match]);
  useEffect(() => {
    let active = true;
    void Promise.all([
      getMatch(matchId),
      fetch("/maps/classic/territorios.geojson").then((response) => response.json() as Promise<MapData>),
      fetch("/maps/classic/conexoes.json").then((response) => response.json() as Promise<Connections>),
    ]).then(([response, territories, routes]) => {
      if (!active) return;
      if ((matchRef.current?.revision ?? -1) <= response.match.revision) {
        matchRef.current = response.match;
        setMatch(response.match);
      }
      setMapData(territories);
      setConnections(routes);
    }).catch((error: unknown) => active && setNotice(error instanceof Error ? error.message : "Não foi possível carregar a partida."));
    return () => { active = false; };
  }, [matchId]);

  useEffect(() => {
    const socket = io(API_URL, { withCredentials: true, autoConnect: false });
    socketRef.current = socket;
    const onConnect = () => { setConnection("connected"); socket.emit(MATCH_SOCKET_EVENTS.JOIN, { matchId }); };
    const onDisconnect = () => setConnection("reconnecting");
    const onConnectError = () => setConnection("offline");
    const onState = ({ state }: MatchStatePayload) => {
      if ((matchRef.current?.revision ?? -1) > state.revision) return;
      matchRef.current = state;
      setMatch(state);
    };
    const onTroops = (payload: TroopsPlacedBroadcast) => setMatch((current) => {
      if (!current || payload.revision < current.revision) return current;
      const next = {
        ...current,
        revision: payload.revision,
        territories: current.territories.map((territory) => territory.territoryId === payload.territoryId ? { ...territory, ownerId: payload.ownerId, troopCount: payload.troopCount } : territory),
        players: current.players.map((player) => player.playerId === payload.ownerId ? { ...player, troopsToPlace: payload.playerTroopsToPlace } : player),
      };
      matchRef.current = next;
      return next;
    });
    const onConfirmed = (payload: PlayerConfirmedBroadcast) => setMatch((current) => {
      if (!current || payload.revision < current.revision) return current;
      const next = { ...current, revision: payload.revision, players: current.players.map((player) => player.playerId === payload.playerId ? { ...player, hasConfirmedInitialDistribution: true } : player) };
      matchRef.current = next;
      return next;
    });
    const onCompleted = ({ revision }: DistributionCompletedPayload) => setMatch((current) => {
      if (!current || revision < current.revision) return current;
      const next = { ...current, revision };
      matchRef.current = next;
      setNotice("Distribuição concluída. Aguardando a próxima fase.");
      return next;
    });
    const onError = (error: MatchErrorPayload) => { setAttackPending(false); setConquestPending(false); setTradePending(false); setNotice(error.message); };
    const onCardsTraded = (payload: CardsTradedBroadcast) => {
      setTradePending(false); setSelectedCardIds([]);
      const player = matchRef.current?.players.find((item) => item.playerId === payload.playerId);
      setNotice(`${player?.nickname ?? "Um jogador"} recebeu ${payload.tradeValue} reforços pela troca de cartas.`);
    };
    const onCardGranted = (payload: CardGrantedBroadcast) => {
      const player = matchRef.current?.players.find((item) => item.playerId === payload.playerId);
      setNotice(`${player?.nickname ?? "Um jogador"} recebeu uma carta.`);
    };
    const onAttackResolved = (payload: AttackResolvedBroadcast) => {
      // Sem espera artificial: o resultado aparece assim que o servidor responde. O único
      // indicador de rolagem é o dado pequeno no botão enquanto a resposta não chega.
      setAttackPending(false); setAttackResult(payload);
      const key = Date.now(); setAttackSeq(key); setImpact({ key, result: payload });
      window.setTimeout(() => setImpact((current) => current?.key === key ? null : current), 1600);
      const losses = new Set<string>();
      if (payload.attackerLosses > 0) losses.add(payload.originTerritoryId);
      if (payload.defenderLosses > 0) losses.add(payload.targetTerritoryId);
      setLossPulseIds(losses); window.setTimeout(() => setLossPulseIds(new Set()), 700);
    };
    const onGameOver = () => setGameOverAnnounced(true);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on(MATCH_SOCKET_EVENTS.STATE, onState);
    socket.on(MATCH_SOCKET_EVENTS.TROOPS_PLACED, onTroops);
    socket.on(MATCH_SOCKET_EVENTS.PLAYER_CONFIRMED, onConfirmed);
    socket.on(MATCH_SOCKET_EVENTS.DISTRIBUTION_COMPLETED, onCompleted);
    socket.on(MATCH_SOCKET_EVENTS.ATTACK_RESOLVED, onAttackResolved);
    socket.on(MATCH_SOCKET_EVENTS.CARDS_TRADED, onCardsTraded);
    socket.on(MATCH_SOCKET_EVENTS.CARD_GRANTED, onCardGranted);
    socket.on(MATCH_SOCKET_EVENTS.GAME_OVER, onGameOver);
    socket.on(MATCH_SOCKET_EVENTS.ERROR, onError);
    socket.connect();
    return () => { socket.off(); socket.disconnect(); socketRef.current = null; };
  }, [matchId]);

  useEffect(() => {
    if (!svgRef.current || !mapGroupRef.current) return;
    const svg = selectElement(svgRef.current);
    const behavior: ZoomBehavior<SVGSVGElement, unknown> = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 5])
      .on("zoom", (event) => {
        const transform = event.transform as ZoomTransform;
        selectElement(mapGroupRef.current!).attr("transform", transform.toString());
        setMapTransform({ x: transform.x, y: transform.y, k: transform.k });
        setLabelMode((current) => getLabelMode(transform.k, current));
      });
    zoomBehaviorRef.current = behavior;
    svg.call(behavior).call(behavior.transform, zoomIdentity);
    return () => { svg.on(".zoom", null); };
  }, [mapData]);

  const viewer = match?.players.find((player) => player.playerId === viewerPlayerId);
  const activePlayer = match?.players.find((player) => player.playerId === match.activePlayerId);
  const isActiveViewer = Boolean(viewer && match?.activePlayerId === viewer.playerId);
  const selected = match?.territories.find((territory) => territory.territoryId === selectedId);
  const target = match?.territories.find((territory) => territory.territoryId === targetId);
  const selectedFeature = mapData?.features.find((feature) => feature.properties.code === selected?.territoryId);
  const displayName = (territoryId?: string) => {
    const feature = mapData?.features.find((item) => item.properties.code === territoryId);
    return feature ? getDisplayName(feature) : territoryId ?? "—";
  };
  const reinforcementPhase = match?.phase === "TURN_REINFORCEMENT";
  const mandatoryTrade = Boolean(reinforcementPhase && isActiveViewer && viewer && viewer.cardCount >= 5);
  const canTradeCards = Boolean(reinforcementPhase && isActiveViewer);
  const selectedRegionReinforcements = selectedFeature?.properties.region ? viewer?.regionReinforcements[selectedFeature.properties.region] ?? 0 : 0;
  const selectedReinforcements = (viewer?.troopsToPlace ?? 0) + selectedRegionReinforcements;
  const canPlace = ((match?.phase === "INITIAL_DISTRIBUTION" && viewer && !viewer.hasConfirmedInitialDistribution) || (reinforcementPhase && isActiveViewer)) && Boolean(viewer && (reinforcementPhase ? selectedReinforcements : viewer.troopsToPlace) > 0 && selected?.ownerId === viewer.playerId);
  const maxAmount = Math.max(1, reinforcementPhase ? selectedReinforcements : viewer?.troopsToPlace ?? 1);
  const neighbors = useMemo(() => new Set(connections?.territories.find((item) => item.code === selectedId)?.neighbors.map((item) => item.code) ?? []), [connections, selectedId]);
  const attackTargets = useMemo(() => new Set(match?.phase === "TURN_ATTACK" && selected && selected.ownerId === viewerPlayerId && selected.troopCount >= 2 ? match.territories.filter((territory) => neighbors.has(territory.territoryId) && territory.ownerId !== viewerPlayerId).map((territory) => territory.territoryId) : []), [match, neighbors, selected, viewerPlayerId]);
  const redeployTargets = useMemo(() => getOwnedReachable(selectedId, viewerPlayerId, match?.territories ?? [], connections), [connections, match?.territories, selectedId, viewerPlayerId]);
  useEffect(() => setAmount((current) => Math.min(Math.max(current, 1), maxAmount)), [maxAmount]);
  useEffect(() => setSelectedCardIds((current) => current.filter((id) => viewer?.hand.some((card) => card.id === id))), [viewer?.hand]);
  // Uma seleção feita numa fase (ex.: o território empilhado na distribuição inicial) não deve
  // sobreviver à troca de fase — sem isto, o resto do mapa fica preso em "não interativo" (só o
  // território já selecionado ou seus alvos válidos reagem a clique) assim que a próxima fase
  // começa, sem nenhuma pista visual do motivo.
  useEffect(() => { setSelectedId(null); setTargetId(null); setAttackResult(null); }, [match?.phase]);
  useEffect(() => {
    const cancelSelection = (event: KeyboardEvent) => {
      if (event.key === "Escape" && (match?.phase === "TURN_ATTACK" || match?.phase === "TURN_REDEPLOYMENT")) {
        setSelectedId(null); setTargetId(null); setAttackResult(null);
      }
    };
    window.addEventListener("keydown", cancelSelection);
    return () => window.removeEventListener("keydown", cancelSelection);
  }, [match?.phase]);
  useEffect(() => {
    if (!match || match.phase !== "TURN_REINFORCEMENT" || !isActiveViewer || !viewer) return;
    const key = `cq:reinforcements:${match.matchId}:${match.turnNumber}:${viewer.playerId}`;
    if (!localStorage.getItem(key)) { localStorage.setItem(key, "shown"); setReinforcementSummaryOpen(true); }
  }, [isActiveViewer, match?.matchId, match?.phase, match?.turnNumber, viewer?.playerId]);
  useEffect(() => {
    if (attackPending || match?.pendingConquest) setLogOpen(false);
  }, [attackPending, match?.pendingConquest]);
  useEffect(() => {
    if (match?.pendingConquest) return;
    setConquestPending(false);
    // Assim que o avanço obrigatório é confirmado (only então `movementIds` existe — ver
    // `confirmConquest`), a fase continua TURN_ATTACK (nada muda `match.phase`), então o
    // `useEffect` que limpa `attackResult` por troca de fase nunca dispara aqui. Sem isto, o
    // resultado da rolagem que conquistou continua preso em tela com `result.conquered=true`,
    // que esconde tanto o "Recuar" do AttackPanel quanto o da barra global (guardado por
    // `!attackResult`) — nenhum botão de recuo sobra na tela depois de uma conquista.
    if (movementIds) {
      setAttackResult(null); setSelectedId(null); setTargetId(null);
      window.setTimeout(() => setMovementIds(null), 850);
    }
  }, [match?.pendingConquest, movementIds]);
  useEffect(() => {
    const focusOriginId = match?.pendingConquest?.originTerritoryId ?? selectedId;
    const focusTargetId = match?.pendingConquest?.conqueredTerritoryId ?? targetId;
    if (!focusOriginId || !focusTargetId || !mapData || !svgRef.current || !zoomBehaviorRef.current) return;
    const projection = geoEqualEarth().fitSize([MAP_WIDTH, MAP_HEIGHT], mapData as GeoPermissibleObjects);
    const originFeature = mapData.features.find((feature) => feature.properties.code === focusOriginId);
    const targetFeature = mapData.features.find((feature) => feature.properties.code === focusTargetId);
    const from = originFeature ? projection(originFeature.properties.label) : null; const to = targetFeature ? projection(targetFeature.properties.label) : null;
    if (!from || !to) return;
    const scale = Math.min(3.2, Math.max(1.7, 620 / Math.max(180, Math.abs(from[0] - to[0]) + 140, Math.abs(from[1] - to[1]) + 140)));
    const transform = zoomIdentity.translate(MAP_WIDTH / 2, MAP_HEIGHT / 2).scale(scale).translate(-(from[0] + to[0]) / 2, -(from[1] + to[1]) / 2);
    selectElement(svgRef.current).transition().duration(320).call(zoomBehaviorRef.current.transform, transform);
  }, [mapData, match?.pendingConquest, selectedId, targetId]);

  function selectTerritory(id: string) {
    const territory = matchRef.current?.territories.find((item) => item.territoryId === id);
    const current = matchRef.current;
    if (!territory || !current) return;
    if (current.pendingConquest) { setNotice("Movimente as tropas da conquista antes de continuar."); return; }
    if (current.phase === "TURN_ATTACK") {
      if (current.activePlayerId !== viewerPlayerId) { setNotice("Aguarde a sua vez."); return; }
      if (selectedId === id) { setSelectedId(null); setTargetId(null); setAttackResult(null); return; }
      if (selectedId && attackTargets.has(id)) { setTargetId(id); setNotice(null); return; }
      if (territory.ownerId !== viewerPlayerId || territory.troopCount < 2) { setNotice("Escolha uma origem própria com ao menos 2 tropas ou um alvo destacado."); return; }
      setSelectedId(id); setTargetId(null); setAttackResult(null); setNotice(null); return;
    }
    if (current.phase === "TURN_REDEPLOYMENT") {
      if (current.activePlayerId !== viewerPlayerId) { setNotice("Aguarde a sua vez."); return; }
      if (selectedId === id) { setSelectedId(null); setTargetId(null); return; }
      if (selectedId && redeployTargets.has(id)) { setTargetId(id); setAmount(1); setNotice(null); return; }
      if (territory.ownerId !== viewerPlayerId || territory.troopCount < 2) { setNotice("Escolha uma origem própria com ao menos 2 tropas ou um destino destacado."); return; }
      setSelectedId(id); setTargetId(null); setAmount(1); setNotice(null); return;
    }
    if (!territory || territory.ownerId !== viewerPlayerId) { setNotice("Selecione um território sob seu comando."); return; }
    setSelectedId(id); setAmount(1); setNotice(null);
  }
  function emitAction(event: string, payload: Record<string, unknown> = {}) {
    const current = matchRef.current;
    if (!current) return;
    socketRef.current?.emit(event, { actionId: crypto.randomUUID(), expectedRevision: current.revision, ...payload });
  }
  function placeTroops() {
    if (!canPlace || !selectedId || !viewer || amount < 1 || amount > (reinforcementPhase ? selectedReinforcements : viewer.troopsToPlace)) return;
    emitAction(reinforcementPhase ? MATCH_SOCKET_EVENTS.PLACE_REINFORCEMENTS : MATCH_SOCKET_EVENTS.TROOPS_PLACED, { territoryId: selectedId, troopCount: amount });
  }
  function confirmDistribution() {
    if (!viewer || viewer.troopsToPlace !== 0 || viewer.hasConfirmedInitialDistribution) return;
    emitAction(MATCH_SOCKET_EVENTS.PLAYER_CONFIRMED);
  }
  function attack() { if (!selectedId || !targetId || !isActiveViewer || match?.pendingConquest || attackPending) return; setAttackPending(true); emitAction(MATCH_SOCKET_EVENTS.ATTACK, { originTerritoryId: selectedId, targetTerritoryId: targetId }); }
  function redeploy() { if (!selectedId || !targetId || !selected || amount < 1 || amount >= selected.troopCount || match?.pendingConquest) return; emitAction(MATCH_SOCKET_EVENTS.REDEPLOY, { originTerritoryId: selectedId, destinationTerritoryId: targetId, troopCount: amount }); }
  function confirmConquest(troopCount: number) {
    if (!match?.pendingConquest || conquestPending) return;
    setConquestPending(true);
    setMovementIds([match.pendingConquest.originTerritoryId, match.pendingConquest.conqueredTerritoryId]);
    emitAction(MATCH_SOCKET_EVENTS.POST_CONQUEST_MOVE, { troopCount });
  }
  function toggleCard(cardId: string) {
    setSelectedCardIds((current) => current.includes(cardId) ? current.filter((id) => id !== cardId) : current.length < 3 ? [...current, cardId] : current);
  }
  function tradeCards() {
    if (!canTradeCards || selectedCardIds.length !== 3 || tradePending) return;
    setTradePending(true);
    emitAction(MATCH_SOCKET_EVENTS.TRADE_CARDS, { cardIds: selectedCardIds });
  }

  if (!match) return <main className="match-shell match-shell--loading">{notice ? <div className="match-load-error" role="alert"><strong>Não foi possível abrir a partida.</strong><span>{notice}</span><Button variant="secondary" onClick={() => window.location.reload()}>Tentar novamente</Button></div> : <LoadingState label="Carregando campo de batalha…" />}</main>;
  const initialPhase = match.phase === "INITIAL_DISTRIBUTION";
  const distributionFinished = initialPhase && match.players.every((player) => player.hasConfirmedInitialDistribution);
  const phaseTitle = getPhaseTitle(match.phase);
  const winner = match.players.find((player) => player.playerId === match.winnerId);
  const regionalEntries = Object.entries(viewer?.regionReinforcements ?? {}).filter(([, count]) => count > 0);
  const instruction = initialPhase ? getDistributionInstruction(viewer, distributionFinished) : getTurnInstruction(match, isActiveViewer, activePlayer, selectedId ? displayName(selectedId) : null, attackResult, regionalEntries);
  const contextColor = initialPhase ? "var(--cq-signal)" : activePlayer ? `var(--cq-player-${activePlayer.colorId})` : "var(--cq-signal)";
  const viewerColor = viewer ? `var(--cq-player-${viewer.colorId})` : "var(--cq-bone-dim)";
  // Doca de combate na tela: a dica de seleção, o estado da barra inferior e o "Recuar" da barra
  // saem — origem, destino e fase não se repetem em várias barras.
  const combatDock = match.phase === "TURN_ATTACK" && isActiveViewer && (Boolean(selectedId && targetId && !attackResult?.conquered) || Boolean(attackResult && !attackResult.conquered) || Boolean(match.pendingConquest));
  if (match.phase === "GAME_OVER") {
    return <GameOverScreen match={match} winner={winner} viewerPlayerId={viewerPlayerId} announced={gameOverAnnounced} {...(onReturnToLobby ? { onReturnToLobby } : {})} />;
  }
  return <main className={`match-shell phase-${match.phase}${isActiveViewer ? " is-viewer-turn" : ""}${combatDock ? " has-combat-dock" : ""}`} style={{ "--viewer-color": viewerColor } as React.CSSProperties}>
    <header className="match-header">
      <div className="match-header__phase">
        <span className="match-header__turn">{initialPhase ? "Preparação" : <>Turno <b>{match.turnNumber}</b></>}</span>
        <h1>{initialPhase && !distributionFinished ? "Distribuição inicial" : initialPhase ? "Próxima fase" : phaseTitle}</h1>
      </div>
      <div className="match-header__status">
        {initialPhase ? <p>{distributionFinished ? "Distribuição concluída — aguardando a próxima fase da campanha." : viewer?.hasConfirmedInitialDistribution ? "Distribuição confirmada — aguardando os demais." : `Você tem ${viewer?.troopsToPlace ?? 0} ${(viewer?.troopsToPlace ?? 0) === 1 ? "tropa" : "tropas"} para distribuir.`}</p>
          : activePlayer && <div className="active-player-chip" style={{ "--player-color": `var(--cq-player-${activePlayer.colorId})` } as React.CSSProperties}><i aria-hidden="true" /><strong>{activePlayer.nickname}</strong><span>{isActiveViewer ? "sua vez" : "na vez"}</span></div>}
        {!initialPhase && <TurnTimer deadline={match.turnDeadline} />}
      </div>
      <nav className="match-header__tools" aria-label="Painéis da partida">
        <button type="button" className={`match-utility${mandatoryTrade ? " is-mandatory" : ""}`} onClick={() => setCardsOpen(true)}><GlyphIcon name="cards" />Cartas <small>{viewer?.cardCount ?? 0} {(viewer?.cardCount ?? 0) === 1 ? "carta" : "cartas"}{mandatoryTrade ? " · Troca obrigatória" : ""}</small></button>
        <button type="button" className="match-utility" onClick={() => setPlayersOpen(true)}><GlyphIcon name="players" />Jogadores <small>{match.players.length} na partida</small></button>
        {match.settings.victoryMode === "SECRET_OBJECTIVES" && <button type="button" className="match-utility match-utility--secret" onClick={() => setObjectiveOpen(true)}><GlyphIcon name="objective" />Objetivo <small>Privado</small></button>}
        <button type="button" className="match-utility match-utility--icon" aria-label="Abrir configurações da partida" onClick={() => setSettingsOpen(true)}><GlyphIcon name="settings" /></button>
      </nav>
      <ConnectionStatus state={connection} />
    </header>
    <section className="match-layout">
      <div className="match-map-panel">
        {mapData ? <WorldMap data={mapData} connections={connections} match={match} selectedId={selectedId} targetId={targetId} validTargets={!selectedId || !isActiveViewer ? null : match.phase === "TURN_ATTACK" ? attackTargets : match.phase === "TURN_REDEPLOYMENT" ? redeployTargets : null} onSelect={selectTerritory} svgRef={svgRef} groupRef={mapGroupRef} transform={mapTransform} labelMode={labelMode} lossPulseIds={lossPulseIds} movementIds={movementIds} impact={impact} combatResult={match.phase === "TURN_ATTACK" ? attackResult : null} combatKey={attackSeq} redeploying={match.phase === "TURN_REDEPLOYMENT" || Boolean(match.pendingConquest)} /> : <div className="match-map-loading"><LoadingState label="Carregando mapa…" /></div>}
        {!combatDock && <div className={`map-brief${!initialPhase && !isActiveViewer ? " is-waiting" : ""}`} style={{ "--player-color": contextColor } as React.CSSProperties}><span className="map-brief__tag">{initialPhase ? "Preparação" : isActiveViewer ? phaseTitle : "Aguarde"}</span><p>{instruction}</p></div>}
        <button type="button" className="reset-map" onClick={() => svgRef.current && zoomBehaviorRef.current && selectElement(svgRef.current).transition().duration(320).call(zoomBehaviorRef.current.transform, zoomIdentity)}><GlyphIcon name="extent" />Ver mapa completo</button>
        {selected && (initialPhase || reinforcementPhase) && <div className="territory-command"><div><span>Território selecionado</span><strong>{selectedFeature ? getDisplayName(selectedFeature) : selected.territoryId}</strong><small>{selected.troopCount} {selected.troopCount === 1 ? "tropa" : "tropas"} no território</small></div><TroopStepper value={amount} min={1} max={maxAmount} onChange={setAmount} onConfirm={placeTroops} confirmLabel="Posicionar" inputLabel="Quantidade de tropas" disabled={!canPlace} /></div>}
        {notice && <div className="match-notice-wrap"><Toast className="match-notice" tone="warning" onDismiss={() => setNotice(null)}>{notice}</Toast></div>}
        {/* Escondido por completo enquanto match.pendingConquest existir: o avanço obrigatório é a
            ÚNICA coisa que pode estar na tela nesse momento (ver ConquestMove abaixo) — duas
            rolagens de combate nunca se sobrepõem ao mesmo avanço pendente (o servidor só abre um
            pendingConquest por vez e bloqueia qualquer ação até ele ser resolvido), então o card de
            resultado e o popover "Ver dados" desta MESMA rolagem que acabou de conquistar não
            precisam (e não devem) continuar visíveis por baixo da barra de conquista. */}
        {match.phase === "TURN_ATTACK" && isActiveViewer && !match.pendingConquest && !attackResult?.conquered && <AttackPanel selected={selected} target={target} match={match} getTerritoryName={displayName} onAttack={attack} result={attackResult} pending={attackPending} onAgain={attack} onRetreat={() => emitAction(MATCH_SOCKET_EVENTS.END_ATTACK_PHASE)} />}
        {match.phase === "TURN_REDEPLOYMENT" && isActiveViewer && !match.pendingConquest && <div className="territory-command battle-command"><div className="redeploy-route"><div><span>Origem</span><strong>{selected ? `${displayName(selected.territoryId)} · ${selected.troopCount} ${selected.troopCount === 1 ? "tropa" : "tropas"}` : "Selecione a origem"}</strong></div><i aria-hidden="true">→</i><div><span>Destino</span><strong>{target ? `${displayName(target.territoryId)} · ${target.troopCount} ${target.troopCount === 1 ? "tropa" : "tropas"}` : "Selecione o destino"}</strong></div></div><TroopStepper value={amount} min={1} max={Math.max(1, (selected?.troopCount ?? 2) - 1)} onChange={setAmount} onConfirm={redeploy} confirmLabel="Remanejar" inputLabel="Tropas para remanejar" disabled={!selected || !target} /></div>}
        {match.pendingConquest && isActiveViewer && <ConquestMove pending={match.pendingConquest} origin={match.territories.find((item) => item.territoryId === match.pendingConquest?.originTerritoryId)} match={match} getTerritoryName={displayName} sending={conquestPending} onConfirm={confirmConquest} />}
        <section className={`match-log${logOpen ? " is-open" : ""}`} aria-label="Registro da partida"><button onClick={() => setLogOpen((open) => !open)} aria-expanded={logOpen}><GlyphIcon name="log" />Registro da partida <small aria-hidden="true">{match.log.length}</small><svg className="match-log__chevron" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 7.5 3-3 3 3" /></svg></button>{logOpen && <ol>{match.log.length ? [...match.log].reverse().map((entry) => { const meta = getLogMeta(entry.type); return <li key={entry.id} className={`log-${meta.tone}`}><time>{formatTime(entry.createdAt)}</time><b>{meta.label}</b><span>{entry.message}</span></li>; }) : <li>Nenhum evento registrado.</li>}</ol>}</section>
      </div>
    </section>
    {initialPhase ? <footer className="match-action-bar"><div className="match-action-bar__status"><span>Distribuição</span><strong>{viewer?.hasConfirmedInitialDistribution ? "Aguardando os demais" : viewer?.troopsToPlace ? `${viewer.troopsToPlace} ${viewer.troopsToPlace === 1 ? "tropa disponível" : "tropas disponíveis"}` : "Tropas posicionadas"}</strong></div><Button disabled={!viewer || viewer.troopsToPlace !== 0 || viewer.hasConfirmedInitialDistribution} onClick={confirmDistribution}>{viewer?.hasConfirmedInitialDistribution ? "Distribuição confirmada" : "Confirmar distribuição"}</Button></footer>
      : <footer className={`match-action-bar turn-action-bar${mandatoryTrade ? " has-mandatory-trade" : ""}`}>
        <PhaseIndicator steps={TURN_PHASES} currentIndex={TURN_PHASES.findIndex((item) => item.id === match.phase)} />
        <div className="match-action-bar__status"><span>{isActiveViewer ? "Ações da fase" : "Turno adversário"}</span><strong>{!isActiveViewer ? `${phaseTitle} · ${activePlayer?.nickname ?? "—"}` : mandatoryTrade ? "Troque cartas antes de confirmar" : reinforcementPhase ? `${viewer?.troopsToPlace ?? 0} ${(viewer?.troopsToPlace ?? 0) === 1 ? "tropa livre" : "tropas livres"}${regionalEntries.length ? ` · ${regionalEntries.map(([id, count]) => `${count} de bônus (só em ${regionName(id)})`).join(", ")}` : ""}` : `${phaseTitle} · ${activePlayer?.nickname ?? "—"}`}</strong></div>
        {reinforcementPhase ? <Button disabled={!isActiveViewer || !viewer || viewer.troopsToPlace !== 0 || regionalEntries.length > 0 || mandatoryTrade} onClick={() => emitAction(MATCH_SOCKET_EVENTS.CONFIRM_REINFORCEMENTS)}>Confirmar reforço</Button> : match.phase === "TURN_ATTACK" ? !combatDock && <Button variant={isActiveViewer ? "secondary" : "ghost"} disabled={!isActiveViewer || Boolean(match.pendingConquest)} onClick={() => emitAction(MATCH_SOCKET_EVENTS.END_ATTACK_PHASE)}>Recuar</Button> : match.phase === "TURN_REDEPLOYMENT" ? <Button disabled={!isActiveViewer || Boolean(match.pendingConquest)} onClick={() => emitAction(MATCH_SOCKET_EVENTS.SKIP_REDEPLOYMENT)}>Pular remanejamento</Button> : null}
      </footer>}
    <Modal open={settingsOpen} onOpenChange={setSettingsOpen} size="sm" title="Configurações da partida" description="Regras congeladas no início da campanha."><ReadOnlySettings settings={match.settings} /></Modal>
    <Modal open={cardsOpen} onOpenChange={setCardsOpen} size="lg" title="Cartas" description="Sua mão é privada. Selecione um conjunto para trocar por reforços."><CardsPanel cards={viewer?.hand ?? []} selectedIds={selectedCardIds} canTrade={canTradeCards} mandatory={mandatoryTrade} pending={tradePending} nextTradeValue={nextTradeValue(match.tradeIndex)} onToggle={toggleCard} onTrade={tradeCards} /></Modal>
    <Modal open={objectiveOpen} onOpenChange={setObjectiveOpen} title="Objetivo secreto" description="Informação privada do seu comando."><ObjectiveBriefing objective={viewer?.objective ?? null} revealed={objectiveRevealed} onReveal={() => setObjectiveRevealed(true)} /></Modal>
    <Modal open={playersOpen} onOpenChange={setPlayersOpen} title="Jogadores" description="Situação pública dos comandantes. Mão e objetivo de cada um continuam privados."><div className="match-player-list">{[...match.players].sort((a, b) => a.turnOrder - b.turnOrder).map((player) => <MatchPlayerRow key={player.playerId} player={player} viewer={player.playerId === viewerPlayerId} active={player.playerId === match.activePlayerId} territories={match.territories.filter((territory) => territory.ownerId === player.playerId).length} initialPhase={initialPhase} />)}</div></Modal>
    {reinforcementSummaryOpen && <aside className="reinforcement-summary" role="status"><button aria-label="Fechar resumo" onClick={() => setReinforcementSummaryOpen(false)}>×</button><span>Novos exércitos</span><strong>+{viewer?.troopsToPlace ?? 0} <small>uso livre</small></strong><p>Posicione em qualquer território seu.</p>{regionalEntries.map(([id, count]) => <div key={id}><strong>+{count} <small>{regionName(id)}</small></strong><p>Uso exclusivo nesta região.</p></div>)}<Button onClick={() => setReinforcementSummaryOpen(false)}>OK</Button></aside>}
  </main>;
}

function regionName(id: string) { return REGION_PLATES[id]?.name ?? id; }

/** Ícones próprios do Conquista (traço 1.6, cantos retos), usados no cabeçalho, no registro e no mapa. */
const GLYPHS = {
  cards: <><path d="M3.5 7.2 12 5l3.3 12.3-8.5 2.3z" /><path d="M15 5.5h5.5v13H17" /></>,
  players: <><path d="M9 4.5 12 7 9 9.5 6 7z" /><path d="M3.5 19.5 5 13h8l1.5 6.5" /><path d="M15.5 9.5h4l1 10" /></>,
  objective: <><path d="M5 21V3.5" /><path d="M5 4h12l-3 4 3 4H5" /></>,
  settings: <><path d="M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8Z" /><path d="M10.5 2.5h3l.6 2.6 2 1.1 2.5-.9 1.5 2.6-2 1.8v2.4l2 1.8-1.5 2.6-2.5-.9-2 1.1-.6 2.6h-3l-.6-2.6-2-1.1-2.5.9-1.5-2.6 2-1.8v-2.4l-2-1.8 1.5-2.6 2.5.9 2-1.1z" /></>,
  log: <><path d="M4 5h3M4 12h3M4 19h3" /><path d="M10 5h10M10 12h10M10 19h6" /></>,
  extent: <><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /><path d="M10 12h4M12 10v4" /></>,
} as const;
function GlyphIcon({ name }: { name: keyof typeof GLYPHS }) { return <svg className="cq-glyph" viewBox="0 0 24 24" aria-hidden="true">{GLYPHS[name]}</svg>; }

function selectElement<T extends Element>(element: T) {
  return select(element);
}

function getObjectiveSummary(objective: MatchObjective) {
  return OBJECTIVE_SUMMARIES[objective.objectiveId]
    .replace("{target}", String(objective.individualTarget ?? "—"))
    .replace("{extra}", objective.objectiveId === "M04" ? "10" : "—");
}

function ObjectiveDetails({ objective }: { objective: MatchObjective }) {
  return <div className="objective-details"><p>{getObjectiveSummary(objective)}</p>{objective.requirements.length > 0 && <ul aria-label="Progresso do objetivo">{objective.requirements.map((requirement) => { const progress = requirement.target === 0 ? 0 : Math.min(100, requirement.current / requirement.target * 100); return <li key={requirement.label} className={requirement.met ? "is-met" : undefined}><div><span aria-hidden="true">{requirement.met ? "✓" : "○"}</span><strong>{requirement.label}</strong><small>{requirement.current}/{requirement.target}</small></div><progress value={progress} max={100} aria-label={`${requirement.label}: ${requirement.current} de ${requirement.target}`} /></li>; })}</ul>}</div>;
}

const TURN_PHASES = [{ id: "TURN_REINFORCEMENT", label: "Reforço" }, { id: "TURN_ATTACK", label: "Ataque" }, { id: "TURN_REDEPLOYMENT", label: "Remanejamento" }, { id: "TURN_END", label: "Encerrar turno" }] as const;

/** Valor da próxima troca (só exibição) — mesma função que o servidor usa para creditar a troca. */
function nextTradeValue(tradeIndex: number) { return tradeValueForIndex(tradeIndex); }

/** Contagem regressiva do relógio único do turno (`turnDeadline`). Só exibe — quem encerra o turno é o servidor. */
function TurnTimer({ deadline }: { deadline: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!deadline) return; const id = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(id); }, [deadline]);
  if (!deadline) return null;
  const remaining = Math.max(0, Math.round((new Date(deadline).getTime() - now) / 1000));
  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  const urgent = remaining <= 30;
  return <div className={`turn-timer${urgent ? " is-urgent" : ""}`} role="timer" aria-label={`Tempo restante do turno: ${minutes} min ${seconds} s`}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.5h8M4 14.5h8M5 1.5c0 4 6 4 6 6.5s-6 2.5-6 6.5M11 1.5c0 4-6 4-6 6.5s6 2.5 6 6.5" /></svg><span>{String(minutes).padStart(2, "0")}:{String(seconds).padStart(2, "0")}</span></div>;
}

function getDistributionInstruction(viewer: MatchPlayer | undefined, finished: boolean) {
  if (finished) return "Distribuição concluída. A campanha vai começar.";
  if (!viewer) return "Acompanhe a distribuição dos comandantes.";
  if (viewer.hasConfirmedInitialDistribution) return "Distribuição confirmada. Aguarde os demais comandantes.";
  if (viewer.troopsToPlace > 0) return "Selecione um território seu e posicione suas tropas.";
  return "Tropas posicionadas. Confirme a distribuição para continuar.";
}

function ObjectiveBriefing({ objective, revealed, onReveal }: { objective: MatchObjective | null; revealed: boolean; onReveal: () => void }) {
  if (!revealed) return <div className="objective-private"><span className="objective-private__mark" aria-hidden="true"><svg viewBox="0 0 40 48"><path d="M4 2h24l8 8v36H4z" /><path d="M28 2v8h8" /><path d="M11 20h18M11 27h18M11 34h11" /></svg></span><span className="objective-private__stamp">Confidencial</span><strong>Proteja sua estratégia</strong><p>Seu objetivo será revelado. Verifique se ninguém está olhando.</p><Button onClick={onReveal}>Revelar objetivo</Button></div>;
  if (!objective) return <div className="objective-private"><strong>Objetivo indisponível</strong><p>Seu comando ainda não recebeu um objetivo secreto.</p></div>;
  return <div className={`objective-private is-revealed${objective.completed ? " is-complete" : ""}`}><span className="objective-private__stamp">{objective.completed ? "Missão cumprida" : "Missão em andamento"}</span><strong>Seu objetivo</strong><ObjectiveDetails objective={objective} /></div>;
}

function GameOverScreen({ match, winner, viewerPlayerId, announced, onReturnToLobby }: { match: MatchState; winner: MatchPlayer | undefined; viewerPlayerId: string | undefined; announced: boolean; onReturnToLobby?: () => void }) {
  const reason = match.victoryReason === "OBJECTIVE" ? "Cumpriu o objetivo secreto" : match.victoryReason === "DOMINATION" ? "Dominação do mapa (60% dos territórios)" : "Eliminou todos os adversários";
  const revealedObjective = match.victoryReason === "OBJECTIVE" ? winner?.objective : null;
  const viewerIsPlayer = match.players.some((player) => player.playerId === viewerPlayerId);
  const outcome = !viewerIsPlayer ? null : winner?.playerId === viewerPlayerId ? "Você venceu a campanha." : "Sua campanha terminou em derrota.";
  const territoriesOf = (playerId: string) => match.territories.filter((territory) => territory.ownerId === playerId).length;
  const standings = [...match.players].sort((a, b) => (b.playerId === match.winnerId ? 1 : 0) - (a.playerId === match.winnerId ? 1 : 0) || Number(a.isEliminated) - Number(b.isEliminated) || territoriesOf(b.playerId) - territoriesOf(a.playerId));
  const duration = formatDuration(match.log.reduce<string | null>((first, entry) => !first || entry.createdAt < first ? entry.createdAt : first, null), match.victoryAt);
  return <main className={`victory-screen${announced ? " is-announced" : ""}`} role="main" style={{ "--winner-color": winner ? `var(--cq-player-${winner.colorId})` : "var(--cq-signal)" } as React.CSSProperties}>
    <div className="victory-screen__atmosphere" aria-hidden="true" />
    <section className="victory-card" aria-labelledby="victory-title">
      <header className="victory-card__head">
        <h2 className="victory-card__kicker">Fim de jogo</h2>
        <svg className="victory-card__sigil" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 4 58 19v26L32 60 6 45V19z" /><path d="m20 34 8 8 16-18" /></svg>
        <p className="victory-card__lead">Vitória</p>
        <h1 id="victory-title">{winner?.nickname ?? match.winnerId ?? "Vencedor"}</h1>
        <p className="victory-card__reason">{reason}</p>
        {outcome && <p className={`victory-card__outcome${winner?.playerId === viewerPlayerId ? " is-win" : ""}`}>{outcome}</p>}
      </header>
      <dl className="victory-stats">
        <div><dt>Duração</dt><dd>{duration}</dd></div>
        <div><dt>Turnos</dt><dd>{match.turnNumber}</dd></div>
        <div><dt>Territórios do vencedor</dt><dd>{winner ? territoriesOf(winner.playerId) : "—"}</dd></div>
      </dl>
      {revealedObjective && <div className="victory-objective"><span>Objetivo revelado</span><ObjectiveDetails objective={revealedObjective} /></div>}
      <section className="victory-standings" aria-labelledby="victory-standings-title">
        <h3 id="victory-standings-title">Quadro final</h3>
        <ol>{standings.map((player) => <li key={player.playerId} style={{ "--player-color": `var(--cq-player-${player.colorId})` } as React.CSSProperties} className={player.playerId === match.winnerId ? "is-winner" : player.isEliminated ? "is-eliminated" : undefined}><i aria-hidden="true" /><strong>{player.nickname}{player.playerId === viewerPlayerId ? " · VOCÊ" : ""}</strong><span>{player.playerId === match.winnerId ? "Vencedor" : player.isEliminated ? "Eliminado" : "Em campo"}</span><b>{territoriesOf(player.playerId)} {territoriesOf(player.playerId) === 1 ? "território" : "territórios"}</b></li>)}</ol>
      </section>
      <div className="victory-card__actions"><Button size="lg" onClick={onReturnToLobby} disabled={!onReturnToLobby}>Voltar ao lobby</Button><Button variant="secondary" disabled>Solicitar revanche (em breve)</Button></div>
    </section>
  </main>;
}

function formatDuration(start: string | null, end: string | null) {
  if (!start || !end) return "—";
  const minutes = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000));
  if (minutes < 1) return "menos de 1 min";
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${String(minutes % 60).padStart(2, "0")} min` : `${minutes} min`;
}

function getLabelMode(scale: number, current: LabelMode): LabelMode {
  if (current === "automatic" && scale >= TERRITORY_LABEL_AUTO_REVEAL_ZOOM_THRESHOLD - TERRITORY_LABEL_ZOOM_HYSTERESIS) return "automatic";
  if (current === "hidden" && scale < TERRITORY_LABEL_ZOOM_THRESHOLD + TERRITORY_LABEL_ZOOM_HYSTERESIS) return "hidden";
  if (scale >= TERRITORY_LABEL_AUTO_REVEAL_ZOOM_THRESHOLD + TERRITORY_LABEL_ZOOM_HYSTERESIS) return "automatic";
  if (scale < TERRITORY_LABEL_ZOOM_THRESHOLD - TERRITORY_LABEL_ZOOM_HYSTERESIS) return "hidden";
  return "contextual";
}

function WorldMap({ data, connections, match, selectedId, targetId, validTargets, onSelect, svgRef, groupRef, transform, labelMode, lossPulseIds, movementIds, impact, combatResult, combatKey, redeploying }: { data: MapData; connections: Connections | null; match: MatchState; selectedId: string | null; targetId: string | null; validTargets: Set<string> | null; onSelect: (id: string) => void; svgRef: React.RefObject<SVGSVGElement>; groupRef: React.RefObject<SVGGElement>; transform: MapTransform; labelMode: LabelMode; lossPulseIds: Set<string>; movementIds: [string, string] | null; impact: CombatImpact | null; combatResult: AttackResolvedBroadcast | null; combatKey: number; redeploying: boolean }) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const projection = useMemo(() => geoEqualEarth().fitSize([MAP_WIDTH, MAP_HEIGHT], data as GeoPermissibleObjects), [data]);
  const path = useMemo(() => geoPath(projection), [projection]);
  const territoryState = useMemo(() => new Map(match.territories.map((territory) => [territory.territoryId, territory])), [match.territories]);
  const players = useMemo(() => new Map(match.players.map((player) => [player.playerId, player])), [match.players]);
  const features = useMemo(() => new Map(data.features.map((feature) => [feature.properties.code, feature])), [data.features]);
  const shapes = useMemo(() => new Map(data.features.map((feature) => [feature.properties.code, path(feature) ?? ""])), [data.features, path]);
  // Fundo cartográfico original: borda da esfera, grade de 15° e paralelos notáveis (equador,
  // trópicos, círculos polares). Some com o zoom para não competir com os territórios.
  const cartography = useMemo(() => {
    const parallel = (lat: number) => path({ type: "LineString", coordinates: Array.from({ length: 181 }, (_, index) => [-180 + index * 2, lat]) }) ?? "";
    return {
      sphere: path({ type: "Sphere" }) ?? "",
      graticule: path(geoGraticule().step([15, 15])()) ?? "",
      equator: parallel(0),
      parallels: [23.44, -23.44, 66.56, -66.56].map(parallel).join(""),
    };
  }, [path]);
  const colorOf = (code: string) => { const ownerId = territoryState.get(code)?.ownerId; const colorId = ownerId ? players.get(ownerId)?.colorId : undefined; return colorId ? `var(--cq-player-${colorId})` : "var(--cq-board-unowned)"; };
  const seaRoutes = useMemo(() => {
    const seen = new Set<string>();
    return (connections?.territories.flatMap((territory) => territory.neighbors.filter((neighbor) => neighbor.type === "marítima").flatMap((neighbor) => {
      const key = [territory.code, neighbor.code].sort().join("|");
      if (seen.has(key)) return [];
      seen.add(key);
      const from = features.get(territory.code)?.properties.label;
      const to = features.get(neighbor.code)?.properties.label;
      if (!from || !to) return [];
      const projectedFrom = projection(from);
      const projectedTo = projection(to);
      return projectedFrom && projectedTo ? [{ key, from: projectedFrom, to: projectedTo, flagship: key === "BRA|WAF", antimeridian: Math.abs(projectedFrom[0] - projectedTo[0]) > MAP_WIDTH / 2 }] : [];
    }))) ?? [];
  }, [connections, features, projection]);

  const labelLayout = useMemo(() => {
    const priorityIds = [selectedId, focusedId, hoveredId].filter((id): id is string => Boolean(id));
    const positioned = data.features.flatMap((feature) => {
      const code = feature.properties.code;
      const contextual = priorityIds.includes(code);
      const transient = code === focusedId || code === hoveredId;
      const marker = projection(feature.properties.label);
      if (!marker) return [];
      const screenX = marker[0] * transform.k + transform.x;
      const screenY = marker[1] * transform.k + transform.y;
      const inViewport = screenX >= 0 && screenX <= MAP_WIDTH && screenY >= 0 && screenY <= MAP_HEIGHT;
      const bounds = path.bounds(feature);
      const width = Math.abs(bounds[1][0] - bounds[0][0]);
      const height = Math.abs(bounds[1][1] - bounds[0][1]);
      const isSmall = width < 35 || height < 22;
      const defaultOffset: TerritoryLabelOffset = isSmall
        ? { x: TROOP_MARKER_RADIUS_PX + TERRITORY_LABEL_MARKER_GAP, y: 0, textAnchor: "start" }
        : { x: 0, y: -(TROOP_MARKER_RADIUS_PX + TERRITORY_LABEL_MARKER_GAP), textAnchor: "middle" };
      const offset = TERRITORY_LABEL_OFFSETS_PX[code] ?? defaultOffset;
      const x = marker[0] + offset.x / transform.k;
      const y = marker[1] + offset.y / transform.k;
      const priority = code === selectedId ? 4 : code === focusedId ? 3 : code === hoveredId ? 2 : 1;
      return [{ code, name: getDisplayName(feature), x, y, textAnchor: offset.textAnchor ?? "middle", priority, eligible: transient || (labelMode === "contextual" && contextual) || (labelMode === "automatic" && inViewport) }];
    });
    const candidates = positioned.filter((label) => label.eligible).sort((a, b) => b.priority - a.priority);
    const accepted: typeof candidates = [];
    for (const candidate of candidates) {
      const collides = accepted.some((other) => Math.hypot((candidate.x - other.x) * transform.k, (candidate.y - other.y) * transform.k) < TERRITORY_LABEL_COLLISION_DISTANCE);
      if (!collides) accepted.push(candidate);
    }
    return { positioned, visible: new Set(accepted.map((label) => label.code)) };
  }, [data.features, focusedId, hoveredId, labelMode, path, projection, selectedId, transform]);

  const regionPlates = useMemo(() => {
    // Só regiões em jogo (a Antártida desativada continua desenhada, mas sem dono e sem bônus).
    const present = new Set(data.features.filter((feature) => territoryState.get(feature.properties.code)?.ownerId).map((feature) => feature.properties.region));
    return Object.entries(REGION_PLATES).flatMap(([id, plate]) => {
      const point = present.has(id) ? projection(plate.at) : null;
      return point ? [{ id, ...plate, point, bonus: REGION_BONUSES[id] ?? 0 }] : [];
    });
  }, [data.features, projection, territoryState]);
  const attackLink = useMemo(() => {
    const from = selectedId ? features.get(selectedId)?.properties.label : undefined;
    const to = targetId ? features.get(targetId)?.properties.label : undefined;
    const a = from ? projection(from) : null;
    const b = to ? projection(to) : null;
    if (!a || !b) return null;
    const segments: Array<[[number, number], [number, number]]> = Math.abs(a[0] - b[0]) <= MAP_WIDTH / 2
      ? [[a, b]]
      : [[a, [a[0] < b[0] ? 0 : MAP_WIDTH, a[1]]], [b, [b[0] < a[0] ? 0 : MAP_WIDTH, b[1]]]];
    return segments;
  }, [features, projection, selectedId, targetId]);
  const troopFontSize = Math.min(TROOP_NUMBER_MAX_FONT_SIZE, TROOP_NUMBER_MIN_FONT_SIZE + (transform.k - 1) * 2.5);
  const labelScreenFontSize = Math.min(TERRITORY_LABEL_MAX_FONT_SIZE, TERRITORY_LABEL_MIN_FONT_SIZE + transform.k);
  const labelFontSize = labelScreenFontSize / transform.k;
  const movementPoints = movementIds?.map((id) => { const label = features.get(id)?.properties.label; return label ? projection(label) : null; });
  return <svg ref={svgRef} className="world-map" viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} role="img" aria-label="Mapa interativo da partida">
    <defs>
      <radialGradient id="cq-ocean-depth" cx="50%" cy="48%" r="62%"><stop offset="0" className="map-ocean__light" /><stop offset="1" className="map-ocean__base" /></radialGradient>
    </defs>
    <g ref={groupRef}>
    <rect x={-MAP_WIDTH} y={-MAP_HEIGHT} width={MAP_WIDTH * 3} height={MAP_HEIGHT * 3} className="map-ocean" />
    <path d={cartography.sphere} className="map-sphere" fill="url(#cq-ocean-depth)" />
    <g className="map-cartography" aria-hidden="true" opacity={Math.min(1, 1.6 / transform.k)}><path d={cartography.graticule} className="map-graticule" /><path d={cartography.parallels} className="map-parallel" /><path d={cartography.equator} className="map-parallel is-equator" /><path d={cartography.sphere} className="map-sphere-edge" /></g>
    <g className="sea-routes" aria-hidden="true">{seaRoutes.map((route) => <g key={route.key} data-route-key={route.key} className={[route.antimeridian && "is-antimeridian", selectedId && route.key.split("|").includes(selectedId) && "is-related"].filter(Boolean).join(" ") || undefined}>{route.antimeridian ? <><line x1={route.from[0]} y1={route.from[1]} x2={route.from[0] < route.to[0] ? 0 : MAP_WIDTH} y2={route.from[1]} className={route.flagship ? "is-flagship" : undefined} /><line x1={route.to[0]} y1={route.to[1]} x2={route.to[0] < route.from[0] ? 0 : MAP_WIDTH} y2={route.to[1]} className={route.flagship ? "is-flagship" : undefined} /></> : <line x1={route.from[0]} y1={route.from[1]} x2={route.to[0]} y2={route.to[1]} className={route.flagship ? "is-flagship" : undefined} />}</g>)}</g>
    {movementPoints?.[0] && movementPoints[1] && <g className="conquest-trail" aria-hidden="true"><line x1={movementPoints[0][0]} y1={movementPoints[0][1]} x2={movementPoints[1][0]} y2={movementPoints[1][1]} /><circle r="7"><animateMotion dur=".8s" repeatCount="1" path={`M${movementPoints[0][0]},${movementPoints[0][1]} L${movementPoints[1][0]},${movementPoints[1][1]}`} /></circle></g>}
    <g className="map-coast" aria-hidden="true">{data.features.map((feature) => <path key={feature.properties.code} d={shapes.get(feature.properties.code) || undefined} />)}</g>
    <g>{data.features.map((feature: MapFeature) => { const state = territoryState.get(feature.properties.code); const owner = state?.ownerId ? players.get(state.ownerId) : undefined; const valid = validTargets?.has(feature.properties.code); const interactive = !validTargets || valid || selectedId === feature.properties.code; const isTarget = targetId === feature.properties.code; return <path key={feature.properties.code} d={shapes.get(feature.properties.code) || undefined} className={`map-territory${selectedId === feature.properties.code ? " is-selected" : ""}${isTarget ? redeploying ? " is-redeploy-target" : " is-target" : ""}${valid ? " is-valid-target" : ""}${lossPulseIds.has(feature.properties.code) ? " is-loss-pulse" : ""}${validTargets && !valid && selectedId !== feature.properties.code ? " is-neutral" : ""}${state?.ownerId === null ? " is-unowned" : ""}`} style={{ "--territory-color": owner ? `var(--cq-player-${owner.colorId})` : "#26323b" } as React.CSSProperties} onClick={() => interactive && onSelect(feature.properties.code)} onMouseEnter={() => setHoveredId(feature.properties.code)} onMouseLeave={() => setHoveredId((current) => current === feature.properties.code ? null : current)} onFocus={() => setFocusedId(feature.properties.code)} onBlur={() => setFocusedId((current) => current === feature.properties.code ? null : current)} role="button" tabIndex={interactive ? 0 : -1} aria-label={`${getDisplayName(feature)}: ${state?.troopCount ?? 0} tropas`} aria-disabled={!interactive} onKeyDown={(event) => { if (interactive && (event.key === "Enter" || event.key === " ")) onSelect(feature.properties.code); }} />; })}</g>
    <g className="territory-outlines" aria-hidden="true" pointerEvents="none">
      {[...(validTargets ?? [])].filter((code) => code !== targetId).map((code) => shapes.get(code) ? <path key={`valid-${code}`} d={shapes.get(code)} className="is-valid-target" /> : null)}
      {targetId && shapes.get(targetId) && <path key={`target-${targetId}`} d={shapes.get(targetId)} className={redeploying ? "is-redeploy-target" : "is-target"} />}
      {selectedId && shapes.get(selectedId) && <g key={`selected-${selectedId}`} className="is-selected-group" style={{ "--owner-color": colorOf(selectedId) } as React.CSSProperties}><path d={shapes.get(selectedId)} className="is-selected-halo" /><path d={shapes.get(selectedId)} className="is-selected" /></g>}
    </g>
    {attackLink && <g className={`attack-link${redeploying ? " is-redeploy" : ""}`} aria-hidden="true">{attackLink.map(([a, b], index) => <line key={index} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />)}</g>}
    <CombatFx layer="under" impact={impact} result={combatResult} resultKey={combatKey} scale={1 / transform.k} conquerorColor={impact ? colorOf(impact.result.originTerritoryId) : undefined} pointOf={(id) => { const label = features.get(id)?.properties.label; const point = label ? projection(label) : null; return point ? [point[0], point[1]] : null; }} />
    <g className="troop-markers">{data.features.map((feature) => { const state = territoryState.get(feature.properties.code); const point = projection(feature.properties.label); const selectedMarker = selectedId === feature.properties.code; const moving = movementIds?.includes(feature.properties.code); const ownerColor = state?.ownerId ? players.get(state.ownerId)?.colorId : undefined; const markerClass = [selectedMarker && "is-selected", moving && "is-moving", targetId === feature.properties.code && "is-target", validTargets?.has(feature.properties.code) && "is-valid", ownerColor && LIGHT_PLAYER_COLORS.has(ownerColor) && "is-light"].filter(Boolean).join(" "); const fontSize = (state?.troopCount ?? 0) > 99 ? troopFontSize * .86 : troopFontSize; const token = selectedMarker || targetId === feature.properties.code; return point && state ? <g key={feature.properties.code} data-troop-marker={feature.properties.code} className={markerClass || undefined} transform={`translate(${point[0]} ${point[1]}) scale(${1 / transform.k})`} pointerEvents="none" style={token ? { "--owner-color": colorOf(feature.properties.code) } as React.CSSProperties : undefined}><circle r={selectedMarker ? TROOP_MARKER_SELECTED_RADIUS_PX : TROOP_MARKER_RADIUS_PX} />{token && <path className="troop-markers__token" d={troopTokenPath(String(state.troopCount).length, fontSize)} />}<text textAnchor="middle" dy=".36em" style={{ fontSize }}>{state.troopCount}</text></g> : null; })}</g>
    <CombatFx layer="over" impact={impact} result={combatResult} resultKey={combatKey} scale={1 / transform.k} conquerorColor={impact ? colorOf(impact.result.originTerritoryId) : undefined} pointOf={(id) => { const label = features.get(id)?.properties.label; const point = label ? projection(label) : null; return point ? [point[0], point[1]] : null; }} />
    <g className="territory-labels" aria-hidden="true" style={{ "--territory-label-fade-duration": `${TERRITORY_LABEL_FADE_DURATION}ms` } as React.CSSProperties}>{labelLayout.positioned.map((label) => { const visible = labelLayout.visible.has(label.code); return <text key={label.code} data-territory-label={label.code} className={visible ? "is-visible" : undefined} x={label.x} y={label.y} textAnchor={label.textAnchor} style={{ fontSize: labelFontSize, opacity: visible ? 1 : 0 }}>{label.name}</text>; })}</g>
    <g className="region-plates" role="list" aria-label="Bônus por região">{regionPlates.map((plate) => { const end = plate.anchor === "end"; return <g key={plate.id} role="listitem" aria-label={`${plate.name}: +${plate.bonus} tropas`} data-region-plate={plate.id} transform={`translate(${plate.point[0]} ${plate.point[1]}) scale(${1 / transform.k})`} style={{ "--region-accent": plate.accent } as React.CSSProperties}><rect x={end ? -3 : 0} y={-9} width={3} height={18} className="region-plates__accent" /><text x={end ? -9 : 9} y={0} dy=".34em" textAnchor={end ? "end" : "start"}><tspan className="region-plates__name">{plate.name}</tspan><tspan className="region-plates__bonus" dx="6">+{plate.bonus}</tspan></text></g>; })}</g>
  </g></svg>;
}

/** Ficha atrás do número (só origem e alvo): retângulo com o recorte de tabuleiro do Conquista. */
function troopTokenPath(digits: number, fontSize: number) {
  const w = fontSize * (.95 + digits * .55); const h = fontSize * 1.5; const c = h * .24; const x = w / 2; const y = h / 2;
  return `M${-x + c},${-y}H${x}V${y - c}L${x - c},${y}H${-x}V${-y + c}Z`;
}

function getOwnedReachable(originId: string | null, ownerId: string | undefined, territories: MatchState["territories"], connections: Connections | null) {
  const reachable = new Set<string>();
  if (!originId || !ownerId || !connections) return reachable;
  const owned = new Set(territories.filter((territory) => territory.ownerId === ownerId).map((territory) => territory.territoryId));
  const queue = [originId];
  while (queue.length) { const current = queue.shift()!; for (const neighbor of connections.territories.find((item) => item.code === current)?.neighbors ?? []) { if (owned.has(neighbor.code) && neighbor.code !== originId && !reachable.has(neighbor.code)) { reachable.add(neighbor.code); queue.push(neighbor.code); } } }
  return reachable;
}

function getPhaseTitle(phase: MatchState["phase"]) { if (phase === "INITIAL_DISTRIBUTION") return "Distribuição inicial"; if (phase === "TURN_REINFORCEMENT") return "Reforços"; if (phase === "TURN_ATTACK") return "Ataque"; if (phase === "TURN_REDEPLOYMENT") return "Remanejamento"; if (phase === "GAME_OVER") return "Fim de jogo"; return "Fase indisponível"; }

function getTurnInstruction(match: MatchState, active: boolean, activePlayer: MatchPlayer | undefined, selectedName: string | null, result: AttackResolvedBroadcast | null, regional: Array<[string, number]>) {
  if (!active) return `Aguarde a vez de ${activePlayer?.nickname ?? "outro jogador"}.`;
  if (match.pendingConquest) return "Mova tropas para o território conquistado.";
  if (match.phase === "TURN_REINFORCEMENT") return regional.length ? `Distribua o bônus exclusivamente em ${regionName(regional[0]![0])}.` : "Distribua suas tropas nos territórios permitidos.";
  if (match.phase === "TURN_ATTACK") return result ? "Confira as baixas e escolha atacar novamente ou recuar." : selectedName ? `Escolha um território inimigo vizinho de ${selectedName}.` : "Selecione um território seu com pelo menos 2 tropas.";
  if (match.phase === "TURN_REDEPLOYMENT") return "Selecione a origem e o destino aliados.";
  return "Acompanhe o estado atual da campanha.";
}

function getLogMeta(type: string) {
  if (type.includes("ATTACK")) return { label: "ATAQUE", tone: "danger" };
  if (type.includes("CONQUERED")) return { label: "CONQUISTA", tone: "gold" };
  if (type.includes("ELIMINATED") || type.includes("GAME_OVER")) return { label: "DECISIVO", tone: "danger" };
  if (type.includes("REINFORCEMENT") || type.includes("DISTRIBUTION")) return { label: "TROPAS", tone: "success" };
  if (type.includes("AFK") || type.includes("TIMEOUT")) return { label: "AFK", tone: "warning" };
  if (type.includes("RECONNECTED")) return { label: "CONEXÃO", tone: "success" };
  if (type.includes("REDEPLOYMENT")) return { label: "MOVIMENTO", tone: "cyan" };
  return { label: "TURNO", tone: "neutral" };
}

function MatchPlayerRow({ player, viewer, active, territories, initialPhase }: { player: MatchPlayer; viewer: boolean; active: boolean; territories: number; initialPhase: boolean }) {
  const status: Status = player.isEliminated ? "eliminated" : player.status === "AFK" ? "afk" : player.status === "CONNECTED" ? "connected" : player.status === "ABANDONED" ? "abandoned" : "disconnected";
  const statusLabel = player.isEliminated ? "Eliminado" : player.status === "AFK" ? "Ausente (AFK)" : player.status === "CONNECTED" ? "Conectado" : player.status === "ABANDONED" ? "Abandonou" : "Desconectado";
  return <article className={`match-player${active ? " is-active" : ""}${player.isEliminated ? " is-eliminated" : ""}`} style={{ "--player-color": `var(--cq-player-${player.colorId})` } as React.CSSProperties}>
    <span className="match-player__order" aria-label={`Ordem ${player.turnOrder + 1}`}>{player.turnOrder + 1}</span>
    <div className="match-player__identity"><strong>{player.nickname}{viewer ? " · VOCÊ" : ""}</strong><Badge status={status}>{statusLabel}</Badge></div>
    <dl className="match-player__stats"><div><dt>Territórios</dt><dd>{territories}</dd></div><div><dt>Cartas</dt><dd><span>{player.cardCount} {player.cardCount === 1 ? "carta" : "cartas"}</span></dd></div></dl>
    {initialPhase ? <span className={player.hasConfirmedInitialDistribution ? "confirmed" : "pending"}>{player.hasConfirmedInitialDistribution ? "Distribuição confirmada" : "Distribuição pendente"}</span> : active ? <span className="match-player__turn">Na vez</span> : null}
  </article>;
}

function ReadOnlySettings({ settings }: { settings: RoomSettings }) {
  const yesNo = (value: boolean) => value ? "Ativado" : "Desativado";
  return <dl className="match-settings"><div><dt>Vitória</dt><dd>{settings.victoryMode === "DOMINATION" ? "Dominação" : "Objetivos secretos"}</dd></div><div><dt>Antártida</dt><dd>{yesNo(settings.antarcticaEnabled)}</dd></div><div><dt>Capitais</dt><dd>{yesNo(settings.capitalsEnabled)}</dd></div><div><dt>Fortalezas</dt><dd>{yesNo(settings.fortressesEnabled)}</dd></div><div><dt>Bombardeio aéreo</dt><dd>{yesNo(settings.aerialBombardmentEnabled)}</dd></div><div><dt>Transporte aéreo</dt><dd>{yesNo(settings.aerialTransportEnabled)}</dd></div><div><dt>Duração do turno</dt><dd>{Math.round(settings.turnDurationSeconds / 60)} min</dd></div></dl>;
}

function formatTime(value: string) { return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(new Date(value)); }
