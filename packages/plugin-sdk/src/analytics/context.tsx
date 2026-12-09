import { createContext, use, type ReactNode } from "react";

const AnalyticsPluginContext = createContext<string | null>(null);

export interface AnalyticsPluginProviderProps {
  pluginId: string;
  children: ReactNode;
}

/**
 * Host-owned plugin attribution context. Studio routes wrap each plugin in this
 * provider so SDK hooks know which plugin is executing without trusting the plugin
 * to self-report its identity.
 */
export function AnalyticsPluginProvider({
  pluginId,
  children,
}: AnalyticsPluginProviderProps) {
  return (
    <AnalyticsPluginContext value={pluginId}>
      {children}
    </AnalyticsPluginContext>
  );
}

export function usePluginId(): string | null {
  return use(AnalyticsPluginContext);
}
