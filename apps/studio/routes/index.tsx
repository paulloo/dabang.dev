import { createFileRoute, Link } from "@tanstack/react-router";
import { Fragment, useMemo, useState } from "react";
import { useLocale, useMessages, type Locale } from "@repo/i18n";
import { WORKFLOW_TEMPLATES } from "@repo/workflow-core";
import { catalogMessages, homeMessages } from "../lib/messages";
import {
  describeNetwork,
  pluginRegistry,
  pluginRoutes,
} from "../lib/plugin-registry";
import {
  buildCatalog,
  filterCatalog,
  getNetworkBadgeLabel,
  groupByCategory,
  localizeManifest,
  presentCategories,
  type CatalogEntry,
  type ToolCategory,
} from "../lib/tool-catalog";

export const Route = createFileRoute("/")({
  component: StudioHome,
});

function StudioHome() {
  const locale: Locale = useLocale();
  const m = useMessages(homeMessages);
  const labels = useMessages(catalogMessages);
  const catalog = useMemo(() => buildCatalog(pluginRegistry, pluginRoutes), []);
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
            {m.kicker}
          </p>
          <h1>
            {m.titleLines.map((line, index) => (
              <span key={line}>
                {index > 0 && <br />}
                {line}
              </span>
            ))}
          </h1>
          <p className="studio-lede">{m.lede}</p>
        </div>

        <aside className="studio-runtime" aria-label={m.runtimeLabel}>
          <div className="studio-runtime-head">
            <span>
              <i aria-hidden="true" />
              {m.runtimeReady}
            </span>
            <small>{m.runtimeBadge}</small>
          </div>
          <dl>
            {m.runtimeFacts.map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </section>

      <section className="studio-tools" aria-labelledby="studio-tools-title">
        <div className="studio-tools-head">
          <div>
            <p className="studio-kicker">{m.toolsKicker}</p>
            <h2 id="studio-tools-title">{m.toolsTitle}</h2>
          </div>
          <span className="studio-tools-count">
            {m.toolsCount(catalog.length)}
          </span>
        </div>

        <div className="studio-toolbar" role="search">
          <div className="studio-search">
            <SearchGlyph />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={m.searchPlaceholder}
              aria-label={m.searchLabel}
            />
          </div>
          <div className="studio-chips" role="group" aria-label={m.filterLabel}>
            <button
              type="button"
              className={`studio-chip${activeCategory === "All" ? " is-active" : ""}`}
              aria-pressed={activeCategory === "All"}
              onClick={() => setActiveCategory("All")}
            >
              {m.all}
            </button>
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                className={`studio-chip${activeCategory === category ? " is-active" : ""}`}
                aria-pressed={activeCategory === category}
                onClick={() => setActiveCategory(category)}
              >
                {labels.categories[category]}
              </button>
            ))}
          </div>
        </div>

        {groups.length === 0 ? (
          <div className="studio-empty">
            <p>{m.noMatch(query)}</p>
            <button
              type="button"
              className="studio-textbtn"
              onClick={() => {
                setQuery("");
                setActiveCategory("All");
              }}
            >
              {m.clearSearch}
            </button>
          </div>
        ) : (
          groups.map((group) => (
            <div className="studio-group" key={group.category}>
              <div className="studio-group-head">
                <h3>{labels.categories[group.category]}</h3>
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

      <section className="studio-next" aria-label={m.nextLabel}>
        <article className="studio-scaffold studio-scaffold-live">
          <header>
            <Link className="studio-scaffold-link" to="/workflows">
              <h3>{m.workflowsTitle}</h3>
            </Link>
            <span className="studio-scaffold-open" aria-hidden="true">
              {m.open} <i>→</i>
            </span>
          </header>
          <p>{m.workflowsBody}</p>
          <div className="studio-flow" aria-hidden="true">
            {m.flowSteps.map((step, index) => (
              <Fragment key={step}>
                {index > 0 && <i>→</i>}
                <span>{step}</span>
              </Fragment>
            ))}
          </div>
        </article>

        <article className="studio-scaffold">
          <header>
            <h3>{m.templatesTitle}</h3>
          </header>
          <p>{m.templatesBody}</p>
          <ul className="studio-template-list">
            {WORKFLOW_TEMPLATES.map((template) => (
              <li key={template.id}>
                <Link
                  to="/workflows/$templateId"
                  params={{ templateId: template.id }}
                  className="studio-template-chip"
                >
                  {template.name[locale]}
                </Link>
              </li>
            ))}
            <li
              key="pdf-knowledge-base"
              className="studio-template-chip is-soon"
              aria-disabled="true"
            >
              <span>{m.pdfKnowledgeBase}</span>
              <span className="studio-tag-soon">{m.coming}</span>
            </li>
          </ul>
        </article>
      </section>

      <section className="studio-local-strip" aria-label={m.stripLabel}>
        {m.strip.map(([title, body], index) => (
          <article key={title}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <div>
              <h2>{title}</h2>
              <p>{body}</p>
            </div>
          </article>
        ))}
      </section>

      <footer className="studio-home-footer">
        <span>{m.footerBrand}</span>
        <Link to="/models">{m.models}</Link>
        <a href="https://dabang.dev">
          {m.buildPlugin} <span aria-hidden="true">↗</span>
        </a>
      </footer>
    </main>
  );
}

interface ToolCardProps {
  entry: CatalogEntry;
}

function ToolCard({ entry }: ToolCardProps) {
  const { manifest, route, category, tags } = entry;
  const locale: Locale = useLocale();
  const m = useMessages(homeMessages);
  const labels = useMessages(catalogMessages);
  const { name, description } = localizeManifest(manifest, locale);
  return (
    <Link to={route} className="studio-task-card">
      <div className="studio-card-topline">
        <span className="studio-card-status">
          <i aria-hidden="true" />
          {getNetworkBadgeLabel(manifest.network, locale)}
        </span>
      </div>

      <div className="studio-card-copy">
        <span className="studio-card-icon">
          <CategoryGlyph category={category} />
        </span>
        <div>
          <p>{labels.categories[category]}</p>
          <h4>{name}</h4>
        </div>
      </div>

      <p className="studio-card-description">{description}</p>

      {tags.length > 0 && (
        <ul className="studio-card-tags">
          {tags.map((tag) => (
            <li key={tag}>{labels.tags[tag]}</li>
          ))}
        </ul>
      )}

      <div className="studio-card-action">
        <span>{describeNetwork(manifest.network, locale)}</span>
        <b>
          {m.open} <i aria-hidden="true">→</i>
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
