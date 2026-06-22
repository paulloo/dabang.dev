import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@repo/ui";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  createOrganization,
  inviteOrganizationMember,
  listOrganizationMembers,
  listOrganizations,
  setActiveOrganization,
  setOrganizationMemberRole,
  type OrganizationMember,
  type OrganizationSummary,
} from "@/lib/organization-admin";
import { fetchSuperAdminStatus } from "@/lib/super-admin";
import { refreshSession, useSessionQuery } from "@/lib/queries/session";

export const Route = createFileRoute("/(app)/organizations")({
  beforeLoad: async () => {
    const status = await fetchSuperAdminStatus();
    if (!status.allowed) {
      throw redirect({ to: "/" });
    }
  },
  component: OrganizationsPage,
});

function OrganizationsPage() {
  const queryClient = useQueryClient();
  const { data: sessionData } = useSessionQuery();
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [memberLoading, setMemberLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [orgForm, setOrgForm] = useState({ name: "", description: "" });
  const [inviteForm, setInviteForm] = useState({
    email: "",
    role: "member" as "admin" | "member",
  });

  const activeOrganizationId = sessionData?.session.activeOrganizationId ?? "";

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listOrganizations()
      .then((data) => {
        if (!active) return;
        setOrganizations(data.organizations as OrganizationSummary[]);
        if (!selectedOrgId && data.organizations.length > 0) {
          setSelectedOrgId(data.organizations[0].id);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load organizations.",
        );
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedOrgId]);

  useEffect(() => {
    if (!selectedOrgId) {
      setMembers([]);
      return;
    }

    let active = true;
    setMemberLoading(true);
    listOrganizationMembers({ organizationId: selectedOrgId })
      .then((data) => {
        if (!active) return;
        setMembers(data.members as OrganizationMember[]);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load members.",
        );
      })
      .finally(() => {
        if (!active) return;
        setMemberLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedOrgId]);

  const selectedOrganization = useMemo(
    () => organizations.find((org) => org.id === selectedOrgId),
    [organizations, selectedOrgId],
  );

  const handleCreateOrganization = async () => {
    setError(null);
    setSuccess(null);
    try {
      await createOrganization({
        name: orgForm.name,
        description: orgForm.description || undefined,
      });
      setOrgForm({ name: "", description: "" });
      const refreshed = await listOrganizations();
      setOrganizations(refreshed.organizations as OrganizationSummary[]);
      if (refreshed.organizations.length > 0) {
        setSelectedOrgId(refreshed.organizations[0].id);
      }
      setSuccess("Organization created.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Create failed.");
    }
  };

  const handleSetActive = async (organizationId: string) => {
    setError(null);
    setSuccess(null);
    try {
      await setActiveOrganization({ organizationId });
      await refreshSession(queryClient);
      setSuccess("Active organization updated.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to set active org.",
      );
    }
  };

  const handleInvite = async () => {
    if (!selectedOrgId) return;
    setError(null);
    setSuccess(null);
    try {
      await inviteOrganizationMember({
        organizationId: selectedOrgId,
        email: inviteForm.email,
        role: inviteForm.role,
      });
      setInviteForm({ email: "", role: "member" });
      setSuccess("Invitation created.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invite failed.");
    }
  };

  const handleRoleChange = async (
    memberId: string,
    role: OrganizationMember["role"],
  ) => {
    if (!selectedOrgId) return;
    setError(null);
    setSuccess(null);
    try {
      await setOrganizationMemberRole({
        organizationId: selectedOrgId,
        memberId,
        role,
      });
      const refreshed = await listOrganizationMembers({
        organizationId: selectedOrgId,
      });
      setMembers(refreshed.members as OrganizationMember[]);
      setSuccess("Member role updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Role update failed.");
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Organizations</h2>
        <p className="text-muted-foreground">
          Create organizations and assign admin roles for landing access.
        </p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Action failed</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {success ? (
        <Alert>
          <AlertTitle>Success</AlertTitle>
          <AlertDescription>{success}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <Card>
          <CardHeader>
            <CardTitle>Your Organizations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {loading ? (
              <div className="text-sm text-muted-foreground">Loading...</div>
            ) : organizations.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                No organizations yet. Create your first organization below.
              </div>
            ) : (
              <div className="space-y-3">
                {organizations.map((org) => (
                  <div
                    key={org.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3"
                  >
                    <div>
                      <div className="font-medium">{org.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {org.role} - {org.slug}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        onClick={() => setSelectedOrgId(org.id)}
                      >
                        Manage
                      </Button>
                      <Button
                        onClick={() => handleSetActive(org.id)}
                        disabled={activeOrganizationId === org.id}
                      >
                        {activeOrganizationId === org.id
                          ? "Active"
                          : "Set active"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Create Organization</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-2">
              <Label htmlFor="org-name">Name</Label>
              <Input
                id="org-name"
                value={orgForm.name}
                onChange={(event) =>
                  setOrgForm((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="org-description">Description</Label>
              <Textarea
                id="org-description"
                value={orgForm.description}
                onChange={(event) =>
                  setOrgForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
              />
            </div>
            <Button onClick={handleCreateOrganization} disabled={!orgForm.name}>
              Create organization
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Members</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!selectedOrganization ? (
            <div className="text-sm text-muted-foreground">
              Select an organization to manage members.
            </div>
          ) : memberLoading ? (
            <div className="text-sm text-muted-foreground">
              Loading members...
            </div>
          ) : (
            <div className="space-y-3">
              {members.length === 0 ? (
                <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
                  No members found yet.
                </div>
              ) : (
                members.map((member) => (
                  <div
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3"
                  >
                    <div>
                      <div className="font-medium">{member.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {member.email}
                      </div>
                    </div>
                    <Select
                      value={member.role}
                      onValueChange={(value) =>
                        handleRoleChange(
                          member.id,
                          value as OrganizationMember["role"],
                        )
                      }
                    >
                      <SelectTrigger className="w-32">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="owner">owner</SelectItem>
                        <SelectItem value="admin">admin</SelectItem>
                        <SelectItem value="member">member</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                ))
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Invite Member</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-[1fr_140px_auto]">
          <div className="grid gap-2">
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              value={inviteForm.email}
              onChange={(event) =>
                setInviteForm((current) => ({
                  ...current,
                  email: event.target.value,
                }))
              }
              disabled={!selectedOrgId}
            />
          </div>
          <div className="grid gap-2">
            <Label>Role</Label>
            <Select
              value={inviteForm.role}
              onValueChange={(value) =>
                setInviteForm((current) => ({
                  ...current,
                  role: value as "admin" | "member",
                }))
              }
              disabled={!selectedOrgId}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="member">member</SelectItem>
                <SelectItem value="admin">admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button onClick={handleInvite} disabled={!selectedOrgId}>
              Send invite
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
