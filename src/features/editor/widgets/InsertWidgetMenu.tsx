import { useCallback, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/core";
import { SquareTerminal, ListOrdered, Network, PanelsTopLeft, Calculator, Blocks, FileText, TextCursorInput, ListChecks, ClipboardList } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { ContextMenu } from "@/components/ui/ContextMenu";
import { PopoverPresence } from "@/components/ui/PopoverPresence";
import { Tooltip } from "@/components/ui/Tooltip";

const widgets = [
  { id: "board", label: "editor.board.insert", icon: PanelsTopLeft, insert: (editor: Editor) => editor.chain().focus().insertBoard().run() },
  { id: "textbox", label: "editor.textBox.insert", icon: TextCursorInput, insert: (editor: Editor) => editor.chain().focus().insertTextBox().run() },
  { id: "checklist", label: "editor.checklist.insert", icon: ListChecks, insert: (editor: Editor) => editor.chain().focus().insertChecklist().run() },
  { id: "copyfields", label: "editor.copyFields.insert", icon: ClipboardList, insert: (editor: Editor) => editor.chain().focus().insertCopyFields().run() },
  { id: "template", label: "editor.template.insert", icon: FileText, insert: (editor: Editor) => editor.chain().focus().insertTemplate().run() },
  { id: "calc", label: "editor.calc.insert", icon: Calculator, insert: (editor: Editor) => editor.chain().focus().insertCalc().run() },
  { id: "ipblock", label: "editor.ipBlock.insert", icon: Network, insert: (editor: Editor) => editor.chain().focus().insertIpBlock().run() },
  { id: "steps", label: "editor.steps.insert", icon: ListOrdered, insert: (editor: Editor) => editor.chain().focus().insertSteps().run() },
  { id: "commands", label: "editor.commands.insert", icon: SquareTerminal, insert: (editor: Editor) => editor.chain().focus().insertCommands().run() },
] as const;

export function InsertWidgetMenu({ editor }: { editor: Editor }) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const close = useCallback(() => setAnchor(null), []);
  const show = (trigger: HTMLElement) => setAnchor(trigger);
  const bounds = anchor?.getBoundingClientRect();
  return <>
    <Tooltip label={t("editor.widgets.insert")}><Button size="sm" variant="ghost" className="htnote-insert-widget" data-testid="insert-widget" aria-label={t("editor.widgets.insert")} aria-haspopup="menu" aria-expanded={!!anchor}
      onMouseDown={(event) => event.preventDefault()} onClick={(event) => anchor ? close() : show(event.currentTarget)}
      onKeyDown={(event) => { if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); event.stopPropagation(); show(event.currentTarget); } }}>
      <Blocks size={16} aria-hidden /><span>{t("editor.widgets.insert")}</span>
    </Button></Tooltip>
    <PopoverPresence>{anchor && createPortal(<div className="htnote-widget-menu">
      <ContextMenu trigger={anchor} x={bounds!.left} y={bounds!.bottom + 4} onClose={close}
        items={widgets.map((widget) => ({ id: widget.id, testId: `insert-${widget.id}`, label: t(widget.label), disabled: widget.id === "board" && !editor.can().insertBoard(), icon: <widget.icon size={16} />, onSelect: () => widget.insert(editor) }))} />
    </div>, document.body)}</PopoverPresence>
  </>;
}
