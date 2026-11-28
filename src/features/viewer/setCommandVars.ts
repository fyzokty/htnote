import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { readCommands } from "@/features/editor/commands";
import { notifySaveError } from "@/features/editor/saveTab";
import { ipc } from "@/lib/ipc";
import { useTabsStore } from "@/stores/tabsStore";

export function writeCommandVars(html: string, index: number, item: number, hidden: boolean): string {
  if (!Number.isSafeInteger(index) || index < 0 || !Number.isSafeInteger(item) || item < 0) throw new Error("Invalid command index");
  const widgets: DefaultTreeAdapterTypes.Element[] = [];
  const visit = (node: DefaultTreeAdapterTypes.Node) => {
    if ("tagName" in node && node.attrs.some((attr) => attr.name === "data-htnote-widget" && attr.value === "commands")) widgets.push(node);
    if ("childNodes" in node) node.childNodes.forEach(visit);
  };
  visit(parse(html, { sourceCodeLocationInfo: true }));
  const widget = widgets[index], location = widget?.sourceCodeLocation;
  if (!location || !readCommands(html.slice(location.startOffset, location.endOffset))) throw new Error("Invalid command widget");
  const list = widget.childNodes.find((node) => "tagName" in node && node.tagName === "ul");
  const row = list && "childNodes" in list ? list.childNodes.filter((node) => "tagName" in node && node.tagName === "li")[item] : undefined;
  if (!row || !("tagName" in row)) throw new Error("Invalid command item");
  const tag = row.sourceCodeLocation;
  if (!tag) throw new Error("Invalid command item");
  const attr = tag.attrs?.["data-htnote-vars"];
  if (!!attr === hidden) return html;
  if (attr) return html.slice(0, attr.startOffset) + html.slice(attr.endOffset);
  const at = tag.startTag!.endOffset - 1;
  return html.slice(0, at) + ' data-htnote-vars="hidden"' + html.slice(at);
}

const pending = new Map<string, Promise<void>>();
export function setCommandVars(noteId: string, index: number, item: number, hidden: boolean): Promise<void> {
  // Hızlı göz tıklamaları aynı notun güncel hash'iyle sırayla kaydedilir.
  const next = (pending.get(noteId) ?? Promise.resolve()).then(async () => {
    const store = useTabsStore.getState();
    const doc = store.tabs.find((tab) => tab.noteId === noteId)?.doc;
    if (!doc || doc.mode !== "view" || doc.saving || doc.removedOnDisk) return;
    if (doc.externalConflict) { notifySaveError({ code: "CONFLICT" }); return; }
    store.beginViewSave(noteId);
    try {
      const base = await ipc.readNote(noteId);
      if (doc.base && doc.base.contentHash !== base.contentHash) throw { code: "CONFLICT" };
      const current = useTabsStore.getState().tabs.find((tab) => tab.noteId === noteId)?.doc;
      if (!current || current.mode !== "view" || current.removedOnDisk) return;
      const html = writeCommandVars(base.html, index, item, hidden);
      const result = html === base.html ? { contentHash: base.contentHash } : await ipc.saveCommandVars(noteId, { html, expectedHash: base.contentHash });
      store.finishViewSave(noteId, { ...base, html, contentHash: result.contentHash });
    } catch (error) {
      notifySaveError(error);
    } finally {
      if (useTabsStore.getState().tabs.find((tab) => tab.noteId === noteId)?.doc.saving) store.saveFailed(noteId);
    }
  });
  pending.set(noteId, next);
  void next.finally(() => { if (pending.get(noteId) === next) pending.delete(noteId); });
  return next;
}
