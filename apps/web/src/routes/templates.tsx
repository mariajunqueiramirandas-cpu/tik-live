import { PRESETS } from "@tik-live/shared";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Link } from "react-router";
import { prefetchProps } from "../lib/prefetch";
import p from "./page.module.css";
import s from "./templates.module.css";

const covers = import.meta.glob<string>(["../art/*.webp", "!../art/horizon.webp", "!../art/terrain.webp"], { eager: true, query: "?url", import: "default" });

export function Templates({ featured = false }: { featured?: boolean }) {
  const presets = featured ? PRESETS.slice(0, 3) : PRESETS;
  return (
    <section className={s.section} aria-label="Modelos de apresentador">
      {featured && (
        <header className={s.header}>
          <h2>Modelos em destaque</h2>
          <Link to="/app/templates" {...prefetchProps("/app/templates")}>
            Ver todos <ArrowRight size={15} aria-hidden />
          </Link>
        </header>
      )}
      <ul role="list" className={s.grid}>
        {presets.map(({ id, persona, pitch }) => (
          <li key={id}>
            <Link to={`/app/new?preset=${id}`} className={s.card} {...prefetchProps("/app/new")}>
              <img src={covers[`../art/${id}.webp`]} alt="" width="256" height="98" />
              <div className={s.caption}>
                <h3>{persona.name} <ArrowUpRight size={16} aria-hidden /></h3>
                <p>{pitch}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function TemplateLibrary() {
  return (
    <div className={p.page}>
      <header className={p.header}>
        <div>
          <h1>Modelos</h1>
          <p className={p.lede}>Escolha um personagem para personalizar e testar no estúdio.</p>
        </div>
      </header>
      <Templates />
    </div>
  );
}
