const fs = require('node:fs');
const path = require('node:path');
const { buildDemoState, formatDateOffset } = require('./demoData');

const DEFAULT_DATA_FILE = path.join(__dirname, '..', 'data', 'store.json');

function getTodayStr(baseDate = new Date()) {
  return formatDateOffset(0, baseDate);
}

function diffDays(dateStr, baseDate = new Date()) {
  const todayStr = getTodayStr(baseDate);
  const [y1, m1, d1] = dateStr.split('-').map(Number);
  const [y2, m2, d2] = todayStr.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((t1 - t2) / 86400000);
}

function formatMoney(amount) {
  return `${Math.round(amount).toLocaleString('ru-RU')} ₽`;
}

function formatDateRu(dateStr) {
  if (!dateStr) return '—';
  const [y, m, d] = dateStr.split('-');
  return `${d}.${m}.${y}`;
}

function getRemaining(debt) {
  return Math.max(0, Number(debt.totalAmount) - Number(debt.paidAmount));
}

class Store {
  constructor(filePath = DEFAULT_DATA_FILE) {
    this.filePath = filePath;
    this.state = this.load();
  }

  load() {
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        return JSON.parse(raw);
      } catch {
        // Если файл повреждён, пересоздадим демо-данные
      }
    }
    const demo = buildDemoState();
    this.save(demo);
    return demo;
  }

  save(state = this.state) {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(this.filePath, JSON.stringify(state, null, 2), 'utf8');
  }

  resetDemo(baseDate = new Date()) {
    const subs = Array.isArray(this.state?.subscribers) ? this.state.subscribers : [];
    this.state = buildDemoState(baseDate);
    this.state.subscribers = subs;
    this.save();
    return this.state;
  }

  addSubscriber(chatId) {
    if (!this.state.subscribers.includes(chatId)) {
      this.state.subscribers.push(chatId);
      this.save();
    }
  }

  getActiveDebts() {
    return this.state.debts.filter((d) => getRemaining(d) > 0);
  }

  getDebtById(id) {
    return this.state.debts.find((d) => d.id === Number(id)) || null;
  }

  getDueTodayAndOverdue(baseDate = new Date()) {
    const active = this.getActiveDebts();
    const list = active.filter((d) => diffDays(d.dueDate, baseDate) <= 0);
    return this.sortDebtsByUrgency(list, baseDate);
  }

  sortDebtsByUrgency(list, baseDate = new Date()) {
    return [...list].sort((a, b) => {
      const daysA = diffDays(a.dueDate, baseDate);
      const daysB = diffDays(b.dueDate, baseDate);
      const overA = daysA < 0 ? 1 : 0;
      const overB = daysB < 0 ? 1 : 0;
      if (overA !== overB) return overB - overA;

      const prioA = a.priority === 'urgent' ? 1 : 0;
      const prioB = b.priority === 'urgent' ? 1 : 0;
      if (prioA !== prioB) return prioB - prioA;

      if (daysA !== daysB) return daysA - daysB;
      return getRemaining(b) - getRemaining(a);
    });
  }

  getSummary(baseDate = new Date()) {
    const active = this.getActiveDebts();
    let totalDebt = 0;
    let overdueCount = 0;
    let overdueSum = 0;
    let todayCount = 0;
    let todaySum = 0;
    let transferAvailableSum = 0;

    for (const d of active) {
      const rem = getRemaining(d);
      totalDebt += rem;
      const delta = diffDays(d.dueDate, baseDate);
      if (delta < 0) {
        overdueCount += 1;
        overdueSum += rem;
      } else if (delta === 0) {
        todayCount += 1;
        todaySum += rem;
      }
      if (d.canTransfer && delta <= 0) {
        transferAvailableSum += rem;
      }
    }

    return {
      activeCount: active.length,
      totalDebt,
      overdueCount,
      overdueSum,
      todayCount,
      todaySum,
      dueNowCount: overdueCount + todayCount,
      dueNowSum: overdueSum + todaySum,
      transferAvailableSum,
    };
  }

  addDebt({
    supplierName,
    category = 'Продукты',
    repName = '',
    phone = '',
    amount,
    dueDate,
    priority = 'normal',
    canTransfer = false,
    invoicePhotoId = null,
    note = '',
  }) {
    const debt = {
      id: this.state.nextDebtId++,
      supplierName: String(supplierName).trim(),
      category: String(category).trim() || 'Продукты',
      repName: String(repName).trim(),
      phone: String(phone).trim(),
      totalAmount: Number(amount),
      paidAmount: 0,
      dueDate,
      priority: priority === 'urgent' ? 'urgent' : 'normal',
      canTransfer: Boolean(canTransfer),
      invoicePhotoId: invoicePhotoId || null,
      note: String(note).trim(),
      createdAt: getTodayStr(),
    };
    this.state.debts.push(debt);
    this.save();
    return debt;
  }

  recordPayment({ debtId, amount, method = 'cash', note = '', signaturePhotoId = null, baseDate = new Date() }) {
    const debt = this.getDebtById(debtId);
    if (!debt) throw new Error('Долг не найден');
    const rem = getRemaining(debt);
    const pay = Math.min(Number(amount), rem);
    if (pay <= 0) throw new Error('Сумма оплаты должна быть больше нуля');

    debt.paidAmount += pay;
    const payment = {
      id: this.state.nextPaymentId++,
      debtId: debt.id,
      supplierName: debt.supplierName,
      repName: debt.repName,
      amount: pay,
      method: method === 'transfer' ? 'transfer' : 'cash',
      date: getTodayStr(baseDate),
      signaturePhotoId: signaturePhotoId || null,
      note: note || (getRemaining(debt) === 0 ? 'Закрыто полностью' : 'Частичная оплата'),
    };
    this.state.payments.unshift(payment);
    this.save();
    return { debt, payment, remaining: getRemaining(debt) };
  }

  attachSignaturePhoto(paymentId, photoId) {
    const payment = this.state.payments.find((p) => p.id === Number(paymentId));
    if (!payment) return null;
    payment.signaturePhotoId = photoId;
    this.save();
    return payment;
  }

  getDebtPhotos(debtId) {
    const debt = this.getDebtById(debtId);
    if (!debt) return [];
    const photos = [];
    if (debt.invoicePhotoId) {
      photos.push({ type: 'invoice', label: 'Накладная', fileId: debt.invoicePhotoId });
    }
    for (const p of this.state.payments) {
      if (p.debtId === Number(debtId) && p.signaturePhotoId) {
        photos.push({
          type: 'signature',
          label: `Подпись от ${formatDateRu(p.date)} (${formatMoney(p.amount)})`,
          fileId: p.signaturePhotoId,
        });
      }
    }
    return photos;
  }

  importCsv(csvText, baseDate = new Date()) {
    const clean = String(csvText || '').replace(/^\uFEFF/, '');
    const rawLines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (rawLines.length === 0) return { added: 0, skipped: 0 };

    const sep = rawLines[0].includes(';') ? ';' : ',';
    const parseRow = (line) =>
      line.split(sep).map((cell) => cell.trim().replace(/^"|"$/g, '').replace(/""/g, '"'));

    const firstCells = parseRow(rawLines[0]).map((c) => c.toLowerCase());
    const hasHeader = firstCells.some((c) =>
      c.includes('поставщик') || c.includes('сумма') || c.includes('остаток') || c.includes('дата')
    );

    const colIdx = {
      supplier: hasHeader ? firstCells.findIndex((c) => c.includes('поставщик')) : 0,
      amount: hasHeader
        ? firstCells.findIndex((c) => c.includes('остаток') || c.includes('сумма'))
        : 1,
      date: hasHeader ? firstCells.findIndex((c) => c.includes('дата')) : 2,
      rep: hasHeader ? firstCells.findIndex((c) => c.includes('торгов')) : 3,
      method: hasHeader ? firstCells.findIndex((c) => c.includes('способ')) : 4,
      priority: hasHeader ? firstCells.findIndex((c) => c.includes('приоритет')) : 5,
    };

    if (colIdx.supplier === -1) colIdx.supplier = 0;
    if (colIdx.amount === -1) colIdx.amount = 1;

    const startIndex = hasHeader ? 1 : 0;
    let added = 0;
    let skipped = 0;

    for (let i = startIndex; i < rawLines.length; i++) {
      const cells = parseRow(rawLines[i]);
      const firstCell = (cells[0] || '').toLowerCase();
      if (firstCell.includes('история выплат') || firstCell === 'выплата' || firstCell === 'закрыт') {
        break;
      }

      const supplierName = cells[colIdx.supplier] || '';
      const rawAmount = (cells[colIdx.amount] || '').replace(/\s+/g, '').replace(',', '.');
      const amount = Math.round(Number(rawAmount));
      if (!supplierName || !Number.isFinite(amount) || amount <= 0) {
        skipped += 1;
        continue;
      }

      let dueDate = getTodayStr(baseDate);
      const rawDate = colIdx.date >= 0 ? (cells[colIdx.date] || '') : '';
      const ruMatch = rawDate.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
      const isoMatch = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (ruMatch) {
        dueDate = `${ruMatch[3]}-${ruMatch[2]}-${ruMatch[1]}`;
      } else if (isoMatch) {
        dueDate = rawDate;
      }

      const repName = colIdx.rep >= 0 ? (cells[colIdx.rep] || '') : '';
      const methodRaw = colIdx.method >= 0 ? (cells[colIdx.method] || '').toLowerCase() : '';
      const prioRaw = colIdx.priority >= 0 ? (cells[colIdx.priority] || '').toLowerCase() : '';

      this.addDebt({
        supplierName,
        repName,
        amount,
        dueDate,
        canTransfer: methodRaw.includes('перевод'),
        priority: prioRaw.includes('сроч') ? 'urgent' : 'normal',
        note: 'Загружено из Excel (CSV)',
      });
      added += 1;
    }

    return { added, skipped };
  }

  rescheduleDebt(debtId, newDate) {
    const debt = this.getDebtById(debtId);
    if (!debt) throw new Error('Долг не найден');
    debt.dueDate = newDate;
    this.save();
    return debt;
  }

  /**
   * Главная функция: планирование выплат под реальный остаток наличных в кассе.
   * 1) Отдельно выделяет тех, кто согласен на перевод с карты (чтобы не тратить наличку).
   * 2) Среди наличных сначала закрывает просроченных и срочных.
   * 3) Если остаётся заметный остаток наличных (>= 3000 ₽), предлагает внести частичную оплату следующему в очереди.
   * 4) Остальных равномерно распределяет на завтра и послезавтра, чтобы не переносить всех скопом на один день.
   */
  planCashPayments(cashAvailable, baseDate = new Date()) {
    const cash = Math.max(0, Number(cashAvailable) || 0);
    const dueNow = this.getDueTodayAndOverdue(baseDate);

    const transferCandidates = dueNow.filter((d) => d.canTransfer);
    const cashCandidates = dueNow.filter((d) => !d.canTransfer);

    const payCashFull = [];
    let payCashPartial = null;
    const deferred = [];
    let cashLeft = cash;

    for (const debt of cashCandidates) {
      const rem = getRemaining(debt);
      if (cashLeft >= rem) {
        payCashFull.push({ debt, amount: rem });
        cashLeft -= rem;
      } else if (!payCashPartial && cashLeft >= 3000) {
        payCashPartial = {
          debt,
          payNow: cashLeft,
          remainingAfter: rem - cashLeft,
          suggestedDate: formatDateOffset(1, baseDate),
        };
        cashLeft = 0;
      } else {
        deferred.push(debt);
      }
    }

    // Равномерно распределяем перенесённых на +1, +2, +3 дня (максимум по 2–3 человека в день)
    const reschedulePlan = deferred.map((debt, index) => {
      const dayOffset = Math.min(3, Math.floor(index / 2) + 1);
      return {
        debt,
        newDate: formatDateOffset(dayOffset, baseDate),
        dayOffset,
      };
    });

    return {
      cashInput: cash,
      cashUsed: cash - cashLeft,
      cashLeft,
      payCashFull,
      payCashPartial,
      transferCandidates,
      reschedulePlan,
      totalDueCount: dueNow.length,
    };
  }

  applyReschedulePlan(reschedulePlan) {
    for (const item of reschedulePlan) {
      const debt = this.getDebtById(item.debt.id);
      if (debt) {
        debt.dueDate = item.newDate;
      }
    }
    this.save();
  }

  exportCsv() {
    const lines = [];
    lines.push('Тип;Дата;Поставщик;Торговый;Категория;Всего;Оплачено;Остаток;Способ;Приоритет;Примечание');

    for (const d of this.state.debts) {
      const rem = getRemaining(d);
      const status = rem === 0 ? 'Закрыт' : 'Долг';
      const method = d.canTransfer ? 'Нал / Перевод' : 'Только нал';
      const prio = d.priority === 'urgent' ? 'Срочный' : 'Обычный';
      lines.push(
        [
          status,
          formatDateRu(d.dueDate),
          d.supplierName,
          d.repName,
          d.category,
          d.totalAmount,
          d.paidAmount,
          rem,
          method,
          prio,
          d.note,
        ]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(';')
      );
    }

    lines.push('');
    lines.push('История выплат;Дата;Поставщик;Торговый;;Сумма;;;Способ;;Примечание');
    for (const p of this.state.payments) {
      const method = p.method === 'transfer' ? 'Перевод' : 'Наличные';
      lines.push(
        [
          'Выплата',
          formatDateRu(p.date),
          p.supplierName,
          p.repName || '',
          '',
          p.amount,
          '',
          '',
          method,
          '',
          p.note || '',
        ]
          .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
          .join(';')
      );
    }

    // UTF-8 BOM чтобы Excel в Windows сразу открыл кириллицу без кракозябр
    return '\uFEFF' + lines.join('\r\n');
  }
}

module.exports = {
  Store,
  getTodayStr,
  diffDays,
  formatMoney,
  formatDateRu,
  getRemaining,
};
