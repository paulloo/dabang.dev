import {
  Alert,
  AlertDescription,
  AlertTitle,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@repo/ui";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { listSubscriptions } from "@/lib/landing-admin";
import { fetchSuperAdminStatus } from "@/lib/super-admin";

export const Route = createFileRoute("/(app)/landing-subscriptions")({
  beforeLoad: async () => {
    const status = await fetchSuperAdminStatus();
    if (!status.allowed) {
      throw redirect({ to: "/" });
    }
  },
  component: LandingSubscriptions,
});

type SubscriptionRecord = {
  id: string;
  email: string;
  status: string;
  source: string;
  createdAt: string;
};

function LandingSubscriptions() {
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    listSubscriptions()
      .then((data) => {
        if (!active) return;
        setSubscriptions(data);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load subscriptions.",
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

  return (
    <div className="p-6 space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Subscriptions</h2>
        <p className="text-muted-foreground">
          View subscribers captured from the landing page.
        </p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Unable to load subscriptions</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Subscription List</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loading ? (
            <div className="text-sm text-muted-foreground">Loading...</div>
          ) : subscriptions.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
              No subscriptions yet.
            </div>
          ) : (
            <div className="space-y-2">
              {subscriptions.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm"
                >
                  <div className="font-medium">{item.email}</div>
                  <div className="text-muted-foreground">{item.source}</div>
                  <div className="text-muted-foreground">
                    {new Date(item.createdAt).toLocaleString()}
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
