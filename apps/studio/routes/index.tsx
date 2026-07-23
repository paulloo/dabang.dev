import { createFileRoute, Link } from "@tanstack/react-router";
import { describeNetwork, pluginRegistry, pluginRoutes } from "@/lib/plugin-registry";

export const Route = createFileRoute("/")({
  component: StudioHome,
});

function StudioHome() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-12">
      <h1 className="text-2xl font-semibold">Dabang Local Studio</h1>
      <p className="mt-2 text-muted-foreground">
        Private, composable tools that run where your files are.
      </p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {pluginRegistry.map((plugin) => (
          <li key={plugin.id} className="rounded-lg border p-4">
            <Link to={pluginRoutes[plugin.id]} className="block">
              <h2 className="font-medium">{plugin.name}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {plugin.description}
              </p>
              <p className="mt-2 text-xs">{describeNetwork(plugin.network)}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
