const { formatDateOffset } = require('./demoData');
const { diffDays, formatMoney, formatDateRu, getRemaining } = require('./store');

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const MAIN_MENU = {
  keyboard: [
    [{ text: '📋 Долги на сегодня' }, { text: '💵 План по кассе' }],
    [{ text: '➕ Записать приход' }, { text: '👥 Все торговые' }],
    [{ text: '📜 История выплат' }, { text: '🌅 Утренний отчёт' }],
    [{ text: '📊 Excel (выгрузка/загрузка)' }, { text: '🔄 Сбросить демо' }],
  ],
  resize_keyboard: true,
};

function statusBadge(debt, baseDate = new Date()) {
  const delta = diffDays(debt.dueDate, baseDate);
  if (delta < 0) return `🔴 просрочено ${Math.abs(delta)} дн.`;
  if (delta === 0) return '🟡 сегодня';
  if (delta === 1) return '🟢 завтра';
  return `🟢 ${formatDateRu(debt.dueDate)}`;
}

function methodBadge(debt) {
  return debt.canTransfer ? '💳 можно переводом' : '💵 только нал';
}

function priorityBadge(debt) {
  return debt.priority === 'urgent' ? '⚡ срочный' : 'обычный';
}

function parseAmount(text) {
  const cleaned = String(text || '')
    .replace(/\s+/g, '')
    .replace(/₽|руб\.?|р\.?/gi, '')
    .replace(',', '.');
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num);
}

class OgorodBotHandler {
  constructor(store, api, getNow = () => new Date()) {
    this.store = store;
    this.api = api;
    this.getNow = getNow;
    this.sessions = new Map(); // chatId -> { mode, step, data }
    this.lastPlans = new Map(); // chatId -> plan
  }

  getSession(chatId) {
    return this.sessions.get(chatId) || null;
  }

  setSession(chatId, session) {
    this.sessions.set(chatId, session);
  }

  clearSession(chatId) {
    this.sessions.delete(chatId);
  }

  async handleUpdate(update) {
    if (update.message) {
      await this.handleMessage(update.message);
    } else if (update.callback_query) {
      await this.handleCallback(update.callback_query);
    }
  }

  async handleMessage(msg) {
    const chatId = msg.chat.id;
    const text = (msg.text || '').trim();
    const photo = msg.photo || null;
    const document = msg.document || null;

    this.store.addSubscriber(chatId);

    // Если прислали CSV-файл из Excel — сразу импортируем
    if (document && String(document.file_name || '').toLowerCase().endsWith('.csv')) {
      this.clearSession(chatId);
      await this.handleCsvUpload(chatId, document);
      return;
    }

    // Команды и кнопки главного меню сбрасывают текущий ввод
    if (text === '/start' || text === '/help' || text === '🏠 Меню') {
      this.clearSession(chatId);
      await this.sendWelcome(chatId);
      return;
    }
    if (text === '📋 Долги на сегодня' || text === '/today') {
      this.clearSession(chatId);
      await this.sendDueToday(chatId);
      return;
    }
    if (text === '💵 План по кассе' || text === '/cash') {
      this.clearSession(chatId);
      await this.startCashPlanner(chatId);
      return;
    }
    if (text === '➕ Записать приход' || text === '/add') {
      this.clearSession(chatId);
      await this.startAddDebt(chatId);
      return;
    }
    if (text === '👥 Все торговые' || text === '/all') {
      this.clearSession(chatId);
      await this.sendAllSuppliers(chatId);
      return;
    }
    if (text === '📜 История выплат' || text === '/history') {
      this.clearSession(chatId);
      await this.sendHistory(chatId);
      return;
    }
    if (text === '🌅 Утренний отчёт' || text === '/morning') {
      this.clearSession(chatId);
      await this.sendMorningReport(chatId);
      return;
    }
    if (text === '📊 Выгрузить в Excel' || text === '📊 Excel (выгрузка/загрузка)' || text === '/export') {
      this.clearSession(chatId);
      await this.sendExcelMenu(chatId);
      return;
    }
    if (text === '🔄 Сбросить демо' || text === '/reset') {
      this.clearSession(chatId);
      this.store.resetDemo(this.getNow());
      await this.api.sendMessage(
        chatId,
        '🔄 <b>Демо-данные обновлены!</b>\nВсе 10 торговых по Дербенту снова в исходном состоянии с актуальными датами.',
        { reply_markup: MAIN_MENU }
      );
      return;
    }

    // Если пользователь в пошаговом сценарии
    const session = this.getSession(chatId);
    if (session) {
      await this.handleSessionInput(chatId, session, text, photo);
      return;
    }

    await this.api.sendMessage(
      chatId,
      'Выбери нужный раздел кнопками внизу 👇',
      { reply_markup: MAIN_MENU }
    );
  }

  async sendWelcome(chatId) {
    const s = this.store.getSummary(this.getNow());
    const text =
      `👋 <b>Учёт торговых — ${escapeHtml(this.store.state.storeName)}</b>\n` +
      `<i>Демо-версия с тестовыми суммами по поставщикам Дербента</i>\n\n` +
      `📊 <b>Сейчас по магазину:</b>\n` +
      `• Активных долгов: <b>${s.activeCount}</b> на <b>${formatMoney(s.totalDebt)}</b>\n` +
      `• Просрочено: <b>${s.overdueCount}</b> на <b>${formatMoney(s.overdueSum)}</b>\n` +
      `• К оплате сегодня: <b>${s.todayCount}</b> на <b>${formatMoney(s.todaySum)}</b>\n\n` +
      `💡 Попробуй сначала нажать <b>«💵 План по кассе»</b> — введи, например, <code>40000</code>, и бот сам разложит очередь оплат под остаток наличных.`;

    await this.api.sendMessage(chatId, text, { reply_markup: MAIN_MENU });
  }

  async sendDueToday(chatId) {
    const now = this.getNow();
    const list = this.store.getDueTodayAndOverdue(now);
    if (list.length === 0) {
      await this.api.sendMessage(
        chatId,
        '✅ <b>На сегодня долгов нет!</b> Все срочные оплаты закрыты или перенесены.',
        { reply_markup: MAIN_MENU }
      );
      return;
    }

    const total = list.reduce((sum, d) => sum + getRemaining(d), 0);
    const lines = [
      `📋 <b>Ждут оплату сегодня и просроченные (${list.length} шт.)</b>`,
      `Итого к выдаче: <b>${formatMoney(total)}</b>\n`,
    ];

    const keyboard = [];
    for (const d of list) {
      const rem = getRemaining(d);
      lines.push(
        `• <b>${escapeHtml(d.supplierName)}</b> (${escapeHtml(d.repName || d.category)})\n` +
          `  Сумма: <b>${formatMoney(rem)}</b> | ${statusBadge(d, now)} | ${methodBadge(d)}`
      );
      keyboard.push([
        {
          text: `${d.priority === 'urgent' ? '⚡ ' : ''}${d.supplierName} — ${formatMoney(rem)}`,
          callback_data: `debt:${d.id}`,
        },
      ]);
    }

    keyboard.push([{ text: '💵 Распределить по кассе', callback_data: 'open_cash_plan' }]);

    await this.api.sendMessage(chatId, lines.join('\n'), {
      reply_markup: { inline_keyboard: keyboard },
    });
  }

  async sendAllSuppliers(chatId) {
    const now = this.getNow();
    const list = this.store.sortDebtsByUrgency(this.store.getActiveDebts(), now);
    if (list.length === 0) {
      await this.api.sendMessage(chatId, '🎉 Все долги закрыты!', { reply_markup: MAIN_MENU });
      return;
    }

    const total = list.reduce((sum, d) => sum + getRemaining(d), 0);
    const lines = [
      `👥 <b>Все активные торговые (${list.length})</b>`,
      `Общий долг: <b>${formatMoney(total)}</b>\n`,
      'Нажми на любого поставщика, чтобы оплатить, внести часть или перенести дату:',
    ];

    const keyboard = list.map((d) => [
      {
        text: `${diffDays(d.dueDate, now) < 0 ? '🔴' : diffDays(d.dueDate, now) === 0 ? '🟡' : '🟢'} ${d.supplierName} — ${formatMoney(getRemaining(d))}`,
        callback_data: `debt:${d.id}`,
      },
    ]);

    await this.api.sendMessage(chatId, lines.join('\n'), {
      reply_markup: { inline_keyboard: keyboard },
    });
  }

  async sendDebtCard(chatId, debtId, editMessageId = null) {
    const now = this.getNow();
    const d = this.store.getDebtById(debtId);
    if (!d) {
      await this.api.sendMessage(chatId, 'Запись не найдена.');
      return;
    }
    const rem = getRemaining(d);
    const paidLine =
      d.paidAmount > 0
        ? `Уже оплачено: ${formatMoney(d.paidAmount)} из ${formatMoney(d.totalAmount)}\n`
        : '';

    const photos = this.store.getDebtPhotos(d.id);
    const text =
      `🧾 <b>${escapeHtml(d.supplierName)}</b>\n` +
      `Категория: ${escapeHtml(d.category)}\n` +
      (d.repName ? `Торговый: ${escapeHtml(d.repName)} ${d.phone ? `(${escapeHtml(d.phone)})` : ''}\n` : '') +
      `Статус: ${statusBadge(d, now)}\n` +
      `Приоритет: ${priorityBadge(d)} | ${methodBadge(d)}\n` +
      paidLine +
      `<b>Остаток долга: ${formatMoney(rem)}</b>\n` +
      (d.note ? `Комментарий: <i>${escapeHtml(d.note)}</i>\n` : '') +
      (photos.length > 0 ? `📎 Прикреплено фото: <b>${photos.length} шт.</b> (накладная/подпись)\n` : '');

    const inline_keyboard = [];
    if (rem > 0) {
      inline_keyboard.push([
        { text: `✅ Оплатить полностью (${formatMoney(rem)})`, callback_data: `payfull:${d.id}:cash` },
      ]);
      if (d.canTransfer) {
        inline_keyboard.push([
          { text: '💳 Закрыть переводом с карты', callback_data: `payfull:${d.id}:transfer` },
        ]);
      }
      inline_keyboard.push([
        { text: '✂️ Оплатить часть', callback_data: `paypart:${d.id}` },
        { text: '📅 Перенести дату', callback_data: `resched_menu:${d.id}` },
      ]);
      inline_keyboard.push([
        { text: '✉️ Текст торговому о дате', callback_data: `msg_rep:${d.id}` },
      ]);
    }
    if (photos.length > 0) {
      inline_keyboard.push([
        { text: `🖼 Посмотреть фото (${photos.length})`, callback_data: `show_photos:${d.id}` },
      ]);
    }
    inline_keyboard.push([{ text: '⬅️ К списку на сегодня', callback_data: 'back_today' }]);

    if (editMessageId) {
      await this.api.editMessageText(chatId, editMessageId, text, {
        reply_markup: { inline_keyboard },
      });
    } else {
      await this.api.sendMessage(chatId, text, {
        reply_markup: { inline_keyboard },
      });
    }
  }

  async startCashPlanner(chatId) {
    this.setSession(chatId, { mode: 'cash_plan', step: 'amount', data: {} });
    await this.api.sendMessage(
      chatId,
      '💵 <b>План оплат по кассе</b>\n\n' +
        'Сколько наличных сейчас есть в кассе на выдачу торговым?\n' +
        'Напиши сумму числом (например, <code>35000</code>) или выбери быстрый вариант:',
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: '25 000 ₽', callback_data: 'cash_quick:25000' },
              { text: '40 000 ₽', callback_data: 'cash_quick:40000' },
              { text: '60 000 ₽', callback_data: 'cash_quick:60000' },
            ],
          ],
        },
      }
    );
  }

  async showCashPlanResult(chatId, cashAmount) {
    const now = this.getNow();
    const plan = this.store.planCashPayments(cashAmount, now);
    this.lastPlans.set(chatId, plan);
    this.clearSession(chatId);

    const lines = [
      `💵 <b>План оплат на сегодня (в кассе: ${formatMoney(plan.cashInput)})</b>\n`,
    ];

    if (plan.totalDueCount === 0) {
      lines.push('✅ На сегодня срочных и просроченных долгов нет.');
      await this.api.sendMessage(chatId, lines.join('\n'), { reply_markup: MAIN_MENU });
      return;
    }

    if (plan.payCashFull.length > 0) {
      lines.push('<b>1. Выдать сегодня наличкой (в первую очередь):</b>');
      for (const item of plan.payCashFull) {
        lines.push(
          `✅ ${escapeHtml(item.debt.supplierName)} (${escapeHtml(item.debt.repName)}) — <b>${formatMoney(item.amount)}</b> (${statusBadge(item.debt, now)})`
        );
      }
      lines.push('');
    } else {
      lines.push('⚠️ На полную оплату наличкой сегодня не хватает ни на одного из первых в очереди.\n');
    }

    if (plan.payCashPartial) {
      const p = plan.payCashPartial;
      lines.push('<b>2. Остаток налички можно отдать частично (чтобы торговый видел движение):</b>');
      lines.push(
        `✂️ ${escapeHtml(p.debt.supplierName)} — отдать <b>${formatMoney(p.payNow)}</b>, остаток ${formatMoney(p.remainingAfter)} перенести на ${formatDateRu(p.suggestedDate)}\n`
      );
    }

    if (plan.transferCandidates.length > 0) {
      const trSum = plan.transferCandidates.reduce((s, d) => s + getRemaining(d), 0);
      lines.push(`<b>💳 Можно закрыть переводом с карты (не тратя наличку — ${formatMoney(trSum)}):</b>`);
      for (const d of plan.transferCandidates) {
        lines.push(`• ${escapeHtml(d.supplierName)} (${escapeHtml(d.repName)}) — <b>${formatMoney(getRemaining(d))}</b>`);
      }
      lines.push('');
    }

    if (plan.reschedulePlan.length > 0) {
      lines.push('<b>📅 Спокойно переносим (равномерно, не всех на завтра):</b>');
      for (const item of plan.reschedulePlan) {
        lines.push(
          `• ${escapeHtml(item.debt.supplierName)} (${formatMoney(getRemaining(item.debt))}) → <b>${formatDateRu(item.newDate)}</b>`
        );
      }
      lines.push('');
    }

    lines.push(`Останется наличных в кассе: <b>${formatMoney(plan.cashLeft)}</b>`);

    const inline_keyboard = [];
    if (plan.reschedulePlan.length > 0) {
      inline_keyboard.push([
        { text: '✅ Применить переносы дат автоматически', callback_data: 'apply_resched_plan' },
      ]);
    }
    inline_keyboard.push([
      { text: '💵 Посчитать с другой суммой', callback_data: 'open_cash_plan' },
      { text: '📋 Открыть долги', callback_data: 'back_today' },
    ]);

    await this.api.sendMessage(chatId, lines.join('\n'), {
      reply_markup: { inline_keyboard },
    });
  }

  async startAddDebt(chatId) {
    this.setSession(chatId, { mode: 'add_debt', step: 'supplier', data: {} });
    const existing = [...new Set(this.store.state.debts.map((d) => d.supplierName))].slice(0, 6);
    const keyboard = [];
    for (let i = 0; i < existing.length; i += 2) {
      const row = [{ text: existing[i], callback_data: `add_sup:${i}` }];
      if (existing[i + 1]) {
        row.push({ text: existing[i + 1], callback_data: `add_sup:${i + 1}` });
      }
      keyboard.push(row);
    }

    await this.api.sendMessage(
      chatId,
      '➕ <b>Новая запись прихода (10 секунд)</b>\n\n' +
        'Выбери поставщика из списка или просто напиши название нового торгового:',
      { reply_markup: { inline_keyboard: keyboard } }
    );
  }

  async sendHistory(chatId) {
    const items = this.store.state.payments.slice(0, 15);
    if (items.length === 0) {
      await this.api.sendMessage(chatId, 'История выплат пока пустая.', { reply_markup: MAIN_MENU });
      return;
    }

    const lines = ['📜 <b>Последние выплаты торговым:</b>\n'];
    for (const p of items) {
      const icon = p.method === 'transfer' ? '💳' : '💵';
      const sigMark = p.signaturePhotoId ? ' 📸 подпись' : '';
      lines.push(
        `${icon} <b>${formatDateRu(p.date)}</b> — ${escapeHtml(p.supplierName)}\n` +
          `   <b>${formatMoney(p.amount)}</b> (${p.method === 'transfer' ? 'перевод' : 'наличные'})${sigMark}${p.note ? ` · <i>${escapeHtml(p.note)}</i>` : ''}`
      );
    }

    await this.api.sendMessage(chatId, lines.join('\n'), { reply_markup: MAIN_MENU });
  }

  buildMorningReportText() {
    const now = this.getNow();
    const s = this.store.getSummary(now);
    const due = this.store.getDueTodayAndOverdue(now);

    const lines = [
      `🌅 <b>Утренний отчёт — ${formatDateRu(formatDateOffset(0, now))}</b>`,
      `<i>Вот такое сообщение приходит владельцу каждое утро в 09:00</i>\n`,
      `• Ждут оплату сегодня и просрочено: <b>${s.dueNowCount} торг.</b> на <b>${formatMoney(s.dueNowSum)}</b>`,
      `• Из них можно закрыть переводом: <b>${formatMoney(s.transferAvailableSum)}</b>`,
      `• Всего по всем поставщикам: <b>${formatMoney(s.totalDebt)}</b>\n`,
    ];

    if (due.length > 0) {
      lines.push('<b>В очереди первыми:</b>');
      for (const d of due.slice(0, 5)) {
        lines.push(
          `• ${escapeHtml(d.supplierName)} — <b>${formatMoney(getRemaining(d))}</b> (${statusBadge(d, now)}, ${methodBadge(d)})`
        );
      }
    } else {
      lines.push('✅ На сегодня срочных оплат нет.');
    }

    return lines.join('\n');
  }

  async sendMorningReport(chatId) {
    await this.api.sendMessage(chatId, this.buildMorningReportText(), {
      reply_markup: {
        inline_keyboard: [[{ text: '💵 Ввести наличку в кассе', callback_data: 'open_cash_plan' }]],
      },
    });
  }

  async sendExcelMenu(chatId) {
    await this.api.sendMessage(
      chatId,
      '📊 <b>Работа с Excel</b>\n\n' +
        '• Нажми <b>«Выгрузить таблицу»</b>, чтобы скачать все долги и историю выплат.\n' +
        '• Или просто отправь сюда <b>.csv</b> файл из вашего Excel — бот сам подтянет поставщиков и суммы.',
      {
        reply_markup: {
          inline_keyboard: [
            [{ text: '📤 Выгрузить таблицу в Excel', callback_data: 'excel_export' }],
            [{ text: '📥 Инструкция по загрузке из Excel', callback_data: 'excel_import_help' }],
          ],
        },
      }
    );
  }

  async handleCsvUpload(chatId, document) {
    try {
      const fileInfo = await this.api.getFile(document.file_id);
      const csvText = await this.api.downloadFileText(fileInfo.file_path);
      const res = this.store.importCsv(csvText, this.getNow());
      await this.api.sendMessage(
        chatId,
        `✅ <b>Таблица загружена!</b>\n\n` +
          `• Добавлено записей: <b>${res.added}</b>\n` +
          (res.skipped > 0 ? `• Пропущено строк: ${res.skipped}\n` : '') +
          `\nТеперь можно сразу нажать <b>«💵 План по кассе»</b> или <b>«📋 Долги на сегодня»</b>.`,
        { reply_markup: MAIN_MENU }
      );
    } catch (err) {
      await this.api.sendMessage(
        chatId,
        `Не получилось прочитать файл (${escapeHtml(err.message)}). Сохрани таблицу в Excel как CSV (разделитель — точка с запятой) и отправь снова.`,
        { reply_markup: MAIN_MENU }
      );
    }
  }

  async sendCsvExport(chatId) {
    const csv = this.store.exportCsv();
    const today = formatDateOffset(0, this.getNow());
    const filename = `ogorod_dolgi_${today}.csv`;
    await this.api.sendDocument(
      chatId,
      filename,
      Buffer.from(csv, 'utf8'),
      '📊 Выгрузка долгов и истории выплат (открывается прямо в Excel).'
    );
  }

  async handleSessionInput(chatId, session, text, photo) {
    if (session.mode === 'cash_plan' && session.step === 'amount') {
      const amount = parseAmount(text);
      if (!amount) {
        await this.api.sendMessage(chatId, 'Напиши сумму числом, например <code>40000</code>.');
        return;
      }
      await this.showCashPlanResult(chatId, amount);
      return;
    }

    if (session.mode === 'attach_signature' && session.step === 'photo') {
      if (!photo || photo.length === 0) {
        await this.api.sendMessage(
          chatId,
          'Отправь фото подписанного листка/чека или нажми «Пропустить» ниже.'
        );
        return;
      }
      const fileId = photo[photo.length - 1].file_id;
      const payment = this.store.attachSignaturePhoto(session.data.paymentId, fileId);
      this.clearSession(chatId);
      await this.api.sendMessage(
        chatId,
        `📸 <b>Фото подписи сохранено!</b>\n` +
          `Прикреплено к выплате <b>${escapeHtml(payment.supplierName)}</b> (${formatMoney(payment.amount)}).\n` +
          `Теперь в любой момент можно открыть карточку долга и посмотреть подпись.`,
        { reply_markup: MAIN_MENU }
      );
      return;
    }

    if (session.mode === 'pay_partial' && session.step === 'amount') {
      const amount = parseAmount(text);
      if (!amount) {
        await this.api.sendMessage(chatId, 'Введи сумму оплаты числом, например <code>5000</code>.');
        return;
      }
      session.data.amount = amount;
      session.step = 'method';
      await this.api.sendMessage(
        chatId,
        `Записать частичную оплату <b>${formatMoney(amount)}</b> — как оплатили?`,
        {
          reply_markup: {
            inline_keyboard: [
              [
                { text: '💵 Наличными', callback_data: 'paypart_confirm:cash' },
                { text: '💳 Переводом', callback_data: 'paypart_confirm:transfer' },
              ],
            ],
          },
        }
      );
      return;
    }

    if (session.mode === 'add_debt') {
      if (session.step === 'supplier') {
        if (!text) {
          await this.api.sendMessage(chatId, 'Напиши название поставщика текстом.');
          return;
        }
        session.data.supplierName = text;
        session.step = 'amount';
        await this.api.sendMessage(
          chatId,
          `Поставщик: <b>${escapeHtml(text)}</b>.\nВведи сумму накладной в рублях (например <code>14500</code>):`
        );
        return;
      }

      if (session.step === 'amount') {
        const amount = parseAmount(text);
        if (!amount) {
          await this.api.sendMessage(chatId, 'Напиши сумму числом, например <code>14500</code>.');
          return;
        }
        session.data.amount = amount;
        session.step = 'due';
        await this.api.sendMessage(chatId, 'Когда нужно оплатить?', {
          reply_markup: {
            inline_keyboard: [
              [
                { text: 'Сегодня', callback_data: 'add_due:0' },
                { text: 'Завтра', callback_data: 'add_due:1' },
              ],
              [
                { text: 'Через 3 дня', callback_data: 'add_due:3' },
                { text: 'Через 7 дней', callback_data: 'add_due:7' },
              ],
            ],
          },
        });
        return;
      }

      if (session.step === 'photo') {
        if (photo && photo.length > 0) {
          session.data.invoicePhotoId = photo[photo.length - 1].file_id;
        }
        const debt = this.store.addDebt({
          supplierName: session.data.supplierName,
          amount: session.data.amount,
          dueDate: session.data.dueDate,
          priority: session.data.priority,
          canTransfer: session.data.canTransfer,
          invoicePhotoId: session.data.invoicePhotoId || null,
          note: session.data.invoicePhotoId ? 'С фото накладной' : 'Добавлено через бота',
        });
        this.clearSession(chatId);
        await this.api.sendMessage(
          chatId,
          `✅ <b>Записано!</b>\n\n` +
            `• Поставщик: <b>${escapeHtml(debt.supplierName)}</b>\n` +
            `• Сумма: <b>${formatMoney(debt.totalAmount)}</b>\n` +
            `• Оплата до: <b>${formatDateRu(debt.dueDate)}</b>\n` +
            `• ${priorityBadge(debt)} | ${methodBadge(debt)}` +
            (debt.invoicePhotoId ? '\n• 📎 Фото накладной сохранено' : ''),
          { reply_markup: MAIN_MENU }
        );
        return;
      }
    }
  }

  async handleCallback(cb) {
    const chatId = cb.message.chat.id;
    const messageId = cb.message.message_id;
    const data = cb.data || '';

    await this.api.answerCallbackQuery(cb.id);

    if (data === 'back_today') {
      await this.sendDueToday(chatId);
      return;
    }

    if (data === 'open_cash_plan') {
      await this.startCashPlanner(chatId);
      return;
    }

    if (data.startsWith('cash_quick:')) {
      const amount = Number(data.split(':')[1]);
      await this.showCashPlanResult(chatId, amount);
      return;
    }

    if (data === 'apply_resched_plan') {
      const plan = this.lastPlans.get(chatId);
      if (!plan || !plan.reschedulePlan.length) {
        await this.api.sendMessage(chatId, 'План переносов уже применён или устарел.');
        return;
      }
      this.store.applyReschedulePlan(plan.reschedulePlan);
      this.lastPlans.delete(chatId);
      const lines = ['✅ <b>Переносы применены!</b> Новые даты оплат:\n'];
      for (const item of plan.reschedulePlan) {
        lines.push(`• ${escapeHtml(item.debt.supplierName)} → <b>${formatDateRu(item.newDate)}</b>`);
      }
      await this.api.sendMessage(chatId, lines.join('\n'), { reply_markup: MAIN_MENU });
      return;
    }

    if (data.startsWith('debt:')) {
      const id = Number(data.split(':')[1]);
      await this.sendDebtCard(chatId, id, messageId);
      return;
    }

    if (data === 'excel_export') {
      await this.sendCsvExport(chatId);
      return;
    }

    if (data === 'excel_import_help') {
      await this.api.sendMessage(
        chatId,
        '📥 <b>Как загрузить долги из вашего Excel:</b>\n\n' +
          '1. В Excel сделай колонки: <code>Поставщик | Сумма | Дата | Торговый | Способ</code> (или просто выгрузи шаблон кнопкой выше).\n' +
          '2. Нажми «Сохранить как» → <b>CSV UTF-8 (разделители — запятые или точка с запятой)</b>.\n' +
          '3. Просто отправь этот файл сюда в чат — бот сам добавит все строки.',
        { reply_markup: MAIN_MENU }
      );
      return;
    }

    if (data.startsWith('show_photos:')) {
      const id = Number(data.split(':')[1]);
      const photos = this.store.getDebtPhotos(id);
      if (photos.length === 0) {
        await this.api.sendMessage(chatId, 'Фотографий пока нет.');
        return;
      }
      for (const p of photos) {
        await this.api.sendPhoto(chatId, p.fileId, `📎 ${escapeHtml(p.label)}`);
      }
      return;
    }

    if (data.startsWith('attach_sig:')) {
      const paymentId = Number(data.split(':')[1]);
      this.setSession(chatId, {
        mode: 'attach_signature',
        step: 'photo',
        data: { paymentId },
      });
      await this.api.sendMessage(
        chatId,
        '📸 Отправь сюда <b>фото листа/накладной с подписью торгового</b> — оно сохранится для страховки:',
        {
          reply_markup: {
            inline_keyboard: [[{ text: 'Пропустить', callback_data: 'back_today' }]],
          },
        }
      );
      return;
    }

    if (data.startsWith('payfull:')) {
      const [, idStr, method] = data.split(':');
      const debt = this.store.getDebtById(Number(idStr));
      if (!debt) return;
      const rem = getRemaining(debt);
      if (rem <= 0) {
        await this.api.sendMessage(chatId, 'Этот долг уже закрыт.');
        return;
      }
      const res = this.store.recordPayment({
        debtId: debt.id,
        amount: rem,
        method,
        baseDate: this.getNow(),
      });
      await this.api.editMessageText(
        chatId,
        messageId,
        `✅ <b>Оплата записана!</b>\n\n` +
          `Поставщик: <b>${escapeHtml(debt.supplierName)}</b>\n` +
          `Сумма: <b>${formatMoney(rem)}</b> (${method === 'transfer' ? 'перевод' : 'наличные'})\n` +
          `Долг полностью закрыт и добавлен в историю.`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: '📸 Прикрепить фото подписи торгового', callback_data: `attach_sig:${res.payment.id}` }],
              [{ text: '📋 Вернуться к долгам', callback_data: 'back_today' }],
            ],
          },
        }
      );
      return;
    }

    if (data.startsWith('paypart:')) {
      const id = Number(data.split(':')[1]);
      const debt = this.store.getDebtById(id);
      if (!debt) return;
      this.setSession(chatId, {
        mode: 'pay_partial',
        step: 'amount',
        data: { debtId: id },
      });
      await this.api.sendMessage(
        chatId,
        `✂️ <b>Частичная оплата — ${escapeHtml(debt.supplierName)}</b>\n` +
          `Сейчас остаток: <b>${formatMoney(getRemaining(debt))}</b>.\n` +
          `Напиши сумму, которую отдаёшь сейчас (например <code>5000</code>):`
      );
      return;
    }

    if (data.startsWith('paypart_confirm:')) {
      const method = data.split(':')[1];
      const session = this.getSession(chatId);
      if (!session || session.mode !== 'pay_partial') return;
      const res = this.store.recordPayment({
        debtId: session.data.debtId,
        amount: session.data.amount,
        method,
        baseDate: this.getNow(),
      });
      this.clearSession(chatId);
      await this.api.editMessageText(
        chatId,
        messageId,
        `✅ <b>Частичная оплата записана!</b>\n\n` +
          `Поставщик: <b>${escapeHtml(res.debt.supplierName)}</b>\n` +
          `Выдано: <b>${formatMoney(res.payment.amount)}</b> (${method === 'transfer' ? 'перевод' : 'наличные'})\n` +
          `Новый остаток: <b>${formatMoney(res.remaining)}</b>`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: '📸 Прикрепить фото подписи торгового', callback_data: `attach_sig:${res.payment.id}` }],
              [{ text: '📋 К долгам на сегодня', callback_data: 'back_today' }],
            ],
          },
        }
      );
      return;
    }

    if (data.startsWith('resched_menu:')) {
      const id = Number(data.split(':')[1]);
      const now = this.getNow();
      await this.api.editMessageText(
        chatId,
        messageId,
        '📅 <b>На какой день перенести оплату?</b>',
        {
          reply_markup: {
            inline_keyboard: [
              [
                { text: `Завтра (${formatDateRu(formatDateOffset(1, now))})`, callback_data: `resched:${id}:1` },
              ],
              [
                { text: `Послезавтра (${formatDateRu(formatDateOffset(2, now))})`, callback_data: `resched:${id}:2` },
              ],
              [
                { text: `Через 3 дня (${formatDateRu(formatDateOffset(3, now))})`, callback_data: `resched:${id}:3` },
              ],
              [{ text: '⬅️ Назад', callback_data: `debt:${id}` }],
            ],
          },
        }
      );
      return;
    }

    if (data.startsWith('resched:')) {
      const [, idStr, offsetStr] = data.split(':');
      const id = Number(idStr);
      const newDate = formatDateOffset(Number(offsetStr), this.getNow());
      const debt = this.store.rescheduleDebt(id, newDate);
      await this.api.editMessageText(
        chatId,
        messageId,
        `📅 <b>Оплата перенесена!</b>\n\n` +
          `${escapeHtml(debt.supplierName)} → новая дата: <b>${formatDateRu(newDate)}</b>.\n\n` +
          `Можешь сразу переслать торговому короткое сообщение, чтобы он зря не приезжал:`,
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: '✉️ Показать текст для торгового', callback_data: `msg_rep:${debt.id}` }],
              [{ text: '📋 К долгам на сегодня', callback_data: 'back_today' }],
            ],
          },
        }
      );
      return;
    }

    if (data.startsWith('msg_rep:')) {
      const id = Number(data.split(':')[1]);
      const debt = this.store.getDebtById(id);
      if (!debt) return;
      const rem = getRemaining(debt);
      const repGreeting = debt.repName ? `${debt.repName}, привет!` : 'Привет!';
      const msgText =
        `${repGreeting} Магазин «Огород». По оплате (${formatMoney(rem)}) поставили тебя в график на ${formatDateRu(debt.dueDate)}, деньги будут готовы, чтобы ты зря не заезжал.`;
      await this.api.sendMessage(
        chatId,
        `✉️ <b>Готовое сообщение торговому (просто скопируй и отправь):</b>\n\n<code>${escapeHtml(msgText)}</code>`,
        { reply_markup: MAIN_MENU }
      );
      return;
    }

    // Шаги добавления нового прихода
    if (data.startsWith('add_sup:')) {
      const idx = Number(data.split(':')[1]);
      const existing = [...new Set(this.store.state.debts.map((d) => d.supplierName))].slice(0, 6);
      const name = existing[idx];
      if (!name) return;
      const session = this.getSession(chatId) || { mode: 'add_debt', step: 'amount', data: {} };
      session.data.supplierName = name;
      session.step = 'amount';
      this.setSession(chatId, session);
      await this.api.sendMessage(
        chatId,
        `Поставщик: <b>${escapeHtml(name)}</b>.\nВведи сумму накладной в рублях (например <code>14500</code>):`
      );
      return;
    }

    if (data.startsWith('add_due:')) {
      const offset = Number(data.split(':')[1]);
      const session = this.getSession(chatId);
      if (!session || session.mode !== 'add_debt') return;
      session.data.dueDate = formatDateOffset(offset, this.getNow());
      session.step = 'options';
      await this.api.editMessageText(
        chatId,
        messageId,
        'Как этот торговый принимает оплату и насколько он срочный?',
        {
          reply_markup: {
            inline_keyboard: [
              [{ text: '⚡ Срочный · только нал', callback_data: 'add_opt:urgent:0' }],
              [{ text: '⚡ Срочный · можно переводом', callback_data: 'add_opt:urgent:1' }],
              [{ text: 'Обычный · только нал', callback_data: 'add_opt:normal:0' }],
              [{ text: 'Обычный · можно переводом', callback_data: 'add_opt:normal:1' }],
            ],
          },
        }
      );
      return;
    }

    if (data.startsWith('add_opt:')) {
      const [, priority, canTr] = data.split(':');
      const session = this.getSession(chatId);
      if (!session || session.mode !== 'add_debt') return;
      session.data.priority = priority;
      session.data.canTransfer = canTr === '1';
      session.step = 'photo';
      await this.api.editMessageText(
        chatId,
        messageId,
        '📸 Отправь <b>фото накладной</b> прямо сюда в чат или нажми кнопку ниже, чтобы сохранить без фото:',
        {
          reply_markup: {
            inline_keyboard: [[{ text: '✅ Сохранить без фото', callback_data: 'add_save_nophoto' }]],
          },
        }
      );
      return;
    }

    if (data === 'add_save_nophoto') {
      const session = this.getSession(chatId);
      if (!session || session.mode !== 'add_debt') return;
      const debt = this.store.addDebt({
        supplierName: session.data.supplierName,
        amount: session.data.amount,
        dueDate: session.data.dueDate,
        priority: session.data.priority,
        canTransfer: session.data.canTransfer,
        note: 'Добавлено через бота',
      });
      this.clearSession(chatId);
      await this.api.editMessageText(
        chatId,
        messageId,
        `✅ <b>Приход записан!</b>\n\n` +
          `• Поставщик: <b>${escapeHtml(debt.supplierName)}</b>\n` +
          `• Сумма: <b>${formatMoney(debt.totalAmount)}</b>\n` +
          `• Оплата до: <b>${formatDateRu(debt.dueDate)}</b>\n` +
          `• ${priorityBadge(debt)} | ${methodBadge(debt)}`,
        {
          reply_markup: {
            inline_keyboard: [[{ text: '📋 Открыть долги на сегодня', callback_data: 'back_today' }]],
          },
        }
      );
    }
  }
}

module.exports = {
  OgorodBotHandler,
  MAIN_MENU,
  parseAmount,
};
