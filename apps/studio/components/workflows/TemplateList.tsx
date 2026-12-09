import { useLocale, useMessages } from "@repo/i18n";
import { WORKFLOW_TEMPLATES } from "@repo/workflow-core";
import { Link } from "@tanstack/react-router";
import { workflowMessages } from "../../lib/workflows/messages";

/**
 * Lists the built-in image scenario workflow templates and the upcoming
 * PDF knowledge-base placeholder card.
 */
export function TemplateList() {
  const locale = useLocale();
  const m = useMessages(workflowMessages);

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
    </main>
  );
}
