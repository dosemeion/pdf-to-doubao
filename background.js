// background.js - 后台服务工作者

// 监听来自 popup 的消息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'SEND_TO_DOUBAO') {
    handleSendToDoubao(message.data);
    sendResponse({ success: true });
  }
  return true;
});

// 处理发送到豆包的操作
async function handleSendToDoubao({ pdfUrl, title, isLocal, fileDataUrl, fileName }) {
  try {
    if (!isLocal) {
      // 远程 URL：存储提示词（供新标签页加载后读取）
      await chrome.storage.session.set({
        doubao_pending: {
          isLocal: false,
          message: buildPrompt(pdfUrl),
          timestamp: Date.now()
        }
      });
    }

    // 查找已打开的豆包标签页
    const existingTabs = await chrome.tabs.query({
      url: 'https://www.doubao.com/chat/*'
    });

    let doubaoTab;

    if (existingTabs.length > 0) {
      doubaoTab = existingTabs[0];
      await chrome.tabs.update(doubaoTab.id, { active: true });
      await chrome.windows.update(doubaoTab.windowId, { focused: true });

      if (isLocal) {
        await chrome.scripting.executeScript({
          target: { tabId: doubaoTab.id },
          func: injectLocalFileToDoubao,
          args: [fileDataUrl, fileName, buildPrompt(null)]
        });
      } else {
        await chrome.scripting.executeScript({
          target: { tabId: doubaoTab.id },
          func: injectMessageToDoubao,
          args: [buildPrompt(pdfUrl)]
        });
      }
    } else {
      doubaoTab = await chrome.tabs.create({
        url: 'https://www.doubao.com/chat/'
      });

      if (isLocal) {
        waitForTabLoad(doubaoTab.id, null, fileDataUrl, fileName, buildPrompt(null));
      } else {
        waitForTabLoad(doubaoTab.id, buildPrompt(pdfUrl));
      }
    }
  } catch (error) {
    console.error('打开豆包失败:', error);
  }
}

// 等待标签页加载完成
function waitForTabLoad(tabId, message, fileDataUrl, fileName, filePrompt) {
  const listener = (updatedTabId, changeInfo) => {
    if (updatedTabId !== tabId) return;
    if (changeInfo.status !== 'complete') return;

    chrome.tabs.onUpdated.removeListener(listener);

    setTimeout(() => {
      if (fileDataUrl) {
        chrome.scripting.executeScript({
          target: { tabId },
          func: injectLocalFileToDoubao,
          args: [fileDataUrl, fileName, filePrompt]
        });
      } else {
        chrome.scripting.executeScript({
          target: { tabId },
          func: injectMessageToDoubao,
          args: [message]
        });
      }
    }, 500);
  };

  chrome.tabs.onUpdated.addListener(listener);
  setTimeout(() => chrome.tabs.onUpdated.removeListener(listener), 30000);
}

// 在豆包页面注入本地文件（此函数在目标页面上下文执行，必须完全自包含）
function injectLocalFileToDoubao(fileDataUrl, fileName, prompt) {
  const MAX_RETRIES = 15;
  let retryCount = 0;

  function dataUrlToFile(dataUrl, name) {
    const arr = dataUrl.split(',');
    const mime = arr[0].match(/:(.*?);/)[1];
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) u8arr[n] = bstr.charCodeAt(n);
    return new File([u8arr], name, { type: mime });
  }

  function findFileInput() {
    return document.querySelector('input[type="file"][accept*="pdf"]')
      || document.querySelector('input[type="file"]');
  }

  function findUploadTrigger() {
    const candidates = [...document.querySelectorAll('button, label, span, div')];
    for (const el of candidates) {
      const label = (el.getAttribute('aria-label') || '').toLowerCase();
      const title = (el.getAttribute('title') || '').toLowerCase();
      const cls = (el.className || '').toLowerCase();
      if (
        label.includes('附件') || label.includes('上传') || label.includes('attach') ||
        label.includes('file') || label.includes('upload') ||
        title.includes('附件') || title.includes('上传') ||
        cls.includes('attach') || cls.includes('upload') || cls.includes('file')
      ) {
        return el;
      }
    }
    return null;
  }

  function findSendButton() {
    const candidates = [
      ...document.querySelectorAll('button[type="submit"]'),
      ...document.querySelectorAll('button')
    ];
    for (const btn of candidates) {
      const text = (btn.textContent || '').trim();
      const label = (btn.getAttribute('aria-label') || '').toLowerCase();
      const title = (btn.getAttribute('title') || '').toLowerCase();
      if (
        text === '发送' || text === 'Send' ||
        label.includes('发送') || label.includes('send') ||
        title.includes('发送') || title.includes('send')
      ) return btn;
      const svg = btn.querySelector('svg');
      if (svg) {
        const parent = btn.closest('form') || btn.closest('[class*="input"]');
        if (parent) return btn;
      }
    }
    return null;
  }

  // 第一步：填入提示词
  function injectPrompt() {
    const selectors = [
      'textarea[class*="input"]',
      'div[contenteditable="true"][class*="input"]',
      'div[contenteditable="true"][class*="editor"]',
      'div[contenteditable="true"]',
      'textarea'
    ];

    let inputEl = null;
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) { inputEl = el; break; }
    }

    if (!inputEl) return false;

    inputEl.click();
    inputEl.focus();

    if (inputEl.tagName === 'TEXTAREA') {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, 'value'
      ).set;
      nativeSetter.call(inputEl, prompt);
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (inputEl.isContentEditable) {
      inputEl.innerHTML = '';
      document.execCommand('insertText', false, prompt);
      if (!inputEl.textContent.trim()) {
        inputEl.textContent = prompt;
        inputEl.dispatchEvent(new InputEvent('input', {
          bubbles: true, cancelable: true,
          inputType: 'insertText', data: prompt
        }));
      }
    }

    return true;
  }

  // 第二步：上传文件
  function tryUpload() {
    retryCount++;

    // 优先直接找 DOM 中的 file input（包括隐藏的）
    const fileInput = document.querySelector('input[type="file"]');

    if (fileInput) {
      const file = dataUrlToFile(fileDataUrl, fileName);
      const dt = new DataTransfer();
      dt.items.add(file);
      fileInput.files = dt.files;
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      fileInput.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    // 没找到 input：第一次点击附件按钮；后续尝试点击弹出菜单中的"文件"选项
    if (retryCount === 1) {
      const trigger = findUploadTrigger();
      if (trigger) trigger.click();
    } else {
      // 尝试点击弹出菜单中的文件上传项
      const menuItems = [...document.querySelectorAll('li, [role="menuitem"], [role="option"], div[class*="menu"] span, div[class*="popup"] span')];
      for (const item of menuItems) {
        const text = (item.textContent || '').trim().toLowerCase();
        const label = (item.getAttribute('aria-label') || '').toLowerCase();
        if (
          text.includes('文件') || text.includes('file') || text.includes('上传') ||
          label.includes('文件') || label.includes('file') || label.includes('上传')
        ) {
          item.click();
          break;
        }
      }
    }

    if (retryCount < MAX_RETRIES) {
      setTimeout(tryUpload, 300);
    }
  }

  // 点击"新建对话"按钮
  // 用 Ctrl+K 新建对话
  function clickNewChat() {
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true
    }));
  }

  // 先新建对话，再填入提示词，再上传文件
  let promptRetries = 0;
  function tryInjectPromptThenUpload() {
    const ok = injectPrompt();
    if (!ok && promptRetries < 10) {
      promptRetries++;
      setTimeout(tryInjectPromptThenUpload, 100);
      return;
    }
    setTimeout(tryUpload, 100);
  }

  clickNewChat();
  setTimeout(tryInjectPromptThenUpload, 800);
}

// 在豆包页面中注入文字消息（此函数在目标页面上下文中执行）
function injectMessageToDoubao(message) {
  const MAX_RETRIES = 10;
  let retryCount = 0;

  // 用 Ctrl+K 新建对话
  function clickNewChat() {
    document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'k', code: 'KeyK', ctrlKey: true, bubbles: true, cancelable: true
    }));
  }

  function tryInject() {
    retryCount++;

    const selectors = [
      'textarea[class*="input"]',
      'div[contenteditable="true"][class*="input"]',
      'div[contenteditable="true"][class*="editor"]',
      'div[contenteditable="true"]',
      'textarea'
    ];

    let inputEl = null;
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) { inputEl = el; break; }
    }

    if (!inputEl) {
      if (retryCount < MAX_RETRIES) setTimeout(tryInject, 100);
      return;
    }

    inputEl.click();
    inputEl.focus();

    if (inputEl.tagName === 'TEXTAREA') {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, 'value'
      ).set;
      nativeSetter.call(inputEl, message);
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (inputEl.isContentEditable) {
      inputEl.innerHTML = '';
      document.execCommand('insertText', false, message);
      if (!inputEl.textContent.trim()) {
        inputEl.textContent = message;
        inputEl.dispatchEvent(new InputEvent('input', {
          bubbles: true, cancelable: true,
          inputType: 'insertText', data: message
        }));
      }
    }

    setTimeout(() => {
      const sendBtn = findSendButton();
      if (sendBtn) sendBtn.click();
    }, 100);
  }

  function findSendButton() {
    const candidates = [
      ...document.querySelectorAll('button[type="submit"]'),
      ...document.querySelectorAll('button')
    ];
    for (const btn of candidates) {
      const text = (btn.textContent || '').trim();
      const label = (btn.getAttribute('aria-label') || '').toLowerCase();
      const title = (btn.getAttribute('title') || '').toLowerCase();
      if (
        text === '发送' || text === 'Send' ||
        label.includes('发送') || label.includes('send') ||
        title.includes('发送') || title.includes('send')
      ) return btn;
      const svg = btn.querySelector('svg');
      if (svg) {
        const parent = btn.closest('form') || btn.closest('[class*="input"]');
        if (parent) return btn;
      }
    }
    return null;
  }

  clickNewChat();
  setTimeout(tryInject, 800);
}

// 构建发送给豆包的提示词
function buildPrompt(pdfUrl) {
  const urlLine = pdfUrl ? `\n📎 PDF链接：${pdfUrl}\n` : '';
  return `请帮我解读这篇论文。${urlLine}
请从以下几个方面进行详细解读：
1. **研究背景与动机**：这篇论文解决什么问题？
2. **核心贡献**：主要创新点是什么？
3. **方法与技术路线**：采用了什么方法或模型？
4. **实验结果**：主要实验结论是什么？性能如何？
5. **局限性与未来工作**：论文有哪些不足或未来方向？
6. **总结**：一句话概括这篇论文的意义。`;
}
