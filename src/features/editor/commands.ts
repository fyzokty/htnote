import { readWidgetRoot, exactWidgetElement as exact, widgetChildren as children, widgetText as text } from "./widgets/widgetFormat";
import { escapeTextBoxText } from "./textBox";
import { readWidgetBackground, serializeWidgetBackground, WIDGET_BACKGROUND_ATTRIBUTE, type WidgetBackground } from "./widgets/widgetBackground";

export interface CommandItem { description: string; code: string; defaults: Record<string, string>; hidden: boolean }
export interface CommandsAttributes { title: string; items: CommandItem[]; html: string | null; background?: WidgetBackground }
export const emptyCommand = (): CommandItem => ({ description: "", code: "", defaults: {}, hidden: false });
export const normalizeCommandText = (value: string) => value.replace(/\r\n?/g, "\n");
const variablePattern = () => /<([A-Za-z0-9_.-]{1,40})>/g;
export function commandVariables(code: string): string[] {
  return [...new Set(Array.from(code.matchAll(variablePattern()), (match) => match[1]))];
}
export function normalizeCommand(item: CommandItem): CommandItem {
  return { ...item, description: normalizeCommandText(item.description), code: normalizeCommandText(item.code), defaults: Object.fromEntries(commandVariables(item.code).map((name) => [name, normalizeCommandText(Object.prototype.hasOwnProperty.call(item.defaults, name) ? item.defaults[name] : "")])) };
}

export function readCommands(html: string): CommandsAttributes | null {
  const box = readWidgetRoot(html);
  if (!box) return null;
  const background = readWidgetBackground(box.attrs.find(({ name }) => name === WIDGET_BACKGROUND_ATTRIBUTE)?.value);
  if (background === null || !exact(box, "div", { class: "htnote-commands", "data-htnote-widget": "commands", ...(background ? { [WIDGET_BACKGROUND_ATTRIBUTE]: background } : {}) })) return null;
  const [title, list, extra] = children(box);
  const plain = (element: { childNodes: { nodeName: string }[] }) => element.childNodes.every((node) => node.nodeName === "#text");
  if (extra || !exact(title, "div", { class: "htnote-commands-title" }) || !plain(title) || !exact(list, "ul", { class: "htnote-commands-list" })) return null;
  const items: CommandItem[] = [];
  for (const row of children(list)) {
    const hidden = "attrs" in row && row.attrs.some(({ name, value }) => name === "data-htnote-vars" && value === "hidden");
    if (!exact(row, "li", { class: "htnote-commands-item", ...(hidden ? { "data-htnote-vars": "hidden" } : {}) })) return null;
    const [description, pre, rest] = children(row);
    if (rest || !exact(description, "div", { class: "htnote-commands-desc" }) || !plain(description) || !exact(pre, "pre", { class: "htnote-commands-code" })) return null;
    let code = "";
    const defaults = new Map<string, string>();
    for (const part of pre.childNodes) {
      if (part.nodeName === "#text" && "value" in part) {
        if (variablePattern().test(part.value)) return null;
        code += part.value;
      } else {
        const name = "attrs" in part ? part.attrs.find((attr) => attr.name === "data-htnote-var")?.value : undefined;
        if (!name || !/^[A-Za-z0-9_.-]{1,40}$/.test(name) || !exact(part, "span", { class: "htnote-commands-var", "data-htnote-var": name }) || !plain(part)) return null;
        const value = normalizeCommandText(text(part));
        if (defaults.has(name) && defaults.get(name) !== value) return null;
        defaults.set(name, value);
        if (defaults.size > 30) return null;
        code += `<${name}>`;
      }
    }
    items.push({ description: normalizeCommandText(text(description)), code: normalizeCommandText(code), defaults: Object.fromEntries(defaults), hidden });
  }
  return { title: text(title), items, html, background };
}

export function serializeCommands({ title, items, html, background = "" }: CommandsAttributes): string {
  if (items.some((item) => commandVariables(item.code).length > 30)) throw new RangeError("Command variable limit exceeded");
  const original = html === null ? null : readCommands(html);
  if (original && original.title === title && original.background === background && JSON.stringify(original.items) === JSON.stringify(items)) return html!;
  return `<div class="htnote-commands" data-htnote-widget="commands"${serializeWidgetBackground(background)}><div class="htnote-commands-title">${escapeTextBoxText(title)}</div><ul class="htnote-commands-list">${items.map(normalizeCommand).filter((item) => item.description.trim() || item.code.trim()).map((item) => {
    const names = new Set(commandVariables(item.code));
    let offset = 0, code = "";
    for (const match of item.code.matchAll(variablePattern())) {
      code += escapeTextBoxText(item.code.slice(offset, match.index));
      code += names.has(match[1]) ? `<span class="htnote-commands-var" data-htnote-var="${match[1]}">${escapeTextBoxText(item.defaults[match[1]] ?? "")}</span>` : escapeTextBoxText(match[0]);
      offset = match.index + match[0].length;
    }
    code += escapeTextBoxText(item.code.slice(offset));
    return `<li class="htnote-commands-item"${item.hidden ? ' data-htnote-vars="hidden"' : ""}><div class="htnote-commands-desc">${escapeTextBoxText(item.description)}</div><pre class="htnote-commands-code">${item.code.startsWith("\n") ? "\n" : ""}${code}</pre></li>`;
  }).join("")}</ul></div>`;
}
