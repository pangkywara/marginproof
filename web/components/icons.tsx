/**
 * MarginProof icon set.
 * 20 × 20 grid, 2 px safe margin, 1.5 px stroke, round caps and joins, currentColor, no fills.
 * Corners use radius 2–3.5 so they match the rounded UI. Add new icons on the same grid.
 */
type IconProps = React.SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 20, children, ...rest }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...rest}
    >
      {children}
    </svg>
  );
}

export type IconComponent = (props: IconProps) => React.ReactElement;

/** Workspace: a panel with a header and a side column. */
export const WorkspaceIcon: IconComponent = (p) => (
  <Icon {...p}>
    <rect x="3" y="3" width="14" height="14" rx="3.25" />
    <path d="M3 8h14M8 8v9" />
  </Icon>
);

/** Rules map: a page with a folded corner and two lines of rule text. */
export const RulesIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M11.25 2.75H6a2 2 0 0 0-2 2v10.5a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7.5Z" />
    <path d="M11.25 2.75V6.5a1 1 0 0 0 1 1H16" />
    <path d="M7 11h6M7 14h3.5" />
  </Icon>
);

/** Findings: a receipt with a falling line — an order that loses money. */
export const FindingsIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M4.5 4.25a1.5 1.5 0 0 1 1.5-1.5h8a1.5 1.5 0 0 1 1.5 1.5v12.5l-2.2-1.4-2.2 1.4-2.2-1.4-2.2 1.4-2.2-1.4Z" />
    <path d="m7.25 7.25 2 2 1.5-1.5 2 2" />
  </Icon>
);

/** Safe prices: a price tag resting on a floor line. */
export const SafePriceIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M3.5 4.25v4.1a1.5 1.5 0 0 0 .44 1.06l4.4 4.4a1.5 1.5 0 0 0 2.12 0l3.6-3.6a1.5 1.5 0 0 0 0-2.12l-4.4-4.4A1.5 1.5 0 0 0 8.6 2.75H5a1.5 1.5 0 0 0-1.5 1.5Z" />
    <circle cx="6.75" cy="6" r="0.9" />
    <path d="M3.5 17.25h13" />
  </Icon>
);

/** What changed: two overlapping versions of the same sheet. */
export const ChangesIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M12.5 5.5V5a2.25 2.25 0 0 0-2.25-2.25H5A2.25 2.25 0 0 0 2.75 5v5.25A2.25 2.25 0 0 0 5 12.5h.5" />
    <rect x="7.5" y="7.5" width="9.75" height="9.75" rx="2.25" />
  </Icon>
);

/** Fix studio: two sliders — small adjustments to rules. */
export const FixIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M3 6.5h7.5M14.5 6.5H17M3 13.5h2.5M9.5 13.5H17" />
    <circle cx="12.5" cy="6.5" r="2" />
    <circle cx="7.5" cy="13.5" r="2" />
  </Icon>
);

/** Past orders: a stack of receipts, the top one with lines of items. */
export const OrdersIcon: IconComponent = (p) => (
  <Icon {...p}>
    <rect x="4.5" y="2.75" width="11" height="12" rx="2" />
    <path d="M7.5 6.5h5M7.5 9.5h3.5" />
    <path d="M6 17.25h8" />
  </Icon>
);

/** Evidence: a page with a check mark, the report that backs the claim. */
export const EvidenceIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M11.25 2.75H6a2 2 0 0 0-2 2v10.5a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7.5Z" />
    <path d="M11.25 2.75V6.5a1 1 0 0 0 1 1H16" />
    <path d="m7.25 12 1.75 1.75 3.5-3.5" />
  </Icon>
);

/** How it works: a circle with a small path through three points. */
export const HowIcon: IconComponent = (p) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="7.25" />
    <path d="M7 12.5 9 8.5l2 3 2-4" />
  </Icon>
);

/** AI: a highlighter marker over a line. AI in MarginProof reads and marks text; it never decides. */
export const AiIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="m11.75 3.25 5 5-6.5 6.5h-5v-5Z" />
    <path d="m9 6 5 5" />
    <path d="M3 17.25h8" />
  </Icon>
);

/** Translate: a page with one line marked by the highlighter. */
export const TranslateIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M14 2.75H6a2 2 0 0 0-2 2v10.5a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V4.75a2 2 0 0 0-2-2Z" />
    <path d="M7 7h6" />
    <rect x="6.5" y="9.75" width="7" height="3" rx="1" />
    <path d="M7 15h3.5" />
  </Icon>
);

/** Home: a house with a rounded roof line. */
export const HomeIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M3.5 8.75 10 3.5l6.5 5.25v6.75a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2Z" />
    <path d="M8 17.5v-4.25a2 2 0 0 1 4 0v4.25" />
  </Icon>
);

/** Check a promo: a voucher ticket (notched sides) with a check. */
export const PromoCheckIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M3 6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1.75a2.25 2.25 0 0 0 0 4.5V14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1.75a2.25 2.25 0 0 0 0-4.5Z" />
    <path d="m7.5 10 1.75 1.75L12.75 8.5" />
  </Icon>
);

/** Connections: a plug. */
export const ConnectIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M7.5 2.75v3.5M12.5 2.75v3.5" />
    <path d="M5 6.25h10v2.5a5 5 0 0 1-10 0Z" />
    <path d="M10 13.75v3.5" />
  </Icon>
);

export const SearchIcon: IconComponent = (p) => (
  <Icon {...p}>
    <circle cx="9" cy="9" r="5.5" />
    <path d="m13.25 13.25 3.5 3.5" />
  </Icon>
);

/** Sidebar toggle: a window with its left column marked. */
export const PanelIcon: IconComponent = (p) => (
  <Icon {...p}>
    <rect x="2.75" y="3.75" width="14.5" height="12.5" rx="2.75" />
    <path d="M7.75 3.75v12.5" />
  </Icon>
);

export const SwitcherIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="m7 8 3-3 3 3M7 12l3 3 3-3" />
  </Icon>
);

/** The MarginProof mark: a check that lands on a floor line, on a blue rounded square. */
export function Mark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden>
      <rect width="26" height="26" rx="7.5" fill="var(--color-blue)" />
      <path d="m8.25 12.75 3 3 6.5-7" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.25 19h9.5" stroke="#fff" strokeOpacity=".55" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/** Agent run: a play mark inside a circle, with a short trail: the last check, step by step. */
export const RunIcon: IconComponent = (p) => (
  <Icon {...p}>
    <circle cx="10" cy="10" r="7.25" />
    <path d="M8.5 7.25v5.5l4.5-2.75Z" />
  </Icon>
);

/** Inbox: a tray with a dip in its front edge. */
export const InboxIcon: IconComponent = (p) => (
  <Icon {...p}>
    <path d="M3 11.25 5.25 4.5h9.5L17 11.25V15a1.75 1.75 0 0 1-1.75 1.75h-10.5A1.75 1.75 0 0 1 3 15Z" />
    <path d="M3 11.25h4l1 2h4l1-2h4" />
  </Icon>
);
