import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  describeNetwork,
  pluginRegistry,
  pluginRoutes,
} from "@/lib/plugin-registry";
import {
  buildCatalog,
  filterCatalog,
  getNetworkBadgeLabel,
  groupByCategory,
  presentCategories,
  type CatalogEntry,
  type ToolCategory,
} from "@/lib/tool-catalog";

export const Route = createFileRoute("/")({
  component: StudioHome,
});

// Real-scenario templates the platform will ship (strategy §6, layer 3). Shown
// now as a scaffold so the workspace vision is legible before the engine exists.
const TEMPLATE_SCENARIOS = [
  "TikTok Shop product images",
  "Amazon listing images",
  "Shopify product photos",
  "小红书 post images",
  "YouTube thumbnails",
  "PDF knowledge base",
];

function StudioHome() {
  const catalog = useMemo(
    () => buildCatalog(pluginRegistry, pluginRoutes),
    [],
  );
  const categories = useMemo(() => presentCategories(catalog), [catalog]);

  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<ToolCategory | "All">(
    "All",
  );

  const visible = useMemo(() => {
    const byText = filterCatalog(catalog, query);
    return activeCategory === "All"
      ? byText
      : byText.filter((entry) => entry.category === activeCategory);
  }, [catalog, query, activeCategory]);

  const groups = useMemo(() => groupByCategory(visible), [visible]);

  return (
    <main className="studio-home">
      <section className="studio-launch">
        <div className="studio-launch-copy">
          <p className="studio-kicker">
            <span aria-hidden="true" />
            Local workspace
          </p>
          <h1>
            Your files.
            <br />
            Your tools.
            <br />
            On your device.
          </h1>
          <p className="studio-lede">
            A private, composable workspace that runs where your files are.
            图片、视频、AI 都在浏览器里完成 — 无需上传，无需账号，打开即用。
          </p>
        </div>

        <aside className="studio-runtime" aria-label="Local runtime">
          <div className="studio-runtime-head">
            <span>
              <i aria-hidden="true" />
              Workspace ready
            </span>
            <small>ON DEVICE</small>
          </div>
          <dl>
            <div>
              <dt>Files</dt>
              <dd>Stay here</dd>
            </div>
            <div>
              <dt>Account</dt>
              <dd>Not needed</dd>
            </div>
            <div>
              <dt>Runtime</dt>
              <dd>Browser native</dd>
            </div>
          </dl>
        </aside>
      </section>

      <section className="studio-tools" aria-labelledby="studio-tools-title">
        <div className="studio-tools-head">
          <div>
            <p className="studio-kicker">Tools</p>
            <h2 id="studio-tools-title">Pick a capability</h2>
          </div>
          <span className="studio-tools-count">
            {catalog.length} tool{catalog.length === 1 ? "" : "s"} · ready now
          </span>
        </div>

        <div className="studio-toolbar" role="search">
          <div className="studio-search">
            <SearchGlyph />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search tools — try “webp”, “video”, “exif”"
              aria-label="Search tools"
            />
          </div>
          <div className="studio-chips" role="group" aria-label="Filter by category">
            <button
              type="button"
              className={`studio-chip${activeCategory === "All" ? " is-active" : ""}`}
              aria-pressed={activeCategory === "All"}
              onClick={() => setActiveCategory("All")}
            >
              All
            </button>
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                className={`studio-chip${activeCategory === category ? " is-active" : ""}`}
                aria-pressed={activeCategory === category}
                onClick={() => setActiveCategory(category)}
              >
                {category}
              </button>
            ))}
          </div>
        </div>

        {groups.length === 0 ? (
          <div className="studio-empty">
            <p>No tools match “{query}”.</p>
            <button
              type="button"
              className="studio-textbtn"
              onClick={() => {
                setQuery("");
                setActiveCategory("All");
              }}
            >
              Clear search
            </button>
          </div>
        ) : (
          groups.map((group) => (
            <div className="studio-group" key={group.category}>
              <div className="studio-group-head">
                <h3>{group.category}</h3>
                <span>{group.entries.length}</span>
              </div>
              <ul className="studio-tool-grid">
                {group.entries.map((entry) => (
                  <li key={entry.manifest.id}>
                    <ToolCard entry={entry} />
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>

      <section className="studio-next" aria-label="Coming to the workspace">
        <article className="studio-scaffold">
          <header>
            <span className="studio-tag-soon">Coming</span>
            <h3>Workflows</h3>
          </header>
          <p>
            Chain tools into one repeatable flow — import → resize → convert →
            clean → export — and run it in a single pass.
          </p>
          <div className="studio-flow" aria-hidden="true">
            <span>Import</span>
            <i>→</i>
            <span>Resize</span>
            <i>→</i>
            <span>WebP</span>
            <i>→</i>
            <span>Clean EXIF</span>
            <i>→</i>
            <span>ZIP</span>
          </div>
        </article>

        <article className="studio-scaffold">
          <header>
            <span className="studio-tag-soon">Coming</span>
            <h3>Templates</h3>
          </header>
          <p>
            One-click presets tuned for real scenarios, so the right settings are
            already chosen for you.
          </p>
          <ul className="studio-template-list">
            {TEMPLATE_SCENARIOS.map((scenario) => (
              <li key={scenario}>{scenario}</li>
            ))}
          </ul>
        </article>
      </section>

      <section className="studio-local-strip" aria-label="Why local-first">
        <article>
          <span>01</span>
          <div>
            <h2>No upload</h2>
            <p>Files are processed on this device.</p>
          </div>
        </article>
        <article>
          <span>02</span>
          <div>
            <h2>Transparent</h2>
            <p>Progress, settings and output stay visible.</p>
          </div>
        </article>
        <article>
          <span>03</span>
          <div>
            <h2>Instant</h2>
            <p>No account, no cloud project to create.</p>
          </div>
        </article>
      </section>

      <footer className="studio-home-footer">
        <span>DABANG LOCAL · WORKSPACE</span>
        <Link to="/models">已下载的模型</Link>
        <a href="https://dabang.dev">
          Build a plugin <span aria-hidden="true">↗</span>
        </a>
      </footer>
    </main>
  );
}

function ToolCard({ entry }: { entry: CatalogEntry }) {
  const { manifest, route, category, tags } = entry;
  return (
    <Link to={route} className="studio-task-card">
      <div className="studio-card-topline">
        <span className="studio-card-status">
          <i aria-hidden="true" />
          {getNetworkBadgeLabel(manifest.network)}
        </span>
      </div>

      <div className="studio-card-copy">
        <span className="studio-card-icon">
          <CategoryGlyph category={category} />
        </span>
        <div>
          <p>{category}</p>
          <h4>{manifest.name}</h4>
        </div>
      </div>

      <p className="studio-card-description">{manifest.description}</p>

      {tags.length > 0 && (
        <ul className="studio-card-tags">
          {tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      )}

      <div className="studio-card-action">
        <span>{describeNetwork(manifest.network)}</span>
        <b>
          Open <i aria-hidden="true">→</i>
        </b>
      </div>
    </Link>
  );
}

function SearchGlyph() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="11" cy="11" r="6.5" />
      <path d="m20 20-3.6-3.6" />
    </svg>
  );
}

function CategoryGlyph({ category }: { category: ToolCategory }) {
  if (category === "Images") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.5" y="4" width="17" height="16" rx="2.5" />
        <circle cx="9" cy="9" r="1.4" />
        <path d="m5.5 17 4.2-4.1 3.1 2.8 2.4-2.1 3.3 3.4" />
      </svg>
    );
  }
  if (category === "Video") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
        <path d="m10 9 5 3-5 3V9Z" />
      </svg>
    );
  }
  if (category === "Audio") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2" />
      </svg>
    );
  }
  if (category === "Documents") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 3.5h8l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" />
        <path d="M14 3.5V8h4M8.5 13h7M8.5 16.5h7" />
      </svg>
    );
  }
  if (category === "Data") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M6 20V10M12 20V4M18 20v-7" />
      </svg>
    );
  }
  if (category === "AI") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M12 3.5c.5 3.2 2.3 5 5.5 5.5-3.2.5-5 2.3-5.5 5.5-.5-3.2-2.3-5-5.5-5.5 3.2-.5 5-2.3 5.5-5.5Z" />
        <path d="M18.2 14.5c.2 1.5 1 2.3 2.3 2.5-1.3.2-2.1 1-2.3 2.5-.3-1.5-1-2.3-2.4-2.5 1.4-.2 2.1-1 2.4-2.5Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
      <path d="M4 9.5h16M9.5 4v16" />
    </svg>
  );
}
