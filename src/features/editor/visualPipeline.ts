import { readCommands, serializeCommands, type CommandsAttributes } from "./commands";
import { parseFragment } from "parse5";
import type { DefaultTreeAdapterTypes } from "parse5";

import { classifyTopLevel } from "@/features/editor/blockClassifier";
import { extractContent, replaceContent } from "@/features/editor/contentRegion";
import type { ExtractResult } from "@/features/editor/contentRegion";
import { formatHtml } from "@/features/editor/formatHtml";
import { readCopyFields, serializeCopyFields, type CopyFieldsAttributes } from "./copyFields";
import { readChecklist, serializeChecklist, type ChecklistAttributes } from "./checklist";
import { readSteps, serializeSteps, type StepsAttributes } from "./steps";
import { readIpBlock, serializeIpBlock, type IpBlockAttributes } from "./ipBlock";
import { readCalc, serializeCalc, type CalcAttributes } from "./calc";
import { readTemplate, serializeTemplate, type TemplateAttributes } from "./template";
import { readTextBox, serializeTextBox } from "./textBox";
import type { TextBoxAttributes } from "./textBox";
import { syncAppearanceStyle } from "@/features/viewer/noteAppearance";

import { readBoard, serializeBoard } from "./board";

type Parts = Extract<ExtractResult, { ok: true }>;
type Element = DefaultTreeAdapterTypes.Element;

const VISUAL_TAGS = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote",
  "pre", "code", "table", "thead", "tbody", "tr", "th", "td", "hr", "br",
  "strong", "em", "u", "s", "a", "span", "img", "audio", "video", "source",
]);

function supportedByVisualEditor(html: string): boolean {
  const fragment = parseFragment(html);
  function hasSpan(node: DefaultTreeAdapterTypes.Node): boolean {
    return "tagName" in node && node.tagName === "span" || "childNodes" in node && node.childNodes.some(hasSpan);
  }
  if (fragment.childNodes.some((node) => "tagName" in node && node.tagName === "span")) return false;
  function visit(node: DefaultTreeAdapterTypes.Node): boolean {
    if ("tagName" in node && !VISUAL_TAGS.has(node.tagName)) return false;
    // Attribute-only spans and overlapping spans remain lossless raw HTML blocks.
    if ("tagName" in node && node.tagName === "span" && (!node.attrs.some((attr) => attr.name === "style") || node.childNodes.some(hasSpan))) return false;
    return !("childNodes" in node) || node.childNodes.every(visit);
  }
  return fragment.childNodes.every(visit);
}

function escapeAttribute(value: string): string {
  return value.replace(/[&"<>]/g, (character) => `&#${character.charCodeAt(0)};`);
}

export function wrapRawBlocks(inner: string, inCell = false): string {
  const blocks = classifyTopLevel(inner);
  return blocks.map(({ kind, html }) => kind === "board"
    ? serializeBoard(readBoard(html)!.map((cell) => ({ ...cell, html: wrapRawBlocks(cell.html, true) }))) : kind === "commands"
    ? `<htnote-commands-node data-commands="${escapeAttribute(JSON.stringify(readCommands(html)))}"></htnote-commands-node>` : kind === "steps"
    ? `<htnote-steps-node data-steps="${escapeAttribute(JSON.stringify(readSteps(html)))}"></htnote-steps-node>` : kind === "ipblock"
    ? `<htnote-ipblock-node data-ipblock="${escapeAttribute(JSON.stringify(readIpBlock(html)))}"></htnote-ipblock-node>` : kind === "calc"
    ? `<htnote-calc-node data-calc="${escapeAttribute(JSON.stringify(readCalc(html)))}"></htnote-calc-node>` : kind === "template"
    ? `<htnote-template-node data-template="${escapeAttribute(JSON.stringify(readTemplate(html)))}"></htnote-template-node>` : kind === "copyfields"
    ? `<htnote-copyfields-node data-copyfields="${escapeAttribute(JSON.stringify(readCopyFields(html)))}"></htnote-copyfields-node>` : kind === "checklist"
    ? `<htnote-checklist-node data-checklist="${escapeAttribute(JSON.stringify(readChecklist(html)))}"></htnote-checklist-node>` : kind === "textBox"
    ? `<htnote-textbox-node data-box="${escapeAttribute(JSON.stringify(readTextBox(html)))}"></htnote-textbox-node>` :
    // JSON kaçışları satır sonlarının HTML ayrıştırıcısında normalize edilmesini önler.
    kind === "raw" || !supportedByVisualEditor(html)
      ? `<htnote-raw data-html="${escapeAttribute(JSON.stringify(html))}"></htnote-raw>` : html,
  ).join("") + (!inCell && ["board", "textBox", "checklist", "copyfields", "template", "calc", "ipblock", "steps", "commands"].includes(blocks[blocks.length - 1]?.kind) ? "<p></p>" : "");
}

export function unwrapRawBlocks(editorHtml: string): string {
  const fragment = parseFragment(editorHtml, { sourceCodeLocationInfo: true });
  const replacements: { start: number; end: number; html: string }[] = [];

  function visit(node: DefaultTreeAdapterTypes.Node): void {
    if ("tagName" in node) {
      const element = node as Element;
      if (element.tagName === "htnote-commands-node") {
        const location = element.sourceCodeLocation;
        const data = element.attrs.find((attr) => attr.name === "data-commands")?.value;
        if (location && data) {
          replacements.push({ start: location.startOffset, end: location.endOffset, html: serializeCommands(JSON.parse(data) as CommandsAttributes) });
          return;
        }
      }
      if (element.tagName === "htnote-steps-node") {
        const location = element.sourceCodeLocation;
        const data = element.attrs.find((attr) => attr.name === "data-steps")?.value;
        if (location && data) {
          replacements.push({ start: location.startOffset, end: location.endOffset, html: serializeSteps(JSON.parse(data) as StepsAttributes) });
          return;
        }
      }
      if (element.tagName === "htnote-ipblock-node") {
        const location = element.sourceCodeLocation;
        const data = element.attrs.find((attr) => attr.name === "data-ipblock")?.value;
        if (location && data) {
          replacements.push({ start: location.startOffset, end: location.endOffset, html: serializeIpBlock(JSON.parse(data) as IpBlockAttributes) });
          return;
        }
      }
      if (element.tagName === "htnote-calc-node") {
        const location = element.sourceCodeLocation;
        const data = element.attrs.find((attr) => attr.name === "data-calc")?.value;
        if (location && data) {
          replacements.push({ start: location.startOffset, end: location.endOffset, html: serializeCalc(JSON.parse(data) as CalcAttributes) });
          return;
        }
      }
      if (element.tagName === "htnote-template-node") {
        const location = element.sourceCodeLocation;
        const data = element.attrs.find((attr) => attr.name === "data-template")?.value;
        if (location && data) {
          replacements.push({ start: location.startOffset, end: location.endOffset, html: serializeTemplate(JSON.parse(data) as TemplateAttributes) });
          return;
        }
      }
      if (element.tagName === "htnote-copyfields-node") {
        const location = element.sourceCodeLocation;
        const data = element.attrs.find((attr) => attr.name === "data-copyfields")?.value;
        if (location && data) {
          replacements.push({ start: location.startOffset, end: location.endOffset, html: serializeCopyFields(JSON.parse(data) as CopyFieldsAttributes) });
          return;
        }
      }
      if (element.tagName === "htnote-checklist-node") {
        const location = element.sourceCodeLocation;
        const data = element.attrs.find((attr) => attr.name === "data-checklist")?.value;
        if (location && data) {
          replacements.push({ start: location.startOffset, end: location.endOffset, html: serializeChecklist(JSON.parse(data) as ChecklistAttributes) });
          return;
        }
      }
      if (element.tagName === "htnote-textbox-node") {
        const location = element.sourceCodeLocation;
        const data = element.attrs.find((attr) => attr.name === "data-box")?.value;
        if (location && data) {
          replacements.push({ start: location.startOffset, end: location.endOffset, html: serializeTextBox(JSON.parse(data) as TextBoxAttributes) });
          return;
        }
      }
      if (element.tagName === "htnote-raw") {
        const location = element.sourceCodeLocation;
        const html = element.attrs.find((attr) => attr.name === "data-html")?.value;
        if (location && html !== undefined) {
          replacements.push({ start: location.startOffset, end: location.endOffset, html: JSON.parse(html) as string });
          return;
        }
      }
    }
    if ("childNodes" in node) node.childNodes.forEach(visit);
  }

  fragment.childNodes.forEach(visit);
  let result = editorHtml;
  for (const replacement of replacements.reverse()) {
    result = result.slice(0, replacement.start) + replacement.html + result.slice(replacement.end);
  }
  return result;
}

export type VisualLoadResult = ExtractResult extends infer R
  ? R extends { ok: true } ? R & { editorHtml: string } : R
  : never;

export function loadForVisual(fullHtml: string): VisualLoadResult {
  const parts = extractContent(fullHtml);
  if (!parts.ok) return parts;
  return { ...parts, editorHtml: wrapRawBlocks(parts.inner) };
}

export function saveFromVisual(parts: Parts, editorHtml: string): string {
  return replaceVisualContent(parts, serializeVisualHtml(editorHtml, visualContentIndent(parts)));
}

export function visualContentIndent(parts: Parts): number {
  return Math.ceil(mainIndent(parts).replace(/\t/g, "  ").length / 2) + 1;
}

function mainIndent(parts: Parts): string {
  return parts.before.slice(parts.before.lastIndexOf("\n") + 1).match(/^[ \t]*/)?.[0] ?? "";
}

export function serializeVisualHtml(editorHtml: string, indent = 0): string {
  // Ham blokları biçimlendirme sonrasında açarak D10'daki birebir korumayı sürdür.
  return unwrapRawBlocks(formatHtml(editorHtml, indent));
}

export function replaceVisualContent(parts: Parts, inner: string): string {
  return syncAppearanceStyle(replaceContent(parts, `\n${inner}\n${mainIndent(parts)}`));
}
