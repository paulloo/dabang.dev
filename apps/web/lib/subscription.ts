type SubscriptionResult =
  | { status: "subscribed" }
  | { status: "exists" }
  | { status: "error" };

export async function submitSubscription(
  apiUrl: string,
  email: string,
): Promise<SubscriptionResult> {
  const response = await fetch(`${apiUrl}/api/public/subscriptions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });

  if (response.status === 409) {
    return { status: "exists" };
  }

  if (!response.ok) {
    return { status: "error" };
  }

  return { status: "subscribed" };
}
