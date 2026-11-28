import { Editor } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import { commandVariables, emptyCommand, normalizeCommand, readCommands, serializeCommands, type CommandsAttributes } from "./commands";
import { createVisualExtensions } from "./extensions";
import { serializeVisualHtml, wrapRawBlocks } from "./visualPipeline";
import { classifyTopLevel } from "./blockClassifier";
import { serializeBoard } from "./board";

const attrs: CommandsAttributes = { title: "CLI <&>", html: null, items: [{ ...emptyCommand(), description: "Line 1\r\n<&>", code: "\n  interface GigabitEthernet0/8/7.<VLAN>\r\n  set <VLAN> <EMPTY>\r", defaults: { VLAN: '<&> "42"', EMPTY: "" }, hidden: true }] };
const html = serializeCommands(attrs);

describe("commands format", () => {
  it("round-trips multiline commands, indentation, adjacent and repeated variables, empty defaults and escaped HTML", () => {
    expect(readCommands(html)).toEqual({ ...attrs, items: attrs.items.map(normalizeCommand), html, background: "" });
    expect(classifyTopLevel(html)[0].kind).toBe("commands");
    const dom = new DOMParser().parseFromString(html, "text/html");
    expect(dom.querySelector("pre")?.textContent).toBe('\n  interface GigabitEthernet0/8/7.<&> "42"\n  set <&> "42" \n');
    expect(dom.querySelectorAll("script")).toHaveLength(0);
    for (const code of ["\n", "\n\n  a", "a\r\nb\rc", "<A>", "x<A>x"]) {
      const saved = serializeCommands({ ...attrs, items: [{ ...emptyCommand(), description: "keep", code, defaults: { A: "\n<&>" } }] });
      expect(readCommands(saved)?.items[0].code).toBe(code.replace(/\r\n?/g, "\n"));
    }
  });
  it("recognizes valid names only, enforces 30 names and removes unused defaults", () => {
    expect(commandVariables("<a-_.1> <bad name> <> <a/b> <" + "a".repeat(41) + "> <a-_.1>")).toEqual(["a-_.1"]);
    const code = Array.from({ length: 30 }, (_, index) => `<A${index}>`).join(" ");
    expect(readCommands(serializeCommands({ ...attrs, items: [{ ...emptyCommand(), code }] }))?.items[0].defaults).toHaveProperty("A29", "");
    expect(() => serializeCommands({ ...attrs, items: [{ ...emptyCommand(), code: code + " <LAST>" }] })).toThrow(RangeError);
    const tooMany = html.replace('data-htnote-var="EMPTY"></span>', 'data-htnote-var="EMPTY"></span>' + Array.from({ length: 29 }, (_, i) => `<span class="htnote-commands-var" data-htnote-var="B${i}"></span>`).join(""));
    expect(readCommands(tooMany)).toBeNull();
    expect(normalizeCommand({ ...emptyCommand(), code: "<A>", defaults: { A: "kept", B: "gone" } }).defaults).toEqual({ A: "kept" });
    expect(normalizeCommand({ ...emptyCommand(), code: "<constructor> <__proto__>" }).defaults).toEqual({ constructor: "", ["__proto__"]: "" });
    const literal = "<bad name> <> <a/b> <" + "a".repeat(41) + ">";
    expect(readCommands(serializeCommands({ ...attrs, items: [{ ...emptyCommand(), code: literal }] }))?.items[0].code).toBe(literal);
  });
  it("preserves untouched original HTML, undo, board widgets and D34 empty rows", () => {
    const original = html.replace('data-htnote-widget="commands"', "data-htnote-widget='commands'");
    const parsed = readCommands(original)!;
    expect(serializeCommands(parsed)).toBe(original);
    const editor = new Editor({ extensions: createVisualExtensions(""), content: wrapRawBlocks(original) });
    try {
      expect(serializeVisualHtml(editor.getHTML())).toBe(original + "\n<p></p>");
      editor.commands.setNodeSelection(0); editor.commands.updateAttributes("commands", { title: "Changed" });
      editor.commands.undo(); expect(serializeVisualHtml(editor.getHTML())).toBe(original + "\n<p></p>");
      editor.commands.setContent(wrapRawBlocks(serializeBoard([{ col: 1, span: 12, row: 1, html: original }])));
      expect(editor.state.doc.firstChild?.firstChild?.firstChild?.type.name).toBe("commands");
      expect(serializeVisualHtml(editor.getHTML())).toContain(original);
    } finally { editor.destroy(); }
    const empty = '<div class="htnote-commands" data-htnote-widget="commands"><div class="htnote-commands-title"></div><ul class="htnote-commands-list"><li class="htnote-commands-item"><div class="htnote-commands-desc"> </div><pre class="htnote-commands-code"> </pre></li></ul></div>';
    expect(serializeCommands(readCommands(empty)!)).toBe(empty);
    expect(readCommands(serializeCommands({ ...readCommands(empty)!, title: "changed" }))?.items).toEqual([]);
  });
  it.each([
    html.replace('</pre>', '&lt;OUTSIDE&gt;</pre>'),
    html.replace('&lt;&amp;&gt; "42"</span>', 'different</span>'),
    html.replace('data-htnote-var="VLAN"', 'data-htnote-var="VLAN" title="extra"'),
    html.replace('</span>', '<b>nested</b></span>'),
    html.replace('</li>', '<unknown></unknown></li>'),
    html.replace('</pre>', ''),
    html.replace('</li>', ''),
    html.replace('data-htnote-vars="hidden"', 'data-htnote-vars="other"'),
    html.replace('data-htnote-widget="commands"', 'data-htnote-widget="commands" data-htnote-bg=""'),
    html.replace('class="htnote-commands-item"', 'class="htnote-commands-item" class="htnote-commands-item"'),
  ])("keeps deviations as lossless htmlBlock", (source) => {
    expect(readCommands(source)).toBeNull();
    const editor = new Editor({ extensions: createVisualExtensions(""), content: wrapRawBlocks(source) });
    try { expect(editor.state.doc.firstChild?.type.name).toBe("htmlBlock"); expect(serializeVisualHtml(editor.getHTML())).toBe(source); }
    finally { editor.destroy(); }
  });
});
