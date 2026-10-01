import { createFileRoute } from "@tanstack/react-router";
import { ProSuccessPage } from "../../components/pro/ProSuccessPage";

export const Route = createFileRoute("/pro/success")({
  validateSearch: (search: Record<string, unknown>) => ({
    checkout_id: typeof search.checkout_id === "string" ? search.checkout_id : undefined,
  }),
  component: function ProSuccessRoute() {
    const { checkout_id } = Route.useSearch();
    return <ProSuccessPage checkoutId={checkout_id} />;
  },
});
