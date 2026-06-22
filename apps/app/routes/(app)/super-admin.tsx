import {
  Alert,
  AlertDescription,
  AlertTitle,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
} from "@repo/ui";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  listOrganizationMembers,
  listOrganizations,
  type OrganizationMember,
  type OrganizationSummary,
} from "@/lib/organization-admin";
import { fetchSuperAdminStatus } from "@/lib/super-admin";

export const Route = createFileRoute("/(app)/super-admin")({
  beforeLoad: async () => {
    const status = await fetchSuperAdminStatus();
    if (!status.allowed) {
      throw redirect({ to: "/" });
    }
  },
  component: SuperAdminPage,
});

function SuperAdminPage() {
  const [status, setStatus] = useState<{
    email?: string | null;
    userId?: string | null;
    activeOrganizationId?: string | null;
  }>({});
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState("");
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchSuperAdminStatus()
      .then((data) => {
        if (!active) return;
        setStatus({
          email: data.email,
          userId: data.userId,
          activeOrganizationId: data.activeOrganizationId,
        });
      })
      .catch(() => {
        if (!active) return;
        setError("Failed to load super admin status.");
      });

    listOrganizations()
      .then((data) => {
        if (!active) return;
        setOrganizations(data.organizations as OrganizationSummary[]);
        if (data.organizations.length > 0) {
          setSelectedOrgId(data.organizations[0].id);
        }
      })
      .catch(() => {
        if (!active) return;
        setError("Failed to load organizations.");
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedOrgId) {
      setMembers([]);
      return;
    }
    let active = true;
    listOrganizationMembers({ organizationId: selectedOrgId })
      .then((data) => {
        if (!active) return;
        setMembers(data.members as OrganizationMember[]);
      })
      .catch(() => {
        if (!active) return;
        setError("Failed to load organization members.");
      });
    return () => {
      active = false;
    };
  }, [selectedOrgId]);

  return (
    <div className="p-6 space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Super Admin Console</h2>
        <p className="text-muted-foreground">
          Restricted tools for platform administration and landing page control.
        </p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Action failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <CardHeader>
            <CardTitle>Access Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <div className="text-muted-foreground">Email</div>
              <div className="font-medium">{status.email ?? "—"}</div>
            </div>
            <div>
              <div className="text-muted-foreground">User ID</div>
              <div className="font-medium">{status.userId ?? "—"}</div>
            </div>
            <div>
              <div className="text-muted-foreground">Active Organization</div>
              <div className="font-medium">
                {status.activeOrganizationId ?? "—"}
              </div>
            </div>
            <Separator />
            <div className="text-muted-foreground">
              Landing admin pages are restricted to super admins listed in
              `SUPER_ADMIN_EMAILS`.
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Landing Shortcuts</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <div>/landing-company</div>
            <div>/landing-focus-areas</div>
            <div>/landing-social-channels</div>
            <div>/landing-projects</div>
            <div>/landing-metrics</div>
            <div>/landing-subscriptions</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Organization Overview (Read-only)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-xs">
            <Select value={selectedOrgId} onValueChange={setSelectedOrgId}>
              <SelectTrigger>
                <SelectValue placeholder="Select organization" />
              </SelectTrigger>
              <SelectContent>
                {organizations.map((org) => (
                  <SelectItem key={org.id} value={org.id}>
                    {org.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {members.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
              No members available for this organization.
            </div>
          ) : (
            <div className="space-y-2">
              {members.map((member) => (
                <div
                  key={member.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm"
                >
                  <div>
                    <div className="font-medium">{member.name}</div>
                    <div className="text-muted-foreground">{member.email}</div>
                  </div>
                  <div className="text-muted-foreground">{member.role}</div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
