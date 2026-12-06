// Ícones SVG inline (sem emoji, sem fonte de ícones — o app tem que carregar
// em 3G). Traços limpos, grade 24×24, stroke 2 px, cantos arredondados (§6
// do design system). Todo SVG com width/height explícitos — sem isso o
// navegador usa 300×150 e o ícone sai gigante e cortado.
// Inventário (§6): IconHome, IconTag, IconCart, IconHeart, IconUser
// (Conta — substitui o IconPlus, que não significava nada), IconSearch,
// IconPin, IconClock, IconStar, IconPhone, IconChat, IconShare, IconMoto,
// IconBread, IconPlate, IconCross, IconScissors, IconFuel, IconWrench,
// IconMinus, IconPlus, IconCheck (check do chip de filtro ativo, §8.7),
// IconChevron (seta do FAQ, §8.15), IconBell (sino do header, §8.5),
// IconShield (aviso de segurança do cadastro, §8.8), IconGoogle ("G" do
// botão "Entrar com Google", §9.10).
import type { CSSProperties, JSX } from 'react';

type IconProps = { className?: string; style?: CSSProperties };

function Svg({ children, className, style }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      className={className}
      style={style}
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function IconBread({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4 10a8 4 0 0 1 16 0v2a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-2Z" />
      <path d="M8 10h.01M12 10h.01M16 10h.01" />
    </Svg>
  );
}

export function IconCart({ className }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="9" cy="20" r="1.5" />
      <circle cx="17" cy="20" r="1.5" />
      <path d="M3 4h2l2.4 11.4a1 1 0 0 0 1 .6h8.9a1 1 0 0 0 1-.8L20 8H6" />
    </Svg>
  );
}

export function IconCross({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3Z" />
    </Svg>
  );
}

export function IconPlate({ className }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2" />
    </Svg>
  );
}

export function IconScissors({ className }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="6" cy="6" r="3" />
      <circle cx="6" cy="18" r="3" />
      <path d="M20 4 8.5 15.5M20 20 8.5 8.5" />
    </Svg>
  );
}

export function IconFuel({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16" />
      <path d="M4 10h10" />
      <path d="M14 9h3a1 1 0 0 1 1 1v4a2 2 0 0 0 4 0V8l-2-2" />
      <path d="M7 21h6" />
    </Svg>
  );
}

export function IconWrench({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7Z" />
    </Svg>
  );
}

export function IconStar({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9L12 3Z" />
    </Svg>
  );
}

export function IconPin({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 21s-7-5.5-7-11a7 7 0 0 1 14 0c0 5.5-7 11-7 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </Svg>
  );
}

export function IconSearch({ className }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </Svg>
  );
}

export function IconHeart({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 20s-7-4.3-9.3-8.5C.9 8 3 4.5 6.5 4.5c2 0 3.5 1.2 4.5 2.7.4.6 1.6.6 2 0 1-1.5 2.5-2.7 4.5-2.7C21 4.5 23.1 8 21.3 11.5 19 15.7 12 20 12 20Z" />
    </Svg>
  );
}

export function IconTag({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M3 11V4a1 1 0 0 1 1-1h7l9 9-8 8-9-9Z" />
      <circle cx="8" cy="8" r="1.5" />
    </Svg>
  );
}

export function IconHome({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="m3 11 9-8 9 8" />
      <path d="M5 10v10h5v-6h4v6h5V10" />
    </Svg>
  );
}

export function IconPlus({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function IconMinus({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M5 12h14" />
    </Svg>
  );
}

export function IconPhone({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />
    </Svg>
  );
}

export function IconChat({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z" />
    </Svg>
  );
}

export function IconShare({ className }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
    </Svg>
  );
}

export function IconMoto({ className }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="5.5" cy="17.5" r="3.5" />
      <circle cx="18.5" cy="17.5" r="3.5" />
      <path d="M5.5 17.5 9 10h5l4.5 7.5" />
      <path d="M9 10 7 7.5" />
      <path d="M14 10l2-3.5" />
      <path d="M9 10l3 7.5" />
    </Svg>
  );
}

export function IconClock({ className }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </Svg>
  );
}

/* Conta — pessoa (§6: o item "Conta" usava IconPlus, um "+", que não
 * significa nada; agora é uma pessoa). */
export function IconUser({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </Svg>
  );
}

/* Check do chip de filtro ativo (§8.7) e do nó concluído da timeline. */
export function IconCheck({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M20 6 9 17l-5-5" />
    </Svg>
  );
}

/* Seta do FAQ (§8.15) — gira 180° quando a pergunta abre. */
export function IconChevron({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  );
}

/* Sino de notificações do header (§8.5). */
export function IconBell({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.7 21a2 2 0 0 1-3.4 0" />
    </Svg>
  );
}

/* Escudo do aviso de segurança do cadastro de motoboy (§8.8). */
export function IconShield({ className }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
    </Svg>
  );
}

/* "G" do botão "Entrar com Google" (§9.10). Glifo de marca (uma cor,
 * currentColor) — o botão é contorno e o "G" herda o azul primário. */
export function IconGoogle({ className }: IconProps) {
  return (
    <svg
      className={className}
      width={24}
      height={24}
      viewBox="0 0 488 512"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M488 261.8C488 403.3 391.1 504 248 504 110.8 504 0 393.2 0 256S110.8 8 248 8c66.8 0 123 24.5 166.3 64.9l-67.5 64.9C258.5 52.6 94.3 116.6 94.3 256c0 86.5 69.1 156.6 153.7 156.6 98.2 0 135-70.4 140.8-106.9H248v-85.3h236.1c2.3 12.7 3.9 24.9 3.9 41.4z" />
    </svg>
  );
}

const ICONS: Record<string, (props: IconProps) => JSX.Element> = {
  bread: IconBread,
  cart: IconCart,
  cross: IconCross,
  plate: IconPlate,
  scissors: IconScissors,
  fuel: IconFuel,
  wrench: IconWrench,
  star: IconStar,
  pin: IconPin,
  search: IconSearch,
  heart: IconHeart,
  tag: IconTag,
  home: IconHome,
  plus: IconPlus,
  minus: IconMinus,
  phone: IconPhone,
  chat: IconChat,
  share: IconShare,
  clock: IconClock,
};

export function CategoryIcon({ name, className }: { name: string; className?: string }) {
  const Icon = ICONS[name] ?? IconPin;
  return <Icon className={className} />;
}
