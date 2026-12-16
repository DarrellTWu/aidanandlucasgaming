import { redirect } from "next/navigation";

// The Social hub lands on its first tab; Groups and Following are one tap away in the sub-nav.
export default function SocialPage() {
  redirect("/feed");
}
