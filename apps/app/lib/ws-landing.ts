import { LandingUpdated } from "@repo/ws-protocol";
import { appEnv } from "./env";

type LandingSection =
  | "company-profile"
  | "focus-areas"
  | "projects"
  | "social-channels"
  | "metrics"
  | "subscriptions";

let wsClient: WebSocket | null = null;

function getClient() {
  if (!appEnv.landingWsEnabled || !appEnv.landingWsUrl) {
    return null;
  }

  if (!wsClient || wsClient.readyState > WebSocket.OPEN) {
    wsClient = new WebSocket(appEnv.landingWsUrl);
  }

  return wsClient;
}

export function notifyLandingUpdate(section: LandingSection) {
  const client = getClient();
  if (!client || client.readyState !== WebSocket.OPEN) {
    return;
  }

  client.send(
    JSON.stringify({
      type: LandingUpdated.type,
      payload: {
        section,
        updatedAt: new Date().toISOString(),
      },
    }),
  );
}
