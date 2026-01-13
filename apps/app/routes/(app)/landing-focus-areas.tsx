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
  listFocusAreas,
  updateFocusAreas,
  type FocusAreaInput,
} from "@/lib/landing-admin";
import { fetchSuperAdminStatus } from "@/lib/super-admin";

export const Route = createFileRoute("/(app)/landing-focus-areas")({
  beforeLoad: async () => {
    const status = await fetchSuperAdminStatus();
    if (!status.allowed) {
      throw redirect({ to: "/" });
    }
  },
  component: LandingFocusAreas,
});

const emptyArea = (): FocusAreaInput => ({
  title: "",
  summary: "",
  status: "active",
  sortOrder: 0,
});

function LandingFocusAreas() {
  const [areas, setAreas] = useState<FocusAreaInput[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listFocusAreas()
      .then((data) => {
        if (!active) return;
        setAreas(data.length ? data : [emptyArea()]);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load focus areas.");
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const updateArea = (index: number, update: Partial<FocusAreaInput>) => {
    setAreas((current) =>
      current.map((area, idx) => (idx === index ? { ...area, ...update } : area)),
    );
  };

  const addArea = () => {
    setAreas((current) => [...current, emptyArea()]);
  };

  const removeArea = (index: number) => {
    setAreas((current) => current.filter((_, idx) => idx !== index));
  };

  const onSave = async () => {
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      await updateFocusAreas(areas);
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
        <h2 className="text-2xl font-bold">Focus Areas</h2>
        <p className="text-muted-foreground">
          Control the landing page focus area list and ordering.
        </p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Unable to load focus areas</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {success ? (
        <Alert>
          <AlertTitle>Saved</AlertTitle>
          <AlertDescription>Focus areas updated.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Focus Areas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {areas.map((area, index) => (
            <div
              key={`${area.title}-${index}`}
              className="rounded-lg border p-4 space-y-4"
            >
              <div className="grid gap-2">
                <Label htmlFor={`focus-title-${index}`}>Title</Label>
                <Input
                  id={`focus-title-${index}`}
                  value={area.title}
                  onChange={(event) =>
                    updateArea(index, { title: event.target.value })
                  }
                  disabled={loading}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`focus-summary-${index}`}>Summary</Label>
                <Textarea
                  id={`focus-summary-${index}`}
                  value={area.summary}
                  onChange={(event) =>
                    updateArea(index, { summary: event.target.value })
                  }
                  disabled={loading}
                />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid gap-2">
                  <Label>Status</Label>
                  <Select
                    value={area.status}
                    onValueChange={(value) =>
                      updateArea(index, {
                        status: value as FocusAreaInput["status"],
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
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`focus-order-${index}`}>Sort order</Label>
                  <Input
                    id={`focus-order-${index}`}
                    type="number"
                    value={area.sortOrder ?? 0}
                    onChange={(event) =>
                      updateArea(index, {
                        sortOrder: Number(event.target.value),
                      })
                    }
                    disabled={loading}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  onClick={() => removeArea(index)}
                  disabled={loading || areas.length <= 1}
                >
                  Remove
                </Button>
              </div>
            </div>
          ))}

          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={addArea} disabled={loading}>
              Add focus area
            </Button>
            <Button onClick={onSave} disabled={saving || loading}>
              {saving ? "Saving..." : "Save changes"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
