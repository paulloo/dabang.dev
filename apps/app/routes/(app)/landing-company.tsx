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
  Textarea,
} from "@repo/ui";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  getCompanyProfile,
  updateCompanyProfile,
  type CompanyProfileInput,
} from "@/lib/landing-admin";
import { fetchSuperAdminStatus } from "@/lib/super-admin";

export const Route = createFileRoute("/(app)/landing-company")({
  beforeLoad: async () => {
    const status = await fetchSuperAdminStatus();
    if (!status.allowed) {
      throw redirect({ to: "/" });
    }
  },
  component: LandingCompany,
});

const emptyProfile: CompanyProfileInput = {
  name: "",
  mission: "",
  vision: "",
  stage: "",
  founderBio: "",
};

function LandingCompany() {
  const [profile, setProfile] = useState<CompanyProfileInput>(emptyProfile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getCompanyProfile()
      .then((data) => {
        if (!active) return;
        setProfile(data ?? emptyProfile);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load profile.");
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const onChange =
    (field: keyof CompanyProfileInput) =>
    (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setProfile((current) => ({ ...current, [field]: event.target.value }));
    };

  const onSave = async () => {
    setSaving(true);
    setError(null);
    setSuccess(false);
    try {
      await updateCompanyProfile(profile);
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
        <h2 className="text-2xl font-bold">Company Profile</h2>
        <p className="text-muted-foreground">
          Update the landing page hero and narrative content.
        </p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Unable to load profile</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {success ? (
        <Alert>
          <AlertTitle>Saved</AlertTitle>
          <AlertDescription>Company profile updated.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Profile Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2">
            <Label htmlFor="company-name">Name</Label>
            <Input
              id="company-name"
              value={profile.name}
              onChange={onChange("name")}
              placeholder="Dabang.dev"
              disabled={loading}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="company-stage">Stage</Label>
            <Input
              id="company-stage"
              value={profile.stage}
              onChange={onChange("stage")}
              placeholder="exploration"
              disabled={loading}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="company-mission">Mission</Label>
            <Textarea
              id="company-mission"
              value={profile.mission}
              onChange={onChange("mission")}
              placeholder="Mission statement"
              disabled={loading}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="company-vision">Vision</Label>
            <Textarea
              id="company-vision"
              value={profile.vision}
              onChange={onChange("vision")}
              placeholder="Vision statement"
              disabled={loading}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="company-founder">Founder Bio</Label>
            <Textarea
              id="company-founder"
              value={profile.founderBio}
              onChange={onChange("founderBio")}
              placeholder="Founder bio"
              disabled={loading}
            />
          </div>
          <Button onClick={onSave} disabled={saving || loading}>
            {saving ? "Saving..." : "Save changes"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
