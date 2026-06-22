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
import { useEffect, useState } from "react";
import {
  archiveProject,
  createProject,
  listProjects,
  updateProject,
  type ProjectInput,
} from "@/lib/landing-admin";
import { fetchSuperAdminStatus } from "@/lib/super-admin";

export const Route = createFileRoute("/(app)/landing-projects")({
  beforeLoad: async () => {
    const status = await fetchSuperAdminStatus();
    if (!status.allowed) {
      throw redirect({ to: "/" });
    }
  },
  component: LandingProjects,
});

type ProjectRecord = ProjectInput & { id: string };

const emptyProject: ProjectInput = {
  name: "",
  summary: "",
  status: "active",
  platforms: [],
};

function LandingProjects() {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [draft, setDraft] = useState<ProjectInput>(emptyProject);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listProjects()
      .then((data) => {
        if (!active) return;
        setProjects(
          data.map((item) => ({
            id: item.id,
            name: item.name,
            summary: item.summary,
            status: item.status as ProjectInput["status"],
            platforms: item.platforms ?? [],
          })),
        );
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load projects.");
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const updateProjectRow = (id: string, update: Partial<ProjectInput>) => {
    setProjects((current) =>
      current.map((item) => (item.id === id ? { ...item, ...update } : item)),
    );
  };

  const onCreate = async () => {
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      await createProject({
        ...draft,
        platforms: draft.platforms.filter(Boolean),
      });
      setDraft(emptyProject);
      const next = await listProjects();
      setProjects(
        next.map((item) => ({
          id: item.id,
          name: item.name,
          summary: item.summary,
          status: item.status as ProjectInput["status"],
          platforms: item.platforms ?? [],
        })),
      );
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Create failed.");
    } finally {
      setSaving(false);
    }
  };

  const onSave = async (project: ProjectRecord) => {
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      await updateProject(project.id, {
        name: project.name,
        summary: project.summary,
        status: project.status,
        platforms: project.platforms.filter(Boolean),
      });
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const onArchive = async (projectId: string) => {
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      await archiveProject(projectId);
      setProjects((current) =>
        current.map((item) =>
          item.id === projectId ? { ...item, status: "paused" } : item,
        ),
      );
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Archive failed.");
    } finally {
      setSaving(false);
    }
  };

  const onDraftChange =
    (field: keyof ProjectInput) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft((current) => ({ ...current, [field]: event.target.value }));
    };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Projects</h2>
        <p className="text-muted-foreground">
          Manage landing page projects and status updates.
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
          <AlertTitle>Saved</AlertTitle>
          <AlertDescription>Project updates applied.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Create Project</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="project-name">Name</Label>
            <Input
              id="project-name"
              value={draft.name}
              onChange={onDraftChange("name")}
              disabled={loading}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="project-summary">Summary</Label>
            <Textarea
              id="project-summary"
              value={draft.summary}
              onChange={onDraftChange("summary")}
              disabled={loading}
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="grid gap-2">
              <Label>Status</Label>
              <Select
                value={draft.status}
                onValueChange={(value) =>
                  setDraft((current) => ({
                    ...current,
                    status: value as ProjectInput["status"],
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">active</SelectItem>
                  <SelectItem value="concept">concept</SelectItem>
                  <SelectItem value="paused">paused</SelectItem>
                  <SelectItem value="archived">archived</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="project-platforms">Platforms (comma separated)</Label>
              <Input
                id="project-platforms"
                value={draft.platforms.join(", ")}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    platforms: event.target.value
                      .split(",")
                      .map((item) => item.trim())
                      .filter(Boolean),
                  }))
                }
                disabled={loading}
              />
            </div>
          </div>
          <Button onClick={onCreate} disabled={saving || loading}>
            {saving ? "Saving..." : "Create project"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Existing Projects</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {projects.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
              No projects available yet.
            </div>
          ) : null}

          {projects.map((project) => (
            <div
              key={project.id}
              className="rounded-lg border p-4 space-y-4"
            >
              <div className="grid gap-2">
                <Label htmlFor={`project-name-${project.id}`}>Name</Label>
                <Input
                  id={`project-name-${project.id}`}
                  value={project.name}
                  onChange={(event) =>
                    updateProjectRow(project.id, { name: event.target.value })
                  }
                  disabled={loading}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`project-summary-${project.id}`}>Summary</Label>
                <Textarea
                  id={`project-summary-${project.id}`}
                  value={project.summary}
                  onChange={(event) =>
                    updateProjectRow(project.id, { summary: event.target.value })
                  }
                  disabled={loading}
                />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid gap-2">
                  <Label>Status</Label>
                  <Select
                    value={project.status}
                    onValueChange={(value) =>
                      updateProjectRow(project.id, {
                        status: value as ProjectInput["status"],
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">active</SelectItem>
                      <SelectItem value="concept">concept</SelectItem>
                      <SelectItem value="paused">paused</SelectItem>
                      <SelectItem value="archived">archived</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`project-platforms-${project.id}`}>
                    Platforms (comma separated)
                  </Label>
                  <Input
                    id={`project-platforms-${project.id}`}
                    value={project.platforms.join(", ")}
                    onChange={(event) =>
                      updateProjectRow(project.id, {
                        platforms: event.target.value
                          .split(",")
                          .map((item) => item.trim())
                          .filter(Boolean),
                      })
                    }
                    disabled={loading}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => onSave(project)} disabled={saving}>
                  Save changes
                </Button>
                <Button
                  variant="outline"
                  onClick={() => onArchive(project.id)}
                  disabled={saving}
                >
                  Archive
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
