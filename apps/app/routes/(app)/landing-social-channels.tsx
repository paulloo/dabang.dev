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
  listSocialChannels,
  updateSocialChannels,
  type SocialChannelInput,
} from "@/lib/landing-admin";
import { fetchSuperAdminStatus } from "@/lib/super-admin";

export const Route = createFileRoute("/(app)/landing-social-channels")({
  beforeLoad: async () => {
    const status = await fetchSuperAdminStatus();
    if (!status.allowed) {
      throw redirect({ to: "/" });
    }
  },
  component: LandingSocialChannels,
});

const emptyChannel = (): SocialChannelInput => ({
  platform: "",
  handle: "",
  url: "",
  status: "active",
  sortOrder: 0,
});

function LandingSocialChannels() {
  const [channels, setChannels] = useState<SocialChannelInput[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listSocialChannels()
      .then((data) => {
        if (!active) return;
        setChannels(data.length ? data : [emptyChannel()]);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load social channels.",
        );
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const updateChannel = (
    index: number,
    update: Partial<SocialChannelInput>,
  ) => {
    setChannels((current) =>
      current.map((item, idx) => (idx === index ? { ...item, ...update } : item)),
    );
  };

  const addChannel = () => {
    setChannels((current) => [...current, emptyChannel()]);
  };

  const removeChannel = (index: number) => {
    setChannels((current) => current.filter((_, idx) => idx !== index));
  };

  const onSave = async () => {
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      await updateSocialChannels(channels);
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
        <h2 className="text-2xl font-bold">Social Channels</h2>
        <p className="text-muted-foreground">
          Manage official social links shown on the landing page.
        </p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Unable to load channels</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {success ? (
        <Alert>
          <AlertTitle>Saved</AlertTitle>
          <AlertDescription>Social channels updated.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Social Channels</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {channels.map((channel, index) => (
            <div
              key={`${channel.platform}-${index}`}
              className="rounded-lg border p-4 space-y-4"
            >
              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor={`social-platform-${index}`}>Platform</Label>
                  <Input
                    id={`social-platform-${index}`}
                    value={channel.platform}
                    onChange={(event) =>
                      updateChannel(index, { platform: event.target.value })
                    }
                    disabled={loading}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`social-handle-${index}`}>Handle</Label>
                  <Input
                    id={`social-handle-${index}`}
                    value={channel.handle}
                    onChange={(event) =>
                      updateChannel(index, { handle: event.target.value })
                    }
                    disabled={loading}
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`social-url-${index}`}>URL</Label>
                <Input
                  id={`social-url-${index}`}
                  value={channel.url}
                  onChange={(event) =>
                    updateChannel(index, { url: event.target.value })
                  }
                  disabled={loading}
                />
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="grid gap-2">
                  <Label>Status</Label>
                  <Select
                    value={channel.status}
                    onValueChange={(value) =>
                      updateChannel(index, {
                        status: value as SocialChannelInput["status"],
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="active">active</SelectItem>
                      <SelectItem value="planned">planned</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor={`social-order-${index}`}>Sort order</Label>
                  <Input
                    id={`social-order-${index}`}
                    type="number"
                    value={channel.sortOrder ?? 0}
                    onChange={(event) =>
                      updateChannel(index, {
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
                  onClick={() => removeChannel(index)}
                  disabled={loading || channels.length <= 1}
                >
                  Remove
                </Button>
              </div>
            </div>
          ))}

          <div className="flex flex-wrap gap-3">
            <Button variant="outline" onClick={addChannel} disabled={loading}>
              Add channel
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
