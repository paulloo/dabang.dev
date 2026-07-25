import { createFileRoute, Link } from "@tanstack/react-router";
import {
  describeNetwork,
  pluginRegistry,
  pluginRoutes,
} from "@/lib/plugin-registry";

export const Route = createFileRoute("/")({
  component: StudioHome,
});

function StudioHome() {
  return (
    <main className="studio-home">
      <section className="studio-launch">
        <div className="studio-launch-copy">
          <p className="studio-kicker">
            <span aria-hidden="true" />
            Local workspace
          </p>
          <h1>
            Choose a tool.
            <br />
            Keep the work local.
          </h1>
          <p className="studio-lede">
            图片、视频和 AI 都在浏览器中完成。没有账号、没有上传等待，
            打开工具就可以开始。
          </p>
        </div>

        <aside className="studio-runtime" aria-label="本地运行环境">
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

      <section
        className="studio-tool-picker"
        aria-labelledby="studio-tools-title"
      >
        <div className="studio-picker-head">
          <div>
            <p className="studio-kicker">Available tools</p>
            <h2 id="studio-tools-title">今天想处理什么？</h2>
          </div>
          <span>{pluginRegistry.length} tools · ready now</span>
        </div>

        <ul className="studio-task-grid">
          {pluginRegistry.map((plugin, index) => {
            const kind = toolKind(plugin.id);
            return (
              <li key={plugin.id}>
                <Link
                  to={pluginRoutes[plugin.id]}
                  className={`studio-task-card is-${kind}`}
                >
                  <div className="studio-card-topline">
                    <span className="studio-card-index">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="studio-card-status">
                      <i aria-hidden="true" />
                      {plugin.network === false
                        ? "Local only"
                        : "Network opt-in"}
                    </span>
                  </div>

                  <ToolVisual kind={kind} />

                  <div className="studio-card-copy">
                    <span className="studio-card-icon">
                      <PluginGlyph kind={kind} />
                    </span>
                    <div>
                      <p>{toolLabel(kind)}</p>
                      <h3>{plugin.name}</h3>
                    </div>
                  </div>

                  <p className="studio-card-description">
                    {plugin.description}
                  </p>

                  <div className="studio-card-action">
                    <span>{describeNetwork(plugin.network)}</span>
                    <b>
                      打开工具 <i aria-hidden="true">→</i>
                    </b>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="studio-local-strip" aria-label="本地优先的优势">
        <article>
          <span>01</span>
          <div>
            <h2>无需上传</h2>
            <p>文件直接在当前设备处理。</p>
          </div>
        </article>
        <article>
          <span>02</span>
          <div>
            <h2>结果透明</h2>
            <p>进度、参数和输出都清楚可见。</p>
          </div>
        </article>
        <article>
          <span>03</span>
          <div>
            <h2>随开随用</h2>
            <p>不注册账号，不创建云端项目。</p>
          </div>
        </article>
      </section>

      <footer className="studio-home-footer">
        <span>DABANG LOCAL STUDIO</span>
        <a href="https://dabang.dev">
          dabang.dev <span aria-hidden="true">↗</span>
        </a>
      </footer>
    </main>
  );
}

type ToolKind = "image" | "video" | "ai";

function toolKind(id: string): ToolKind {
  if (id.includes("image")) return "image";
  if (id.includes("video")) return "video";
  return "ai";
}

function toolLabel(kind: ToolKind) {
  if (kind === "image") return "Image";
  if (kind === "video") return "Video";
  return "Local AI";
}

function ToolVisual({ kind }: { kind: ToolKind }) {
  if (kind === "image") {
    return (
      <div className="studio-tool-visual image-visual" aria-hidden="true">
        <div className="visual-frame">
          <i />
          <i />
          <i />
          <span>75% smaller</span>
        </div>
      </div>
    );
  }

  if (kind === "video") {
    return (
      <div className="studio-tool-visual video-visual" aria-hidden="true">
        <div className="visual-play">
          <span>▶</span>
          <i />
          <i />
        </div>
        <div className="visual-timeline">
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
      </div>
    );
  }

  return (
    <div className="studio-tool-visual ai-visual" aria-hidden="true">
      <div className="visual-orbit">
        <i />
        <i />
        <span>LOCAL</span>
      </div>
      <div className="visual-message">
        <i />
        <span />
        <span />
      </div>
    </div>
  );
}

function PluginGlyph({ kind }: { kind: ToolKind }) {
  if (kind === "image") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.5" y="4" width="17" height="16" rx="2.5" />
        <circle cx="9" cy="9" r="1.4" />
        <path d="m5.5 17 4.2-4.1 3.1 2.8 2.4-2.1 3.3 3.4" />
      </svg>
    );
  }

  if (kind === "video") {
    return (
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
        <path d="m10 9 5 3-5 3V9Z" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3.5c.5 3.2 2.3 5 5.5 5.5-3.2.5-5 2.3-5.5 5.5-.5-3.2-2.3-5-5.5-5.5 3.2-.5 5-2.3 5.5-5.5Z" />
      <path d="M18.2 14.5c.2 1.5 1 2.3 2.3 2.5-1.3.2-2.1 1-2.3 2.5-.3-1.5-1-2.3-2.4-2.5 1.4-.2 2.1-1 2.4-2.5Z" />
    </svg>
  );
}
