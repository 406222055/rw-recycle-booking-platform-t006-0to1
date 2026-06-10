const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT || 3000);
const DATA_FILE = path.join(__dirname, "data", "appointments.json");
const FRONTEND_DIR = path.join(__dirname, "..", "frontend");

const recycleCategories = [
  { id: "appliance", name: "家电", description: "冰箱、洗衣机、空调、电视等大件家电" },
  { id: "furniture", name: "家具", description: "沙发、床垫、柜子、桌椅等旧家具" },
  { id: "digital", name: "数码设备", description: "手机、电脑、显示器、打印机等电子设备" },
  { id: "metal", name: "金属纸品", description: "废铁、铝材、纸箱、书本等可回收物" }
];

const statusMap = {
  pending: "待确认",
  scheduled: "已预约",
  assigned: "已派单",
  completed: "已完成",
  cancelled: "已取消"
};

const VOUCHER_DATA_FILE = path.join(__dirname, "data", "vouchers.json");

function ensureDataFile() {
  if (!fs.existsSync(path.dirname(DATA_FILE))) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const seed = [
      {
        id: "AP20260610001",
        customerName: "林女士",
        phone: "13800001111",
        address: "浦东新区民生路 1288 号",
        category: "appliance",
        itemDescription: "双门冰箱一台，可正常通电，电梯房",
        preferredDate: "2026-06-12",
        preferredTime: "09:00-12:00",
        status: "assigned",
        recyclerName: "周师傅",
        estimatedAmount: 120,
        note: "师傅已电话确认上门时间",
        createdAt: "2026-06-10T09:10:00.000Z",
        updatedAt: "2026-06-10T10:20:00.000Z"
      },
      {
        id: "AP20260610002",
        customerName: "陈先生",
        phone: "13900002222",
        address: "徐汇区漕溪北路 45 号",
        category: "furniture",
        itemDescription: "三人沙发一套，需要两人搬运",
        preferredDate: "2026-06-13",
        preferredTime: "14:00-18:00",
        status: "pending",
        recyclerName: "",
        estimatedAmount: 0,
        note: "",
        createdAt: "2026-06-10T11:02:00.000Z",
        updatedAt: "2026-06-10T11:02:00.000Z"
      }
    ];
    fs.writeFileSync(DATA_FILE, JSON.stringify(seed, null, 2));
  }
}

function readAppointments() {
  ensureDataFile();
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}

function writeAppointments(appointments) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(appointments, null, 2));
}

function ensureVoucherDataFile() {
  if (!fs.existsSync(path.dirname(VOUCHER_DATA_FILE))) {
    fs.mkdirSync(path.dirname(VOUCHER_DATA_FILE), { recursive: true });
  }
  if (!fs.existsSync(VOUCHER_DATA_FILE)) {
    const seed = {
      "AP20260610003": {
        appointmentId: "AP20260610003",
        items: [
          { name: "旧冰箱", quantity: 1, unitPrice: 80, subtotal: 80 },
          { name: "旧洗衣机", quantity: 1, unitPrice: 60, subtotal: 60 }
        ],
        finalAmount: 140,
        confirmedBy: "周师傅",
        confirmNote: "物品成色较好，客户配合搬运",
        confirmedAt: "2026-06-10T15:30:00.000Z",
        updatedAt: "2026-06-10T15:30:00.000Z"
      }
    };
    fs.writeFileSync(VOUCHER_DATA_FILE, JSON.stringify(seed, null, 2));
  }
}

function readVouchers() {
  ensureVoucherDataFile();
  return JSON.parse(fs.readFileSync(VOUCHER_DATA_FILE, "utf8"));
}

function writeVouchers(vouchers) {
  fs.writeFileSync(VOUCHER_DATA_FILE, JSON.stringify(vouchers, null, 2));
}

function validateVoucher(payload) {
  const errors = [];

  if (!payload.items || !Array.isArray(payload.items) || payload.items.length === 0) {
    errors.push("回收明细不能为空");
  } else {
    payload.items.forEach((item, idx) => {
      if (!String(item.name || "").trim()) {
        errors.push(`第 ${idx + 1} 项物品名称不能为空`);
      }

      const rawQty = item.quantity;
      if (rawQty === null || rawQty === undefined || rawQty === "") {
        errors.push(`第 ${idx + 1} 项数量不能为空`);
      } else {
        const qty = Number(rawQty);
        if (!Number.isFinite(qty)) {
          errors.push(`第 ${idx + 1} 项数量必须是有效数字`);
        } else if (qty <= 0) {
          errors.push(`第 ${idx + 1} 项数量必须大于 0`);
        }
      }

      const rawPrice = item.unitPrice;
      if (rawPrice === null || rawPrice === undefined || rawPrice === "") {
        errors.push(`第 ${idx + 1} 项单价不能为空`);
      } else {
        const price = Number(rawPrice);
        if (!Number.isFinite(price)) {
          errors.push(`第 ${idx + 1} 项单价必须是有效数字`);
        } else if (price < 0) {
          errors.push(`第 ${idx + 1} 项单价不能小于 0`);
        }
      }
    });
  }

  const rawFinal = payload.finalAmount;
  if (rawFinal === null || rawFinal === undefined || rawFinal === "") {
    errors.push("最终成交金额不能为空");
  } else {
    const finalAmount = Number(rawFinal);
    if (!Number.isFinite(finalAmount)) {
      errors.push("最终成交金额必须是有效数字");
    } else if (finalAmount < 0) {
      errors.push("最终成交金额不能小于 0");
    }
  }

  if (!String(payload.confirmedBy || "").trim()) {
    errors.push("确认人不能为空");
  }

  return errors;
}

function normalizeVoucher(appointmentId, payload, existing = null) {
  const now = new Date().toISOString();
  const items = payload.items.map(item => {
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    return {
      name: String(item.name).trim(),
      quantity,
      unitPrice,
      subtotal: Math.round(quantity * unitPrice * 100) / 100
    };
  });

  return {
    appointmentId,
    items,
    finalAmount: Number(payload.finalAmount),
    confirmedBy: String(payload.confirmedBy).trim(),
    confirmNote: String(payload.confirmNote || "").trim(),
    confirmedAt: existing ? existing.confirmedAt : now,
    updatedAt: now
  };
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type"
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, statusCode, message, details = []) {
  sendJson(res, statusCode, { message, details });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error("请求内容过大"));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (error) {
        reject(new Error("JSON 格式不正确"));
      }
    });
    req.on("error", reject);
  });
}

function createId() {
  const now = new Date();
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = String(now.getTime()).slice(-5);
  return `AP${datePart}${suffix}`;
}

function validateAppointment(payload) {
  const errors = [];
  const requiredFields = [
    ["customerName", "联系人"],
    ["phone", "联系电话"],
    ["address", "上门地址"],
    ["category", "回收品类"],
    ["itemDescription", "物品说明"],
    ["preferredDate", "预约日期"],
    ["preferredTime", "预约时段"]
  ];

  requiredFields.forEach(([field, label]) => {
    if (!String(payload[field] || "").trim()) {
      errors.push(`${label}不能为空`);
    }
  });

  if (payload.phone && !/^1[3-9]\d{9}$/.test(String(payload.phone).trim())) {
    errors.push("联系电话必须是 11 位大陆手机号");
  }

  if (payload.category && !recycleCategories.some(item => item.id === payload.category)) {
    errors.push("回收品类不存在");
  }

  return errors;
}

function normalizeAppointment(payload) {
  const now = new Date().toISOString();
  return {
    id: createId(),
    customerName: String(payload.customerName).trim(),
    phone: String(payload.phone).trim(),
    address: String(payload.address).trim(),
    category: String(payload.category).trim(),
    itemDescription: String(payload.itemDescription).trim(),
    preferredDate: String(payload.preferredDate).trim(),
    preferredTime: String(payload.preferredTime).trim(),
    status: "pending",
    recyclerName: "",
    estimatedAmount: 0,
    note: String(payload.note || "").trim(),
    createdAt: now,
    updatedAt: now
  };
}

function enrichAppointment(appointment) {
  const category = recycleCategories.find(item => item.id === appointment.category);
  const vouchers = readVouchers();
  const voucher = vouchers[appointment.id];
  const result = {
    ...appointment,
    categoryName: category ? category.name : appointment.category,
    statusName: statusMap[appointment.status] || appointment.status
  };
  if (voucher) {
    result.voucher = {
      itemCount: voucher.items.length,
      itemSummary: voucher.items.map(i => `${i.name}×${i.quantity}`).join("、"),
      finalAmount: voucher.finalAmount,
      confirmedBy: voucher.confirmedBy,
      confirmedAt: voucher.confirmedAt,
      confirmNote: voucher.confirmNote
    };
  }
  return result;
}

function filterAppointments(appointments, searchParams) {
  const status = searchParams.get("status");
  const keyword = String(searchParams.get("keyword") || "").trim().toLowerCase();

  return appointments.filter(appointment => {
    const statusMatched = !status || status === "all" || appointment.status === status;
    const keywordMatched =
      !keyword ||
      appointment.customerName.toLowerCase().includes(keyword) ||
      appointment.phone.includes(keyword) ||
      appointment.address.toLowerCase().includes(keyword) ||
      appointment.itemDescription.toLowerCase().includes(keyword);
    return statusMatched && keywordMatched;
  });
}

async function handleApi(req, res, url) {
  if (req.method === "OPTIONS") {
    sendJson(res, 204, {});
    return;
  }

  if (url.pathname === "/api/health" && req.method === "GET") {
    sendJson(res, 200, { status: "ok" });
    return;
  }

  if (url.pathname === "/api/categories" && req.method === "GET") {
    sendJson(res, 200, { data: recycleCategories });
    return;
  }

  if (url.pathname === "/api/appointments" && req.method === "GET") {
    const appointments = filterAppointments(readAppointments(), url.searchParams)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(enrichAppointment);
    sendJson(res, 200, { data: appointments });
    return;
  }

  if (url.pathname === "/api/appointments" && req.method === "POST") {
    const payload = await readBody(req);
    const errors = validateAppointment(payload);
    if (errors.length > 0) {
      sendError(res, 400, "预约信息未填写完整", errors);
      return;
    }

    const appointments = readAppointments();
    const appointment = normalizeAppointment(payload);
    appointments.push(appointment);
    writeAppointments(appointments);
    sendJson(res, 201, { data: enrichAppointment(appointment) });
    return;
  }

  const appointmentMatch = url.pathname.match(/^\/api\/appointments\/([^/]+)$/);
  if (appointmentMatch && req.method === "PATCH") {
    const id = decodeURIComponent(appointmentMatch[1]);
    const payload = await readBody(req);
    const appointments = readAppointments();
    const index = appointments.findIndex(item => item.id === id);

    if (index === -1) {
      sendError(res, 404, "预约单不存在");
      return;
    }

    const nextStatus = String(payload.status || appointments[index].status).trim();
    if (!statusMap[nextStatus]) {
      sendError(res, 400, "预约状态不正确");
      return;
    }

    appointments[index] = {
      ...appointments[index],
      status: nextStatus,
      recyclerName: String(payload.recyclerName ?? appointments[index].recyclerName ?? "").trim(),
      estimatedAmount: Number(payload.estimatedAmount ?? appointments[index].estimatedAmount ?? 0),
      note: String(payload.note ?? appointments[index].note ?? "").trim(),
      updatedAt: new Date().toISOString()
    };

    writeAppointments(appointments);
    sendJson(res, 200, { data: enrichAppointment(appointments[index]) });
    return;
  }

  const voucherMatch = url.pathname.match(/^\/api\/appointments\/([^/]+)\/voucher$/);
  if (voucherMatch) {
    const id = decodeURIComponent(voucherMatch[1]);
    const appointments = readAppointments();
    const appointment = appointments.find(item => item.id === id);

    if (!appointment) {
      sendError(res, 404, "预约单不存在");
      return;
    }

    if (req.method === "GET") {
      const vouchers = readVouchers();
      const voucher = vouchers[id];
      if (!voucher) {
        sendError(res, 404, "该预约单暂无回收凭证");
        return;
      }
      sendJson(res, 200, { data: voucher });
      return;
    }

    if (req.method === "PUT" || req.method === "POST") {
      if (appointment.status !== "completed") {
        sendError(res, 400, "只有已完成的预约单才能录入回收凭证");
        return;
      }

      const payload = await readBody(req);
      const errors = validateVoucher(payload);
      if (errors.length > 0) {
        sendError(res, 400, "凭证信息未填写完整", errors);
        return;
      }

      const vouchers = readVouchers();
      const existing = vouchers[id] || null;
      const voucher = normalizeVoucher(id, payload, existing);
      vouchers[id] = voucher;
      writeVouchers(vouchers);
      sendJson(res, 200, { data: voucher });
      return;
    }

    if (req.method === "DELETE") {
      const vouchers = readVouchers();
      if (!vouchers[id]) {
        sendError(res, 404, "该预约单暂无回收凭证");
        return;
      }
      delete vouchers[id];
      writeVouchers(vouchers);
      sendJson(res, 200, { data: { success: true } });
      return;
    }
  }

  sendError(res, 404, "接口不存在");
}

function serveStatic(req, res, url) {
  const requestedPath = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.normalize(path.join(FRONTEND_DIR, requestedPath));

  if (!filePath.startsWith(FRONTEND_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, content) => {
    if (error) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("页面不存在");
      return;
    }

    const ext = path.extname(filePath);
    const contentTypes = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8"
    };
    res.writeHead(200, { "Content-Type": contentTypes[ext] || "application/octet-stream" });
    res.end(content);
  });
}

ensureDataFile();
ensureVoucherDataFile();

const appointments = readAppointments();
if (!appointments.some(a => a.id === "AP20260610003")) {
  appointments.push({
    id: "AP20260610003",
    customerName: "张先生",
    phone: "13700003333",
    address: "静安区南京西路 100 号",
    category: "appliance",
    itemDescription: "冰箱和洗衣机各一台",
    preferredDate: "2026-06-09",
    preferredTime: "14:00-18:00",
    status: "completed",
    recyclerName: "周师傅",
    estimatedAmount: 130,
    note: "客户在家等候",
    createdAt: "2026-06-08T10:00:00.000Z",
    updatedAt: "2026-06-09T15:30:00.000Z"
  });
  writeAppointments(appointments);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    serveStatic(req, res, url);
  } catch (error) {
    sendError(res, 500, error.message || "服务异常");
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`旧物回收预约平台已启动：http://localhost:${PORT}`);
  });
}

module.exports = { server };
