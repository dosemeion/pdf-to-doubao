// popup.js - 弹出窗口逻辑

document.addEventListener('DOMContentLoaded', async () => {
  const statusEl = document.getElementById('status');
  const statusTextEl = document.getElementById('statusText');
  const statusIconEl = statusEl.querySelector('.status-icon');

  const currentPdfSection = document.getElementById('currentPdfSection');
  const pdfListSection = document.getElementById('pdfListSection');
  const emptyState = document.getElementById('emptyState');

  const currentPdfTitle = document.getElementById('currentPdfTitle');
  const currentPdfUrl = document.getElementById('currentPdfUrl');
  const sendCurrentBtn = document.getElementById('sendCurrentBtn');
  const pdfList = document.getElementById('pdfList');

  try {
    // 获取当前活动标签页
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!tab) {
      showError('无法获取当前标签页');
      return;
    }

    // 检查是否是 PDF 页面（包括本地文件）
    if (tab.url && tab.url.toLowerCase().endsWith('.pdf')) {
      const isLocal = tab.url.startsWith('file://');
      showCurrentPdf(tab.url, tab.title || '未命名 PDF', isLocal);
      return;
    }

    // 检查是否是谷歌学术页面
    if (tab.url && (tab.url.includes('scholar.google.com') || tab.url.includes('scholar.google.com.hk'))) {
      await findPdfLinksInScholar(tab.id);
      return;
    }

    // 无法注入脚本的协议，直接显示空状态
    const url = tab.url || '';
    if (
      url.startsWith('chrome://') ||
      url.startsWith('chrome-extension://') ||
      url.startsWith('edge://') ||
      url.startsWith('about:') ||
      url.startsWith('devtools://')
    ) {
      showEmpty();
      return;
    }

    // 尝试在当前页面查找 PDF 链接
    await findPdfLinksInPage(tab.id);

  } catch (error) {
    console.error('初始化失败:', error);
    showError('初始化失败: ' + error.message);
  }

  // 显示当前 PDF
  function showCurrentPdf(url, title, isLocal) {
    statusIconEl.className = 'status-icon success';
    statusTextEl.textContent = isLocal ? '检测到本地 PDF 文件' : '检测到 PDF 文件';

    currentPdfTitle.textContent = title;
    currentPdfUrl.textContent = isLocal ? decodeURIComponent(url.replace('file:///', '')) : url;
    currentPdfSection.style.display = 'block';

    if (isLocal) {
      const tip = document.getElementById('localFileTip');
      tip.style.display = 'block';
      document.getElementById('goToExtOptions').onclick = () => {
        chrome.tabs.create({ url: 'chrome://extensions' });
      };
    }

    sendCurrentBtn.onclick = () => {
      if (isLocal) {
        sendLocalFileToDoubao(url, title);
      } else {
        sendToDoubao(url, title);
      }
    };
  }

  // 在谷歌学术页面查找 PDF 链接
  async function findPdfLinksInScholar(tabId) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: extractScholarPdfs
      });

      if (results && results[0] && results[0].result) {
        const pdfs = results[0].result;
        if (pdfs.length > 0) {
          showPdfList(pdfs);
        } else {
          showEmpty();
        }
      } else {
        showEmpty();
      }
    } catch (error) {
      console.error('查找 PDF 失败:', error);
      showError('查找 PDF 失败');
    }
  }

  // 在普通页面查找 PDF 链接
  async function findPdfLinksInPage(tabId) {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: extractPdfLinks
      });

      if (results && results[0] && results[0].result) {
        const pdfs = results[0].result;
        if (pdfs.length > 0) {
          showPdfList(pdfs);
        } else {
          showEmpty();
        }
      } else {
        showEmpty();
      }
    } catch (error) {
      console.error('查找 PDF 失败:', error);
      showEmpty();
    }
  }

  // 显示 PDF 列表
  function showPdfList(pdfs) {
    statusIconEl.className = 'status-icon success';
    statusTextEl.textContent = `找到 ${pdfs.length} 个 PDF 链接`;

    pdfListSection.style.display = 'block';
    pdfList.innerHTML = '';

    pdfs.forEach(pdf => {
      const item = document.createElement('div');
      item.className = 'pdf-item';

      const titleDiv = document.createElement('div');
      titleDiv.className = 'pdf-title';
      titleDiv.textContent = pdf.title || '未命名 PDF';

      const urlDiv = document.createElement('div');
      urlDiv.className = 'pdf-url';
      urlDiv.textContent = pdf.url;

      item.appendChild(titleDiv);
      item.appendChild(urlDiv);

      item.onclick = () => {
        sendToDoubao(pdf.url, pdf.title);
      };

      pdfList.appendChild(item);
    });
  }

  // 显示空状态
  function showEmpty() {
    statusIconEl.className = 'status-icon error';
    statusTextEl.textContent = '未找到 PDF';
    emptyState.style.display = 'block';
  }

  // 显示错误
  function showError(message) {
    statusIconEl.className = 'status-icon error';
    statusTextEl.textContent = message;
    emptyState.style.display = 'block';
  }

  // 发送到豆包
  function sendToDoubao(url, title) {
    chrome.runtime.sendMessage({
      type: 'SEND_TO_DOUBAO',
      data: { pdfUrl: url, title, isLocal: false }
    }, (response) => {
      if (response && response.success) window.close();
    });
  }

  // 发送本地文件到豆包：先用 fetch 读取 file:// 内容转为 dataUrl
  async function sendLocalFileToDoubao(fileUrl, title) {
    sendCurrentBtn.disabled = true;
    sendCurrentBtn.textContent = '读取文件中...';

    try {
      const response = await fetch(fileUrl);
      const blob = await response.blob();
      const fileName = decodeURIComponent(fileUrl.split('/').pop());

      const reader = new FileReader();
      reader.onload = (e) => {
        const fileDataUrl = e.target.result;
        chrome.runtime.sendMessage({
          type: 'SEND_TO_DOUBAO',
          data: { isLocal: true, fileDataUrl, fileName, title }
        }, (resp) => {
          if (resp && resp.success) window.close();
        });
      };
      reader.readAsDataURL(blob);
    } catch (err) {
      sendCurrentBtn.disabled = false;
      sendCurrentBtn.textContent = '读取失败，请重试';
      console.error('读取本地文件失败:', err);
    }
  }
});

// 在谷歌学术页面提取 PDF 信息（在页面上下文中执行）
function extractScholarPdfs() {
  const pdfs = [];
  const results = document.querySelectorAll('.gs_r.gs_or.gs_scl');

  results.forEach(result => {
    // 查找 PDF 链接
    const pdfLink = result.querySelector('a[href*=".pdf"]') ||
                    result.querySelector('.gs_or_ggsm a[href*=".pdf"]');

    if (pdfLink) {
      // 获取论文标题
      const titleEl = result.querySelector('.gs_rt a') || result.querySelector('.gs_rt');
      const title = titleEl ? titleEl.textContent.trim() : '';

      pdfs.push({
        url: pdfLink.href,
        title: title
      });
    }
  });

  return pdfs;
}

// 在普通页面提取 PDF 链接（在页面上下文中执行）
function extractPdfLinks() {
  const pdfs = [];
  const links = document.querySelectorAll('a[href]');

  links.forEach(link => {
    const href = link.href;
    if (href && href.toLowerCase().includes('.pdf')) {
      // 尝试获取链接文本或周围文本作为标题
      let title = link.textContent.trim();

      if (!title || title.length < 3) {
        // 尝试从父元素获取标题
        const parent = link.closest('h1, h2, h3, h4, h5, h6, p, div[class*="title"]');
        if (parent) {
          title = parent.textContent.trim();
        }
      }

      // 限制标题长度
      if (title.length > 100) {
        title = title.substring(0, 97) + '...';
      }

      pdfs.push({
        url: href,
        title: title || 'PDF 文档'
      });
    }
  });

  // 去重
  const uniquePdfs = [];
  const seenUrls = new Set();

  pdfs.forEach(pdf => {
    if (!seenUrls.has(pdf.url)) {
      seenUrls.add(pdf.url);
      uniquePdfs.push(pdf);
    }
  });

  return uniquePdfs;
}
