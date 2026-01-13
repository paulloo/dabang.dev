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
} from "@repo/ui";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  createProjectMetrics,
  listProjectMetrics,
  listProjects,
  type ProjectMetricInput,
} from "@/lib/landing-admin";
import { fetchSuperAdminStatus } from "@/lib/super-admin";

export const Route = createFileRoute("/(app)/landing-metrics")({
  beforeLoad: async () => {
    const status = await fetchSuperAdminStatus();
    if (!status.allowed) {
      throw redirect({ to: "/" });
    }
  },
  component: LandingMetrics,
});

type ProjectOption = { id: string; name: string };

const emptyMetric = (): ProjectMetricInput => ({
  metricKey: "",
  metricLabel: "",
  value: 0,
  unit: "",
  periodStart: "",
  periodEnd: "",
});

function LandingMetrics() {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState("");
  const [metrics, setMetrics] = useState<ProjectMetricInput[]>([emptyMetric()]);
  const [existingMetrics, setExistingMetrics] = useState<ProjectMetricInput[]>(
    [],
  );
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
        const options = data.map((item) => ({ id: item.id, name: item.name }));
        setProjects(options);
        if (!projectId && options.length > 0) {
          setProjectId(options[0].id);
        }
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

  useEffect(() => {
    if (!projectId) {
      setExistingMetrics([]);
      return;
    }
    let active = true;
    listProjectMetrics(projectId)
      .then((data) => {
        if (!active) return;
        setExistingMetrics(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load metrics.");
      });

    return () => {
      active = false;
    };
  }, [projectId]);

  const updateMetric = (index: number, update: Partial<ProjectMetricInput>) => {
    setMetrics((current) =>
      current.map((metric, idx) =>
        idx === index ? { ...metric, ...update } : metric,
      ),
    );
  };

  const addMetric = () => {
    setMetrics((current) => [...current, emptyMetric()]);
  };

  const removeMetric = (index: number) => {
    setMetrics((current) => current.filter((_, idx) => idx !== index));
  };

  const onSave = async () => {
    if (!projectId) return;
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      await createProjectMetrics({
        projectId,
        metrics,
      });
      setMetrics([emptyMetric()]);
      const refreshed = await listProjectMetrics(projectId);
      setExistingMetrics(refreshed);
      setSuccess(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Project Metrics</h2>
        <p className="text-muted-foreground">
          Attach metrics to projects for landing page credibility.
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
          <AlertDescription>Metrics updated.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Add Metrics</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2">
            <Label>Project</Label>
            <Select
              value={projectId}
              onValueChange={(value) => setProjectId(value)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select project" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {project.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {metrics.map((metric, index) => (
            <div key={`metric-${index}`} className="rounded-lg border p-4 space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor={`metric-key-${index}`}>Metric key</Label>
                  <Input
                    id={`metric-key-${index}`}
                    value={metric.metricKey}
                    onChange={(event) =>
                      updateMetric(index, { metricKey: event.target.value })
                    }
                    disabled={loading}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`metric-label-${index}`}>Label</Label>
                  <Input
                    id={`metric-label-${index}`}
                    value={metric.metricLabel}
                    onChange={(event) =>
                      updateMetric(index, { metricLabel: event.target.value })
                    }
                    disabled={loading}
                  />
                </div>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                <div className="grid gap-2">
                  <Label htmlFor={`metric-value-${index}`}>Value</Label>
                  <Input
                    id={`metric-value-${index}`}
                    type="number"
                    value={metric.value}
                    onChange={(event) =>
                      updateMetric(index, { value: Number(event.target.value) })
                    }
                    disabled={loading}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`metric-unit-${index}`}>Unit</Label>
                  <Input
                    id={`metric-unit-${index}`}
                    value={metric.unit}
                    onChange={(event) =>
                      updateMetric(index, { unit: event.target.value })
                    }
                    disabled={loading}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`metric-period-start-${index}`}>
                    Period start
                  </Label>
                  <Input
                    id={`metric-period-start-${index}`}
                    type="date"
                    value={metric.periodStart}
                    onChange={(event) =>
                      updateMetric(index, { periodStart: event.target.value })
                    }
                    disabled={loading}
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`metric-period-end-${index}`}>Period end</Label>
                <Input
                  id={`metric-period-end-${index}`}
                  type="date"
                  value={metric.periodEnd}
                  onChange={(event) =>
                    updateMetric(index, { periodEnd: event.target.value })
                  }
                  disabled={loading}
                />
              </div>
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  onClick={() => removeMetric(index)}
                  disabled={loading || metrics.length <= 1}
                >
                  Remove
                </Button>
              </div>
            </div>
          ))}

          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={addMetric} disabled={loading}>
              Add metric
            </Button>
            <Button onClick={onSave} disabled={saving || loading}>
              {saving ? "Saving..." : "Save metrics"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Existing Metrics</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {existingMetrics.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
              No metrics recorded for this project yet.
            </div>
          ) : (
            <div className="space-y-2">
              {existingMetrics.map((metric, index) => (
                <div
                  key={`${metric.metricKey}-${index}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm"
                >
                  <div className="font-medium">{metric.metricLabel}</div>
                  <div className="text-muted-foreground">
                    {metric.value} {metric.unit}
                  </div>
                  <div className="text-muted-foreground">
                    {metric.periodStart} → {metric.periodEnd}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
