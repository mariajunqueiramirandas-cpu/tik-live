import { ROOM_EVENT_INFO, ARCADE_INFO, ARCADE_KINDS, BOT_MODE_LABELS, djOn, djVolume, GAME_KINDS, GAME_LABELS, type ArcadeKind, type GameKind, type GameStatus, type DjMood, type DjStatus, type LoopRankingStatus, type RuntimeSnapshot, SHOW_MODES, type ShowMode, type StudioCommand } from "@tik-live/shared";
import { Bot, Disc3, Gamepad2, Gift, Heart, Pause, Play, RotateCcw, Send, SkipForward, Square, Target, Trophy, Vote } from "lucide-react";
import { Link } from "react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { clock, plural } from "../../lib/format";
import { ANSWER_WORD, GAME_HOW, gamePhase } from "../../lib/games";
import { SHOW_MODE_TEXT } from "../../lib/show-modes";
import { useHotkeys } from "../../lib/hotkeys";
import { useUpdateChannel } from "../../lib/query";
import { useStudio, type StudioStore } from "../../lib/studio";
import { Button } from "../../ui/Button";
import { Field, Input, Select, Slider, Switch, TextArea } from "../../ui/Field";
import { Tooltip } from "../../ui/Overlay";
import { cx } from "../../ui/cx";
import { toast } from "../../ui/toast-store";
import { useHost } from "./context";
import s from "./studio.module.css";

async function send(store: StudioStore, command: StudioCommand, optimistic?: Partial<RuntimeSnapshot>, failTitle = "O apresentador não fez isso"): Promise<boolean> {
  const result = await store.command(command, optimistic);
  if (!result.ok) toast.error(failTitle, new Error(result.error ?? "Tente de novo."));
  return result.ok;
}

function minutesLeft(sec: number): string {
  if (sec <= 60) return "falta menos de um minuto";
  return `faltam ${Math.round(sec / 60)} min`;
}

function SayBox({ store, disabled, inputRef }: { store: StudioStore; disabled: boolean; inputRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    const ok = await send(store, { kind: "say", text: trimmed }, undefined, "Não deu para enviar a fala");
    setBusy(false);
    if (ok) setText("");
  };
  return (
    <form className={s.say} onSubmit={submit}>
      <Field label="Falar algo" hint="O apresentador fala isso em seguida, com a própria voz. Enter envia; Shift+Enter quebra a linha." count={{ value: text.length, max: 300 }}>
        {(props) => (
          <TextArea
            {...props}
            ref={inputRef}
            value={text}
            maxLength={300}
            rows={2}
            disabled={disabled}
            placeholder="Valeu por ficarem aqui hoje, galera!"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void submit();
              }
              if (e.key === "Escape") e.currentTarget.blur();
            }}
          />
        )}
      </Field>
      <Button type="submit" icon={<Send aria-hidden />} busy={busy} disabled={disabled || !text.trim()}>
        Falar
      </Button>
    </form>
  );
}

function TestEvents({ store, disabled }: { store: StudioStore; disabled: boolean }) {
  const [kind, setKind] = useState<"chat" | "gift" | "follow" | "share">("chat");
  const [handle, setHandle] = useState("espectador_teste");
  const [text, setText] = useState("oi! você é de verdade?");
  const [gift, setGift] = useState("Rosa");
  const [diamonds, setDiamonds] = useState(1);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const who = handle.trim() || "espectador_teste";
    const injected: StudioCommand =
      kind === "chat"
        ? { kind: "inject", event: { kind: "chat", handle: who, text: text.trim() || "oi" } }
        : kind === "gift"
          ? { kind: "inject", event: { kind: "gift", handle: who, giftName: gift.trim() || "Rosa", count: 1, diamonds: Math.max(1, diamonds) } }
          : { kind: "inject", event: { kind, handle: who } };
    await send(store, injected, undefined, "Não deu para enviar o teste");
  };
  return (
    <details className={s.tests}>
      <summary>Testar com um espectador de mentira</summary>
      <form className={s.testForm} onSubmit={submit}>
        <p className={s.paneHint}>Só o apresentador vê estes eventos. Use para conferir as reações antes de uma live de verdade.</p>
        <div className={s.testRow}>
          <Field label="O que acontece">
            {(props) => (
              <Select {...props} value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                <option value="chat">Mensagem no chat</option>
                <option value="gift">Presente</option>
                <option value="follow">Novo seguidor</option>
                <option value="share">Compartilhamento</option>
              </Select>
            )}
          </Field>
          <Field label="Espectador">{(props) => <Input {...props} value={handle} maxLength={40} onChange={(e) => setHandle(e.target.value)} />}</Field>
        </div>
        {kind === "chat" && <Field label="Mensagem">{(props) => <Input {...props} value={text} maxLength={300} onChange={(e) => setText(e.target.value)} />}</Field>}
        {kind === "gift" && (
          <div className={s.testRow}>
            <Field label="Presente">{(props) => <Input {...props} value={gift} maxLength={40} onChange={(e) => setGift(e.target.value)} />}</Field>
            <Field label="Diamantes">{(props) => <Input {...props} type="number" min={1} max={50000} value={diamonds} onChange={(e) => setDiamonds(Number(e.target.value))} />}</Field>
          </div>
        )}
        <Button type="submit" size="sm" disabled={disabled}>
          Enviar teste
        </Button>
      </form>
    </details>
  );
}

/**
 * Seconds left on a server countdown, ticking down smoothly between
 * snapshot patches (the server sends a fresh value a few times a second at
 * most). `key` resets the base when the thing being timed changes.
 */
function useCountdown(sec: number, key: string, running: boolean): number {
  const fullKey = `${key}:${sec}`;
  const [base, setBase] = useState(() => ({ key: fullKey, sec, at: performance.now() }));
  if (base.key !== fullKey) setBase({ key: fullKey, sec, at: performance.now() });
  const [, tick] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(timer);
  }, [running]);
  return Math.max(0, base.sec - (performance.now() - base.at) / 1000);
}

function GameRunning({ game, store, disabled }: { game: GameStatus; store: StudioStore; disabled: boolean }) {
  const left = useCountdown(game.remainingSec, `${game.round}:${game.phase}`, game.phase === "open");
  const [stopping, setStopping] = useState(false);
  const stop = async () => {
    setStopping(true);
    await send(store, { kind: "game_stop" }, { game: null }, "Não deu para parar o jogo");
    setStopping(false);
  };
  const live = game.phase === "open" || game.phase === "reveal";
  const top = game.leaderboard.slice(0, 5);
  return (
    <div className={s.game}>
      <p className={s.gamePhase}>
        {game.phase === "reveal" ? `Rodada ${game.round}/${game.rounds} · ` : ""}
        {gamePhase(game)}
        {game.phase === "open" && (
          <>
            {" · "}
            <span role="timer" className={s.gameTimer}>
              faltam {Math.ceil(left)} s
            </span>
          </>
        )}
      </p>
      {live && game.prompt && <p className={s.gamePrompt}>{game.prompt}</p>}
      {live && (
        <dl className={s.gameFacts}>
          {game.answer !== null && (
            <div>
              <dt>Resposta (só você vê)</dt>
              <dd className={s.gameAnswer}>{game.answer}</dd>
            </div>
          )}
          <div>
            <dt>No chat</dt>
            <dd>{plural(game.answers, ...ANSWER_WORD[game.kind])}</dd>
          </div>
        </dl>
      )}
      {top.length > 0 && <Leaders rows={top.map((row) => ({ name: row.name, value: row.points }))} label="Placar" unit={["pt", "pts"]} />}
      <div className={s.gameActions}>
        <Button size="sm" variant="quietDanger" icon={<Square aria-hidden />} busy={stopping} disabled={disabled} onClick={() => void stop()}>
          Parar jogo
        </Button>
        {game.source === "segment" && <span className={s.paneHint}>Iniciado pelo quadro</span>}
        {game.source === "pick" && <span className={s.paneHint}>Escolhido por um espectador</span>}
        {game.source === "host" && <span className={s.paneHint}>Puxado pelo apresentador</span>}
      </div>
    </div>
  );
}

function GameSetup({ store, disabled }: { store: StudioStore; disabled: boolean }) {
  const [kind, setKind] = useState<GameKind | "random">("trivia");
  const [rounds, setRounds] = useState(5);
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState(false);
  const validRounds = Number.isInteger(rounds) && rounds >= 1 && rounds <= 10;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!validRounds || busy) return;
    const trimmed = topic.trim();
    // "random" draws one of the games each time the host starts it.
    const chosen: GameKind = kind === "random" ? (GAME_KINDS[Math.floor(Math.random() * GAME_KINDS.length)] ?? "trivia") : kind;
    setBusy(true);
    const preparing: GameStatus = { kind: chosen, topic: trimmed || null, phase: "preparing", round: 0, rounds, prompt: "", answer: null, remainingSec: 0, answers: 0, boosts: [], leaderboard: [], source: "studio" };
    await send(store, { kind: "game_start", game: { kind: chosen, rounds, ...(trimmed ? { topic: trimmed } : {}) } }, { game: preparing }, "Não deu para começar o jogo");
    setBusy(false);
  };
  return (
    <form className={s.gameForm} onSubmit={submit}>
      <Field label="Jogo" hint={kind === "random" ? "Sorteia um dos jogos ao começar." : GAME_HOW[kind]}>
        {(props) => (
          <Select {...props} value={kind} disabled={disabled} onChange={(e) => setKind(e.target.value as GameKind | "random")}>
            {GAME_KINDS.map((k) => (
              <option key={k} value={k}>
                {GAME_LABELS[k]}
              </option>
            ))}
            <option value="random">Aleatório</option>
          </Select>
        )}
      </Field>
      <div className={s.gameRow}>
        <Field label="Rodadas" error={validRounds ? null : "De 1 a 10"}>
          {(props) => <Input {...props} type="number" min={1} max={10} value={Number.isNaN(rounds) ? "" : rounds} disabled={disabled} onChange={(e) => setRounds(e.target.valueAsNumber)} />}
        </Field>
        <Field label="Tema" optional>
          {(props) => <Input {...props} value={topic} maxLength={80} disabled={disabled} placeholder="ex.: futebol" onChange={(e) => setTopic(e.target.value)} />}
        </Field>
      </div>
      <Button type="submit" size="sm" variant="primary" icon={<Gamepad2 aria-hidden />} busy={busy} disabled={disabled || !validRounds}>
        Começar jogo
      </Button>
    </form>
  );
}

function Leaders({ rows, label, unit }: { rows: ReadonlyArray<{ name: string; value: number }>; label: string; unit: [string, string] }) {
  return (
    <ol className={s.leaderboard} aria-label={label}>
      {rows.map((row, i) => (
        <li key={`${row.name}-${i}`}>
          <span className={s.leaderRank} aria-hidden>
            {i + 1}
          </span>
          <span className={s.leaderName}>{row.name}</span>
          <span className={s.leaderPoints}>{plural(row.value, ...unit)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Minigame points summed over this loop of the run of show, and its podium (ADR-0028). */
function LoopRanking({ ranking, store, disabled }: { ranking: LoopRankingStatus; store: StudioStore; disabled: boolean }) {
  const [stopping, setStopping] = useState(false);
  const stop = async () => {
    setStopping(true);
    await send(store, { kind: "game_stop" }, { ranking: { ...ranking, revealing: false } }, "Não deu para encerrar o pódio");
    setStopping(false);
  };
  return (
    <div className={s.ranking}>
      <div className={s.paneHead}>
        <h3 id="ranking-heading">
          <Trophy aria-hidden /> Placar geral
        </h3>
        <span className={s.paneHint}>{ranking.revealing ? "Revelando o pódio no palco" : plural(ranking.games, "jogo nesta volta", "jogos nesta volta")}</span>
      </div>
      {ranking.rows.length > 0 ? (
        <Leaders rows={ranking.rows.slice(0, 5).map((row) => ({ name: row.name, value: row.points }))} label="Placar geral" unit={["pt", "pts"]} />
      ) : (
        <p className={s.paneHint}>Ninguém pontuou nesta volta ainda.</p>
      )}
      <p className={s.paneHint}>Soma os pontos de todos os jogos. Quando o último quadro do roteiro acaba, o top 3 é revelado no palco e o placar começa do zero.</p>
      {ranking.revealing && (
        <Button size="sm" variant="quietDanger" icon={<Square aria-hidden />} busy={stopping} disabled={disabled} onClick={() => void stop()}>
          Encerrar pódio
        </Button>
      )}
    </div>
  );
}

function Games({ store, game, ranking, disabled }: { store: StudioStore; game: GameStatus | null; ranking: LoopRankingStatus; disabled: boolean }) {
  return (
    <section className={s.games} aria-labelledby="games-heading">
      <div className={s.paneHead}>
        <h2 id="games-heading">Jogos</h2>
        {game && (
          <span className={s.paneHint}>
            {GAME_LABELS[game.kind]}
            {game.topic ? `: ${game.topic}` : ""}
          </span>
        )}
      </div>
      {game ? <GameRunning game={game} store={store} disabled={disabled} /> : <GameSetup store={store} disabled={disabled || ranking.revealing} />}
      <LoopRanking ranking={ranking} store={store} disabled={disabled} />
    </section>
  );
}

/** The robot that plays by itself while gifts wreck or help it (ADR-0053). */
function Arcade({ store, arcade, mode, inSec, disabled }: { store: StudioStore; arcade: RuntimeSnapshot["arcade"]; mode: ShowMode; inSec: number | null; disabled: boolean }) {
  const [game, setGame] = useState<ArcadeKind | "all">("all");
  const [busy, setBusy] = useState(false);
  const start = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    await send(store, { kind: "arcade_start", ...(game === "all" ? {} : { game }) }, undefined, "Não deu para o robô começar a jogar");
    setBusy(false);
  };
  const change = async (mode: ShowMode) => {
    setBusy(true);
    await send(store, { kind: "show_mode", mode }, { showMode: mode }, "Não deu para trocar o modo");
    setBusy(false);
  };
  const stop = async () => {
    setBusy(true);
    await send(store, { kind: "arcade_stop" }, { arcade: null, robotInSec: null }, "Não deu para parar o robô");
    setBusy(false);
  };
  return (
    <section className={s.games} aria-labelledby="arcade-heading">
      <div className={s.paneHead}>
        <h2 id="arcade-heading">A IA joga, o chat sabota</h2>
        {arcade && <span className={s.paneHint}>{mode === "mixed" ? "Joga uns minutos e o normal volta" : arcade.rotating ? "Trocando de jogo sozinha" : "Só este jogo"}</span>}
      </div>
      <Field label="Modo desta live" hint={`${SHOW_MODE_TEXT[mode].hint} O modo das próximas lives fica em Personagem.`}>
        {(props) => (
          <Select {...props} value={mode} disabled={disabled || busy} onChange={(e) => void change(e.target.value as ShowMode)}>
            {SHOW_MODES.map((option) => (
              <option key={option} value={option}>
                {SHOW_MODE_TEXT[option].label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {inSec !== null && !arcade ? (
        <div className={s.game}>
          <p className={s.gamePhase}>O robô está entrando</p>
          <div className={s.gameActions}>
            <Button size="sm" variant="quietDanger" icon={<Square aria-hidden />} busy={busy} disabled={disabled} onClick={() => void stop()}>
              Cancelar
            </Button>
          </div>
        </div>
      ) : arcade ? (
        <div className={s.game}>
          <p className={s.gamePhase}>
            {ARCADE_INFO[arcade.kind].title} · robô {BOT_MODE_LABELS[arcade.mode].toLowerCase()}
          </p>
          <dl className={s.gameFacts}>
            <div>
              <dt>Tentativa {arcade.run}</dt>
              <dd>{plural(arcade.score, ...ARCADE_INFO[arcade.kind].unit)}</dd>
            </div>
            <div>
              <dt>Recorde da live</dt>
              <dd>{arcade.best > 0 ? plural(arcade.best, ...ARCADE_INFO[arcade.kind].unit) : "Ainda não tem"}</dd>
            </div>
          </dl>
          <div className={s.gameActions}>
            <Button size="sm" variant="quietDanger" icon={<Square aria-hidden />} busy={busy} disabled={disabled} onClick={() => void stop()}>
              Parar o robô
            </Button>
          </div>
        </div>
      ) : (
        <form className={s.gameForm} onSubmit={start}>
          <Field label="Jogo do robô" hint={game === "all" ? "Joga os cinco, trocando a cada poucos minutos." : ARCADE_INFO[game].goal}>
            {(props) => (
              <Select {...props} value={game} disabled={disabled} onChange={(e) => setGame(e.target.value as ArcadeKind | "all")}>
                <option value="all">Todos, em rodízio</option>
                {ARCADE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {ARCADE_INFO[kind].title}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <p className={s.paneHint}>O preço do presente decide: 1 ajuda, 2 atrapalha, 5 ajuda, 10 atrapalha e assim por diante. Quanto mais caro, mais muda. {mode === "mixed" ? "Ele avisa antes de entrar, e o quadro continua de onde parou." : "O roteiro espera o robô parar."}</p>
          <Button type="submit" size="sm" variant="primary" icon={<Bot aria-hidden />} busy={busy} disabled={disabled}>
            {mode === "mixed" ? "Chamar o robô agora" : "Começar a jogar"}
          </Button>
        </form>
      )}
    </section>
  );
}

const UP_NEXT_KIND: Record<RuntimeSnapshot["upNext"][number]["kind"], string> = { segment: "Quadro", game: "Jogo", podium: "Pódio" };

function UpNextRow({ item }: { item: RuntimeSnapshot["upNext"][number] }) {
  const left = useCountdown(item.inSec, `${item.kind}:${item.title}`, true);
  return (
    <li className={item.kind === "podium" ? s.upNextPodium : undefined}>
      <span className={s.upNextKind}>{UP_NEXT_KIND[item.kind]}</span>
      <span className={s.upNextTitle}>{item.title}</span>
      <span className={s.upNextTime} role="timer">
        {left <= 0 ? "já já" : `em ${clock(Math.ceil(left))}`}
      </span>
    </li>
  );
}

/** Chat's vote on the last segment's game (ADR-0029), or one the host opened itself (ADR-0059). */
function FinalVote({ vote }: { vote: NonNullable<RuntimeSnapshot["vote"]> }) {
  const left = useCountdown(vote.closesInSec, vote.title ?? vote.segment, true);
  const total = vote.options.reduce((sum, option) => sum + option.votes, 0);
  return (
    <div className={s.upNext}>
      <div className={s.paneHead}>
        <h2 id="vote-heading">
          <Vote aria-hidden /> {vote.title ? "Votação do apresentador" : "Votação do último quadro"}
        </h2>
        <span className={s.paneHint} role="timer">
          {left <= 0 ? "fecha já já" : `fecha em ${clock(Math.ceil(left))}`}
        </span>
      </div>
      <ol aria-labelledby="vote-heading" className={s.upNextList}>
        {vote.options.map((option, i) => (
          <li key={option.label}>
            <span className={s.upNextKind}>{i + 1}</span>
            <span className={s.upNextTitle}>{option.label}</span>
            <span className={s.upNextTime}>
              {plural(option.votes, "voto")}
              {total ? ` · ${Math.round((option.votes / total) * 100)}%` : ""}
            </span>
          </li>
        ))}
      </ol>
      <p className={s.paneHint}>{vote.title ? `“${vote.title}” O chat digita o número.` : `O chat digita o número. O mais votado vira o jogo de “${vote.segment}”.`}</p>
    </div>
  );
}

/** What viewers see coming up, with the same countdowns the stage shows (ADR-0028). */
function UpNext({ items }: { items: RuntimeSnapshot["upNext"] }) {
  return (
    <div className={s.upNext}>
      <div className={s.paneHead}>
        <h2 id="up-next-heading">Próximos no roteiro</h2>
        <span className={s.paneHint}>Também aparece no palco</span>
      </div>
      <ol aria-labelledby="up-next-heading" className={s.upNextList}>
        {items.map((item) => (
          <UpNextRow key={`${item.kind}:${item.title}`} item={item} />
        ))}
      </ol>
    </div>
  );
}

const ROOM_PHASES = { fill: "A sala está enchendo", land: "Acabou de liberar", on: "No ar agora", vote: "O chat escolhe o próximo" } as const;

/** What the room is unlocking and its two bars, as the stage shows them (ADR-0058). */
function Goals({ goals, event }: { goals: RuntimeSnapshot["goals"]; event: RuntimeSnapshot["roomEvent"] }) {
  const looks = {
    likes: { title: "Curtidas", icon: <Heart aria-hidden /> },
    gifts: { title: "Diamantes", icon: <Gift aria-hidden /> },
  } as const;
  return (
    <div className={s.goals}>
      <div className={s.paneHead}>
        <h2 id="goals-heading">
          <Target aria-hidden /> {event ? ROOM_EVENT_INFO[event.event].name : "Metas da live"}
        </h2>
        <span className={s.paneHint}>{event ? ROOM_PHASES[event.phase] : "Também aparece no palco"}</span>
      </div>
      <ul role="list" aria-labelledby="goals-heading" className={s.goalList}>
        {goals.map((goal) => (
          <li key={goal.kind}>
            <span className={s.goalLabel}>
              {looks[goal.kind].icon} {looks[goal.kind].title}
              {goal.level > 1 && <span className={s.dim}> · meta {goal.level}</span>}
            </span>
            <span className={s.goalCount}>
              {goal.value.toLocaleString("pt-BR")} / {goal.target.toLocaleString("pt-BR")}
            </span>
            <progress className={s.goalBar} value={Math.min(goal.value, goal.target)} max={goal.target} aria-label={`${looks[goal.kind].title}: ${goal.value} de ${goal.target}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The stage's two rankings: likes over the last 15 minutes, gifts (diamonds) over the last hour. */
function Rankings({ leaders }: { leaders: RuntimeSnapshot["leaders"] }) {
  const boards = [
    { key: "likes", title: "Top curtidas", window: "últimos 15 min", icon: <Heart aria-hidden />, unit: ["curtida", "curtidas"] as [string, string], empty: "Ninguém curtiu nos últimos 15 minutos." },
    { key: "gifts", title: "Top presentes", window: "última hora", icon: <Gift aria-hidden />, unit: ["diamante", "diamantes"] as [string, string], empty: "Nenhum presente na última hora." },
  ] as const;
  return (
    <>
      {boards.map((board) => (
        <div key={board.key} className={s.rankingBoard}>
          <div className={s.paneHead}>
            <h2 id={`${board.key}-heading`}>
              {board.icon} {board.title}
            </h2>
            <span className={s.paneHint}>{board.window}</span>
          </div>
          {leaders[board.key].length > 0 ? (
            <Leaders rows={leaders[board.key]} label={board.title} unit={board.unit} />
          ) : (
            <p className={s.paneHint}>{board.empty}</p>
          )}
        </div>
      ))}
    </>
  );
}

/** What the owner should know when the music isn't simply playing. */
function djTrouble(dj: DjStatus): string | null {
  const { ready, total, error } = dj.stock;
  if (!dj.track) {
    if (error) return `Nenhuma música chegou no servidor ainda (${error}). Ele continua tentando.`;
    return "Baixando as primeiras músicas. Começa a tocar assim que uma chegar.";
  }
  if (dj.sound === "blocked") return "O navegador do palco está segurando o som. Clique uma vez na página do palco.";
  if (dj.sound === "failed") return "O palco não está conseguindo tocar as músicas. Recarregue o palco.";
  if (dj.sound === "loading") return "Carregando a faixa no palco.";
  if (dj.sound === null) return "Nenhum palco no ar confirmou o som ainda.";
  if (ready < total) return error ? `${ready} de ${total} músicas no servidor. A última que falhou: ${error}.` : `${ready} de ${total} músicas no servidor, baixando o resto.`;
  return null;
}

const MOOD_BUTTONS: ReadonlyArray<{ mood: DjMood; label: string }> = [
  { mood: "calm", label: "Mais calma" },
  { mood: "hype", label: "Mais agitada" },
];

function DjNowPlaying({ dj, track, store, disabled }: { dj: DjStatus; track: NonNullable<DjStatus["track"]>; store: StudioStore; disabled: boolean }) {
  const left = useCountdown(track.endsInSec, track.id, true);
  const [busy, setBusy] = useState(false);
  const skip = async (mood?: DjMood) => {
    setBusy(true);
    await send(store, { kind: "dj_skip", ...(mood ? { mood } : {}) }, undefined, "Não deu para trocar a faixa");
    setBusy(false);
  };
  return (
    <>
      <div className={s.playing}>
        <Disc3 aria-hidden className={s.playingIcon} />
        <div className={s.playingText}>
          <p className={s.playingTitle}>{track.title}</p>
          <p className={s.paneHint}>
            {track.artist} · {dj.sound === "playing" ? <span role="timer">faltam {clock(left)}</span> : "sem som confirmado"}
          </p>
        </div>
        <Button size="sm" variant="ghost" icon={<SkipForward aria-hidden />} busy={busy} disabled={disabled} onClick={() => void skip()}>
          Próxima
        </Button>
      </div>
      <div className={s.gameActions}>
        {MOOD_BUTTONS.map(({ mood, label }) => (
          <Button key={mood} size="sm" disabled={disabled || busy} onClick={() => void skip(mood)}>
            {label}
          </Button>
        ))}
      </div>
    </>
  );
}

/** The DJ (ADR-0055): one switch, saved with the host, what's playing and whether it's really heard. */
function DjPane({ store, dj, disabled, onAir }: { store: StudioStore; dj: DjStatus | null; disabled: boolean; onAir: boolean }) {
  const { channel } = useHost();
  const update = useUpdateChannel(channel.id);
  const on = djOn(channel.persona);
  const save = (change: { dj: boolean } | { volume: number }) => {
    const sound = channel.persona.sound;
    update.mutate({ persona: { ...channel.persona, sound: { ...sound, music: sound?.music ?? true, effects: sound?.effects ?? true, ...change } } });
  };
  /** Where the slider is while it's dragged and until the save lands; then the saved one counts. */
  const saved = djVolume(channel.persona);
  const [dragged, setDragged] = useState<number | null>(null);
  useEffect(() => setDragged(null), [saved]);
  const volume = dragged ?? saved;
  const trouble = dj && onAir ? djTrouble(dj) : null;
  return (
    <section className={s.dj} aria-labelledby="dj-heading">
      <div className={s.paneHead}>
        <h2 id="dj-heading">Música</h2>
        {on && !onAir && <span className={s.paneHint}>Toca quando o apresentador entrar no ar</span>}
      </div>
      <Switch label="Tocar música na live" hint="Faixas gravadas por músicos, com licença para live, por baixo da voz." checked={on} disabled={update.isPending} onChange={(dj) => save({ dj })} />
      {on && (
        <Field label={`Volume da música: ${volume}%`}>
          {() => <Slider label="Volume da música, em porcentagem" value={volume} min={5} max={100} step={5} onChange={setDragged} onCommit={(next) => (next === saved ? setDragged(null) : save({ volume: next }))} />}
        </Field>
      )}
      {dj?.track && <DjNowPlaying dj={dj} track={dj.track} store={store} disabled={disabled} />}
      {trouble && (
        <p className={s.paneHint} role="status">
          {trouble}
        </p>
      )}
      <p className={s.paneHint}>
        <Link to={`/app/hosts/${channel.id}/character?tab=voice`}>Escolher os estilos e ouvir as faixas</Link>
      </p>
    </section>
  );
}

export function Controls({ store, onAir }: { store: StudioStore; onAir: boolean }) {
  const snapshot = useStudio(store, (st) => st.snapshot);
  const connected = useStudio(store, (st) => st.connection === "open");
  const sayRef = useRef<HTMLTextAreaElement>(null);
  const paused = snapshot?.paused ?? false;
  const usable = onAir && connected;

  const togglePause = () => {
    if (!usable) return;
    void send(store, { kind: paused ? "resume" : "pause" }, { paused: !paused });
  };
  const skip = () => usable && void send(store, { kind: "skip" }, { nowSaying: null });
  const reset = () => {
    if (!usable || !window.confirm("Reiniciar a live? Corta a fala, para o jogo e zera os placares desta live.")) return;
    void send(store, { kind: "reset" }, { nowSaying: null, game: null });
  };

  useHotkeys({ p: togglePause, k: skip, s: () => sayRef.current?.focus() }, usable);

  return (
    <aside className={s.controls} aria-label="Controles">
      <div className={s.kill}>
        {paused ? (
          <Button variant="primary" size="lg" icon={<Play aria-hidden />} onClick={togglePause} disabled={!usable}>
            Retomar o apresentador
          </Button>
        ) : (
          <Button variant="danger" size="lg" icon={<Pause aria-hidden />} onClick={togglePause} disabled={!usable}>
            Pausar o apresentador
          </Button>
        )}
        <p className={s.killHint}>
          {paused ? "Pausado. Nada é dito até você retomar." : "Corta a fala atual na hora e segura o apresentador."} <kbd>P</kbd>
        </p>
      </div>

      <div className={s.nowSaying}>
        <div className={s.paneHead}>
          <h2>Falando agora</h2>
          <Tooltip content={<>Pular esta fala <kbd>K</kbd></>}>
            <Button size="sm" variant="ghost" icon={<SkipForward aria-hidden />} onClick={skip} disabled={!usable || !snapshot?.nowSaying}>
              Pular
            </Button>
          </Tooltip>
        </div>
        <p className={cx(s.saying, !snapshot?.nowSaying && s.sayingIdle)}>
          {snapshot?.nowSaying?.text ?? (snapshot?.thinking ? "Pensando no que dizer…" : paused ? "Pausado" : onAir ? "Ouvindo a sala" : "Fora do ar")}
        </p>
      </div>

      <SayBox store={store} disabled={!usable} inputRef={sayRef} />

      <Button size="sm" variant="quietDanger" icon={<RotateCcw aria-hidden />} disabled={!usable} onClick={reset}>
        Reiniciar live
      </Button>

      {snapshot && onAir && (snapshot.upNext ?? []).length > 0 && <UpNext items={snapshot.upNext} />}

      {snapshot && onAir && snapshot.vote && <FinalVote vote={snapshot.vote} />}
    </aside>
  );
}

/** Tools below the stage share the full width of the studio. */
export function ShowTools({ store }: { store: StudioStore }) {
  const snapshot = useStudio(store, (st) => st.snapshot);
  const connected = useStudio(store, (st) => st.connection === "open");
  if (!snapshot) return null;

  return (
    <section className={s.tools} aria-label="Ferramentas da live">
      <div className={s.toolColumn}>
        {snapshot.segments.length > 0 && (
          <div className={s.segments}>
            <div className={s.paneHead}>
              <h2 id="segment-heading">Quadro</h2>
              {!snapshot.arcade && <span className={s.paneHint}>{minutesLeft(snapshot.segment.endsInSec)}</span>}
            </div>
            <ul role="list" aria-labelledby="segment-heading" className={s.segmentList}>
              {snapshot.segments.map((segment) => {
                const current = segment.id === snapshot.segment.id;
                const game = segment.game;
                return (
                  <li key={segment.id}>
                    <button
                      type="button"
                      className={cx(s.segment, current && s.segmentCurrent)}
                      aria-current={current || undefined}
                      disabled={!connected || current}
                      onClick={() => void send(store, { kind: "segment", id: segment.id }, { segment: { ...snapshot.segment, id: segment.id, title: segment.title } })}
                    >
                      <span className={s.segmentDot} aria-hidden />
                      <span className={s.segmentTitle}>{segment.title}</span>
                      {game && (
                        <span className={s.segmentGame}>
                          <Gamepad2 aria-hidden />
                          <span className="visually-hidden">, jogo: </span>
                          {game === "random" ? "Aleatório" : GAME_LABELS[game]}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <DjPane store={store} dj={snapshot.dj ?? null} disabled={!connected} onAir />

        <TestEvents store={store} disabled={!connected} />
      </div>
      <div className={s.toolColumn}>
        <Games store={store} game={snapshot.game ?? null} ranking={snapshot.ranking ?? { rows: [], games: 0, revealing: false }} disabled={!connected} />
      </div>
      <div className={cx(s.toolColumn, s.arcadeColumn)}>
        <Arcade store={store} arcade={snapshot.arcade ?? null} mode={snapshot.showMode ?? "normal"} inSec={snapshot.robotInSec ?? null} disabled={!connected} />

        {snapshot.queue.length > 0 && (
          <div className={s.queue}>
            <div className={s.paneHead}>
              <h2 id="queue-heading">A seguir</h2>
              <span className={s.paneHint}>{snapshot.queue.length} na fila</span>
            </div>
            <ol aria-labelledby="queue-heading" className={s.queueList}>
              {snapshot.queue.slice(0, 5).map((item, i) => (
                <li key={`${item.who}-${i}`}>
                  <strong>{item.who}</strong> <span className={s.dim}>{item.text}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
      <div className={s.roomStats}>
        {(snapshot.goals ?? []).length > 0 && <Goals goals={snapshot.goals} event={snapshot.roomEvent} />}
        <Rankings leaders={snapshot.leaders ?? { likes: [], gifts: [] }} />
      </div>
    </section>
  );
}
