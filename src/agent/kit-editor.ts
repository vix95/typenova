/** The window in which an agent file is written, over the window of the agent files: its text in a field, saved in the encoding and line endings it had. */
import { syncOpenDocument } from "../documents/external-reload";
import { loadTextFile, saveTextFile } from "../filesystem/text-io";
import { langText } from "../i18n/language";
import { appConfirm } from "../ui/dialogs";
import { el, textButton } from "../ui/element";

export interface KitText {
  /** What the file is and its name, as the title of the window ("Instruction: My Agent"). */
  title: string;
  path: string;
}

/** Resolves true when the text was saved, false when the window was closed without saving. */
export async function editKitText(file: KitText): Promise<boolean> {
  const loaded = await loadTextFile(file.path);
  const dialog = el("dialog", "code-kit-editor"), content = el("div", "dialog-content"), title = el("div", "dialog-title", file.title), where = el("p", "code-kit-editor-path", file.path);
  const field = el("textarea", "code-kit-editor-text"), error = el("p", "code-kit-editor-error"), actions = el("div", "dialog-actions");
  title.id = "codeKitEditorTitle";
  dialog.dataset.ownSave = "";
  dialog.setAttribute("aria-labelledby", title.id);
  field.value = loaded.text;
  field.spellcheck = false;
  field.setAttribute("aria-label", langText(`Treść: ${file.title}`, `Text: ${file.title}`));
  error.setAttribute("role", "alert");
  error.hidden = true;
  return new Promise(resolve => {
    let busy = false;
    const finish = (saved: boolean): void => { dialog.close(); dialog.remove(); resolve(saved); };
    const save = async (): Promise<void> => {
      if (busy) return;
      busy = true;
      try { await saveTextFile(file.path, field.value, loaded); } catch (problem) { error.textContent = String(problem); error.hidden = false; busy = false; field.focus(); return; }
      // The same file may be open in a tab: it follows the new text, or says so when it has changes of its own.
      void syncOpenDocument(file.path).catch(() => null);
      finish(true);
    };
    const leave = async (): Promise<void> => {
      if (busy) return;
      if (field.value !== loaded.text) {
        busy = true;
        const discard = await appConfirm(langText("Odrzucić zmiany w tym pliku?", "Discard the changes of this file?"), { confirmLabel: langText("Odrzuć", "Discard"), primaryAction: "cancel" });
        busy = false;
        if (!discard) { field.focus(); return; }
      }
      finish(false);
    };
    actions.append(textButton("", langText("Anuluj", "Cancel"), () => void leave()), textButton("primary", langText("Zapisz", "Save"), () => void save()));
    dialog.addEventListener("cancel", event => { event.preventDefault(); void leave(); });
    dialog.addEventListener("keydown", event => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") { event.preventDefault(); event.stopPropagation(); void save(); }
    });
    field.addEventListener("input", () => { error.hidden = true; });
    content.append(title, where, field, error, actions);
    dialog.append(content);
    document.body.append(dialog);
    dialog.showModal();
    field.focus();
    field.setSelectionRange(0, 0);
    field.scrollTop = 0;
  });
}
