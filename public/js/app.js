const STATUS = {
  available: "На складе",
  issued: "Выдан",
  repair: "В ремонте",
  calibration: "На поверке",
};

const today = new Date().toISOString().slice(0, 10);
const fmt = (iso) => iso.split("-").reverse().join(".");
const badge = (st, text = STATUS[st]) => `<span class="badge ${st}">${text}</span>`;
const $ = (sel) => document.querySelector(sel);

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

async function loadAll() {
  const [tools, employees, issues] = await Promise.all([
    getJson("/api/tools"),
    getJson("/api/employees"),
    getJson("/api/issues"),
  ]);
  const toolById = Object.fromEntries(tools.map((t) => [t.id, t]));
  const empById = Object.fromEntries(employees.map((e) => [e.id, e]));
  const active = issues.filter((i) => !i.returnedAt);
  return { tools, employees, issues, active, toolById, empById };
}

const shortName = (full) => {
  const [last, first, middle] = full.split(" ");
  return `${last} ${first[0]}. ${middle[0]}.`;
};

function renderHome(db) {
  const overdue = db.active.filter((i) => i.dueDate < today);
  const cards = [
    ["Всего инструмента", db.tools.length, ""],
    ["На складе", db.tools.filter((t) => t.status === "available").length, "ok"],
    ["Выдано", db.active.length, "warn"],
    ["Просрочен возврат", overdue.length, "bad"],
  ];
  $("#kpis").innerHTML = cards
    .map(([l, n, c]) => `<div class="card kpi ${c}"><div class="num">${n}</div><div class="lbl">${l}</div></div>`)
    .join("");

  $("#active-table tbody").innerHTML = db.active
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    .map((i) => {
      const t = db.toolById[i.toolId];
      return `<tr class="${i.dueDate < today ? "overdue" : ""}">
        <td data-label="Инв. №">${t.inv}</td><td data-label="Инструмент">${t.name}</td>
        <td data-label="Сотрудник">${shortName(db.empById[i.employeeId].name)}</td>
        <td data-label="Вернуть до">${fmt(i.dueDate)}</td></tr>`;
    })
    .join("");

  const soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const alerts = [
    ...overdue.map((i) => `${badge("repair", "Просрочено")} ${db.toolById[i.toolId].name} (${shortName(db.empById[i.employeeId].name)})`),
    ...db.tools.filter((t) => t.status === "repair").map((t) => `${badge("repair")} ${t.name} – ${t.inv}`),
    ...db.tools.filter((t) => t.status === "calibration").map((t) => `${badge("calibration")} ${t.name} – ${t.inv}`),
    ...db.tools
      .filter((t) => t.calibrationDue && t.calibrationDue <= soon && t.status !== "calibration")
      .map((t) => `${badge("calibration", "Поверка")} До ${fmt(t.calibrationDue)}: ${t.name}`),
  ];
  $("#alerts").innerHTML = alerts.map((a) => `<li>${a}</li>`).join("") || "<li class='muted'>Замечаний нет</li>";
}

function renderCatalog(db) {
  const cats = [...new Map(db.tools.map((t) => [t.category, t.categoryName]))];
  $("#cat").insertAdjacentHTML("beforeend", cats.map(([v, n]) => `<option value="${v}">${n}</option>`).join(""));
  $("#st").insertAdjacentHTML("beforeend", Object.entries(STATUS).map(([v, n]) => `<option value="${v}">${n}</option>`).join(""));

  const holder = (t) => {
    const i = db.active.find((x) => x.toolId === t.id);
    return i ? `<div class="meta">У сотрудника: ${shortName(db.empById[i.employeeId].name)} до ${fmt(i.dueDate)}</div>` : "";
  };

  const draw = () => {
    const q = $("#q").value.trim().toLowerCase();
    const list = db.tools.filter(
      (t) =>
        (!q || t.name.toLowerCase().includes(q) || t.inv.toLowerCase().includes(q)) &&
        (!$("#cat").value || t.category === $("#cat").value) &&
        (!$("#st").value || t.status === $("#st").value)
    );
    $("#found").textContent = `Найдено: ${list.length}`;
    $("#tools").innerHTML = list
      .map(
        (t) => `<article class="card tool">
          <div class="inv">${t.inv} · ${t.categoryName}</div>
          <h3>${t.name}</h3>${badge(t.status)}
          <div class="meta">${t.location}</div>
          ${t.calibrationDue ? `<div class="meta">Поверка до ${fmt(t.calibrationDue)}</div>` : ""}
          ${holder(t)}
        </article>`
      )
      .join("");
  };
  ["#q", "#cat", "#st"].forEach((s) => $(s).addEventListener("input", draw));
  draw();
}

function renderIssue(db) {
  const form = $("#issue-form");
  form.employeeId.innerHTML = db.employees
    .map((e) => `<option value="${e.id}">${e.tab} – ${e.name}</option>`)
    .join("");
  form.toolId.innerHTML = db.tools
    .filter((t) => t.status === "available")
    .map((t) => `<option value="${t.id}">${t.inv} – ${t.name}</option>`)
    .join("");
  form.dueDate.min = today;
  form.dueDate.value = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);

  $("#issues-table tbody").innerHTML = db.active
    .map(
      (i) => `<tr class="${i.dueDate < today ? "overdue" : ""}">
        <td data-label="Инструмент">${db.toolById[i.toolId].name}</td>
        <td data-label="Сотрудник">${shortName(db.empById[i.employeeId].name)}</td>
        <td data-label="Срок">${fmt(i.dueDate)}</td>
        <td><button class="btn small" data-return="${i.id}">Принять</button></td></tr>`
    )
    .join("");

  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = {
      employeeId: Number(form.employeeId.value),
      toolId: Number(form.toolId.value),
      dueDate: form.dueDate.value,
    };
    const res = await fetch("/api/issues", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) return showMsg(data.error, "err");
    showMsg(`Выдача № ${data.id} оформлена`, "ok");
    renderIssue(await loadAll());
  };

  $("#issues-table").onclick = async (e) => {
    const id = e.target.dataset.return;
    if (!id) return;
    const res = await fetch(`/api/issues/${id}/return`, { method: "POST" });
    if (res.ok) showMsg("Инструмент принят на склад", "ok");
    renderIssue(await loadAll());
  };
}

function showMsg(text, cls) {
  const m = $("#msg");
  m.textContent = text;
  m.className = `msg ${cls}`;
}

function renderEmployees(db) {
  $("#emp-table tbody").innerHTML = db.employees
    .map((e) => {
      const n = db.active.filter((i) => i.employeeId === e.id).length;
      return `<tr><td data-label="Таб. №">${e.tab}</td><td data-label="ФИО">${e.name}</td>
        <td data-label="Подразделение">${e.dept}</td><td data-label="Должность">${e.position}</td>
        <td data-label="На руках">${n}</td></tr>`;
    })
    .join("");
}

const pages = { home: renderHome, catalog: renderCatalog, issue: renderIssue, employees: renderEmployees };

$("#burger").addEventListener("click", () => $("#sidebar").classList.toggle("open"));
document.addEventListener("click", (e) => {
  if (!e.target.closest("#sidebar, #burger")) $("#sidebar").classList.remove("open");
});

const render = pages[document.body.dataset.page];
if (render) {
  loadAll()
    .then(render)
    .catch((err) => {
      $(".content").insertAdjacentHTML("afterbegin", `<p class="msg err">Не удалось загрузить данные: ${err.message}</p>`);
    });
}
