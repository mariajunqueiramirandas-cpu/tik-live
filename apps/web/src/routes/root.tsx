import { PRODUCT_NAME } from "@tik-live/shared";
import { ChevronRight, CirclePlus, CreditCard, Keyboard, Layers, LayoutGrid, Menu as MenuIcon, PanelLeft, Search, X } from "lucide-react";
import { Dialog as RadixDialog } from "radix-ui";
import { useEffect, useId, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigation } from "react-router";
import { CommandPalette } from "../components/CommandPalette";
import { HostSwatch } from "../components/Brand";
import { prefetchProps } from "../lib/prefetch";
import { useChannels, useMe } from "../lib/query";
import { count } from "../lib/format";
import { Skeleton, Status, statusLabel } from "../ui/Display";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Overlay";
import { cx } from "../ui/cx";
import s from "./shell.module.css";

function Brand() {
  return (
    <>
      <svg width="26" height="28" viewBox="0 0 26 28" fill="currentColor" aria-hidden>
        <path d="M13 0 25 7 13 14 1 7Z" />
        <path d="m1 10 5 2.92v10L1 20zm7 4.08 4 2.34v10L8 24.1z" fill="#999" />
        <path d="m25 10-5 2.92v10L25 20zm-7 4.08-4 2.34v10l4-2.32z" />
      </svg>
      {PRODUCT_NAME}
    </>
  );
}

function HostList({ onNavigate }: { onNavigate?: () => void }) {
  const { data: channels, isPending } = useChannels();
  const heading = useId();
  return (
    <nav aria-label="Seus apresentadores" className={s.hosts}>
      <p className={s.navHeading} id={heading}>
        Apresentadores
      </p>
      {isPending ? (
        <div className={s.hostSkeletons}>
          <Skeleton height={36} />
          <Skeleton height={36} />
        </div>
      ) : (
        <ul role="list" aria-labelledby={heading} className={s.hostList}>
          {channels?.map((channel) => (
            <li key={channel.id}>
              <NavLink
                to={`/app/hosts/${channel.id}`}
                className={({ isActive }) => cx(s.hostLink, isActive && s.active)}
                onClick={onNavigate}
                viewTransition
                {...prefetchProps(`/app/hosts/${channel.id}`)}
              >
                <span className={cx(s.swatchWrap, channel.runtime.status === "live" && s.swatchLive)} data-square={channel.persona.look.character === "voice-line" || undefined}>
                  <HostSwatch look={channel.persona.look} size={20} />
                </span>
                <span className={s.hostName}>{channel.name}</span>
                {channel.runtime.status === "live" ? (
                  <span className={s.hostLive} aria-label={`Ao vivo, ${channel.runtime.viewers} assistindo`}>
                    {count(channel.runtime.viewers)}
                  </span>
                ) : channel.runtime.status !== "stopped" ? (
                  <Status status={channel.runtime.status}>
                    <span className="visually-hidden">{statusLabel(channel.runtime.status)}</span>
                  </Status>
                ) : null}
              </NavLink>
            </li>
          ))}
        </ul>
      )}
      <Link to="/app/new" className={s.newHost} onClick={onNavigate} {...prefetchProps("/app/new")}>
        <CirclePlus aria-hidden /> Novo apresentador
      </Link>
    </nav>
  );
}

const links = [
  { to: "/app", label: "Visão geral", Icon: LayoutGrid },
  { to: "/app/templates", label: "Modelos", Icon: Layers },
  { to: "/app/billing", label: "Plano e assinatura", Icon: CreditCard },
];

const searchKeys = navigator.platform.includes("Mac") ? "⌘ K" : "Ctrl K";

function SidebarContent({ onNavigate, onSearch, onShortcuts, onCollapse }: {
  onNavigate?: () => void;
  onSearch: () => void;
  onShortcuts: () => void;
  onCollapse?: () => void;
}) {
  const { data: me } = useMe();
  const name = me?.user.name || me?.user.email || "Conta";
  return (
    <>
      <div className={s.brandRow}>
        <Link to="/app" className={s.brand} onClick={onNavigate} {...prefetchProps("/app")}>
          <Brand />
        </Link>
        {onCollapse && (
          <button type="button" className={s.iconButton} onClick={onCollapse} aria-label="Recolher menu" title="Recolher menu">
            <PanelLeft aria-hidden />
          </button>
        )}
      </div>
      <button type="button" className={s.search} onClick={onSearch}>
        <Search aria-hidden />
        <span>Buscar...</span>
        <kbd>{searchKeys}</kbd>
      </button>
      <nav aria-label="Principal" className={s.links}>
        {links.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to} end className={s.link} onClick={onNavigate} {...prefetchProps(to)}>
            <Icon aria-hidden />
            {label}
          </NavLink>
        ))}
      </nav>
      <HostList onNavigate={onNavigate} />
      <button type="button" className={cx(s.link, s.shortcuts)} onClick={onShortcuts}>
        <Keyboard aria-hidden /> Atalhos de teclado
      </button>
      <div className={s.accountRow}>
        <NavLink to="/app/account" className={s.account} onClick={onNavigate} {...prefetchProps("/app/account")}>
          <span className={s.initial} aria-hidden>{name.charAt(0).toUpperCase()}</span>
          <span className={s.profile}>
            <span className="visually-hidden">Conta de </span>
            <span>{name}</span>
            <span>{me?.plan.name}</span>
          </span>
          <ChevronRight aria-hidden />
        </NavLink>
      </div>
    </>
  );
}

function Shortcuts({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Atalhos de teclado"
      actions={<Button onClick={() => onOpenChange(false)}>Fechar</Button>}>
      <div className={s.key}>Buscar páginas e apresentadores <kbd>{searchKeys}</kbd></div>
      <h3>Durante a live no estúdio</h3>
      <div className={s.key}>Pausar ou retomar <kbd>P</kbd></div>
      <div className={s.key}>Pular fala <kbd>K</kbd></div>
      <div className={s.key}>Falar algo <kbd>S</kbd></div>
    </Dialog>
  );
}

/** A thin bar at the top while a navigation takes longer than 150 ms. */
function NavigationProgress() {
  const navigation = useNavigation();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (navigation.state === "idle") return setVisible(false);
    const timer = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(timer);
  }, [navigation.state]);
  return <div className={cx(s.progress, visible && s.progressOn)} role="progressbar" aria-hidden={!visible} aria-label="Carregando" />;
}

export function Root() {
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const openSearch = () => {
    setDrawer(false);
    setShortcuts(false);
    setPalette(true);
  };
  const openShortcuts = () => {
    setDrawer(false);
    setShortcuts(true);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setDrawer(false);
        setShortcuts(false);
        setPalette((open) => !open);
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  // Move focus to the page on navigation so screen readers announce it.
  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById("main")?.focus({ preventScroll: true });
  }, [location.pathname]);

  return (
    <div className={s.shell} data-collapsed={collapsed || undefined}>
      <a href="#main" className={s.skip}>
        Pular para o conteúdo
      </a>
      <NavigationProgress />
      {collapsed ? (
        <button type="button" className={cx(s.iconButton, s.expand)} onClick={() => setCollapsed(false)} aria-label="Expandir menu" title="Expandir menu">
          <PanelLeft aria-hidden />
        </button>
      ) : (
        <aside className={s.sidebar}>
          <SidebarContent onSearch={openSearch} onShortcuts={openShortcuts} onCollapse={() => setCollapsed(true)} />
        </aside>
      )}

      <header className={s.topbar}>
        <Link to="/app" className={s.brand}>
          <Brand />
        </Link>
        <button type="button" className={s.iconButton} aria-label="Buscar" onClick={openSearch}>
          <Search aria-hidden />
        </button>
        <RadixDialog.Root open={drawer} onOpenChange={setDrawer}>
          <RadixDialog.Trigger className={s.iconButton} aria-label="Abrir menu">
            <MenuIcon aria-hidden />
          </RadixDialog.Trigger>
          <RadixDialog.Portal>
            <RadixDialog.Overlay className={s.drawerOverlay} />
            <RadixDialog.Content className={s.drawer} aria-describedby={undefined}>
              <RadixDialog.Title className="visually-hidden">Menu</RadixDialog.Title>
              <RadixDialog.Close className={cx(s.iconButton, s.drawerClose)} aria-label="Fechar menu">
                <X aria-hidden />
              </RadixDialog.Close>
              <SidebarContent onNavigate={() => setDrawer(false)} onSearch={openSearch} onShortcuts={openShortcuts} />
            </RadixDialog.Content>
          </RadixDialog.Portal>
        </RadixDialog.Root>
      </header>

      <main id="main" className={s.main} tabIndex={-1}>
        <Outlet />
      </main>
      <Shortcuts open={shortcuts} onOpenChange={setShortcuts} />
      <CommandPalette open={palette} onOpenChange={setPalette} />
    </div>
  );
}

export function ShellFallback() {
  return (
    <div className={s.shell}>
      <aside className={s.sidebar}>
        <div className={s.brand}>
          <Brand />
        </div>
      </aside>
      <main className={s.main} />
    </div>
  );
}
