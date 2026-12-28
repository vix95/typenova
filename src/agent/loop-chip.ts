/** The chips in the head of a session while a /loop or a /goal goes on: what goes on, and a menu to see how it goes or to end it. The buttons stay the same ones, so that an open menu stays open. */
import { langText } from "../i18n/language";
import { el } from "../ui/element";
import { ICONS } from "../ui/icons";
import { menuButton } from "../ui/menu-button";
import { goalOf, loopOf } from "./loop-state";
import { clearGoal, clockText, intervalText, stopLoop, tellGoal, tellLoop } from "./session-loops";
import type { Session } from "./session-model";

export interface LoopChips { element: HTMLElement; draw: (session: Session | null) => void }

function chipButton(className: string): HTMLButtonElement {
  const button = el("button", `code-loop-chip ${className}`);
  button.type = "button";
  return button;
}

function fill(button: HTMLButtonElement, icon: "restart" | "check", words: string, tooltip: string): void {
  button.innerHTML = ICONS[icon];
  button.append(el("span", "", words));
  button.dataset.tooltip = tooltip;
  button.setAttribute("aria-label", tooltip);
}

export function createLoopChips(): LoopChips {
  let shown: Session | null = null;
  const element = el("div", "code-loop-chips"), loopButton = chipButton("is-loop"), goalButton = chipButton("is-goal");
  const loopMenu = menuButton(loopButton, "", () => (shown ? [
    { label: langText("Pokaż stan pętli", "Show how the loop goes"), run: () => { if (shown) tellLoop(shown); } },
    { label: langText("Zatrzymaj pętlę", "Stop the loop"), danger: true, run: () => { if (shown) stopLoop(shown); } },
  ] : []));
  const goalMenu = menuButton(goalButton, "", () => (shown ? [
    { label: langText("Pokaż stan celu", "Show how the goal goes"), run: () => { if (shown) tellGoal(shown); } },
    { label: langText("Zdejmij cel", "Take the goal away"), danger: true, run: () => { if (shown) clearGoal(shown); } },
  ] : []));
  element.append(loopMenu, goalMenu);

  const draw = (session: Session | null): void => {
    shown = session;
    const loop = session ? loopOf(session.id) : undefined, goal = session ? goalOf(session.id) : undefined;
    loopMenu.hidden = !loop;
    goalMenu.hidden = !goal;
    element.hidden = !loop && !goal;
    if (loop) {
      const when = loop.inRound ? langText("runda trwa", "round going on") : loop.next ? langText(`następna ${clockText(loop.next)}`, `next ${clockText(loop.next)}`) : langText("po obecnej pracy", "after the work now");
      fill(loopButton, "restart", `${langText("Pętla", "Loop")} · ${when}`, langText(`Pętla ${intervalText(loop.every)}: ${loop.prompt}. Rundy: ${loop.rounds}. Kliknij, aby zobaczyć stan albo ją zatrzymać.`, `A loop ${intervalText(loop.every)}: ${loop.prompt}. Rounds: ${loop.rounds}. Click to see how it goes or to stop it.`));
      loopMenu.querySelector(".pop-menu")!.setAttribute("aria-label", langText("Polecenia pętli", "Commands of the loop"));
    }
    if (goal) {
      fill(goalButton, "check", `${langText("Cel", "Goal")} · ${langText(`tury: ${goal.turns}`, `turns: ${goal.turns}`)}`, langText(`Cel: ${goal.condition}. Kliknij, aby zobaczyć stan albo go zdjąć.`, `Goal: ${goal.condition}. Click to see how it goes or to take it away.`));
      goalMenu.querySelector(".pop-menu")!.setAttribute("aria-label", langText("Polecenia celu", "Commands of the goal"));
    }
  };
  return { element, draw };
}
