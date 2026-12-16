import { LinkTabs } from "./ui";

/** Board sub-navigation: Games and Futures. */
export function BoardTabs({ active }: { active: "games" | "futures" }) {
  return (
    <LinkTabs
      label="Board sections"
      items={[
        { href: "/", label: "Games", active: active === "games" },
        { href: "/futures", label: "Futures", active: active === "futures" },
      ]}
    />
  );
}
