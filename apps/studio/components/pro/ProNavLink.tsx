import { Link } from "@tanstack/react-router";
import { useMessages } from "@repo/i18n";
import { proMessages } from "../../lib/pro/messages";
import { useProLicense } from "../../lib/pro/pro-license";

export function ProNavLink() {
  const m = useMessages(proMessages);
  const pro = useProLicense();
  if (!pro.available) return null;
  return (
    <Link to="/pro" className={pro.tier === "pro" ? "studio-pro-link is-pro" : "studio-pro-link"} activeProps={{ "aria-current": "page" }}>
      {m.nav}
    </Link>
  );
}
