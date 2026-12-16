// Лёгкий клиент Telegram Bot API на встроенном fetch (Node.js 18+/24) без лишних зависимостей.

class TelegramApi {
  constructor(token) {
    this.token = token;
    this.baseUrl = `https://api.telegram.org/bot${token}`;
  }

  async call(method, payload = {}) {
    const res = await fetch(`${this.baseUrl}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!data.ok) {
      const err = new Error(`Telegram API ${method}: ${data.description || res.statusText}`);
      err.code = data.error_code;
      throw err;
    }
    return data.result;
  }

  async sendMessage(chatId, text, extra = {}) {
    return this.call('sendMessage', {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      ...extra,
    });
  }

  async editMessageText(chatId, messageId, text, extra = {}) {
    return this.call('editMessageText', {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: 'HTML',
      ...extra,
    });
  }

  async answerCallbackQuery(callbackQueryId, text = '', showAlert = false) {
    return this.call('answerCallbackQuery', {
      callback_query_id: callbackQueryId,
      text,
      show_alert: showAlert,
    });
  }

  async sendPhoto(chatId, photoId, caption = '') {
    return this.call('sendPhoto', {
      chat_id: chatId,
      photo: photoId,
      caption,
      parse_mode: 'HTML',
    });
  }

  async getFile(fileId) {
    return this.call('getFile', { file_id: fileId });
  }

  async downloadFileText(filePath) {
    const res = await fetch(`https://api.telegram.org/file/bot${this.token}/${filePath}`);
    if (!res.ok) {
      throw new Error(`Ошибка загрузки файла: ${res.statusText}`);
    }
    return res.text();
  }

  async sendDocument(chatId, filename, contentBuffer, caption = '') {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    if (caption) form.append('caption', caption);
    const blob = new Blob([contentBuffer], { type: 'text/csv;charset=utf-8' });
    form.append('document', blob, filename);

    const res = await fetch(`${this.baseUrl}/sendDocument`, {
      method: 'POST',
      body: form,
    });
    const data = await res.json();
    if (!data.ok) {
      throw new Error(`Telegram API sendDocument: ${data.description || res.statusText}`);
    }
    return data.result;
  }

  async setMyCommands(commands) {
    return this.call('setMyCommands', { commands });
  }

  async getUpdates(offset = 0, timeout = 25) {
    return this.call('getUpdates', {
      offset,
      timeout,
      allowed_updates: ['message', 'callback_query'],
    });
  }
}

module.exports = { TelegramApi };
