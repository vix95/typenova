# Runs the cells of a notebook for TypeNova, one after another, in one namespace that lives as long as this process.
# Requests come as JSON lines on stdin: {"t": "run", "id": n, "code": "..."} and {"t": "interrupt"}.
# Answers go as JSON lines to a copy of the original stdout; what the code prints, also through the file descriptors
# (a program started with "!" or os.system), is caught and sent as stream messages, so it never breaks the protocol.
import ast
import base64
import io
import json
import os
import queue
import sys
import threading
import traceback
import _thread

PROTOCOL = os.fdopen(os.dup(1), "w", encoding="utf-8", buffering=1)
SEND_LOCK = threading.Lock()
CURRENT = {"id": None}


def send(message):
    line = json.dumps(message, ensure_ascii=False, default=str)
    with SEND_LOCK:
        PROTOCOL.write(line + "\n")
        PROTOCOL.flush()


class Stream(io.TextIOBase):
    """sys.stdout / sys.stderr of the code: every write is a stream message of the running cell."""

    def __init__(self, name):
        self.name = name

    def writable(self):
        return True

    def write(self, text):
        if text:
            send({"t": "stream", "id": CURRENT["id"], "name": self.name, "text": text})
        return len(text)

    def flush(self):
        pass

    def isatty(self):
        return False


def pipe_descriptor(fd, name):
    """Programs started by the code write to the file descriptors 1 and 2: those go to a pipe read here."""
    read, write = os.pipe()
    os.dup2(write, fd)
    os.close(write)

    def pump():
        with os.fdopen(read, "rb", buffering=0) as source:
            while True:
                chunk = source.read(4096)
                if not chunk:
                    break
                send({"t": "stream", "id": CURRENT["id"], "name": name, "text": chunk.decode("utf-8", "replace")})

    threading.Thread(target=pump, daemon=True).start()


# The requests are read from a copy of the input of their own, and the code gets an empty input in its place. On Windows a pipe
# being read by one thread blocks every other call on it (IPython asks whether the input is a terminal when it starts).
REQUEST_INPUT = os.fdopen(os.dup(0), "r", encoding="utf-8")
_empty = os.open(os.devnull, os.O_RDONLY)
os.dup2(_empty, 0)
os.close(_empty)

pipe_descriptor(1, "stdout")
pipe_descriptor(2, "stderr")
sys.stdout = Stream("stdout")
sys.stderr = Stream("stderr")
sys.stdin = io.StringIO("")

REQUESTS = queue.Queue()


def read_requests():
    # Line by line: iterating over the file reads ahead, and an interrupt would wait in its buffer.
    while True:
        line = REQUEST_INPUT.readline()
        if not line:
            break
        try:
            request = json.loads(line)
        except ValueError:
            continue
        if request.get("t") == "interrupt":
            if CURRENT["id"] is not None:
                _thread.interrupt_main()
        else:
            REQUESTS.put(request)
    REQUESTS.put({"t": "quit"})


threading.Thread(target=read_requests, daemon=True).start()

# ---- What an object looks like in the notebook


def mime_bundle(value):
    data = {}
    try:
        bundle = getattr(value, "_repr_mimebundle_", None)
        if callable(bundle):
            produced = bundle()
            if isinstance(produced, tuple):
                produced = produced[0]
            if isinstance(produced, dict):
                data.update(produced)
    except Exception:
        pass
    for mime, method in (("image/png", "_repr_png_"), ("text/html", "_repr_html_"), ("text/markdown", "_repr_markdown_"), ("text/latex", "_repr_latex_")):
        if mime in data:
            continue
        try:
            produce = getattr(value, method, None)
            produced = produce() if callable(produce) else None
        except Exception:
            produced = None
        if produced is None:
            continue
        if isinstance(produced, tuple):
            produced = produced[0]
        if isinstance(produced, bytes):
            produced = base64.b64encode(produced).decode("ascii")
        data[mime] = produced
    if "text/plain" not in data:
        try:
            data["text/plain"] = repr(value)
        except Exception as error:
            data["text/plain"] = "<repr failed: %s>" % error
    return data


def figures_to_images():
    """Without the inline backend of IPython: the figures matplotlib made in the cell become images under it."""
    plt = sys.modules.get("matplotlib.pyplot")
    if plt is None:
        return
    for number in plt.get_fignums():
        figure = plt.figure(number)
        buffer = io.BytesIO()
        figure.savefig(buffer, format="png", bbox_inches="tight")
        send({"t": "display", "id": CURRENT["id"], "data": {"image/png": base64.b64encode(buffer.getvalue()).decode("ascii"), "text/plain": "<Figure>"}})
    plt.close("all")


def display(*values, **_ignored):
    for value in values:
        send({"t": "display", "id": CURRENT["id"], "data": mime_bundle(value)})


# ---- Running with IPython (magics, the inline figures, rich display) when the environment has it

SHELL = None
try:
    from IPython.core.interactiveshell import InteractiveShell
    from IPython.core.displaypub import DisplayPublisher
    from IPython.core.displayhook import DisplayHook

    def encoded(data):
        """Pictures come from IPython as bytes; JSON carries them in base64, as a notebook file does."""
        return {mime: base64.b64encode(value).decode("ascii") if isinstance(value, bytes) else value for mime, value in data.items()}

    class Publisher(DisplayPublisher):
        def publish(self, data, metadata=None, source=None, *, transient=None, update=False, **_rest):
            send({"t": "display", "id": CURRENT["id"], "data": encoded(data)})

        def clear_output(self, wait=False):
            send({"t": "clear", "id": CURRENT["id"], "wait": bool(wait)})

    class Hook(DisplayHook):
        def write_output_prompt(self):
            pass

        def write_format_data(self, format_dict, md_dict=None):
            send({"t": "display", "id": CURRENT["id"], "data": encoded(format_dict), "result": True, "count": self.prompt_count})

        def finish_displayhook(self):
            sys.stdout.flush()

    os.environ.setdefault("MPLBACKEND", "module://matplotlib_inline.backend_inline")
    try:
        import matplotlib_inline  # noqa: F401
    except ImportError:
        os.environ["MPLBACKEND"] = "Agg"
    SHELL = InteractiveShell.instance(display_pub_class=Publisher, displayhook_class=Hook, colors="NoColor")

    def show_traceback(etype, evalue, stb):
        send({"t": "error", "id": CURRENT["id"], "ename": getattr(etype, "__name__", str(etype)), "evalue": str(evalue), "traceback": list(stb)})

    SHELL._showtraceback = show_traceback
    # %matplotlib asks the shell to start the event loop of a window toolkit; figures in a notebook need none (as in Jupyter's own kernel).
    SHELL.enable_gui = lambda gui=None: None

    def figure_png(figure):
        from IPython.core.pylabtools import print_figure
        return print_figure(figure, "png", bbox_inches="tight")

    # A figure is shown as a picture (matplotlib itself is imported only when the code does it).
    SHELL.display_formatter.formatters["image/png"].for_type_by_name("matplotlib.figure", "Figure", figure_png)

    def leftover_figures(*_ignored):
        if os.environ.get("MPLBACKEND") == "Agg":
            figures_to_images()

    SHELL.events.register("post_run_cell", leftover_figures)

    def show_syntax_error(filename=None, **_rest):
        etype, value, _tb = sys.exc_info()
        send({"t": "error", "id": CURRENT["id"], "ename": getattr(etype, "__name__", "SyntaxError"), "evalue": str(value), "traceback": traceback.format_exception_only(etype, value)})

    SHELL.showsyntaxerror = show_syntax_error
except Exception:
    SHELL = None
    os.environ.setdefault("MPLBACKEND", "Agg")

NAMESPACE = {"__name__": "__main__", "display": display}
COUNT = {"value": 0}


def run_plain(code):
    """Without IPython: the cell runs as a module, and the value of a last expression is shown under it."""
    COUNT["value"] += 1
    count = COUNT["value"]
    tree = ast.parse(code, "<cell %d>" % count, "exec")
    last = None
    if tree.body and isinstance(tree.body[-1], ast.Expr):
        last = ast.Expression(tree.body.pop().value)
    exec(compile(tree, "<cell %d>" % count, "exec"), NAMESPACE)
    if last is not None:
        value = eval(compile(last, "<cell %d>" % count, "eval"), NAMESPACE)
        if value is not None:
            NAMESPACE["_"] = value
            send({"t": "display", "id": CURRENT["id"], "data": mime_bundle(value), "result": True, "count": count})
    figures_to_images()
    return count


def report(error):
    lines = traceback.format_exception(type(error), error, error.__traceback__)
    # The frames of this runner say nothing about the code of the cell.
    lines = [line for line in lines if "runner.py" not in line]
    send({"t": "error", "id": CURRENT["id"], "ename": type(error).__name__, "evalue": str(error), "traceback": lines})


send({"t": "ready", "version": sys.version.split()[0], "executable": sys.executable, "ipython": SHELL is not None})

while True:
    request = REQUESTS.get()
    if request.get("t") == "quit":
        break
    if request.get("t") != "run":
        continue
    CURRENT["id"] = request.get("id")
    ok, count = True, None
    try:
        if SHELL is not None:
            result = SHELL.run_cell(request.get("code", ""), store_history=True)
            count = SHELL.execution_count - 1
            ok = result.success
        else:
            count = run_plain(request.get("code", ""))
    except KeyboardInterrupt:
        ok, count = False, count if SHELL is not None else COUNT["value"]
        send({"t": "error", "id": CURRENT["id"], "ename": "KeyboardInterrupt", "evalue": "", "traceback": ["KeyboardInterrupt\n"]})
    except SystemExit:
        ok = False
    except BaseException as error:
        ok, count = False, count if SHELL is not None else COUNT["value"]
        report(error)
    finally:
        try:
            sys.stdout.flush()
        except Exception:
            pass
    send({"t": "done", "id": CURRENT["id"], "count": count, "ok": ok})
    CURRENT["id"] = None
