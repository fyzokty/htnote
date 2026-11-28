import { beforeEach, expect, it } from "vitest";
import { mockIPC } from "@tauri-apps/api/mocks";
import { emptyCommand, serializeCommands } from "@/features/editor/commands";
import { decideExternalChange, handleExternalChanges } from "@/features/editor/externalChange";
import { resetTabsStoreForTests, useTabsStore } from "@/stores/tabsStore";
import { useUiStore } from "@/stores/uiStore";
import { setCommandVars, writeCommandVars } from "./setCommandVars";

const widget = serializeCommands({ title: "", html: null, items: [{ ...emptyCommand(), code: "first" }, { ...emptyCommand(), code: "second" }] });
const html = '<!doctype html>\r\n<html><head><!--raw--></head><body x="untouched"><main>' + widget + "\r\n" + widget + "</main><script>const x = '<li>';</script></body></html>";
const base = { html, css: "author", js: "run()", contentHash: "old" };
beforeEach(() => { resetTabsStoreForTests(); useUiStore.setState({ toasts: [] }); });

it("changes only the target attribute, preserving every other source character", () => {
  const starts = [...html.matchAll(/<li class="htnote-commands-item">/g)].map((match) => match.index!);
  const at = starts[3] + '<li class="htnote-commands-item"'.length;
  const updated = writeCommandVars(html, 1, 1, true);
  expect(updated).toBe(html.slice(0, at) + ' data-htnote-vars="hidden"' + html.slice(at));
  expect(writeCommandVars(updated, 1, 1, true)).toBe(updated);
  expect(writeCommandVars(updated, 1, 1, false)).toBe(html.slice(0, at) + " " + html.slice(at));
  const odd = updated.replace('data-htnote-vars="hidden"', "DATA-HTNOTE-VARS = 'hidden'");
  expect(writeCommandVars(odd, 1, 1, false)).toBe(html.slice(0, at) + " " + html.slice(at));
  for (const [index, item] of [[-1, 0], [0, -1], [0.5, 0], [99, 0], [0, 99]]) expect(() => writeCommandVars(html, index, item, true)).toThrow();
  expect(() => writeCommandVars(html.replace('class="htnote-commands-item"', 'class="other"'), 0, 0, true)).toThrow();
});

it("uses expectedHash, preserves the frame revision and ignores its own watcher event", async () => {
  let disk = base;
  const writes: unknown[] = [];
  mockIPC((command, args) => {
    if (command === "read_note") return disk;
    if (command === "save_command_vars") {
      const payload = (args as { payload: { html: string; expectedHash: string } }).payload;
      writes.push(payload);
      expect(decideExternalChange(useTabsStore.getState().tabs[0].doc, "new", false)).toBe("ignore");
      disk = { ...base, html: payload.html, contentHash: `hash${writes.length}` };
      return { contentHash: disk.contentHash };
    }
  });
  const store = useTabsStore.getState(); store.openNote("a"); store.reloadBase("a", base);
  const before = useTabsStore.getState().tabs[0].doc;
  await Promise.all([setCommandVars("a", 0, 0, true), setCommandVars("a", 1, 1, true)]);
  expect(writes).toEqual([
    { html: writeCommandVars(html, 0, 0, true), expectedHash: "old" },
    { html: writeCommandVars(writeCommandVars(html, 0, 0, true), 1, 1, true), expectedHash: "hash1" },
  ]);
  await handleExternalChanges({ changedNoteIds: ["a"], removedNoteIds: [], treeChanged: false, trashChanged: false });
  const after = useTabsStore.getState().tabs[0].doc;
  expect(after).toMatchObject({ mode: "view", dirty: false, saving: false, baseVersion: before.baseVersion, lastSavedAt: before.lastSavedAt });
  expect(after.base?.contentHash).toBe("hash2");
});

it("does not overwrite on a hash conflict and reports save errors", async () => {
  let writes = 0;
  mockIPC((command) => {
    if (command === "read_note") return base;
    if (command === "save_command_vars") { writes++; throw { code: "CONFLICT" }; }
  });
  const store = useTabsStore.getState(); store.openNote("a"); store.reloadBase("a", base);
  await setCommandVars("a", 0, 0, true);
  expect(writes).toBe(1);
  expect(useTabsStore.getState().tabs[0].doc.base).toEqual(base);
  expect(useTabsStore.getState().tabs[0].doc.saving).toBe(false);
  expect(useUiStore.getState().toasts.slice(-1)[0]?.messageKey).toBe("editor.session.conflict");
  store.reloadBase("a", { ...base, contentHash: "stale" });
  await setCommandVars("a", 0, 0, true);
  expect(writes).toBe(1);
  store.enterEdit("a", base);
  await setCommandVars("a", 0, 0, true);
  expect(writes).toBe(1);
});
