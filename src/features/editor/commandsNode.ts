import { Node } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { Plugin } from "@tiptap/pm/state";
import { insertWidget } from "./widgets/widgetCommands";
import { emptyCommand } from "./commands";
import { CommandsView } from "./CommandsView";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    commands: { insertCommands: () => ReturnType };
  }
}

export const Commands = Node.create({
  name: "commands",
  group: "block",
  atom: true,
  selectable: true,
  draggable: false,
  addOptions() { return { noteId: "" }; },
  addAttributes() {
    return { title: { default: "" }, items: { default: [emptyCommand()] }, html: { default: null }, background: { default: "" } };
  },
  parseHTML() {
    return [{ tag: "htnote-commands-node[data-commands]", getAttrs: (element) => JSON.parse(element.getAttribute("data-commands") ?? "{}") }];
  },
  renderHTML({ node }) {
    // Geçici taşıyıcı yalnız görsel boru hattında kullanılır, nota yazılmaz.
    return ["htnote-commands-node", { "data-commands": JSON.stringify(node.attrs) }];
  },
  addCommands() {
    return { insertCommands: () => insertWidget(this.name) };
  },
  addProseMirrorPlugins() {
    return [new Plugin({ appendTransaction: (transactions, _old, state) => {
      if (!transactions.some((transaction) => transaction.docChanged) || state.doc.lastChild?.type.name !== this.name) return null;
      return state.tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create());
    } })];
  },
  addNodeView() {
    return ReactNodeViewRenderer(CommandsView, {
      stopEvent: ({ event }) => event.target instanceof Element && !!event.target.closest("input,textarea,button,.htnote-color-popover"),
      ignoreMutation: () => true,
    });
  },
});
