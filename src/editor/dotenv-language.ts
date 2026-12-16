/** Colours for files of settings in the form `KEY=value` (.env, .env.template, .env.local ...): keys, values, references and comments, the comments in green. */
import { LanguageDescription, LanguageSupport, StreamLanguage, type StreamParser } from "@codemirror/language";
import { Tag, tags } from "@lezer/highlight";

/** A comment of such a file: green (`--syn-comment`), where comments of code stay quiet. */
export const dotenvComment = Tag.define(tags.comment);
/** `${NAME}` and `$NAME` in a value, a reference to another setting. */
export const dotenvReference = Tag.define(tags.variableName);

interface State { inValue: boolean }

export const dotenvParser: StreamParser<State> = {
  name: "dotenv",
  startState: () => ({ inValue: false }),
  token(stream, state) {
    if (stream.sol()) state.inValue = false;
    const spaceBefore = stream.pos === 0 || /\s/.test(stream.string[stream.pos - 1]);
    if (stream.eatSpace()) return null;
    // A comment: a line that starts with #, or # after a space in a value.
    if (stream.peek() === "#" && (!state.inValue || spaceBefore)) { stream.skipToEnd(); return "dotenvComment"; }
    if (!state.inValue) {
      if (stream.match(/^export(?=\s)/)) return "keyword";
      if (stream.match(/^[A-Za-z_][\w.-]*/)) return "def";
      if (stream.eat("=") || stream.eat(":")) { state.inValue = true; return "operator"; }
      stream.next();
      return null;
    }
    if (stream.match(/^\$\{[^}]*\}?/) || stream.match(/^\$[A-Za-z_]\w*/)) return "dotenvReference";
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'[^']*'?/) || stream.match(/^`[^`]*`?/)) return "string";
    if (stream.match(/^[^\s#$"'`]+/)) return "string";
    stream.next();
    return "string";
  },
  tokenTable: { dotenvComment, dotenvReference },
};

/** Chosen by `highlightFilename`, which names these files `file.env`. */
export const dotenvDescription = LanguageDescription.of({
  name: "Environment settings",
  extensions: ["env"],
  load: async () => new LanguageSupport(StreamLanguage.define(dotenvParser)),
});
