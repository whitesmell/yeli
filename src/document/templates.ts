import type { Locale } from "../i18n/locale.ts";
import { createDocumentPayload } from "./model.ts";
import { createSavedArtifact } from "../format/save.ts";
import { projectShell } from "../integrity/shell-projection.ts";
import { parseYeliArtifact } from "../format/parse.ts";

// Literal authoring examples only. Never interpolate a current document or
// interpret template expressions, scripts, settings or external files.
export const templates = [
  {
    theme: "report",
    en: [
      "Project brief",
      "Scope, milestones and ownership",
      "## Outcome\n\nWho will use this, and what will improve?\n\n## Milestones\n\n| Deliverable | Owner | Due |\n| --- | --- | --- |\n| Prototype | Team | Friday |\n\n## Risks\n\n- [ ] Check dependencies.",
    ],
    "zh-CN": [
      "项目简报",
      "范围、里程碑与负责人",
      "## 预期成果\n\n谁会使用？能解决什么问题？\n\n## 里程碑\n\n| 交付物 | 负责人 | 截止时间 |\n| --- | --- | --- |\n| 原型 | 项目组 | 周五 |\n\n## 风险\n\n- [ ] 确认外部依赖。",
    ],
  },
  {
    theme: "yeli",
    en: [
      "Meeting record",
      "Decisions and follow-up",
      "## Agenda\n\n- Review the last action items.\n\n## Decisions\n\nRecord the decision and its rationale.\n\n## Next steps\n\n- [ ] Assign an owner and a due date.",
    ],
    "zh-CN": [
      "会议纪要",
      "决议与后续行动",
      "## 议程\n\n- 回顾上次的行动项。\n\n## 决议\n\n记录决定及理由。\n\n## 后续行动\n\n- [ ] 确定负责人和截止时间。",
    ],
  },
  {
    theme: "manuscript",
    en: [
      "Reading journal",
      "Excerpts, reflections and questions",
      "## Book and author\n\nAdd publication details.\n\n## Passage\n\n> Note the quotation and page number.\n\n## Reflection\n\nWhich idea changed your mind?",
    ],
    "zh-CN": [
      "读书笔记",
      "摘录、思考与问题",
      "## 书名与作者\n\n补充出版信息。\n\n## 摘录\n\n> 记录原文与页码。\n\n## 思考\n\n哪个观点改变了你的看法？",
    ],
  },
] as const;

export async function buildTemplateCopy(
  index: number,
  locale: Locale,
  releaseTemplate: string,
) {
  const item = templates[index]!;
  const [title, description, body] = item[locale];
  const source = `---\ntitle: ${title}\ndescription: ${description}\nlang: ${locale}\n---\n\n${body}\n`;
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  const payload = await createDocumentPayload(source, {
    docId: "template-" + id,
    settings: { theme: item.theme },
  });
  const saved = await createSavedArtifact({
    payload,
    source,
    releaseTemplate,
    revision: 1,
  });
  const parsed = await parseYeliArtifact(saved.artifact, {}, null);
  if (
    !parsed.ok ||
    parsed.markdown !== source ||
    parsed.freshness.manifest.status !== "fresh" ||
    projectShell(saved.artifact).hash !== projectShell(releaseTemplate).hash
  )
    throw Error("Invalid template copy");
  return saved;
}
