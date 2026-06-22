import { appEnv } from "./env";

export type SuperAdminStatus = {
  allowed: boolean;
  email?: string | null;
  userId?: string | null;
  activeOrganizationId?: string | null;
};

export async function fetchSuperAdminStatus() {
  const response = await fetch(`${appEnv.apiBaseUrl}/admin/super-admin/status`, {
    credentials: "include",
  });

  if (!response.ok) {
    return { allowed: false } as SuperAdminStatus;
  }

  return (await response.json()) as SuperAdminStatus;
}
