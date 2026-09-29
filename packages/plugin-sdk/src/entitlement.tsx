// The only thing plugins know about paid tiers. The host (Studio) decides the
// value; plugins never see licenses, tokens or Creem.
import { createContext, useContext, type ReactNode } from "react";

export type Tier = "free" | "pro";
export type Entitlement = { tier: Tier; upgradeHref: string | null };

const FREE: Entitlement = { tier: "free", upgradeHref: null };
const EntitlementContext = createContext<Entitlement>(FREE);

export function EntitlementProvider({ value, children }: { value: Entitlement; children: ReactNode }) {
  return <EntitlementContext.Provider value={value}>{children}</EntitlementContext.Provider>;
}

export function useEntitlement(): Entitlement {
  return useContext(EntitlementContext);
}
