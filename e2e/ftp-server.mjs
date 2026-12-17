// A small FTP server for the end-to-end tests: one folder on disk is its root, one user and password, passive mode, machine listings.
// Only what the client of TypeNova asks for is answered; every command that came is kept, so a test can tell what happened.
import net from "node:net";
import tls from "node:tls";
import fs from "node:fs";
import path from "node:path";

/** `tlsFiles`: a key and a certificate (PEM); with them the server offers TLS on its port (AUTH TLS) and encrypts the data too once asked (PROT P). */
export async function startFtpServer({ root, user = "tester", password = "secret", tlsFiles = null }) {
  const context = tlsFiles ? tls.createSecureContext({ key: fs.readFileSync(tlsFiles.key), cert: fs.readFileSync(tlsFiles.cert) }) : null;
  const commands = [];
  const server = net.createServer(socket => serve(socket));
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));

  function serve(plainSocket) {
    let socket = plainSocket;
    socket.setEncoding("utf8");
    let cwd = "/", named = null, logged = false, passive = null, from = null, offset = 0, buffer = "", privateData = false;
    const reply = text => socket.write(`${text}\r\n`);
    const local = remote => {
      const absolute = path.posix.resolve(cwd, remote || ".");
      const full = path.join(root, ...absolute.split("/").filter(Boolean));
      if (!full.startsWith(path.resolve(root))) throw new Error("outside");
      return { absolute, full };
    };
    const openPassive = () => new Promise(resolve => {
      const listener = net.createServer();
      const ready = new Promise(accepted => listener.once("connection", data => {
        listener.close();
        if (!privateData) return accepted(data);
        const secured = new tls.TLSSocket(data, { isServer: true, secureContext: context });
        secured.once("secure", () => accepted(secured));
        secured.on("error", error => commands.push(`DATA-TLS-ERROR ${error.message}`));
      }));
      listener.listen(0, "127.0.0.1", () => resolve({ port: listener.address().port, ready }));
    });
    const send = async (write) => {
      if (!passive) return reply("425 Use PASV first");
      // The reply comes first: a client encrypting the data waits for it before its handshake.
      const ready = passive.ready; passive = null;
      reply("150 Opening data connection");
      const data = await ready;
      try { await write(data); reply("226 Transfer complete"); } catch (error) { data.destroy(); reply(`451 ${error.message}`); }
    };
    const facts = (name, stat) => `type=${stat.isDirectory() ? "dir" : "file"};size=${stat.size};modify=${stat.mtime.toISOString().replace(/[-:T]/g, "").slice(0, 14)}; ${name}`;
    async function handle(line) {
      const space = line.indexOf(" ");
      const verb = (space < 0 ? line : line.slice(0, space)).toUpperCase(), arg = space < 0 ? "" : line.slice(space + 1);
      commands.push(verb === "PASS" ? "PASS ***" : `${verb}${arg ? ` ${arg}` : ""}`);
      if (verb === "USER") { named = arg; return reply("331 Password please"); }
      if (verb === "PASS") { if (named === user && arg === password) { logged = true; return reply("230 Logged in"); } return reply("530 Login incorrect"); }
      if (verb === "QUIT") { reply("221 Bye"); return socket.end(); }
      if (verb === "AUTH") {
        if (!context) return reply("502 TLS is not offered here");
        reply("234 Going secure");
        plainSocket.removeAllListeners("data");
        socket = new tls.TLSSocket(plainSocket, { isServer: true, secureContext: context });
        socket.setEncoding("utf8");
        socket.on("data", listen);
        socket.on("error", () => {});
        commands.push("TLS");
        return;
      }
      if (verb === "PBSZ") return reply("200 PBSZ=0");
      if (verb === "PROT") { privateData = arg.toUpperCase() === "P"; return reply("200 Protection set"); }
      if (!logged) return reply("530 Please log in");
      try {
        switch (verb) {
          case "SYST": return reply("215 UNIX Type: L8");
          case "FEAT": return reply("211-Features:\r\n MLSD\r\n SIZE\r\n REST STREAM\r\n211 End");
          case "OPTS": case "NOOP": case "TYPE": return reply("200 OK");
          case "PWD": return reply(`257 "${cwd}" is the current folder`);
          case "CWD": { const { absolute, full } = local(arg); if (!fs.statSync(full).isDirectory()) throw new Error("not a folder"); cwd = absolute; return reply("250 OK"); }
          case "CDUP": cwd = path.posix.dirname(cwd); return reply("250 OK");
          case "PASV": { passive = await openPassive(); return reply(`227 Entering Passive Mode (127,0,0,1,${passive.port >> 8},${passive.port & 255})`); }
          case "EPSV": { passive = await openPassive(); return reply(`229 Entering Extended Passive Mode (|||${passive.port}|)`); }
          case "MLSD": case "LIST": {
            const { full } = local(arg && !arg.startsWith("-") ? arg : ".");
            const lines = fs.readdirSync(full).map(name => facts(name, fs.statSync(path.join(full, name))));
            return send(data => new Promise(resolve => data.end(lines.map(text => `${text}\r\n`).join(""), resolve)));
          }
          case "SIZE": return reply(`213 ${fs.statSync(local(arg).full).size}`);
          case "REST": offset = Number(arg) || 0; return reply(`350 Restarting at ${offset}`);
          case "RETR": {
            const { full } = local(arg); const start = offset; offset = 0;
            if (!fs.statSync(full).isFile()) throw new Error("not a file");
            return send(data => new Promise((resolve, reject) => fs.createReadStream(full, { start }).on("error", reject).pipe(data).on("finish", resolve)));
          }
          case "STOR": case "APPE": {
            const { full } = local(arg);
            return send(data => new Promise((resolve, reject) => data.pipe(fs.createWriteStream(full, { flags: verb === "APPE" ? "a" : "w" })).on("error", reject).on("finish", resolve)));
          }
          case "DELE": fs.unlinkSync(local(arg).full); return reply("250 Deleted");
          case "MKD": { const { absolute, full } = local(arg); fs.mkdirSync(full); return reply(`257 "${absolute}" created`); }
          case "RMD": fs.rmdirSync(local(arg).full); return reply("250 Removed");
          case "RNFR": from = local(arg).full; fs.statSync(from); return reply("350 Ready");
          case "RNTO": fs.renameSync(from, local(arg).full); from = null; return reply("250 Renamed");
          case "ABOR": return reply("226 Aborted");
          default: return reply("502 Not implemented");
        }
      } catch (error) { return reply(`550 ${error.message}`); }
    }
    let queue = Promise.resolve();
    function listen(chunk) {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf("\r\n")) >= 0) { const line = buffer.slice(0, end); buffer = buffer.slice(end + 2); queue = queue.then(() => handle(line)); }
    }
    socket.on("data", listen);
    socket.on("error", () => {});
    reply("220 The test server is ready");
  }

  return { port: server.address().port, commands, stop: () => new Promise(resolve => server.close(resolve)) };
}
