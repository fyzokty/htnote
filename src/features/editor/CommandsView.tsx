import { useUiStore } from "@/stores/uiStore";
import { useLayoutEffect, useMemo, useRef } from "react";
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import { ArrowUp, ArrowDown, Eye, EyeOff, SquareTerminal, Plus, Trash2 } from "lucide-react";
import { commandVariables, emptyCommand, normalizeCommand, type CommandItem } from "./commands";
import { leaveTextBox, textBoxBoundary } from "./textBox";
import { WidgetHeader } from "./widgets/WidgetHeader";
import { useTextareaSizing } from "./widgets/useTextareaSizing";

function GrowingTextarea(props: React.ComponentProps<"textarea"> & { value: string }) {
  const ref = useTextareaSizing(props.value, 3);
  return <textarea {...props} rows={3} ref={ref} />;
}

export function CommandsView({ node, updateAttributes, editor, getPos, selected }: NodeViewProps) {
  const { t } = useTranslation();
  const saved = node.attrs.items as CommandItem[];
  const items = useMemo(() => saved.length ? saved : [emptyCommand()], [saved]);
  const root = useRef<HTMLDivElement>(null), current = useRef(items), pendingFocus = useRef<number | null>(null);
  useLayoutEffect(() => {
    current.current = items;
    if (pendingFocus.current !== null) { root.current?.querySelectorAll<HTMLTextAreaElement>('[data-testid="commands-desc"]')[pendingFocus.current]?.focus(); pendingFocus.current = null; }
  }, [items]);
  const change = (next: CommandItem[], focus?: number) => {
    if (focus !== undefined) pendingFocus.current = focus;
    current.current = next;
    updateAttributes({ items: next, html: null });
  };
  const patch = (index: number, value: Partial<CommandItem>) => change(current.current.map((item, at) => at === index ? normalizeCommand({ ...item, ...value }) : item));
  const move = (index: number, direction: -1 | 1) => {
    const next = [...current.current], target = index + direction;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    change(next, target);
  };
  const remove = (index: number) => change(current.current.length === 1 ? [emptyCommand()] : current.current.filter((_, at) => at !== index), Math.max(0, index - 1));
  const navigate = (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.nativeEvent.isComposing) return;
    const field = event.currentTarget;
    const direction = textBoxBoundary(event.key, field.value, field.selectionStart ?? 0, field.selectionEnd ?? 0);
    if (!direction) return;
    event.preventDefault();
    const fields = Array.from(root.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([hidden]),textarea") ?? []).filter((element) => !element.closest("[hidden]"));
    const next = fields[fields.indexOf(field) + direction];
    if (next) next.focus();
    else { const position = getPos(); if (position !== undefined) leaveTextBox(editor, position, node.nodeSize, direction); }
  };
  return <NodeViewWrapper ref={root} className={`htnote-commands-editor${selected ? " is-selected" : ""}`} contentEditable={false}
    data-widget-background={node.attrs.background || undefined} style={{ background: node.attrs.background ? `var(--app-note-${node.attrs.background})` : undefined }}
    onKeyDown={(event: React.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase())) {
        event.preventDefault();
        if (event.shiftKey || event.key.toLowerCase() === "y") editor.commands.redo(); else editor.commands.undo();
      }
      if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && ["ArrowUp", "ArrowDown"].includes(event.key)) {
        event.preventDefault(); event.stopPropagation();
        const row = (event.target as Element).closest(".htnote-commands-editor-item");
        const index = Array.from(root.current?.querySelectorAll(".htnote-commands-editor-item") ?? []).indexOf(row!);
        if (index >= 0) move(index, event.key === "ArrowUp" ? -1 : 1);
      }
    }}>
    <WidgetHeader icon={<SquareTerminal size={14} />} label={t("widgetTypes.commands")} background={node.attrs.background}
      onBackgroundChange={(background) => updateAttributes({ background })} selectLabel={t("editor.commands.select")}
      onSelect={() => { const position = getPos(); if (position !== undefined) editor.chain().focus().setNodeSelection(position).run(); }}>
      <input data-testid="commands-title" aria-label={t("editor.commands.title")} placeholder={t("editor.commands.title")} value={String(node.attrs.title)} spellCheck={false}
        onChange={(event) => updateAttributes({ title: event.target.value, html: null })}
        onKeyDown={(event) => { if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); root.current?.querySelector<HTMLTextAreaElement>('[data-testid="commands-desc"]')?.focus(); } else navigate(event); }} />
    </WidgetHeader>
    <div className="htnote-commands-editor-items">{items.map((item, index) => <div className="htnote-commands-editor-item" key={index} data-htnote-vars={item.hidden ? "hidden" : undefined}>
      <div className="htnote-commands-editor-actions">
        <button type="button" aria-label={t("editor.commands.up", { index: index + 1 })} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={14} aria-hidden /></button>
        <button type="button" aria-label={t("editor.commands.down", { index: index + 1 })} disabled={index === items.length - 1} onClick={() => move(index, 1)}><ArrowDown size={14} aria-hidden /></button>
        <button type="button" aria-label={t("editor.commands.remove", { index: index + 1 })} onClick={() => remove(index)}><Trash2 size={14} aria-hidden /></button>
        <button type="button" aria-label={t(item.hidden ? "commands.showVariables" : "commands.hideVariables")} aria-pressed={item.hidden} onClick={() => patch(index, { hidden: !item.hidden })}>{item.hidden ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}</button>
      </div>
      <GrowingTextarea data-testid="commands-desc" aria-label={t("editor.commands.description", { index: index + 1 })} placeholder={t("editor.commands.description", { index: index + 1 })} value={item.description} onChange={(event) => patch(index, { description: event.target.value })} onKeyDown={navigate} />
      <GrowingTextarea className="htnote-commands-editor-code" data-testid="commands-code" aria-label={t("editor.commands.code", { index: index + 1 })} placeholder={t("editor.commands.code", { index: index + 1 })} spellCheck={false} value={item.code} onChange={(event) => {
        if (commandVariables(event.target.value).length > 30) { useUiStore.getState().pushToast({ kind: "info", messageKey: "commands.limit" }); return; }
        patch(index, { code: event.target.value });
      }} onKeyDown={navigate} />
      <div className="htnote-commands-editor-vars" hidden={item.hidden}>{commandVariables(item.code).length > 0 && <span>{t("commands.variables")}</span>}{commandVariables(item.code).map((name) => <label key={name}>{name}<input aria-label={name} spellCheck={false} placeholder={name} value={item.defaults[name] ?? ""} onChange={(event) => patch(index, { defaults: { ...item.defaults, [name]: event.target.value } })} onKeyDown={navigate} /></label>)}</div>
    </div>)}</div>
    <button type="button" className="htnote-commands-editor-add" onClick={() => change([...items, emptyCommand()], items.length)}><Plus size={14} aria-hidden />{t("editor.commands.add")}</button>
  </NodeViewWrapper>;
}
