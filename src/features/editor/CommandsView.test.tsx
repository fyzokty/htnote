import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Editor } from "@tiptap/core";
import { VisualEditor } from "./VisualEditor";
import { emptyCommand, serializeCommands } from "./commands";
import { serializeBoard } from "./board";

const initial = serializeCommands({ title: "", html: null, items: [] });
const change = async (element: HTMLElement, value: string) => act(async () => { fireEvent.change(element, { target: { value } }); });
const click = async (name: string) => act(async () => { fireEvent.click(screen.getByRole("button", { name })); });

describe("CommandsView", () => {
  it("detects variables, saves defaults, prunes removed defaults, and adds/moves/deletes items", async () => {
    render(<VisualEditor initialInner={initial} onChange={vi.fn()} />);
    const editor = (screen.getByRole("textbox", { name: "Not içeriği" }) as HTMLElement & { editor: Editor }).editor;
    const items = () => editor.state.doc.firstChild?.attrs.items;
    const codes = () => screen.getAllByTestId("commands-code");
    expect(items()).toEqual([]);
    await change(codes()[0], "interface.<VLAN>\nset <VLAN> <A>");
    expect(screen.getAllByRole("textbox", { name: "VLAN" })).toHaveLength(1);
    await change(screen.getByRole("textbox", { name: "VLAN" }), "42");
    expect(items()[0].defaults).toEqual({ VLAN: "42", A: "" });
    await click("Değişkenleri gizle"); expect(items()[0].hidden).toBe(true);
    await click("Değişkenleri göster"); expect(items()[0].hidden).toBe(false);
    await change(codes()[0], "set <VLAN>"); expect(items()[0].defaults).toEqual({ VLAN: "42" });
    await click("Komut ekle"); await change(codes()[1], "second");
    await click("Komut 2 yukarı taşı"); expect(items()[0].code).toBe("second");
    await act(async () => { fireEvent.keyDown(codes()[0], { key: "ArrowDown", altKey: true, shiftKey: true }); });
    expect(items()[0].code).toBe("set <VLAN>");
    await click("Komut 2 sil"); expect(items()).toHaveLength(1);
    await click("Komut 1 sil"); expect(items()).toEqual([emptyCommand()]);
  });
  it("keeps Alt+Shift item moves inside a board cell and rejects a 31st variable", async () => {
    const html = serializeCommands({ title: "", html: null, items: [{ ...emptyCommand(), code: "first" }, { ...emptyCommand(), code: "second" }] });
    render(<VisualEditor initialInner={serializeBoard([{ col: 1, span: 12, row: 1, html }])} onChange={vi.fn()} />);
    await act(async () => { fireEvent.keyDown(screen.getAllByTestId("commands-code")[1], { key: "ArrowUp", altKey: true, shiftKey: true }); });
    const editor = (screen.getByRole("textbox", { name: "Not içeriği" }) as HTMLElement & { editor: Editor }).editor;
    expect(editor.state.doc.firstChild?.firstChild?.firstChild?.attrs.items[0].code).toBe("second");
    await change(screen.getAllByTestId("commands-code")[0], Array.from({ length: 31 }, (_, i) => `<A${i}>`).join(""));
    expect(editor.state.doc.firstChild?.firstChild?.firstChild?.attrs.items[0].code).toBe("second");
  });
});
