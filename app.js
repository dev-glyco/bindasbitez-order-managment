
const STORAGE = {
  orders: "bb_orders",
  menu: "bb_menu",
  settings: "bb_settings",
  closings: "bb_closings"
};

const DEFAULT_MENU = [
  { id: "m1", name: "Aloo Ponga", price: 40, active: true },
  { id: "m2", name: "Dudhi Vada", price: 40, active: true },
  { id: "m3", name: "Papaya Vada", price: 40, active: true },
  { id: "m4", name: "Peri Peri French Fries", price: 40, active: true },
  { id: "m5", name: "Cheese French Fries", price: 50, active: true }
];

let orders = [];
let menu = [];
let settings = { cutoffTime: "00:00" };
let closings = [];

let editingId = null;
let charts = { revenue: null, orders: null };
let toastTimer = null;
let lastSavedOrder = null;

const $ = id => document.getElementById(id);

const money = n =>
  "₹" + Number(n || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

const todayISO = () => new Date().toISOString().slice(0, 10);

const esc = s =>
  String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

function read(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function cleanOrder(order) {
  if (!order || typeof order !== "object") return order;

  const {
    staff,
    lastModifiedBy,
    ...cleaned
  } = order;

  if (Array.isArray(cleaned.editHistory)) {
    cleaned.editHistory = cleaned.editHistory.map(entry => {
      if (!entry || typeof entry !== "object") return entry;

      const { by, ...cleanEntry } = entry;
      return cleanEntry;
    });
  }

  return cleaned;
}

function persist() {
  try {
    localStorage.setItem(STORAGE.orders, JSON.stringify(orders));
    localStorage.setItem(STORAGE.menu, JSON.stringify(menu));
    localStorage.setItem(STORAGE.settings, JSON.stringify(settings));
    localStorage.setItem(STORAGE.closings, JSON.stringify(closings));

    // Remove the legacy staff storage key from older versions.
    localStorage.removeItem("bb_staff");

    return true;
  } catch (error) {
    toast("Could not save data. Browser storage may be full or unavailable.");
    return false;
  }
}

function initData() {
  orders = read(STORAGE.orders, []);
  menu = read(STORAGE.menu, DEFAULT_MENU);
  settings = {
    ...settings,
    ...read(STORAGE.settings, {})
  };
  closings = read(STORAGE.closings, []);

  if (!Array.isArray(orders)) orders = [];
  if (!Array.isArray(menu)) menu = DEFAULT_MENU;
  if (!Array.isArray(closings)) closings = [];

  // Remove legacy staff fields from previously saved orders.
  orders = orders.map(cleanOrder);

  persist();
}

function businessDate(date = new Date()) {
  const cutoff = (settings.cutoffTime || "00:00")
    .split(":")
    .map(Number);

  const d = new Date(date);

  if (
    d.getHours() * 60 + d.getMinutes() <
    cutoff[0] * 60 + cutoff[1]
  ) {
    d.setDate(d.getDate() - 1);
  }

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function nowTime() {
  return new Date().toTimeString().slice(0, 8);
}

function makeId() {
  return "ord_" + Date.now().toString(36) + "_" +
    Math.random().toString(36).slice(2, 8);
}

function toast(message) {
  const el = $("toast");

  if (!el) return;

  el.textContent = message;
  el.classList.add("show");

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    el.classList.remove("show");
  }, 2800);
}

function nav(view) {
  document.querySelectorAll(".nav-btn").forEach(button => {
    button.classList.toggle("active", button.dataset.view === view);
  });

  document.querySelectorAll(".view").forEach(section => {
    section.classList.toggle("active", section.id === "view-" + view);
  });

  if (view === "history") renderHistory();
  if (view === "analysis") renderAnalysis();
  if (view === "menu") renderSettings();
}

function activeMenu() {
  return menu.filter(item => item.active !== false);
}

/* ----------------------------------
   ORDER ENTRY
---------------------------------- */

function addItemRow(data = {}) {
  const wrap = document.createElement("div");

  wrap.className = "item-row";
  wrap.dataset.rowId = Math.random().toString(36).slice(2);

  const selectedMenu = menu.find(item =>
    item.id === data.menuId ||
    (!data.menuId && data.item && item.name === data.item)
  );

  const availableMenu = activeMenu();

  // Include an already-selected inactive item when editing an old order.
  if (
    selectedMenu &&
    selectedMenu.active === false &&
    !availableMenu.some(item => item.id === selectedMenu.id)
  ) {
    availableMenu.push(selectedMenu);
  }

  const menuOptions = availableMenu.map(item => `
    <option value="${esc(item.id)}">
      ${esc(item.name)} · ${money(item.price)}
    </option>
  `).join("");

  wrap.innerHTML = `
    <label class="field-item">
      Menu item
      <select class="item-select item-select-enhanced" aria-label="Select menu item">
        <option value="">Choose a menu item</option>
        ${menuOptions}
      </select>
    </label>

    <label class="field-custom custom-aloo hidden">
      Aloo type
      <select class="aloo-type">
        <option>Classic Tadka</option>
        <option>Magic Masala</option>
      </select>
    </label>

    <label class="field-custom custom-ponga hidden">
      Ponga type
      <select class="ponga-type">
        <option>Classic</option>
        <option>Peri Peri</option>
      </select>
    </label>

    <label class="field-custom custom-schezwan hidden">
      Schezwan
      <select class="schezwan">
        <option>No</option>
        <option>Yes</option>
      </select>
    </label>

    <label class="field-qty">
      Qty
      <input class="qty" type="number" min="1" step="1"
        value="${data.quantity || 1}">
    </label>

    <label class="field-price">
      Unit price
      <input class="unit-price" type="text" readonly value="₹0.00">
    </label>

    <div class="field-line">
      <span class="line-total">₹0.00</span>
    </div>

    <button class="remove-btn field-remove" type="button"
      title="Remove item" aria-label="Remove item">×</button>
  `;

  $("orderItems").appendChild(wrap);

  const select = wrap.querySelector(".item-select");

  if (selectedMenu) {
    select.value = selectedMenu.id;
  }

  if (data.alooType) {
    wrap.querySelector(".aloo-type").value = data.alooType;
  }

  if (data.pongaType) {
    wrap.querySelector(".ponga-type").value = data.pongaType;
  }

  if (data.schezwan) {
    wrap.querySelector(".schezwan").value = data.schezwan;
  }

  select.addEventListener("change", () => {
    updateRow(wrap);
  });

  wrap.querySelector(".qty").addEventListener("input", updateTotals);

  wrap.querySelectorAll(
    ".aloo-type, .ponga-type, .schezwan"
  ).forEach(input => {
    input.addEventListener("change", updateTotals);
  });

  wrap.querySelector(".remove-btn").addEventListener("click", () => {
    wrap.remove();

    if (!$("orderItems").children.length) {
      addItemRow();
    }

    updateTotals();
  });

  updateRow(wrap);

  if (data.unitPrice !== undefined && !select.value) {
    wrap.querySelector(".unit-price").value = money(data.unitPrice);
  }

  updateTotals();
}

function updateRow(row) {
  const selectedId = row.querySelector(".item-select").value;
  const item = menu.find(menuItem => menuItem.id === selectedId);

  const isAloo = item?.name === "Aloo Ponga";

  row.querySelectorAll(
    ".custom-aloo, .custom-ponga, .custom-schezwan"
  ).forEach(field => {
    field.classList.toggle("hidden", !isAloo);
  });

  row.querySelector(".unit-price").value = item
    ? money(item.price)
    : money(0);

  updateTotals();
}

function getRows() {
  return [...$("orderItems").querySelectorAll(".item-row")];
}

function updateTotals() {
  let total = 0;
  let quantity = 0;

  getRows().forEach(row => {
    const item = menu.find(menuItem =>
      menuItem.id === row.querySelector(".item-select").value
    );

    const qty = Math.max(
      0,
      Number(row.querySelector(".qty").value) || 0
    );

    const price = item ? Number(item.price) : 0;
    const lineTotal = qty * price;

    total += lineTotal;
    quantity += qty;

    row.querySelector(".line-total").textContent = money(lineTotal);
    row.querySelector(".unit-price").value = money(price);
  });

  $("grandTotal").textContent = money(total);

  $("itemCount").textContent =
    `${quantity} item${quantity === 1 ? "" : "s"}`;

  const isSplit = $("paymentMode").value === "Split";

  $("splitFields").classList.toggle("hidden", !isSplit);

  if (!isSplit) {
    $("cashAmount").value =
      $("paymentMode").value === "Cash"
        ? total.toFixed(2)
        : "0";

    $("upiAmount").value =
      $("paymentMode").value === "UPI"
        ? total.toFixed(2)
        : "0";
  }

  $("paymentHint").textContent = isSplit
    ? "Cash + UPI must exactly equal the grand total."
    : "Payment amount will match the order total.";

  return { total, qty: quantity };
}

function formOrder() {
  const lines = [];

  for (const row of getRows()) {
    const item = menu.find(menuItem =>
      menuItem.id === row.querySelector(".item-select").value
    );

    if (!item) continue;

    const quantity = Number(row.querySelector(".qty").value);

    lines.push({
      item: item.name,
      menuId: item.id,
      alooType: item.name === "Aloo Ponga"
        ? row.querySelector(".aloo-type").value
        : "",
      pongaType: item.name === "Aloo Ponga"
        ? row.querySelector(".ponga-type").value
        : "",
      schezwan: item.name === "Aloo Ponga"
        ? row.querySelector(".schezwan").value
        : "",
      quantity,
      unitPrice: Number(item.price),
      lineTotal: quantity * Number(item.price)
    });
  }

  const totals = updateTotals();
  const mode = $("paymentMode").value;

  const cash = mode === "Cash"
    ? totals.total
    : mode === "UPI"
      ? 0
      : Number($("cashAmount").value || 0);

  const upi = mode === "UPI"
    ? totals.total
    : mode === "Cash"
      ? 0
      : Number($("upiAmount").value || 0);

  return {
    date: $("orderDate").value || businessDate(),
    items: lines,
    totalQuantity: lines.reduce((sum, item) => sum + item.quantity, 0),
    totalAmount: lines.reduce((sum, item) => sum + item.lineTotal, 0),
    paymentMode: mode,
    cashAmount: cash,
    upiAmount: upi
  };
}

function validateOrder(order) {
  if (!order.items.length) {
    toast("Add at least one valid menu item.");
    return false;
  }

  if (order.items.some(item =>
    !Number.isInteger(item.quantity) || item.quantity < 1
  )) {
    toast("Each quantity must be a whole number of at least 1.");
    return false;
  }

  if (!order.date) {
    toast("Select a business date.");
    return false;
  }

  if (
    Math.abs(order.cashAmount + order.upiAmount - order.totalAmount) > 0.009
  ) {
    toast("Cash and UPI amounts must equal the grand total.");
    return false;
  }

  return true;
}

function nextToken(date) {
  const used = new Set(
    orders
      .filter(order => order.date === date)
      .map(order => order.token)
  );

  let number = 1;

  while (used.has("BZ-" + String(number).padStart(3, "0"))) {
    number++;
  }

  return "BZ-" + String(number).padStart(3, "0");
}

function resetForm() {
  editingId = null;

  $("orderDate").value = businessDate();
  $("paymentMode").value = "Cash";
  $("orderItems").innerHTML = "";

  addItemRow();

  $("editModeNotice").classList.add("hidden");
  $("saveOrderBtn").textContent = "SAVE ORDER";

  updateTotals();
}

/* ----------------------------------
   SAVE AND EDIT ORDERS
---------------------------------- */

function saveOrder() {
  const button = $("saveOrderBtn");

  if (button.disabled) return;

  button.disabled = true;

  try {
    const data = formOrder();

    if (!validateOrder(data)) return;

    const timestamp = new Date().toISOString();

    if (editingId) {
      const index = orders.findIndex(order => order.id === editingId);

      if (index < 0) {
        toast("Order could not be found.");
        return;
      }

      const oldOrder = orders[index];

      if (
        oldOrder.status === "Delivered" ||
        oldOrder.status === "Cancelled"
      ) {
        toast("Delivered or cancelled orders cannot be edited.");
        return;
      }

      const updated = {
        ...oldOrder,
        ...data,
        updatedAt: timestamp,
        editCount: (oldOrder.editCount || 0) + 1,
        editHistory: [
          ...(oldOrder.editHistory || []),
          {
            at: timestamp,
            previous: {
              items: oldOrder.items,
              totalAmount: oldOrder.totalAmount,
              paymentMode: oldOrder.paymentMode,
              cashAmount: oldOrder.cashAmount,
              upiAmount: oldOrder.upiAmount
            },
            updated: {
              items: data.items,
              totalAmount: data.totalAmount,
              paymentMode: data.paymentMode,
              cashAmount: data.cashAmount,
              upiAmount: data.upiAmount
            }
          }
        ]
      };

      // Remove legacy fields if this is an older order.
      delete updated.staff;
      delete updated.lastModifiedBy;

      orders[index] = cleanOrder(updated);

      lastSavedOrder = updated;

      persist();
      showSuccess(updated, true);

    } else {
      const order = {
        id: makeId(),
        ...data,
        time: nowTime(),
        createdAt: timestamp,
        updatedAt: timestamp,
        token: nextToken(data.date),
        status: "New",
        editCount: 0,
        editHistory: [],
        paymentHistory: [
          {
            at: timestamp,
            kind: "Initial payment",
            mode: data.paymentMode,
            cash: data.cashAmount,
            upi: data.upiAmount,
            total: data.totalAmount
          }
        ]
      };

      orders.push(order);
      lastSavedOrder = order;

      persist();
      showSuccess(order, false);
    }

  } finally {
    setTimeout(() => {
      button.disabled = false;
    }, 350);
  }
}

function showSuccess(order, edited) {
  $("successToken").textContent = order.token;
  $("successTotal").textContent = money(order.totalAmount);

  $("successMessage").textContent = edited
    ? "Order updated successfully."
    : "Order saved successfully.";

  $("successModal").classList.remove("hidden");

  renderQueue();
  renderHistory();
  renderAnalysis();
}

function startEdit(id) {
  const order = orders.find(item => item.id === id);

  if (!order) return;

  if (["Delivered", "Cancelled"].includes(order.status)) {
    toast("Delivered or cancelled orders are locked.");
    return;
  }

  editingId = id;

  $("orderDate").value = order.date;
  $("orderItems").innerHTML = "";

  order.items.forEach(item => addItemRow(item));

  $("paymentMode").value = order.paymentMode;
  $("cashAmount").value = order.cashAmount;
  $("upiAmount").value = order.upiAmount;

  $("editingToken").textContent = order.token;
  $("editModeNotice").classList.remove("hidden");

  $("saveOrderBtn").textContent = "UPDATE ORDER";

  updateTotals();

  $("paymentMode").dispatchEvent(new Event("change"));

  nav("entry");

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

/* ----------------------------------
   ORDER STATUS AND QUEUE
---------------------------------- */

function updateStatus(id, status) {
  const order = orders.find(item => item.id === id);

  if (!order) return;

  if (
    order.status === "Cancelled" ||
    order.status === "Delivered"
  ) {
    toast("This order is locked.");
    return;
  }

  if (
    status === "Cancelled" &&
    !confirm(
      `Cancel ${order.token}? The order and payment details will remain in history.`
    )
  ) {
    return;
  }

  order.status = status;
  order.updatedAt = new Date().toISOString();

  order.statusHistory = [
    ...(order.statusHistory || []),
    {
      status,
      at: order.updatedAt
    }
  ];

  persist();

  renderQueue();
  renderHistory();
  renderAnalysis();

  if (!$("closingModal").classList.contains("hidden")) {
    renderClosing();
  }

  toast(`${order.token} marked ${status}.`);
}

function statusClass(status) {
  return "status-" + status.toLowerCase();
}

function orderItemsText(order) {
  return order.items
    .map(item => `${item.item} × ${item.quantity}`)
    .join(", ");
}

function queueCard(order) {
  const elapsed = Math.max(
    0,
    Math.floor(
      (Date.now() - new Date(
        order.createdAt || order.date + "T" + (order.time || "00:00")
      )) / 60000
    )
  );

  return `
    <div class="queue-card ${order.status.toLowerCase()}">

      <div class="queue-card-top">
        <strong class="queue-token">${esc(order.token)}</strong>
        <span class="queue-time">
          ${esc(order.time || "")} · ${elapsed}m ago
        </span>
      </div>

      <div class="queue-items">
        ${esc(orderItemsText(order))}
      </div>

      <div class="queue-card-top">
        <span class="muted tiny">${esc(order.date)}</span>
        <strong>${money(order.totalAmount)}</strong>
      </div>

      <div class="queue-actions">
        <select
          aria-label="Update status"
          onchange="updateStatus('${order.id}', this.value)"
        >
          <option ${order.status === "New" ? "selected" : ""}>New</option>
          <option ${order.status === "Preparing" ? "selected" : ""}>Preparing</option>
          <option ${order.status === "Ready" ? "selected" : ""}>Ready</option>
          <option ${order.status === "Delivered" ? "selected" : ""}>Delivered</option>
          <option ${order.status === "Cancelled" ? "selected" : ""}>Cancelled</option>
        </select>

        <button class="mini-btn" onclick="openOrder('${order.id}')">
          Details
        </button>
      </div>

    </div>
  `;
}

function renderQueue() {
  const active = orders
    .filter(order =>
      ["New", "Preparing", "Ready"].includes(order.status)
    )
    .sort((a, b) =>
      (a.createdAt || "").localeCompare(b.createdAt || "")
    );

  $("queueCount").textContent = active.length;

  $("compactQueue").innerHTML = active.length
    ? active.map(queueCard).join("")
    : '<div class="queue-empty">No active orders. New orders will appear here.</div>';

  const groups = ["New", "Preparing", "Ready"];

  $("expandedQueue").innerHTML = groups.map(status => {
    const list = active.filter(order => order.status === status);

    return `
      <div class="queue-column">
        <h3>
          ${status}
          <span class="count-badge">${list.length}</span>
        </h3>

        ${
          list.length
            ? list.map(queueCard).join("")
            : '<div class="queue-empty">No orders</div>'
        }
      </div>
    `;
  }).join("");
}

/* ----------------------------------
   ORDER DETAILS AND HISTORY
---------------------------------- */

function openOrder(id) {
  const order = orders.find(item => item.id === id);

  if (!order) return;

  $("orderModalTitle").textContent = `Order ${order.token}`;

  $("orderModalContent").innerHTML = `
    <div class="order-detail-grid">

      <div class="detail-box">
        <span>Business date / time</span>
        <strong>${esc(order.date)} · ${esc(order.time || "")}</strong>
      </div>

      <div class="detail-box">
        <span>Status</span>
        <strong>${esc(order.status)}</strong>
      </div>

      <div class="detail-box">
        <span>Payment</span>
        <strong>${esc(order.paymentMode)} · ${money(order.totalAmount)}</strong>
      </div>

    </div>

    <div class="table-wrap">
      <table class="detail-items">
        <thead>
          <tr>
            <th>Item</th>
            <th>Customisation</th>
            <th>Qty</th>
            <th>Unit</th>
            <th>Total</th>
          </tr>
        </thead>

        <tbody>
          ${order.items.map(item => `
            <tr>
              <td>${esc(item.item)}</td>

              <td>
                ${esc(
                  [
                    item.alooType,
                    item.pongaType,
                    item.schezwan && "Schezwan: " + item.schezwan
                  ].filter(Boolean).join(" / ") || "—"
                )}
              </td>

              <td>${item.quantity}</td>
              <td>${money(item.unitPrice)}</td>
              <td>${money(item.lineTotal)}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>

    <div class="order-detail-grid">

      <div class="detail-box">
        <span>Cash</span>
        <strong>${money(order.cashAmount)}</strong>
      </div>

      <div class="detail-box">
        <span>UPI</span>
        <strong>${money(order.upiAmount)}</strong>
      </div>

    </div>

    <p class="tiny muted">
      Created: ${esc(order.createdAt || "—")}
      · Last updated: ${esc(order.updatedAt || "—")}
      · Edits: ${order.editCount || 0}
    </p>

    <div class="detail-actions">

      ${
        !["Delivered", "Cancelled"].includes(order.status)
          ? `
            <button class="btn btn-primary"
              onclick="closeModal('orderModal');startEdit('${order.id}')">
              Edit order
            </button>

            <button class="btn btn-outline"
              onclick="updateStatus('${order.id}','Cancelled');closeModal('orderModal')">
              Cancel order
            </button>
          `
          : ""
      }

      <button class="btn btn-outline"
        onclick="showEditHistory('${order.id}')">
        View edit history
      </button>

    </div>
  `;

  $("orderModal").classList.remove("hidden");
}

function showEditHistory(id) {
  const order = orders.find(item => item.id === id);

  if (!order) return;

  const history = order.editHistory || [];

  alert(
    history.length
      ? history.map((entry, index) =>
          `${index + 1}. ${new Date(entry.at).toLocaleString()}\n` +
          `₹${entry.previous.totalAmount} → ₹${entry.updated.totalAmount}`
        ).join("\n\n")
      : "No edits recorded."
  );
}

function closeModal(id) {
  $(id).classList.add("hidden");
}

function renderHistory() {
  const query = $("searchToken").value.trim().toLowerCase();
  const date = $("filterDate").value;
  const status = $("filterStatus").value;

  const list = [...orders]
    .filter(order =>
      (!query || order.token.toLowerCase().includes(query)) &&
      (!date || order.date === date) &&
      (!status || order.status === status)
    )
    .sort((a, b) =>
      (b.createdAt || "").localeCompare(a.createdAt || "")
    );

  $("historyBody").innerHTML = list.map(order => `
    <tr>

      <td>
        ${esc(order.date)}
        <br>
        <span class="muted">${esc(order.time || "")}</span>
      </td>

      <td>
        <strong>${esc(order.token)}</strong>
      </td>

      <td>${esc(orderItemsText(order))}</td>

      <td>${order.totalQuantity}</td>

      <td>
        <strong>${money(order.totalAmount)}</strong>
      </td>

      <td>${esc(order.paymentMode)}</td>

      <td>
        <span class="status ${statusClass(order.status)}">
          ${esc(order.status)}
        </span>
      </td>

      <td>
        <div class="table-actions">

          <button class="mini-btn"
            onclick="openOrder('${order.id}')">
            View
          </button>

          ${
            !["Delivered", "Cancelled"].includes(order.status)
              ? `
                <button class="mini-btn"
                  onclick="startEdit('${order.id}')">
                  Edit
                </button>
              `
              : ""
          }

        </div>
      </td>

    </tr>
  `).join("");

  $("historyEmpty").classList.toggle("hidden", list.length > 0);
}

/* ----------------------------------
   ANALYTICS
---------------------------------- */

function validSales(list) {
  return list.filter(order => order.status !== "Cancelled");
}

function aggregate(list) {
  const valid = validSales(list);

  const ordersCount = valid.length;

  const revenue = valid.reduce(
    (sum, order) => sum + Number(order.totalAmount || 0),
    0
  );

  const items = valid.reduce(
    (sum, order) => sum + Number(order.totalQuantity || 0),
    0
  );

  const cash = valid.reduce(
    (sum, order) => sum + Number(order.cashAmount || 0),
    0
  );

  const upi = valid.reduce(
    (sum, order) => sum + Number(order.upiAmount || 0),
    0
  );

  return {
    ordersCount,
    revenue,
    items,
    cash,
    upi,
    aov: ordersCount ? revenue / ordersCount : 0,
    cancelled: list.filter(order => order.status === "Cancelled").length
  };
}

function renderAnalysis() {
  const from = $("analysisFrom").value;
  const to = $("analysisTo").value;

  const list = orders.filter(order =>
    (!from || order.date >= from) &&
    (!to || order.date <= to)
  );

  const totals = aggregate(list);

  $("metricOrders").textContent = totals.ordersCount;
  $("metricRevenue").textContent = money(totals.revenue);
  $("metricItems").textContent = totals.items;
  $("metricAov").textContent = money(totals.aov);

  const byDate = {};

  validSales(list).forEach(order => {
    byDate[order.date] ??= {
      orders: 0,
      items: 0,
      revenue: 0,
      cash: 0,
      upi: 0
    };

    const day = byDate[order.date];

    day.orders++;
    day.items += order.totalQuantity;
    day.revenue += order.totalAmount;
    day.cash += order.cashAmount;
    day.upi += order.upiAmount;
  });

  const dates = Object.keys(byDate).sort();

  $("dailyBody").innerHTML = dates.map(date => `
    <tr>
      <td>${date}</td>
      <td>${byDate[date].orders}</td>
      <td>${byDate[date].items}</td>
      <td>${money(byDate[date].revenue)}</td>
      <td>${money(byDate[date].cash)}</td>
      <td>${money(byDate[date].upi)}</td>
      <td>
        ${money(
          byDate[date].orders
            ? byDate[date].revenue / byDate[date].orders
            : 0
        )}
      </td>
    </tr>
  `).join("") ||
    '<tr><td colspan="7" class="muted">No sales in this date range.</td></tr>';

  drawChart(
    "revenue",
    "revenueChart",
    dates,
    dates.map(date => byDate[date].revenue),
    "₹"
  );

  drawChart(
    "orders",
    "ordersChart",
    dates,
    dates.map(date => byDate[date].orders),
    ""
  );
}

function drawChart(key, id, labels, data, prefix) {
  if (!window.Chart) return;

  if (charts[key]) {
    charts[key].destroy();
  }

  charts[key] = new Chart($(id), {
    type: "line",

    data: {
      labels,

      datasets: [{
        data,
        label: key === "revenue" ? "Revenue" : "Orders",
        borderColor: key === "revenue" ? "#d1a600" : "#242424",
        backgroundColor: key === "revenue"
          ? "rgba(245,196,0,.13)"
          : "rgba(20,20,20,.08)",
        fill: true,
        tension: 0.3,
        pointRadius: 3
      }]
    },

    options: {
      responsive: true,
      maintainAspectRatio: false,

      plugins: {
        legend: { display: false },

        tooltip: {
          callbacks: {
            label: context =>
              prefix === "₹"
                ? money(context.raw)
                : `${context.raw} orders`
          }
        }
      },

      scales: {
        y: {
          beginAtZero: true,

          ticks: {
            callback: value =>
              prefix === "₹" ? "₹" + value : value
          }
        }
      }
    }
  });
}

/* ----------------------------------
   MENU AND SETTINGS
---------------------------------- */

function renderSettings() {
  $("menuEditor").innerHTML = menu.map(item => `
    <div class="menu-setting-row">

      <input
        value="${esc(item.name)}"
        aria-label="Menu item name"
        data-menu-name="${item.id}"
      >

      <input
        type="number"
        min="0"
        step=".01"
        value="${item.price}"
        aria-label="Price"
        data-menu-price="${item.id}"
      >

      <button
        class="remove-btn"
        title="${item.active === false ? "Activate item" : "Deactivate item"}"
        onclick="toggleMenu('${item.id}')"
      >
        ${item.active === false ? "↺" : "×"}
      </button>

    </div>
  `).join("");

  $("cutoffTime").value = settings.cutoffTime || "00:00";
}

function toggleMenu(id) {
  const item = menu.find(menuItem => menuItem.id === id);

  if (item) {
    item.active = item.active === false ? true : false;
  }

  persist();
  renderSettings();

  toast("Menu availability updated.");
}

function saveSettings() {
  document.querySelectorAll("[data-menu-name]").forEach(input => {
    const item = menu.find(menuItem =>
      menuItem.id === input.dataset.menuName
    );

    if (item && input.value.trim()) {
      item.name = input.value.trim();
    }
  });

  document.querySelectorAll("[data-menu-price]").forEach(input => {
    const item = menu.find(menuItem =>
      menuItem.id === input.dataset.menuPrice
    );

    if (item && Number(input.value) >= 0) {
      item.price = Number(input.value);
    }
  });

  settings.cutoffTime = $("cutoffTime").value || "00:00";

  persist();

  renderSettings();
  renderQueue();

  $("businessDateLabel").textContent =
    "Business date: " + businessDate();

  toast("Settings saved.");
}

function addMenu() {
  const name = prompt("New menu item name:");

  if (!name?.trim()) return;

  const price = Number(prompt("Price in ₹:", "40"));

  if (!Number.isFinite(price) || price < 0) {
    toast("Enter a valid price.");
    return;
  }

  menu.push({
    id: makeId(),
    name: name.trim(),
    price,
    active: true
  });

  persist();
  renderSettings();

  toast("Menu item added.");
}

/* ----------------------------------
   DAILY CLOSING
---------------------------------- */

function closingData(date) {
  const day = orders.filter(order => order.date === date);

  const totals = aggregate(day);

  const byStatus = {
    New: 0,
    Preparing: 0,
    Ready: 0,
    Delivered: 0,
    Cancelled: 0
  };

  day.forEach(order => {
    byStatus[order.status] = (byStatus[order.status] || 0) + 1;
  });

  const valid = validSales(day);

  return {
    date,
    generatedAt: new Date().toISOString(),
    ...totals,
    totalOrders: day.length,
    byStatus,
    deliveredOrders: byStatus.Delivered || 0,
    pendingOrders:
      (byStatus.New || 0) +
      (byStatus.Preparing || 0) +
      (byStatus.Ready || 0),
    cash: valid.reduce(
      (sum, order) => sum + Number(order.cashAmount || 0),
      0
    ),
    upi: valid.reduce(
      (sum, order) => sum + Number(order.upiAmount || 0),
      0
    )
  };
}

function renderClosing() {
  const date = $("closingDate").value || businessDate();

  const data = closingData(date);

  const existing = closings
    .filter(item => item.date === date)
    .sort((a, b) => b.revision - a.revision);

  $("closingContent").innerHTML = `
    <div class="closing-summary-grid">

      <div class="metric-card">
        <span>Total orders</span>
        <strong>${data.totalOrders}</strong>
      </div>

      <div class="metric-card">
        <span>Net sales</span>
        <strong>${money(data.revenue)}</strong>
      </div>

      <div class="metric-card">
        <span>Items sold</span>
        <strong>${data.items}</strong>
      </div>

      <div class="metric-card">
        <span>Average order</span>
        <strong>${money(data.aov)}</strong>
      </div>

    </div>

    <div class="closing-tables">

      <div class="closing-table">
        <h3>Payment collection</h3>

        <p>Cash <strong>${money(data.cash)}</strong></p>
        <p>UPI <strong>${money(data.upi)}</strong></p>

        <p>
          <b>Total collection</b>
          <strong>${money(data.cash + data.upi)}</strong>
        </p>

        <p>
          Cancelled orders
          <strong>${data.cancelled}</strong>
        </p>
      </div>

      <div class="closing-table">
        <h3>Order status breakdown</h3>

        ${Object.entries(data.byStatus).map(([key, value]) => `
          <p>${key}<strong>${value}</strong></p>
        `).join("")}

        <p>
          <b>Pending at closing</b>
          <strong>${data.pendingOrders}</strong>
        </p>
      </div>

    </div>

    <p class="tiny muted" style="margin-top:14px">
      This is a preview based on current order records.
      Closing does not lock orders or delete data.

      ${
        existing.length
          ? `Latest saved snapshot: revision ${existing[0].revision},
             ${new Date(existing[0].generatedAt).toLocaleString()}.`
          : "No closing snapshot has been saved for this date yet."
      }
    </p>
  `;
}

function saveClosing() {
  const date = $("closingDate").value;

  if (!date) {
    toast("Choose a business date.");
    return;
  }

  const revision = closings
    .filter(item => item.date === date)
    .reduce((max, item) => Math.max(max, item.revision || 0), 0) + 1;

  closings.push({
    ...closingData(date),
    revision
  });

  persist();
  renderClosing();

  toast(`Closing snapshot revision ${revision} saved.`);
}

function exportClosing() {
  const data = closingData($("closingDate").value);

  const rows = [
    ["Metric", "Value"],
    ["Business date", data.date],
    ["Generated at", data.generatedAt],
    ["Total orders", data.totalOrders],
    ["Delivered orders", data.deliveredOrders],
    ["Cancelled orders", data.cancelled],
    ["Pending orders", data.pendingOrders],
    ["Net sales", data.revenue],
    ["Items sold", data.items],
    ["Average order value", data.aov],
    ["Cash", data.cash],
    ["UPI", data.upi]
  ];

  download(
    "bindass-bitez-closing-" + data.date + ".csv",
    rows.map(row => row.map(csvCell).join(",")).join("\n"),
    "text/csv"
  );
}

/* ----------------------------------
   EXPORT AND BACKUP
---------------------------------- */

function csvCell(value) {
  return '"' + String(value ?? "").replace(/"/g, '""') + '"';
}

function exportCsv() {
  const rows = [
    [
      "Date",
      "Time",
      "Token",
      "Items",
      "Quantity",
      "Total",
      "Payment Mode",
      "Cash",
      "UPI",
      "Status",
      "Created At",
      "Updated At"
    ],

    ...orders.map(order => [
      order.date,
      order.time,
      order.token,
      orderItemsText(order),
      order.totalQuantity,
      order.totalAmount,
      order.paymentMode,
      order.cashAmount,
      order.upiAmount,
      order.status,
      order.createdAt,
      order.updatedAt
    ])
  ];

  download(
    "bindass-bitez-orders.csv",
    rows.map(row => row.map(csvCell).join(",")).join("\n"),
    "text/csv"
  );
}

function download(name, content, type) {
  const blob = new Blob([content], {
    type: type + ";charset=utf-8"
  });

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");

  anchor.href = url;
  anchor.download = name;
  anchor.click();

  URL.revokeObjectURL(url);
}

function exportJson() {
  const data = {
    app: "BINDASS BITEZ",
    version: 2,
    exportedAt: new Date().toISOString(),
    orders: orders.map(cleanOrder),
    menu,
    settings,
    closings
  };

  download(
    "bindass-bitez-backup-" + todayISO() + ".json",
    JSON.stringify(data, null, 2),
    "application/json"
  );
}

function importJson(file) {
  const reader = new FileReader();

  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);

      // Accept both new backups and older backups containing staff data.
      if (
        !data ||
        !Array.isArray(data.orders) ||
        !Array.isArray(data.menu) ||
        !data.settings ||
        !Array.isArray(data.closings)
      ) {
        throw Error("Backup structure is incomplete");
      }

      if (
        !confirm(
          "This will replace all current BINDASS BITEZ data. Export a backup first. Continue?"
        )
      ) {
        return;
      }

      orders = data.orders.map(cleanOrder);
      menu = data.menu;
      settings = data.settings;
      closings = data.closings;

      persist();

      resetForm();
      renderAll();

      toast("Backup restored successfully.");

    } catch (error) {
      toast("Import failed: invalid or incomplete backup file.");
    }
  };

  reader.readAsText(file);
}

/* ----------------------------------
   INITIALIZATION
---------------------------------- */

function renderAll() {
  renderQueue();
  renderHistory();
  renderAnalysis();
  renderSettings();

  $("businessDateLabel").textContent =
    "Business date: " + businessDate();
}

function openClosing() {
  $("closingDate").value = businessDate();

  renderClosing();

  $("closingModal").classList.remove("hidden");
}

function setup() {
  initData();

  $("orderDate").value = businessDate();

  addItemRow();

  $("businessDateLabel").textContent =
    "Business date: " + businessDate();

  document.querySelectorAll(".nav-btn").forEach(button => {
    button.addEventListener("click", () => {
      nav(button.dataset.view);
    });
  });

  $("addItemBtn").addEventListener("click", () => {
    addItemRow();
  });

  $("paymentMode").addEventListener("change", updateTotals);

  $("saveOrderBtn").addEventListener("click", saveOrder);

  $("clearOrderBtn").addEventListener("click", () => {
    if (confirm("Clear the current order form?")) {
      resetForm();
    }
  });

  $("cancelEditBtn").addEventListener("click", resetForm);

  $("successDoneBtn").addEventListener("click", () => {
    closeModal("successModal");
    resetForm();
  });

  $("openQueueBtn").addEventListener("click", () => {
    $("queueModal").classList.remove("hidden");
    renderQueue();
  });

  $("expandQueueBtn").addEventListener("click", () => {
    $("queueModal").classList.remove("hidden");
    renderQueue();
  });

  $("expandQueueBtn2").addEventListener("click", () => {
    $("queueModal").classList.remove("hidden");
    renderQueue();
  });

  ["searchToken", "filterDate", "filterStatus"].forEach(id => {
    $(id).addEventListener("input", renderHistory);
  });

  $("clearFiltersBtn").addEventListener("click", () => {
    $("searchToken").value = "";
    $("filterDate").value = "";
    $("filterStatus").value = "";

    renderHistory();
  });

  $("exportCsvBtn").addEventListener("click", exportCsv);

  $("applyAnalysisBtn").addEventListener("click", renderAnalysis);

  $("openClosingBtn").addEventListener("click", openClosing);
  $("openClosingBtn2").addEventListener("click", openClosing);

  $("addMenuBtn").addEventListener("click", addMenu);
  $("saveSettingsBtn").addEventListener("click", saveSettings);

  $("exportJsonBtn").addEventListener("click", exportJson);

  $("importJsonInput").addEventListener("change", event => {
    if (event.target.files[0]) {
      importJson(event.target.files[0]);
    }

    event.target.value = "";
  });

  $("refreshClosingBtn").addEventListener("click", renderClosing);
  $("saveClosingBtn").addEventListener("click", saveClosing);
  $("exportClosingBtn").addEventListener("click", exportClosing);

  document.querySelectorAll("[data-close]").forEach(button => {
    button.addEventListener("click", () => {
      closeModal(button.dataset.close);
    });
  });

  document.querySelectorAll(".modal").forEach(modal => {
    modal.addEventListener("click", event => {
      if (event.target === modal) {
        closeModal(modal.id);
      }
    });
  });

  $("analysisFrom").value = businessDate();
  $("analysisTo").value = businessDate();

  renderAll();
}

document.addEventListener("DOMContentLoaded", setup);
