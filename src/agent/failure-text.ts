/** What went wrong with a request of the agent, in words for the person. */
import { AiFailure } from "../ai/ai-client";
import { langText } from "../i18n/language";

export function failureText(error: unknown): string {
  if (!(error instanceof AiFailure)) return `${langText("Nie udało się", "It did not work")}: ${error instanceof Error ? error.message : String(error)}`;
  const detail = error.message ? ` (${error.message})` : "";
  switch (error.kind) {
    case "no_key": return langText("Brakuje klucza API Claude. Dodaj go w opcjach asystenta.", "There is no Claude API key. Add it in the options of the assistant.");
    case "auth": return langText("Klucz API został odrzucony. Sprawdź go w opcjach asystenta.", "The API key was rejected. Check it in the options of the assistant.");
    case "permission": return langText(`Ten klucz API nie ma dostępu do wybranego modelu${detail}.`, `This API key has no access to the chosen model${detail}.`);
    case "rate_limit": return langText("Przekroczono limit zapytań tego klucza. Poczekaj chwilę i spróbuj ponownie.", "The rate limit of this key was reached. Wait a moment and try again.");
    case "quota": return langText("Na koncie API skończyły się środki. Doładuj je w konsoli dostawcy.", "The API account is out of credit. Top it up in the console of the provider.");
    case "model_missing": return langText("Wybrany model nie jest dostępny dla tego klucza. Wybierz inny pod polem wiadomości.", "The chosen model is not available to this key. Choose another under the message field.");
    case "connection": return langText("Utracono połączenie z API Claude. Sprawdź internet i spróbuj ponownie.", "The connection to the Claude API was lost. Check the internet and try again.");
    case "server": return langText("API Claude jest przeciążone. Spróbuj ponownie za kilka minut.", "The Claude API is overloaded. Try again in a few minutes.");
    case "too_large": return langText("Rozmowa z załącznikami jest za duża dla API. Zacznij nową sesję albo załącz mniej obrazów.", "The conversation with its attachments is too large for the API. Begin a new session or attach fewer pictures.");
    case "engine_missing": return langText("Silnik modeli lokalnych nie jest zainstalowany. Zainstaluj go w oknie Modele lokalne.", "The engine of the local models is not installed. Install it in the Local models window.");
    case "engine_model": return langText("Tego modelu nie ma już na tym komputerze. Pobierz go ponownie w oknie Modele lokalne.", "This model is no longer on this computer. Download it again in the Local models window.");
    case "engine_failed": return langText(`Nie udało się uruchomić modelu lokalnego${detail}. Zmniejsz kontekst albo liczbę warstw na karcie graficznej w jego ustawieniach.`, `The local model could not be started${detail}. Lower its context or its layers on the graphics card in its settings.`);
    case "bad_request": return /credit balance/i.test(error.message)
      ? langText("Na koncie API skończyły się środki. Doładuj je w konsoli dostawcy.", "The API account is out of credit. Top it up in the console of the provider.")
      : langText(`API odrzuciło zapytanie${detail}.`, `The API rejected the request${detail}.`);
    default: return `${langText("Błąd API", "API error")}${error.status ? ` ${error.status}` : ""}${detail}.`;
  }
}
