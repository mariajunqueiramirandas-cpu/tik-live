import type { ChannelListItem } from "@tik-live/shared";
import { ArrowRight, Clock3, Eye, Mic, Plus, Radio, RefreshCw } from "lucide-react";
import { Link } from "react-router";
import { HostSwatch } from "../components/Brand";
import { Sparkline } from "../components/Sparkline";
import { ago, count, liveDuration } from "../lib/format";
import { prefetchProps } from "../lib/prefetch";
import { useBilling, useChannels } from "../lib/query";
import type { BillingStatus } from "../lib/types";
import { Button, ButtonLink } from "../ui/Button";
import { Skeleton, Status } from "../ui/Display";
import { Templates } from "./templates";
import p from "./page.module.css";
import s from "./home.module.css";

function HostRow({ channel }: { channel: ChannelListItem }) {
  const live = channel.runtime.status === "live";
  const last = channel.lastStream;
  const to = `/app/hosts/${channel.id}`;
  return (
    <li>
      <Link to={to} className={s.row} viewTransition {...prefetchProps(to)}>
        <span className={s.identity}>
          <HostSwatch look={channel.persona.look} size={36} />
          <span className={s.details}>
            <strong>{channel.name}</strong>
            <span>{channel.source === "tiktok" && channel.tiktokUsername ? `@${channel.tiktokUsername}` : "Modo de treino"}</span>
          </span>
        </span>
        <span className={s.details}>
          <Status status={channel.runtime.status} />
          {live && <span>{count(channel.runtime.viewers)} assistindo</span>}
        </span>
        <span className={s.trend}>
          {last ? (
            <>
              <Sparkline values={last.viewers} width={88} height={28} label={`A última live teve pico de ${last.peakViewers} espectadores`} />
              <span className={s.details}>
                <span>Pico de {count(last.peakViewers)}</span>
                <span>{live ? "agora" : ago(last.endedAt ?? last.startedAt)}</span>
              </span>
            </>
          ) : "Nenhuma live ainda"}
        </span>
        <span className={s.studio}>Estúdio <ArrowRight size={15} aria-hidden /></span>
      </Link>
    </li>
  );
}

function Usage({ usage }: { usage: BillingStatus["usage"] | undefined }) {
  if (!usage) return <>—</>;
  const { liveSeconds, liveHoursLimit } = usage;
  const used = liveSeconds / 3600;
  return (
    <>
      <Link to="/app/billing" title="Ver plano e uso mensal" {...prefetchProps("/app/billing")}>
        {liveDuration(liveSeconds)}
        {liveHoursLimit !== null && <span className={s.limit}> / {liveHoursLimit} h</span>}
        <span className="visually-hidden"> — Ver plano e uso mensal</span>
      </Link>
      {liveHoursLimit !== null && (
        <meter min={0} max={liveHoursLimit} value={used} aria-label="Horas ao vivo usadas neste mês" />
      )}
    </>
  );
}

function Summary({ channels, usage }: { channels: ChannelListItem[]; usage: BillingStatus["usage"] | undefined }) {
  const live = channels.filter((channel) => channel.runtime.status === "live");
  const viewers = live.reduce((total, channel) => total + channel.runtime.viewers, 0);
  return (
    <dl className={s.stats}>
      <div>
        <dt><Mic aria-hidden /> Apresentadores</dt>
        <dd>{count(channels.length)}</dd>
      </div>
      <div>
        <dt><Radio aria-hidden /> Ao vivo</dt>
        <dd data-live={live.length > 0 || undefined}>{count(live.length)}</dd>
      </div>
      <div>
        <dt><Eye aria-hidden /> Espectadores</dt>
        <dd>{count(viewers)}</dd>
      </div>
      <div>
        <dt><Clock3 aria-hidden /> No ar este mês</dt>
        <dd><Usage usage={usage} /></dd>
      </div>
    </dl>
  );
}

function NewHostLink() {
  return (
    <ButtonLink to="/app/new" variant="primary" icon={<Plus aria-hidden />} {...prefetchProps("/app/new")}>
      Novo apresentador
    </ButtonLink>
  );
}

export default function Home() {
  const hosts = useChannels();
  const billing = useBilling();
  const channels = hosts.data ?? [];
  const offline = hosts.isPaused || hosts.isError || billing.isError;
  const refresh = () => {
    void hosts.refetch();
    void billing.refetch();
  };
  return (
    <div className={p.page}>
      <header className={p.header}>
        <h1>Visão geral</h1>
        <div className={s.connection}>
          <span data-offline={offline || undefined} role="status">
            {offline ? "Sem atualização" : "Sistema online"}
          </span>
          <Button iconOnly size="sm" icon={<RefreshCw aria-hidden />} onClick={refresh}
            busy={hosts.isFetching || billing.isFetching} title="Atualizar dados">
            Atualizar dados
          </Button>
        </div>
      </header>

      {hosts.isPending ? <Skeleton height={104} /> : <Summary channels={channels} usage={billing.data?.usage} />}

      {hosts.isPending ? <Skeleton height={240} /> : channels.length ? (
        <section className={s.hosts}>
          <header className={s.listHead}>
            <h2>Seus apresentadores</h2>
            <NewHostLink />
          </header>
          <ul role="list" className={s.list} aria-label="Apresentadores">
            {channels.map((channel) => <HostRow key={channel.id} channel={channel} />)}
          </ul>
        </section>
      ) : (
        <section className={s.intro}>
          <h2>Crie seu primeiro apresentador</h2>
          <p>Escolha um personagem, personalize a voz e teste no modo de treino antes de entrar ao vivo no TikTok.</p>
          <NewHostLink />
        </section>
      )}

      <Templates featured />
    </div>
  );
}
