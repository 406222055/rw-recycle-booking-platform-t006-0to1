const { server } = require("./server");
const fs = require("fs");
const path = require("path");

const PORT = 3100;
const baseUrl = `http://127.0.0.1:${PORT}`;
const dataFile = path.join(__dirname, "data", "appointments.json");
const voucherFile = path.join(__dirname, "data", "vouchers.json");
const dataSnapshot = fs.existsSync(dataFile) ? fs.readFileSync(dataFile, "utf8") : null;
const voucherSnapshot = fs.existsSync(voucherFile) ? fs.readFileSync(voucherFile, "utf8") : null;

async function request(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const body = await response.json();
  if (!response.ok) {
    throw new Error(body.message || `HTTP ${response.status}`);
  }
  return body.data || body;
}

async function run() {
  await new Promise(resolve => server.listen(PORT, "127.0.0.1", resolve));

  const health = await request("/api/health");
  if (health.status !== "ok") {
    throw new Error("健康检查失败");
  }

  const created = await request("/api/appointments", {
    method: "POST",
    body: JSON.stringify({
      customerName: "测试用户",
      phone: "13700003333",
      address: "测试路 1 号",
      category: "digital",
      itemDescription: "旧笔记本电脑一台",
      preferredDate: "2026-06-15",
      preferredTime: "14:00-18:00",
      note: "测试预约"
    })
  });

  const updated = await request(`/api/appointments/${created.id}`, {
    method: "PATCH",
    body: JSON.stringify({
      status: "completed",
      recyclerName: "测试师傅",
      estimatedAmount: 88
    })
  });

  if (updated.status !== "completed" || updated.recyclerName !== "测试师傅") {
    throw new Error("状态更新失败");
  }

  const appointments = await request("/api/appointments?keyword=测试用户");
  if (!appointments.some(item => item.id === created.id)) {
    throw new Error("预约查询失败");
  }

  const voucherPayload = {
    items: [
      { name: "旧笔记本电脑", quantity: 1, unitPrice: 80, subtotal: 80 },
      { name: "旧鼠标", quantity: 2, unitPrice: 5, subtotal: 10 }
    ],
    finalAmount: 90,
    confirmedBy: "测试师傅",
    confirmNote: "设备完好，客户满意"
  };
  const voucher = await request(`/api/appointments/${created.id}/voucher`, {
    method: "PUT",
    body: JSON.stringify(voucherPayload)
  });

  if (voucher.finalAmount !== 90 || voucher.items.length !== 2) {
    throw new Error("凭证保存失败");
  }

  const appointmentsWithVoucher = await request("/api/appointments?keyword=测试用户");
  const withVoucher = appointmentsWithVoucher.find(item => item.id === created.id);
  if (!withVoucher.voucher || withVoucher.voucher.finalAmount !== 90) {
    throw new Error("预约单凭证摘要缺失");
  }

  const fetchedVoucher = await request(`/api/appointments/${created.id}/voucher`);
  if (fetchedVoucher.confirmedBy !== "测试师傅") {
    throw new Error("凭证查询失败");
  }

  console.log(`smoke ok: ${created.id}`);
}

run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    server.close();
    if (dataSnapshot !== null) {
      fs.writeFileSync(dataFile, dataSnapshot);
    }
    if (voucherSnapshot !== null) {
      fs.writeFileSync(voucherFile, voucherSnapshot);
    } else if (fs.existsSync(voucherFile)) {
      fs.unlinkSync(voucherFile);
    }
  });
