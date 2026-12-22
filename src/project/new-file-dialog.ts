/** The "New file" dialog of the project tree: the name, checked before the file is made, and for a note the template it begins with. */
import { exists, writeTextFile } from "@tauri-apps/plugin-fs";
import { join } from "@tauri-apps/api/path";
import { $ } from "../app/dom";
import { isEditableTextFile, isMarkdownPath } from "../filesystem/path-utils";
import { langText } from "../i18n/language";
import { selectBaseName } from "../ui/name-dialog";
import { showToast } from "../ui/toast";
import { chooseForFolder, templatesFor, textFromTemplate } from "./note-templates";
import { projectRootFor } from "./project-roots";
import { isFilesystemScopeError } from "./project-tree-ops";

export interface CreatedFile { path: string; text: string; caret: number }

/** Fills the choice of templates of the dialog. It is there only for a note, and only when the project has templates. */
function offerTemplates(folder: string, input: HTMLInputElement): { content: (name: string) => Promise<{ text: string; caret: number }>; end: () => void } {
  const box = $("newProjectFileTemplates"), select = $<HTMLSelectElement>("newProjectFileTemplate"), always = $<HTMLInputElement>("newProjectFileTemplateAlways");
  let some = false, before = "";
  box.hidden = true;
  const show = (): void => { box.hidden = !some || !isMarkdownPath(input.value.trim()); };
  const mark = (): void => { always.checked = select.value === before; };
  void templatesFor(folder).then(({ names, chosen }) => {
    before = chosen;
    select.replaceChildren(new Option(langText("Pusta notatka", "An empty note"), ""), ...names.map(name => new Option(name.replace(/\.[^.]+$/, ""), name)));
    select.value = chosen;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    some = names.length > 0;
    show();
  });
  input.addEventListener("input", show);
  select.addEventListener("change", mark);
  return {
    async content(name) {
      if (box.hidden) return { text: "", caret: 0 };
      if (always.checked !== (select.value === before)) await chooseForFolder(folder, always.checked ? select.value : "");
      return select.value ? textFromTemplate(select.value, folder, name) : { text: "", caret: 0 };
    },
    end() { input.removeEventListener("input", show); select.removeEventListener("change", mark); },
  };
}

/** Makes a file in the folder, empty or from a template, and says what it holds and where the caret goes; null when it was not made. */
export async function promptAndCreateProjectFile(directoryPath: string): Promise<CreatedFile | null> {
  if (!directoryPath || !projectRootFor(directoryPath)) {
    showToast(langText("Folder docelowy musi znajdować się w otwartym projekcie.", "The destination folder must be inside the open project."));
    return null;
  }
  const dialog = $("newProjectFileDialog") as HTMLDialogElement;
  const form = $("newProjectFileForm") as HTMLFormElement;
  const input = $("newProjectFileName") as HTMLInputElement;
  const location = $("newProjectFileLocation") as HTMLElement;
  const errorMessage = $("newProjectFileError") as HTMLElement;
  const cancel = $("newProjectFileCancel") as HTMLButtonElement;
  const createButton = $("newProjectFileCreate") as HTMLButtonElement;
  input.value = "Untitled.md";
  input.removeAttribute("aria-invalid");
  errorMessage.hidden = true;
  errorMessage.textContent = "";
  location.textContent = `${langText("Folder docelowy:", "Destination folder:")} ${directoryPath}`;
  createButton.disabled = false;
  let created: CreatedFile | null = null;
  const template = offerTemplates(directoryPath, input);

  return await new Promise<CreatedFile | null>(resolve => {
    let busy = false;
    const showValidation = (message: string) => {
      errorMessage.textContent = message;
      errorMessage.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.focus(); selectBaseName(input);
    };
    const cleanup = () => {
      form.removeEventListener("submit", onSubmit);
      cancel.removeEventListener("click", onCancel);
      dialog.removeEventListener("close", onClose);
      template.end();
    };
    const onClose = () => { cleanup(); resolve(created); };
    const onCancel = () => dialog.close("cancel");
    const onSubmit = async (event: SubmitEvent) => {
      event.preventDefault();
      if (busy) return;
      const name = input.value.trim();
      const invalidWindowsName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i.test(name);
      if (!name || name === "." || name === ".." || name.length > 255 || /[<>:"\/\\|?*\u0000-\u001f]/.test(name) || /[ .]$/.test(name) || invalidWindowsName) {
        showValidation(langText("Podaj prawidłową nazwę pliku. Nie używaj separatorów ścieżki ani znaków <> : \" / \\ | ? *. ", "Enter a valid filename. Do not use path separators or the characters <> : \" / \\ | ? *. "));
        return;
      }
      if (!isEditableTextFile(name)) {
        showValidation(langText("Podaj rozszerzenie pliku tekstowego obsługiwane przez TypeNova (np. .md, .txt, .ts).", "Use a text-file extension supported by TypeNova (for example .md, .txt, .ts)."));
        return;
      }
      busy = true; createButton.disabled = true; input.removeAttribute("aria-invalid"); errorMessage.hidden = true;
      try {
        if (!projectRootFor(directoryPath)) throw new Error(langText("Folder docelowy znajduje się poza projektem.", "The destination folder is outside the project."));
        if (!await exists(directoryPath)) throw new Error(langText("Folder docelowy już nie istnieje.", "The destination folder no longer exists."));
        const candidate = await join(directoryPath, name);
        if (!projectRootFor(candidate)) throw new Error(langText("Ścieżka pliku wychodzi poza projekt.", "The file path escapes the project folder."));
        if (await exists(candidate)) {
          showValidation(langText("Plik o tej nazwie już istnieje. Wybierz inną nazwę.", "A file with that name already exists. Choose another name."));
          return;
        }
        const content = await template.content(name);
        await writeTextFile(candidate, content.text);
        created = { path: candidate, ...content };
        dialog.close("created");
      } catch (cause) {
        const message = isFilesystemScopeError(cause)
          ? langText("Brak dostępu do folderu projektu. Otwórz folder projektu ponownie, aby przywrócić uprawnienia.", "Project folder access is unavailable. Reopen the project folder to restore permissions.")
          : `${langText("Nie udało się utworzyć pliku", "Could not create file")}: ${String(cause)}`;
        showValidation(message);
      } finally {
        busy = false;
        if (dialog.open) createButton.disabled = false;
      }
    };
    form.addEventListener("submit", onSubmit);
    cancel.addEventListener("click", onCancel);
    dialog.addEventListener("close", onClose);
    dialog.showModal();
    requestAnimationFrame(() => { input.focus(); selectBaseName(input); });
  });
}
