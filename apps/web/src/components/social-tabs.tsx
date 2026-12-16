import { LinkTabs } from "./ui";

export type SocialTab = "feed" | "groups" | "following";

/** Sub-navigation for the Social destination. */
export function SocialTabs({ active }: { active: SocialTab }) {
  return (
    <LinkTabs
      label="Social"
      items={[
        { href: "/feed", label: "Feed", active: active === "feed" },
        { href: "/groups", label: "Groups", active: active === "groups" },
        { href: "/social/following", label: "Following", active: active === "following" },
      ]}
    />
  );
}
