import type { DemoBeat, StageEngine } from "@tik-live/engine";
import { PLANS, PRESETS, PRODUCT_NAME } from "@tik-live/shared";
import { ArrowRight, ArrowUpRight, Check, Eye, Gift, MessageCircle, Moon, Pause, Play, Radio, ShieldCheck, Sparkles, SquarePause, Sun, UserPlus, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { HostSwatch, LanternMark } from "../components/Brand";

export interface Prices {
  free: string;
  creator: string;
  pro: string;
}

/** The server replaces these tokens before hydration. */
export const PRICE_TOKENS: Prices = { free: "{{price:free}}", creator: "{{price:creator}}", pro: "{{price:pro}}" };

const BLIP = PRESETS.find((preset) => preset.id === "blip")!.persona;

const REACTIONS = [
  {
    icon: MessageCircle, label: "Perguntar",
    beats: [
      { kind: "chat", name: "Você", text: "Blip, você dorme?" },
      { kind: "say", text: "Dormir? Só quando alguém apaga a luz! E olha que eu sou a luz.", emotion: "laugh" },
    ],
  },
  {
    icon: Gift, label: "Enviar rosa",
    beats: [
      { kind: "gift", name: "Você", giftName: "Rosa", diamonds: 1 },
      { kind: "say", text: "Uma rosa pra mim? Vou botar na frente do palco. Valeu pelo carinho!", emotion: "love" },
    ],
  },
  {
    icon: UserPlus, label: "Seguir",
    beats: [
      { kind: "follow", name: "Você" },
      { kind: "say", text: "Valeu por seguir! Chega mais, a gente tá escolhendo o próximo jogo.", emotion: "excited" },
    ],
  },
] as const satisfies ReadonlyArray<{ icon: typeof Gift; label: string; beats: readonly DemoBeat[] }>;

interface ChatLine {
  name: string;
  text: string;
}

function lineFor(beat: DemoBeat): ChatLine | null {
  switch (beat.kind) {
    case "say": return { name: BLIP.name, text: beat.text };
    case "chat": return beat;
    case "gift": return { name: beat.name, text: `enviou ${beat.giftName}${(beat.count ?? 1) > 1 ? ` ×${beat.count}` : ""}` };
    case "follow": return { name: beat.name, text: "começou a seguir" };
    case "share": return { name: beat.name, text: "compartilhou a live" };
    default: return null;
  }
}

/** All interactions stay inside the local demo. No TikTok connection or gifts. */
function LiveDemo() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [chat, setChat] = useState<ChatLine[]>([
    { name: "bia", text: "cheguei! já começou?" },
    { name: BLIP.name, text: "Bem na hora, Bia! Hoje quem escolhe o jogo é o chat." },
    { name: "rafa", text: "bora de quiz!" },
  ]);
  const [viewers, setViewers] = useState(214);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [reaction, setReaction] = useState<readonly DemoBeat[]>([]);
  const feed = useRef<HTMLOListElement>(null);
  const [engine, setEngine] = useState<StageEngine | null>(null);

  useEffect(() => {
    let disposed = false;
    let created: StageEngine | undefined;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(false);
    void import("@tik-live/engine").then(({ createEngine }) => {
      if (disposed || !canvas.current) return;
      created = createEngine(canvas.current, { mode: "demo", seed: 11, muted: true, maxFps: 30 });
      setReady(created.failed !== "webgl2-unavailable");
      setEngine(created);
    });
    return () => {
      disposed = true;
      created?.destroy();
    };
  }, []);

  useEffect(() => {
    if (!engine || !playing) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void import("@tik-live/engine").then(({ startDemo, DEMO_SCRIPT }) => {
      if (disposed) return;
      const script = reaction.length ? [...reaction, ...DEMO_SCRIPT] : DEMO_SCRIPT;
      const demo = startDemo(engine, {
        script,
        onBeat(beat, index) {
          // Back to the regular loop once the one-off interaction finishes.
          if (reaction.length && index === reaction.length) setReaction([]);
          const line = lineFor(beat);
          if (line) setChat((list) => [...list.slice(-6), line]);
          if (beat.kind === "follow" || beat.kind === "share") setViewers((v) => v + 1);
        },
      });
      stop = () => demo.stop();
    });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [engine, playing, reaction]);

  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [chat]);

  return (
    <figure className="studio" id="demo" aria-label="Demonstração do estúdio">
      <figcaption className="studio-bar">
        <HostSwatch look={BLIP.look} size={28} />
        <strong>{BLIP.name}</strong>
        <span className="demo-status" data-playing={playing}><i />{playing ? "Demonstração" : "Em pausa"}</span>
        <span className="viewers" role="img" aria-label={`${viewers} espectadores simulados`}><Eye size={15} aria-hidden />{viewers}</span>
        <button className="play-control" type="button" aria-label={playing ? "Pausar demonstração" : "Retomar demonstração"} onClick={() => { setPlaying(!playing); setReaction([]); }}>
          {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
        </button>
      </figcaption>
      <div className="studio-body">
        <div className="stage">
          <canvas ref={canvas} className="phone-canvas" role="img" aria-label="Blip apresentando uma live" data-ready={ready || undefined} hidden={!playing} />
          {(!ready || !playing) && <div className="poster"><HostSwatch look={BLIP.look} size={88} /></div>}
          <VolumeX className="muted-icon" aria-hidden size={17} />
        </div>
        <div className="room">
          <h2><MessageCircle size={16} aria-hidden /> Sala da live</h2>
          <ol ref={feed} role="list" tabIndex={0} aria-live="off" aria-label="Chat simulado">
            {chat.map((line, index) => (
              <li key={index} className="chat-line" data-host={line.name === BLIP.name || undefined}>
                <strong>{line.name}</strong> {line.text}
              </li>
            ))}
          </ol>
          <div className="demo-actions">
            <p>Teste uma reação do Blip</p>
            {REACTIONS.map(({ icon: Icon, label, beats }) => (
              <button type="button" key={label} onClick={() => { setPlaying(true); setReaction([...beats]); }}>
                <Icon size={15} aria-hidden /> {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}

const NIGHT = [
  { time: "21h", icon: Radio, title: "A live começa", text: "Abra a transmissão pelo OBS ou pelo TikTok LIVE Studio. O apresentador recebe quem chega pelo nome." },
  { time: "23h", icon: Sparkles, title: "O chat escolhe o jogo", text: "A galera vota, disputa o placar e manda presentes. O apresentador narra as rodadas e agradece a cada um." },
  { time: "3h", icon: Moon, title: "A sala fica quieta", text: "Com pouca gente, o papo fica mais tranquilo. Se todo mundo sair, o apresentador espera alguém voltar." },
  { time: "8h", icon: Sun, title: "Você vê o resumo", text: "Confira quem passou, os presentes e a transcrição. Na próxima live, o apresentador reconhece quem voltou." },
];

const SAFETY = [
  { icon: ShieldCheck, title: "Filtro de chat", text: "O filtro barra spam, links e tentativas de mudar as instruções antes que cheguem ao apresentador." },
  { icon: MessageCircle, title: "Filtro de fala", text: "O apresentador segue regras de segurança, e um filtro barra links, contatos e palavras bloqueadas antes de irem ao ar." },
  { icon: SquarePause, title: "Pausa imediata", text: "Mesmo pelo celular, um toque corta a fala atual. O apresentador espera você liberar o microfone." },
  { icon: Radio, title: "Identificação de IA", text: "Um aviso na tela identifica o apresentador como IA. Ele também responde quando alguém pergunta." },
];

const TIERS = ["free", "creator", "pro"] as const;

export function Landing({ prices }: { prices: Prices }) {
  return (
    <>
      <a href="#main" className="skip">Pular para o conteúdo</a>
      <header className="nav">
        <div className="wrap nav-inner">
          <a href="/" className="brand" aria-label={`Início do ${PRODUCT_NAME}`}>
            <LanternMark />{PRODUCT_NAME}
          </a>
          <nav aria-label="Principal">
            <a href="#night">Como funciona</a>
            <a href="#models">Modelos</a>
            <a href="#safety">Segurança</a>
            <a href="#pricing">Preços</a>
          </nav>
          <div className="nav-actions">
            <a href="/app">Entrar</a>
            <a href="/app/new" className="button primary small">Comece grátis</a>
          </div>
        </div>
      </header>

      <main id="main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <h1 id="hero-title">Um apresentador que nunca sai do ar.</h1>
            <p>Crie um personagem de IA para sua TikTok LIVE. Ele lê o chat, responde pelo nome e comanda jogos enquanto você descansa.</p>
            <div className="hero-actions">
              <a href="/app/new" className="button primary">Crie seu apresentador <ArrowRight size={17} aria-hidden /></a>
              <a href="#demo" className="button"><Play size={15} aria-hidden /> Ver demonstração</a>
            </div>
            <p className="fine">Grátis para começar. Sem cartão.</p>
          </div>
          <LiveDemo />
        </section>

        <section id="night" className="wrap block" aria-labelledby="night-title">
          <h2 id="night-title">Uma noite com o {PRODUCT_NAME}</h2>
          <ol className="timeline" role="list">
            {NIGHT.map(({ time, title, text, icon: Icon }) => (
              <li key={time}>
                <div className="time"><Icon size={18} aria-hidden />{time}</div>
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section id="models" className="wrap block" aria-labelledby="make-title">
          <div className="section-head">
            <div>
              <h2 id="make-title">Do seu jeito, até o bordão.</h2>
              <p>Escolha um modelo e defina a voz, as cores e o jeito de falar. Monte o roteiro com conversas, jogos e histórias que o chat escreve junto.</p>
            </div>
            <a href="/app/templates" className="button small">Ver todos os modelos <ArrowRight size={15} aria-hidden /></a>
          </div>
          <ul className="models" role="list">
            {PRESETS.slice(0, 3).map(({ id, pitch, persona }) => (
              <li key={id}>
                <a href={`/app/new?preset=${id}`}>
                  <div className={`cover cover-${id}`} />
                  <h3>{persona.name} <ArrowUpRight size={17} aria-hidden /></h3>
                  <p>{pitch}</p>
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section id="safety" className="wrap block safety" aria-labelledby="safety-title">
          <h2 id="safety-title">Você decide o que vai ao ar.</h2>
          <ul role="list">
            {SAFETY.map(({ title, text, icon: Icon }) => (
              <li key={title}>
                <Icon aria-hidden size={21} />
                <h3>{title}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section id="pricing" className="wrap block" aria-labelledby="pricing-title">
          <h2 id="pricing-title">Preços</h2>
          <ul className="tiers" role="list">
            {TIERS.map((id) => {
              const plan = PLANS[id];
              return (
                <li key={id} className="tier">
                  <div><h3>{plan.name}</h3><p>{plan.summary}</p></div>
                  <div className="price"><strong>{prices[id]}</strong>{id !== "free" && " por mês"}</div>
                  <ul role="list">{plan.highlights.map((h) => <li key={h}><Check size={16} aria-hidden />{h}</li>)}</ul>
                  {id === "free" ? <a className="button primary" href="/app/new">Comece grátis</a> : (
                    <a className="button" href="/app/billing">Ver plano {plan.name} <ArrowRight size={16} aria-hidden /></a>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="fine">Os planos pagos renovam todo mês pelo Mercado Pago. Cancele quando quiser.</p>
        </section>
        <section className="wrap closing" aria-labelledby="closing-title">
          <h2 id="closing-title">Quem vai apresentar sua próxima live?</h2>
          <a href="/app/new" className="button primary">Crie seu apresentador <ArrowRight size={17} aria-hidden /></a>
        </section>
      </main>

      <footer className="wrap footer">
        <a href="/" className="brand"><LanternMark size={21} />{PRODUCT_NAME}</a>
        <p>© 2026 {PRODUCT_NAME}. Sem vínculo com o TikTok.</p>
      </footer>
    </>
  );
}
