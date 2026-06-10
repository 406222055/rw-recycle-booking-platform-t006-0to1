const api = {
  categories: "/api/categories",
  appointments: "/api/appointments"
};

const statusOptions = [
  ["pending", "待确认"],
  ["scheduled", "已预约"],
  ["assigned", "已派单"],
  ["completed", "已完成"],
  ["cancelled", "已取消"]
];

const bookingForm = document.querySelector("#bookingForm");
const categorySelect = document.querySelector("#categorySelect");
const appointmentList = document.querySelector("#appointmentList");
const statusFilter = document.querySelector("#statusFilter");
const keywordInput = document.querySelector("#keywordInput");
const formMessage = document.querySelector("#formMessage");
const summaryTotal = document.querySelector("#summaryTotal");
const voucherModal = document.querySelector("#voucherModal");
const voucherItemsContainer = document.querySelector("#voucherItems");
const voucherAppointmentInfo = document.querySelector("#voucherAppointmentInfo");
const voucherMessage = document.querySelector("#voucherMessage");

let currentVoucherAppointmentId = null;
let currentVoucherItems = [];

async function request(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const result = await response.json();
  if (!response.ok) {
    const details = Array.isArray(result.details) ? result.details.join("；") : "";
    throw new Error(details || result.message || "请求失败");
  }
  return result.data;
}

async function loadCategories() {
  const categories = await request(api.categories);
  categorySelect.innerHTML = categories
    .map(category => `<option value="${category.id}">${category.name} - ${category.description}</option>`)
    .join("");
}

function getAppointmentUrl() {
  const params = new URLSearchParams();
  params.set("status", statusFilter.value);
  if (keywordInput.value.trim()) {
    params.set("keyword", keywordInput.value.trim());
  }
  return `${api.appointments}?${params.toString()}`;
}

async function loadAppointments() {
  const appointments = await request(getAppointmentUrl());
  summaryTotal.textContent = `${appointments.length} 单`;

  if (appointments.length === 0) {
    appointmentList.innerHTML = '<div class="empty">暂无符合条件的预约单</div>';
    return;
  }

  appointmentList.innerHTML = appointments.map(renderAppointment).join("");
}

function formatDateTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderVoucherSummary(voucher) {
  if (!voucher) return "";
  const amount = Number(voucher.finalAmount || 0);
  return `
    <div class="voucher-summary">
      <div class="voucher-summary-header">
        <span class="voucher-badge">回收凭证</span>
        <span class="voucher-amount">成交价 ¥${amount.toFixed(2)}</span>
      </div>
      <div class="voucher-summary-body">
        <p><strong>回收明细：</strong>${voucher.itemSummary}（共 ${voucher.itemCount} 项）</p>
        <p><strong>确认人：</strong>${voucher.confirmedBy}　<strong>确认时间：</strong>${formatDateTime(voucher.confirmedAt)}</p>
        ${voucher.confirmNote ? `<p><strong>备注：</strong>${voucher.confirmNote}</p>` : ""}
      </div>
    </div>
  `;
}

function renderAppointment(item) {
  const statusClass = item.status === "pending" || item.status === "completed" || item.status === "cancelled"
    ? item.status
    : "";
  const amount = Number(item.estimatedAmount || 0);
  const canEditVoucher = item.status === "completed";
  const hasVoucher = !!item.voucher;

  return `
    <article class="appointment-card" data-id="${item.id}">
      <div class="card-top">
        <div>
          <h3>${item.customerName} · ${item.categoryName}</h3>
          <p>${item.itemDescription}</p>
        </div>
        <span class="badge ${statusClass}">${item.statusName}</span>
      </div>
      <div class="meta">
        <p><strong>联系信息</strong>${item.phone}<br>${item.address}</p>
        <p><strong>预约时间</strong>${item.preferredDate}<br>${item.preferredTime}</p>
        <p><strong>处理信息</strong>${item.recyclerName || "未派单"}<br>估价 ${amount.toFixed(2)} 元</p>
      </div>
      ${renderVoucherSummary(item.voucher)}
      <div class="card-actions">
        <select data-role="status">
          ${statusOptions.map(([value, label]) => `<option value="${value}" ${item.status === value ? "selected" : ""}>${label}</option>`).join("")}
        </select>
        <input data-role="recyclerName" value="${item.recyclerName || ""}" placeholder="回收师傅">
        <input data-role="estimatedAmount" type="number" min="0" step="1" value="${amount}" placeholder="估价">
        <button type="button" data-role="save">保存</button>
        ${canEditVoucher ? `<button type="button" class="btn-voucher" data-role="voucher">${hasVoucher ? "编辑凭证" : "录入凭证"}</button>` : ""}
      </div>
      ${item.note ? `<p class="message">${item.note}</p>` : ""}
    </article>
  `;
}

function showFormMessage(text, isError = false) {
  formMessage.textContent = text;
  formMessage.classList.toggle("error", isError);
}

function showVoucherMessage(text, isError = false) {
  voucherMessage.textContent = text;
  voucherMessage.classList.toggle("error", isError);
}

function renderVoucherItems() {
  if (currentVoucherItems.length === 0) {
    currentVoucherItems.push({ name: "", quantity: 1, unitPrice: 0 });
  }

  voucherItemsContainer.innerHTML = currentVoucherItems.map((item, idx) => {
    const qty = Number(item.quantity) || 0;
    const price = Number(item.unitPrice) || 0;
    const subtotal = Math.round(qty * price * 100) / 100;
    return `
      <div class="voucher-item-row" data-index="${idx}">
        <input type="text" data-field="name" placeholder="物品名称，如旧冰箱" value="${item.name || ""}">
        <input type="number" data-field="quantity" min="1" step="1" placeholder="数量" value="${qty || 1}">
        <input type="number" data-field="unitPrice" min="0" step="0.01" placeholder="单价" value="${price}">
        <span class="item-subtotal">小计 ¥${subtotal.toFixed(2)}</span>
        <button type="button" class="btn-remove-item" data-role="remove-item" aria-label="删除">×</button>
      </div>
    `;
  }).join("");

  updateFinalAmountFromItems();
}

function updateFinalAmountFromItems() {
  let total = 0;
  currentVoucherItems.forEach(item => {
    const qty = Number(item.quantity) || 0;
    const price = Number(item.unitPrice) || 0;
    total += qty * price;
  });
  total = Math.round(total * 100) / 100;
  const finalInput = voucherModal.querySelector('input[name="finalAmount"]');
  if (finalInput && (!finalInput.value || Number(finalInput.value) === 0)) {
    finalInput.value = total;
  }
}

function collectVoucherItemsFromDom() {
  const rows = voucherItemsContainer.querySelectorAll(".voucher-item-row");
  currentVoucherItems = Array.from(rows).map(row => ({
    name: row.querySelector('[data-field="name"]').value.trim(),
    quantity: Number(row.querySelector('[data-field="quantity"]').value) || 0,
    unitPrice: Number(row.querySelector('[data-field="unitPrice"]').value) || 0
  }));
}

function openVoucherModal(appointmentId) {
  currentVoucherAppointmentId = appointmentId;
  currentVoucherItems = [];
  showVoucherMessage("");

  const card = appointmentList.querySelector(`.appointment-card[data-id="${appointmentId}"]`);
  if (card) {
    const h3 = card.querySelector("h3");
    const desc = card.querySelector(".card-top p");
    const metaPs = card.querySelectorAll(".meta p");
    const contact = metaPs[0] ? metaPs[0].innerHTML.replace("<strong>联系信息</strong>", "") : "";
    voucherAppointmentInfo.innerHTML = `
      <p><strong>预约单号：</strong>${appointmentId}</p>
      <p><strong>客户：</strong>${h3 ? h3.textContent.split("·")[0].trim() : ""}　<strong>品类：</strong>${h3 ? h3.textContent.split("·")[1]?.trim() || "" : ""}</p>
      <p><strong>物品：</strong>${desc ? desc.textContent : ""}</p>
      <p><strong>联系：</strong>${contact}</p>
    `;
  }

  voucherModal.querySelectorAll('input[name="finalAmount"]').forEach(i => i.value = "");
  voucherModal.querySelector('input[name="confirmedBy"]').value = "";
  voucherModal.querySelector('textarea[name="confirmNote"]').value = "";

  request(`${api.appointments}/${encodeURIComponent(appointmentId)}/voucher`)
    .then(voucher => {
      if (voucher && voucher.items) {
        currentVoucherItems = [...voucher.items];
        voucherModal.querySelector('input[name="finalAmount"]').value = voucher.finalAmount;
        voucherModal.querySelector('input[name="confirmedBy"]').value = voucher.confirmedBy || "";
        voucherModal.querySelector('textarea[name="confirmNote"]').value = voucher.confirmNote || "";
      }
      renderVoucherItems();
    })
    .catch(() => {
      renderVoucherItems();
    });

  voucherModal.classList.add("open");
  voucherModal.setAttribute("aria-hidden", "false");
}

function closeVoucherModal() {
  voucherModal.classList.remove("open");
  voucherModal.setAttribute("aria-hidden", "true");
  currentVoucherAppointmentId = null;
  currentVoucherItems = [];
}

async function saveVoucher() {
  collectVoucherItemsFromDom();
  const finalAmount = Number(voucherModal.querySelector('input[name="finalAmount"]').value);
  const confirmedBy = voucherModal.querySelector('input[name="confirmedBy"]').value.trim();
  const confirmNote = voucherModal.querySelector('textarea[name="confirmNote"]').value.trim();

  const payload = {
    items: currentVoucherItems,
    finalAmount,
    confirmedBy,
    confirmNote
  };

  const saveBtn = voucherModal.querySelector('[data-role="voucher-save"]');
  saveBtn.disabled = true;
  saveBtn.textContent = "保存中...";
  showVoucherMessage("正在保存...");

  try {
    await request(`${api.appointments}/${encodeURIComponent(currentVoucherAppointmentId)}/voucher`, {
      method: "PUT",
      body: JSON.stringify(payload)
    });
    showVoucherMessage("凭证已保存");
    await loadAppointments();
    setTimeout(closeVoucherModal, 500);
  } catch (error) {
    showVoucherMessage(error.message, true);
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = "保存凭证";
  }
}

bookingForm.addEventListener("submit", async event => {
  event.preventDefault();
  showFormMessage("正在提交...");

  const payload = Object.fromEntries(new FormData(bookingForm).entries());
  try {
    await request(api.appointments, {
      method: "POST",
      body: JSON.stringify(payload)
    });
    bookingForm.reset();
    const today = new Date().toISOString().slice(0, 10);
    bookingForm.elements.preferredDate.value = today;
    showFormMessage("预约已提交，平台会尽快确认。");
    await loadAppointments();
  } catch (error) {
    showFormMessage(error.message, true);
  }
});

appointmentList.addEventListener("click", async event => {
  const saveBtn = event.target.closest('[data-role="save"]');
  const voucherBtn = event.target.closest('[data-role="voucher"]');

  if (saveBtn) {
    const card = saveBtn.closest(".appointment-card");
    const id = card.dataset.id;
    const payload = {
      status: card.querySelector('[data-role="status"]').value,
      recyclerName: card.querySelector('[data-role="recyclerName"]').value,
      estimatedAmount: card.querySelector('[data-role="estimatedAmount"]').value
    };

    saveBtn.disabled = true;
    saveBtn.textContent = "保存中";

    try {
      await request(`${api.appointments}/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      await loadAppointments();
    } catch (error) {
      alert(error.message);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "保存";
    }
    return;
  }

  if (voucherBtn) {
    const card = voucherBtn.closest(".appointment-card");
    openVoucherModal(card.dataset.id);
  }
});

voucherModal.addEventListener("click", event => {
  if (event.target === voucherModal || event.target.closest('[data-role="voucher-close"]')) {
    closeVoucherModal();
    return;
  }

  if (event.target.closest('[data-role="add-item"]')) {
    collectVoucherItemsFromDom();
    currentVoucherItems.push({ name: "", quantity: 1, unitPrice: 0 });
    renderVoucherItems();
    return;
  }

  const removeBtn = event.target.closest('[data-role="remove-item"]');
  if (removeBtn) {
    collectVoucherItemsFromDom();
    const row = removeBtn.closest(".voucher-item-row");
    const idx = Number(row.dataset.index);
    currentVoucherItems.splice(idx, 1);
    renderVoucherItems();
    return;
  }

  if (event.target.closest('[data-role="voucher-save"]')) {
    saveVoucher();
  }
});

voucherItemsContainer.addEventListener("input", event => {
  const row = event.target.closest(".voucher-item-row");
  if (!row) return;

  const field = event.target.dataset.field;
  const idx = Number(row.dataset.index);

  if (!currentVoucherItems[idx]) currentVoucherItems[idx] = { name: "", quantity: 1, unitPrice: 0 };

  if (field === "name") {
    currentVoucherItems[idx].name = event.target.value;
  } else if (field === "quantity") {
    currentVoucherItems[idx].quantity = Number(event.target.value) || 0;
  } else if (field === "unitPrice") {
    currentVoucherItems[idx].unitPrice = Number(event.target.value) || 0;
  }

  const qty = Number(currentVoucherItems[idx].quantity) || 0;
  const price = Number(currentVoucherItems[idx].unitPrice) || 0;
  const subtotal = Math.round(qty * price * 100) / 100;
  const subtotalSpan = row.querySelector(".item-subtotal");
  if (subtotalSpan) subtotalSpan.textContent = `小计 ¥${subtotal.toFixed(2)}`;

  updateFinalAmountFromItems();
});

statusFilter.addEventListener("change", loadAppointments);
keywordInput.addEventListener("input", () => {
  window.clearTimeout(keywordInput.searchTimer);
  keywordInput.searchTimer = window.setTimeout(loadAppointments, 250);
});

async function bootstrap() {
  const today = new Date().toISOString().slice(0, 10);
  bookingForm.elements.preferredDate.min = today;
  bookingForm.elements.preferredDate.value = today;
  await loadCategories();
  await loadAppointments();
}

bootstrap().catch(error => {
  appointmentList.innerHTML = `<div class="empty">${error.message}</div>`;
});
