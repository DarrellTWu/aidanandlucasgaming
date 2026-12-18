// The five top-level destinations (docs/design/DECISIONS.md). One source for the desktop top nav and
// the mobile bottom bar; child routes count as active for their parent destination.
export type NavId = "board" | "play" | "leaderboards" | "social" | "me";
export type NavIcon = "board" | "play" | "leaders" | "social" | "me";

export const NAV_ITEMS: { id: NavId; href: string; label: string; mobileLabel: string; icon: NavIcon }[] = [
  { id: "board", href: "/", label: "Board", mobileLabel: "Board", icon: "board" },
  { id: "play", href: "/play", label: "Play", mobileLabel: "Play", icon: "play" },
  { id: "leaderboards", href: "/leaderboard", label: "Leaderboards", mobileLabel: "Leaders", icon: "leaders" },
  { id: "social", href: "/social", label: "Social", mobileLabel: "Social", icon: "social" },
  { id: "me", href: "/me", label: "Me", mobileLabel: "Me", icon: "me" },
];

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** meHref: the viewer's own profile path (/u/<name>), which counts as "Me". */
export function isNavActive(id: NavId, pathname: string, meHref?: string): boolean {
  switch (id) {
    case "board":
      return pathname === "/" || under(pathname, "/futures");
    case "play":
      return ["/play", "/contests", "/pools"].some((b) => under(pathname, b));
    case "leaderboards":
      return under(pathname, "/leaderboard");
    case "social":
      return ["/social", "/feed", "/groups", "/join"].some((b) => under(pathname, b));
    case "me":
      return ["/me", "/bets", "/bet", "/notifications"].some((b) => under(pathname, b)) || (meHref ? under(pathname, meHref) : false);
  }
}
