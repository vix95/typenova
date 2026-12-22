/** A Markdown document as slides: a line `---` between empty lines divides them; a document without such lines gets a slide for each heading of the first two levels. The front matter is not a slide; code blocks are never divided. Pure, no DOM. */

const RULE = /^\s{0,3}-{3,}\s*$/;
const HEADING = /^\s{0,3}#{1,2}\s/;

/** The text of each slide, without empty ones. */
export function splitSlides(text: string): string[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  let start = 0;
  // The front matter: `---` on the first line, to the next `---`.
  if (/^---\s*$/.test(lines[0] ?? "")) { const end = lines.findIndex((line, index) => index > 0 && /^(---|\.\.\.)\s*$/.test(line)); if (end > 0) start = end + 1; }
  const body = lines.slice(start);
  const inCode: boolean[] = [];
  let fence = "";
  for (const line of body) {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    const opens = !!mark && (!fence || mark[0] === fence[0] && mark.length >= fence.length);
    inCode.push(!!fence || opens);
    if (opens) fence = fence ? "" : mark!;
  }
  const isRule = (index: number): boolean => !inCode[index] && RULE.test(body[index]) && (index === 0 || !body[index - 1].trim());
  const byRules = body.some((_, index) => isRule(index));
  const slides: string[][] = [[]];
  body.forEach((line, index) => {
    if (byRules ? isRule(index) : !inCode[index] && HEADING.test(line) && slides.at(-1)!.some(item => item.trim())) { slides.push(byRules ? [] : [line]); return; }
    slides.at(-1)!.push(line);
  });
  return slides.map(slide => slide.join("\n").trim()).filter(Boolean);
}
