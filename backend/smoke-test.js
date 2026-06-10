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

async function requestExpectFail(path, options = {}, expectedStatus = 400) {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const body = await response.json();
  if (response.status !== expectedStatus) {
    throw new Error(`期望返回 ${expectedStatus}，实际返回 ${response.status}: ${body.message || ""}`);
  }
  return { status: response.status, body };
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

  // === 负向测试 ===

  // 场景1：缺少最终金额
  const missingFinal = await requestExpectFail(`/api/appointments/${created.id}/voucher`, {
    method: "PUT",
    body: JSON.stringify({
      items: [{ name: "旧笔记本", quantity: 1, unitPrice: 50 }],
      confirmedBy: "测试师傅"
    })
  }, 400);
  if (!missingFinal.body.details?.some(d => d.includes("最终成交金额不能为空"))) {
    throw new Error("负向测试失败：缺少最终金额未正确返回错误");
  }
  console.log(`[负向] 缺少最终金额 ✓ → ${missingFinal.body.details?.join("；")}`);

  // 场景2：缺少单价
  const missingPrice = await requestExpectFail(`/api/appointments/${created.id}/voucher`, {
    method: "PUT",
    body: JSON.stringify({
      items: [{ name: "旧笔记本", quantity: 1 }],
      finalAmount: 50,
      confirmedBy: "测试师傅"
    })
  }, 400);
  if (!missingPrice.body.details?.some(d => d.includes("单价不能为空"))) {
    throw new Error("负向测试失败：缺少单价未正确返回错误");
  }
  console.log(`[负向] 缺少单价 ✓ → ${missingPrice.body.details?.join("；")}`);

  // 场景3：非 completed 预约录入凭证
  const pendingAppointment = await request("/api/appointments", {
    method: "POST",
    body: JSON.stringify({
      customerName: "负向测试",
      phone: "13600004444",
      address: "测试路 2 号",
      category: "metal",
      itemDescription: "废纸箱一批",
      preferredDate: "2026-06-16",
      preferredTime: "09:00-12:00"
    })
  });

  const notCompleted = await requestExpectFail(`/api/appointments/${pendingAppointment.id}/voucher`, {
    method: "PUT",
    body: JSON.stringify({
      items: [{ name: "废纸箱", quantity: 10, unitPrice: 2 }],
      finalAmount: 20,
      confirmedBy: "测试师傅"
    })
  }, 400);
  if (!notCompleted.body.message?.includes("已完成的预约单才能录入回收凭证")) {
    throw new Error("负向测试失败：非 completed 预约未正确阻止录入凭证");
  }
  console.log(`[负向] 非 completed 预约录入凭证 ✓ → ${notCompleted.body.message}`);

  // 额外负向测试：单价为非数字、数量为空字符串、最终金额为 Infinity
  const invalidValues = await requestExpectFail(`/api/appointments/${created.id}/voucher`, {
    method: "PUT",
    body: JSON.stringify({
      items: [
        { name: "旧笔记本", quantity: "", unitPrice: "abc" },
        { name: "旧显示器", quantity: Infinity, unitPrice: -10 }
      ],
      finalAmount: NaN,
      confirmedBy: "测试师傅"
    })
  }, 400);
  console.log(`[负向] 非法数字值 ✓ → ${invalidValues.body.details?.join("；")}`);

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
