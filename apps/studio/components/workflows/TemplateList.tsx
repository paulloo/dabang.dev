import { defineMessages, useLocale, useMessages } from "@repo/i18n";
import {
  NATIVE_MEDIA_TEMPLATES,
  WORKFLOW_TEMPLATES,
} from "@repo/workflow-core";
import { Link } from "@tanstack/react-router";
import { workflowMessages } from "../../lib/workflows/messages";
import { FeedbackButton } from "../FeedbackDrawer";

const requestPromptMessages = defineMessages({
  en: {
    title: "Need another platform template?",
    body: "Tell us which platform dimensions, format limits, or workflow steps you want next.",
    cta: "Request a template",
  },
  zh: {
    title: "需要其他平台模板？",
    body: "告诉我们你希望新增哪个平台的尺寸规范、体积限制或工作流步骤。",
    cta: "许愿新模板",
  },
});

/**
 * Lists the built-in image scenario workflow templates and the upcoming
 * PDF knowledge-base placeholder card.
 */
export function TemplateList() {
  const locale = useLocale();
  const m = useMessages(workflowMessages);
  const requestPrompt = useMessages(requestPromptMessages);

  return (
    <main className="wf-page wf-list-page">
      <header className="wf-header">
        <h1>{m.listTitle}</h1>
        <p className="wf-lead">{m.listLead}</p>
      </header>

      <ul className="wf-template-grid">
        {WORKFLOW_TEMPLATES.map((template) => (
          <li key={template.id}>
            <article className="wf-template-card">
              <div className="wf-card-head">
                <h2>{template.name[locale]}</h2>
              </div>
              <p className="wf-card-note">{template.platformNote[locale]}</p>
              <ul className="wf-param-chips">
                <li>{template.summary.aspect}</li>
                <li>{template.summary.size}</li>
                <li>{template.summary.format}</li>
              </ul>
              <div className="wf-card-footer">
                <Link
                  className="wf-card-open"
                  to="/workflows/$templateId"
                  params={{ templateId: template.id }}
                >
                  {m.open} <span aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          </li>
        ))}

        <li key="pdf-knowledge-base">
          <article
            className="wf-template-card is-disabled"
            aria-disabled="true"
          >
            <div className="wf-card-head">
              <h2>{m.pdfKnowledgeBase}</h2>
              <span className="studio-tag-soon">{m.comingSoon}</span>
            </div>
            <p className="wf-card-note">{m.pdfNote}</p>
          </article>
        </li>
      </ul>

      <section style={{ marginTop: "2rem" }}>
        <ul className="wf-template-grid">
          {NATIVE_MEDIA_TEMPLATES.map((template) => (
            <li key={template.id}>
              <article className="wf-template-card">
                <div className="wf-card-head">
                  <h2>{template.name[locale]}</h2>
                  <span className="studio-tag-soon">Local Runtime</span>
                </div>
                <p className="wf-card-note">{template.platformNote[locale]}</p>
                <ul className="wf-param-chips">
                  <li>{template.summary.aspect}</li>
                  <li>{template.summary.size}</li>
                  <li>{template.summary.format}</li>
                </ul>
                <div className="wf-card-footer">
                  <Link
                    className="wf-card-open"
                    to="/workflows/$templateId"
                    params={{ templateId: template.id }}
                  >
                    {m.open} <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </article>
            </li>
          ))}
        </ul>
      </section>

      <aside className="wf-request-card" aria-label={requestPrompt.title}>
        <div className="wf-request-copy">
          <h2>{requestPrompt.title}</h2>
          <p>{requestPrompt.body}</p>
        </div>
        <FeedbackButton
          defaultCategory="template_request"
          label={requestPrompt.cta}
          className="wf-btn-secondary wf-request-btn"
        />
      </aside>
    </main>
  );
}
