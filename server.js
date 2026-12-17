const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const DATA = path.join(ROOT, "data");

const routes = {
  "/": "index.html",
  "/catalog": "catalog.html",
  "/issue": "issue.html",
  "/employees": "employees.html",
  "/about": "about.html",
};

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const readJson = (name) => JSON.parse(fs.readFileSync(path.join(DATA, name), "utf-8"));
const db = {
  tools: readJson("tools.json"),
  employees: readJson("employees.json"),
  issues: readJson("issues.json"),
};

function send(res, status, body, type) {
  res.writeHead(status, { "Content-Type": type });
  res.end(body);
}

function sendJson(res, status, obj) {
  send(res, status, JSON.stringify(obj), types[".json"]);
}

function sendFile(res, file, status = 200) {
  fs.readFile(file, (err, buf) => {
    if (err) return notFound(res);
    send(res, status, buf, types[path.extname(file)] || "application/octet-stream");
  });
}

function notFound(res) {
  sendFile(res, path.join(ROOT, "pages", "404.html"), 404);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      try {
        resolve(JSON.parse(raw || "{}"));
      } catch (e) {
        reject(e);
      }
    });
  });
}

async function api(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/tools") return sendJson(res, 200, db.tools);
  if (req.method === "GET" && url.pathname === "/api/employees") return sendJson(res, 200, db.employees);
  if (req.method === "GET" && url.pathname === "/api/issues") return sendJson(res, 200, db.issues);

  if (req.method === "POST" && url.pathname === "/api/issues") {
    let body;
    try {
      body = await readBody(req);
    } catch {
      return sendJson(res, 400, { error: "Некорректный JSON" });
    }
    const tool = db.tools.find((t) => t.id === body.toolId);
    const emp = db.employees.find((e) => e.id === body.employeeId);
    if (!tool || !emp || !body.dueDate) return sendJson(res, 400, { error: "Не заполнены обязательные поля" });
    if (tool.status !== "available") return sendJson(res, 409, { error: "Инструмент сейчас недоступен" });
    const issue = {
      id: Math.max(0, ...db.issues.map((i) => i.id)) + 1,
      toolId: tool.id,
      employeeId: emp.id,
      issuedAt: new Date().toISOString().slice(0, 10),
      dueDate: body.dueDate,
      returnedAt: null,
    };
    db.issues.push(issue);
    tool.status = "issued";
    return sendJson(res, 201, issue);
  }

  const m = url.pathname.match(/^\/api\/issues\/(\d+)\/return$/);
  if (req.method === "POST" && m) {
    const issue = db.issues.find((i) => i.id === Number(m[1]));
    if (!issue || issue.returnedAt) return sendJson(res, 404, { error: "Выдача не найдена" });
    issue.returnedAt = new Date().toISOString().slice(0, 10);
    db.tools.find((t) => t.id === issue.toolId).status = "available";
    return sendJson(res, 200, issue);
  }

  sendJson(res, 404, { error: "Метод не найден" });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  console.log(new Date().toISOString(), req.method, url.pathname);

  if (url.pathname.startsWith("/api/")) return api(req, res, url);

  const page = routes[url.pathname.replace(/\/$/, "") || "/"];
  if (page) return sendFile(res, path.join(ROOT, "pages", page));

  const file = path.normalize(path.join(ROOT, "public", url.pathname));
  if (file.startsWith(path.join(ROOT, "public")) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    return sendFile(res, file);
  }
  notFound(res);
});

server.listen(PORT, () => console.log(`ToolTrack: http://localhost:${PORT}`));
