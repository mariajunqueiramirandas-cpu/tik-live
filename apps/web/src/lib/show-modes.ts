import type { ShowMode } from "@tik-live/shared";

/** The three ways a live can run (ADR-0060), as the studio and the character page say them. */
export const SHOW_MODE_TEXT: Record<ShowMode, { label: string; hint: string }> = {
  normal: { label: "Normal", hint: "Papo e minijogos com o chat. Presente é prêmio." },
  mixed: { label: "Normal + robô", hint: "O normal, e de vez em quando o robô entra e joga uns minutos com o chat sabotando. O apresentador escolhe a hora; se ele demorar, o robô entra sozinho." },
  robot: { label: "Só o robô", hint: "O robô joga sem parar e o roteiro espera. O preço do presente decide se ajuda ou atrapalha." },
};
