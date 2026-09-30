import { useMemo, type ReactNode } from "react";
import { EntitlementProvider } from "@repo/plugin-sdk";
import { useProLicense } from "../../lib/pro/pro-license";

// Translates the Studio's license state into the plugin-facing entitlement.
export function EntitlementBridge({ children }: { children: ReactNode }) {
  const { tier, available } = useProLicense();
  const value = useMemo(() => ({ tier, upgradeHref: available ? "/pro" : null }), [tier, available]);
  return <EntitlementProvider value={value}>{children}</EntitlementProvider>;
}
