/** "What's new": the last five versions, each with the day of its release and a few general words (no details: this is a glance, the changelog has the rest). The newest comes first. No DOM. */

export interface NewsEntry {
  version: string;
  /** The day of the release, `YYYY-MM-DD`. */
  date: string;
  pl: string;
  en: string;
}

/** The entries shown; add the new version at the top and the list keeps the last five. */
const ENTRIES: readonly NewsEntry[] = [
  { version: "0.5.232", date: "2026-12-28", pl: "Wysiłek: płynąca tęcza na najwyższym poziomie, suwak bez ramki i ciemnych kropek.", en: "Effort: a flowing rainbow at the greatest level, a slider without a border or dark dots." },
  { version: "0.5.231", date: "2026-12-28", pl: "Wysiłek jako suwak Szybciej–Mądrzej i ulubione modele zawsze na górze.", en: "Effort as a Faster–Smarter slider, and favourite models always on top." },
  { version: "0.5.230", date: "2026-12-28", pl: "Strona Mój zespół, wysiłek jako słupki, własne foldery modeli i nowa ikona.", en: "A My team page, effort as bars, folders of models of your own and a new icon." },
  { version: "0.5.229", date: "2026-12-28", pl: "Kod: rozmowa członka zespołu podpisana jego pogrubionym imieniem.", en: "Code: the conversation of a team member is signed with its name in bold." },
  { version: "0.5.228", date: "2026-12-28", pl: "Kod: Mój zespół, własny zespół agentów z rolami, modelami i przepływem pracy.", en: "Code: My team, your own team of agents with roles, models and a flow of work." },
  { version: "0.5.227", date: "2026-12-28", pl: "Kod: agent czyta PDF z każdym modelem i sam robi zrzuty ekranu.", en: "Code: the agent reads PDF files with every model and takes screenshots." },
  { version: "0.5.226", date: "2026-12-28", pl: "Czat: rozmowa z dowolnym modelem, w chmurze albo lokalnym, obok strony Kod.", en: "Chat: a conversation with any model, in the cloud or local, next to the Code page." },
  { version: "0.5.225", date: "2026-12-28", pl: "Kod: modele lokalne z Hugging Face uruchamiane przez TypeNova, bez innych programów.", en: "Code: local models from Hugging Face run by TypeNova, without other programs." },
  { version: "0.5.224", date: "2026-12-28", pl: "Kod: modele OpenAI, OpenRouter, Mistral, Groq, Bedrock i lokalne oraz dziennik aktywności.", en: "Code: OpenAI, OpenRouter, Mistral, Groq, Bedrock and local models, and an activity log." },
  { version: "0.5.223", date: "2026-12-28", pl: "Kod: cel, do którego agent pracuje sam, i polecenia powtarzane w pętli.", en: "Code: a goal the agent works toward by itself, and prompts repeated in a loop." },
  { version: "0.5.222", date: "2026-12-28", pl: "Kod: zadania przez #, pytania po kolei, dyktowanie i widok kontekstu.", en: "Code: tasks with #, questions one at a time, dictation and a view of the context." },
  { version: "0.5.221", date: "2026-12-28", pl: "Pliki agenta edytujesz w oknie, bez przechodzenia do edytora.", en: "Agent files are edited in a window, without going to the editor." },
  { version: "0.5.220", date: "2026-12-27", pl: "Kod: tryb Całkowicie bez pytania, pyta tylko o szkodę dla systemu.", en: "Code: a Fully without asking mode that asks only about harm to the system." },
  { version: "0.5.219", date: "2026-12-27", pl: "Globalne pliki agenta zostają w TypeNova, nie w repozytoriach.", en: "The global agent files stay in TypeNova, not in repositories." },
  { version: "0.5.218", date: "2026-12-23", pl: "Tagi, zamiana w projekcie, szablony, DOCX, szybka notatka, przypisy i szukanie w PDF.", en: "Tags, replace in the project, templates, DOCX, a quick note, footnotes, search in PDFs." },
  { version: "0.5.217", date: "2026-12-22", pl: "Przyciski slajdów i trybu incognito w pasku stanu, czytelne skróty.", en: "Buttons for slides and the incognito mode in the status bar, readable shortcuts." },
  { version: "0.5.216", date: "2026-12-22", pl: "Usunięte notatki, pliki i foldery trafiają do kosza.", en: "Deleted notes, files and folders go to the trash." },
  { version: "0.5.215", date: "2026-12-22", pl: "Usuwanie notatek z kalendarza; start zawsze z jednym terminalem.", en: "Notes deleted from the calendar; the start always with one terminal." },
  { version: "0.5.214", date: "2026-12-22", pl: "Dyktowanie: mówisz, a program pisze, bez wysyłania dźwięku.", en: "Dictation: you speak and the program writes, without sending the sound." },
  { version: "0.5.213", date: "2026-12-22", pl: "Dziennik, terminy w notatkach, slajdy, cel słów, porównanie plików, własne fragmenty.", en: "Journal, dated tasks in notes, slides, a goal of words, file comparison, own snippets." },
  { version: "0.5.212", date: "2026-12-21", pl: "Odnośnik do innego pliku otwiera go w karcie zamiast uruchamiać program na nowo.", en: "A link to another file opens it in a tab instead of starting the program again." },
  { version: "0.5.211", date: "2026-12-21", pl: "Prawy klik nie otwiera już menu przeglądarki; poprawione pola wyboru.", en: "A right click no longer opens the browser menu; tidier tick boxes." },
  { version: "0.5.210", date: "2026-12-21", pl: "Opcja zawijania długich wierszy w blokach kodu.", en: "An option to wrap the long lines of code blocks." },
  { version: "0.5.209", date: "2026-12-21", pl: "Okno Git nie zatrzymuje się na plikach binarnych i bardzo dużych.", en: "The Git window no longer stops on binary or huge files." },
  { version: "0.5.208", date: "2026-12-21", pl: "Tryb incognito ukrywa wybrane projekty i pliki.", en: "The incognito mode hides the chosen projects and files." },
  { version: "0.5.207", date: "2026-12-21", pl: "Okno Git do przeglądu zmian, z commitem zaznaczonych plików.", en: "A Git window for reviewing changes, with a commit of the ticked files." },
  { version: "0.5.206", date: "2026-12-18", pl: "Nowe obrazki w opisie programu i drobna poprawka czatu.", en: "New pictures in the description of the program and a small fix of the chat." },
  { version: "0.5.205", date: "2026-12-17", pl: "Podgląd i książka otwierają nawet ogromne notatki w ułamku sekundy.", en: "The page and the book open even huge notes in a fraction of a second." },
  { version: "0.5.204", date: "2026-12-17", pl: "Udostępnianie folderu w sieci Wi-Fi i LAN jako serwer FTP.", en: "Share a folder in the Wi-Fi and LAN network as an FTP server." },
  { version: "0.5.203", date: "2026-12-17", pl: "Eksport konfiguracji, ustawienia i zadania w wybranym pliku, szybsza książka.", en: "The whole configuration to a file, tasks in a chosen file, a faster book." },
  { version: "0.5.202", date: "2026-12-17", pl: "Serwery FTP i FTPS: pliki z obu stron, przesyłanie z kolejką i edycja plików na serwerze.", en: "FTP and FTPS servers: both sides, a transfer queue, and files edited on the server." },
  { version: "0.5.201", date: "2026-12-17", pl: "Czytanie jak książka, z numerami stron i szukaniem. Akcent wszędzie w wybranym kolorze.", en: "Read as a book, with page numbers and search. The chosen accent colour everywhere." },
  { version: "0.5.200", date: "2026-12-17", pl: "Tryb Podgląd: sama gotowa treść dokumentu. Kod: sesja nie blokuje się po przerwaniu.", en: "The Read mode: the finished text alone. Code: a session no longer gets stuck." },
  { version: "0.5.199", date: "2026-12-17", pl: "Pliki agenta: skille z folderu skills i instrukcje podfolderów włączasz dla projektu.", en: "Agent files: skills in a skills folder and folder instructions are turned on per project." },
  { version: "0.5.198", date: "2026-12-17", pl: "Pliki agenta: tylko instrukcje i skille, także z folderu skills i z podfolderów.", en: "Agent files: only instructions and skills, also from a skills folder and subfolders." },
  { version: "0.5.197", date: "2026-12-17", pl: "Notatniki: kółko myszy nad kodem komórki przewija cały notatnik.", en: "Notebooks: the mouse wheel over the code of a cell scrolls the whole notebook." },
  { version: "0.5.196", date: "2026-12-17", pl: "Pliki agenta: lista plików projektu i przenoszenie dopiero po zgodzie, z paskiem.", en: "Agent files: the project's files are listed and move only after you agree, with a bar." },
  { version: "0.5.195", date: "2026-12-16", pl: "Notatniki Jupyter z uruchamianiem kodu, wynikami pod komórkami i środowiskami Pythona.", en: "Jupyter notebooks that run code, with outputs under the cells and Python environments." },
  { version: "0.5.194", date: "2026-12-16", pl: "Szybsza mapa powiązań z wnioskami, podgląd w każdej grupie edytora i ikony w kartach.", en: "A faster map of links with insights, a preview in each editor group and icons on tabs." },
  { version: "0.5.193", date: "2026-12-16", pl: "Kod: własne instrukcje i umiejętności w każdym projekcie, w repozytorium albo poza nim.", en: "Code: your own instructions and skills in every project, in the repository or outside it." },
  { version: "0.5.192", date: "2026-12-15", pl: "Kod: powrót do ostatniej rozmowy z Claude w terminalu jednym kliknięciem.", en: "Code: back to the last conversation with Claude in the terminal with one click." },
  { version: "0.5.191", date: "2026-12-14", pl: "Kod: Claude w terminalu jednym kliknięciem, także z abonamentem.", en: "Code: Claude in the terminal with one click, also with a subscription." },
  { version: "0.5.190", date: "2026-12-14", pl: "Kod: serwery MCP, hooki i osobna kopia repozytorium dla sesji.", en: "Code: MCP servers, hooks and a copy of the repository for a session." },
  { version: "0.5.189", date: "2026-12-14", pl: "Kod: agent Claude, który pracuje w Twoim projekcie, z Twoim kluczem API.", en: "Code: a Claude agent that works in your project, with your own API key." },
  { version: "0.5.188", date: "2026-12-14", pl: "Folder można dodać także z menu nad drzewem plików.", en: "A folder can be added from the menu above the file tree too." },
  { version: "0.5.187", date: "2026-12-14", pl: "Każdy terminal ma własną historię poleceń pod strzałkami, a pasek przewijania jest jeden.", en: "Every terminal has its own commands under the arrows, and there is one scroll bar." },
  { version: "0.5.186", date: "2026-12-14", pl: "Terminale na pełnym ekranie, do czterech obok siebie, i nic nie jest już ucinane.", en: "Terminals on the full screen, up to four side by side, and nothing is cut off." },
  { version: "0.5.185", date: "2026-12-14", pl: "Mapa dokumentu pokazuje całość także w bardzo długich plikach.", en: "The map of the document shows all of it, also in very long files." },
  { version: "0.5.184", date: "2026-12-14", pl: "Świeższy wygląd, prawdziwie ciemny motyw, mapa dokumentu i ikony plików w drzewie.", en: "A fresher look, a really dark theme, a map of the document and icons in the file tree." },
  { version: "0.5.183", date: "2026-12-13", pl: "Start z najważniejszym na wierzchu, szukanie po znaczeniu i tablica zadań.", en: "A start page with what matters, search by meaning and a board of tasks." },
  { version: "0.5.182", date: "2026-12-13", pl: "Nowy interfejs: jeden pasek, trzy widoki, jedno szukanie i spokojny wygląd.", en: "A new interface: one bar, three views, one search and a calm look." },
  { version: "0.5.181", date: "2026-12-13", pl: "Terminal pamięta ekran, folder i polecenia, a jeden klik otwiera plik do podglądu.", en: "The terminal remembers its screen and commands, and one click previews a file." },
  { version: "0.5.180", date: "2026-12-13", pl: "Nowy układ okna: pionowy pasek widoków, własny pasek tytułu i gałąź na dole.", en: "A new window layout: a vertical bar of views, its own title bar, the branch below." },
  { version: "0.5.179", date: "2026-12-12", pl: "Pisarz: działa kopiowanie i uruchamianie kodu, a puste linie mają więcej miejsca.", en: "Writer: copying and running code works, and empty lines have more room." },
  { version: "0.5.178", date: "2026-12-12", pl: "Przyciski z dodatkowymi opcjami mają trzy kropki w pionie.", en: "The buttons with more options have three vertical dots." },
  { version: "0.5.177", date: "2026-12-12", pl: "Foldery projektu w drzewie mogą mieć własne aliasy.", en: "The project folders in the tree can have aliases of your own." },
  { version: "0.5.176", date: "2026-12-07", pl: "Rozmiar obrazków, notatki wewnątrz notatek i kolorowe bloki z ikoną i tytułem.", en: "Image sizes, notes inside notes, and coloured boxes with an icon and a title." },
  { version: "0.5.174", date: "2026-12-03", pl: "Ładniejszy i szybszy graf oraz drzewo sekcji, kolory według poziomu.", en: "A nicer and faster section graph and tree, coloured by level." },
  { version: "0.5.173", date: "2026-12-03", pl: "Tabele na całe okno i stabilne drzewo projektu bez skakania.", en: "Tables at full size, and a steady project tree that no longer jumps." },
  { version: "0.5.172", date: "2026-11-29", pl: "Płynniejszy Writer w długich dokumentach i drobne poprawki.", en: "A smoother Writer in long documents, and small fixes." },
  { version: "0.5.171", date: "2026-11-29", pl: "Wszystkie dokumenty można zamknąć, a podgląd przewija się płynnie.", en: "All documents can be closed, and the preview scrolls smoothly." },
  { version: "0.5.170", date: "2026-11-28", pl: "Kolejność folderów projektu można zmieniać przeciąganiem.", en: "The order of the project folders can be changed by dragging." },
  { version: "0.5.169", date: "2026-11-28", pl: "Okno od razu otwiera się w zapamiętanym miejscu i rozmiarze.", en: "The window opens right away in its remembered place and size." },
  { version: "0.5.168", date: "2026-11-25", pl: "Pliki TypeNova ukryte w drzewie projektu i Nowości po aktualizacji.", en: "TypeNova's files hidden in the project tree, and What's new after an update." },
  { version: "0.5.167", date: "2026-11-25", pl: "Powiadomienie o nowej wersji w rogu okna i częstsze sprawdzanie.", en: "A notice of a new version at the corner of the window, and more frequent checks." },
  { version: "0.5.166", date: "2026-11-25", pl: "Nowości w dużym oknie z datami i wyraźniejsze sprawdzanie aktualizacji.", en: "A large What's new window with dates, and a clearer update check." },
  { version: "0.5.165", date: "2026-11-25", pl: "Automatyczne aktualizacje: nowe wersje instalują się po potwierdzeniu.", en: "Automatic updates: new versions install after you confirm." },
  { version: "0.5.164", date: "2026-11-25", pl: "Czytelniejszy graf gałęzi w oknie Git.", en: "A clearer branch graph in the Git window." },
  { version: "0.5.163", date: "2026-11-25", pl: "Poprawki zapamiętywania rozmiaru okna.", en: "Fixes for remembering the window size." },
  { version: "0.5.162", date: "2026-11-25", pl: "Okno pamięta tryb, rozmiar i położenie.", en: "The window remembers its mode, size and position." },
  { version: "0.5.161", date: "2026-11-25", pl: "Nowości: krótki przegląd zmian w programie.", en: "What's new: a short glance at the changes of the program." },
];

export const NEWS_LIMIT = 5;

/** The entries to show: at most `NEWS_LIMIT`, the newest first. */
export function recentNews(entries: readonly NewsEntry[] = ENTRIES): NewsEntry[] {
  const number = (version: string): number[] => version.split(".").map(part => Number.parseInt(part, 10) || 0);
  const newer = (a: NewsEntry, b: NewsEntry): number => {
    const x = number(a.version), y = number(b.version);
    for (let index = 0; index < Math.max(x.length, y.length); index++) if ((x[index] ?? 0) !== (y[index] ?? 0)) return (y[index] ?? 0) - (x[index] ?? 0);
    return 0;
  };
  return [...entries].sort(newer).slice(0, NEWS_LIMIT);
}

/** A release day (`YYYY-MM-DD`) written out in the language ("25 listopada 2026", "25 Nov 2026"); anything else is returned unchanged. */
export function formatNewsDate(date: string, language: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(day.getTime()) || day.getUTCDate() !== Number(match[3])) return date;
  const polish = language.startsWith("pl");
  return new Intl.DateTimeFormat(polish ? "pl-PL" : "en-GB", { day: "numeric", month: polish ? "long" : "short", year: "numeric", timeZone: "UTC" }).format(day);
}

/** Whether "What's new" should open by itself: the program was started in a version other than the one it last showed. With nothing stored it counts only when the program had been used here before (an update from a version that did not remember), never on the first start of a fresh install. */
export function shouldShowAfterUpdate(seenVersion: string | null, currentVersion: string, earlierSession: boolean): boolean {
  if (seenVersion === currentVersion) return false;
  return seenVersion !== null || earlierSession;
}
