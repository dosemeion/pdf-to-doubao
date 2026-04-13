// 内容脚本：在谷歌学术页面上运行
// 在每个 PDF 链接旁边插入"发送到豆包"小按钮

(function () {
  'use strict';

  const BUTTON_CLASS = 'pdf-to-doubao-btn';

  const STYLE = `
    .${BUTTON_CLASS} {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      margin-left: 6px;
      padding: 2px 7px;
      background: #4285f4;
      color: #fff !important;
      font-size: 11px;
      font-weight: 500;
      border-radius: 10px;
      cursor: pointer;
      text-decoration: none !important;
      border: none;
      vertical-align: middle;
      white-space: nowrap;
      transition: background 0.15s;
      line-height: 1.6;
    }
    .${BUTTON_CLASS}:hover {
      background: #3367d6;
    }
    .${BUTTON_CLASS}:active {
      background: #2851a3;
    }
  `;

  // 判断一个链接是否指向 PDF
  function isPdfLink(link) {
    const href = (link.href || '').toLowerCase();
    const text = link.textContent.trim().toUpperCase();

    // 1. 链接文本是 [PDF]
    if (text === '[PDF]') return true;

    // 2. URL 包含 .pdf
    if (href.includes('.pdf')) return true;

    // 3. 常见学术 PDF 域名路径模式
    const pdfPatterns = [
      /arxiv\.org\/pdf\//,
      /arxiv\.org\/abs\//,
      /dl\.acm\.org\/doi\/pdf\//,
      /openreview\.net\/pdf/,
      /openreview\.net\/forum/,
      /proceedings\.mlr\.press\//,
      /papers\.nips\.cc\//,
      /papers\.neurips\.cc\//,
      /aclanthology\.org\//,
      /ieeexplore\.ieee\.org\/document\//,
      /link\.springer\.com\/article\//,
      /researchgate\.net\/publication\//,
      /semanticscholar\.org\/paper\//,
      /pubs\.acs\.org\/doi\//,
      /nature\.com\/articles\//,
      /science\.org\/doi\//,
      /biorxiv\.org\/content\//,
      /medrxiv\.org\/content\//,
      /ssrn\.com\/abstract=/,
      /\/epdf\//,
      /\/fulltext\//,
    ];

    for (const pattern of pdfPatterns) {
      if (pattern.test(link.href)) return true;
    }

    return false;
  }

  // 从链接或父元素提取论文标题
  function extractTitle(link) {
    // 谷歌学术结构：.gs_r > .gs_ri > .gs_rt > a（论文标题）
    const result = link.closest('.gs_r, .gs_or');
    if (result) {
      const titleEl = result.querySelector('.gs_rt a, .gs_rt');
      if (titleEl) return titleEl.textContent.trim();
    }
    const text = link.textContent.trim();
    return text && text.length > 2 ? text : '';
  }

  // 在 PDF 链接旁插入按钮
  function addButtonToLink(link) {
    if (link.dataset.doubaoAttached) return;
    link.dataset.doubaoAttached = '1';

    const btn = document.createElement('span');
    btn.className = BUTTON_CLASS;
    btn.title = '在豆包中解读这篇论文';
    btn.innerHTML = '🤖 豆包解读';

    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      const pdfUrl = link.href;
      const title = extractTitle(link);

      chrome.runtime.sendMessage({
        type: 'SEND_TO_DOUBAO',
        data: { pdfUrl, title }
      });
    });

    link.insertAdjacentElement('afterend', btn);
  }

  // 扫描页面中的 PDF 链接
  function scanPdfLinks() {
    // 优先扫描谷歌学术的结果条目
    const scholarLinks = document.querySelectorAll(
      '.gs_or_ggsm a, .gs_ggs a, .gs_or_ggsm a[href], a.gs_nph'
    );
    scholarLinks.forEach(link => {
      if (link.href) addButtonToLink(link);
    });

    // 再扫描所有链接，用通用规则过滤
    const allLinks = document.querySelectorAll('a[href]');
    allLinks.forEach(link => {
      if (isPdfLink(link)) addButtonToLink(link);
    });
  }

  // 注入样式
  function injectStyle() {
    if (document.getElementById('pdf-doubao-style')) return;
    const style = document.createElement('style');
    style.id = 'pdf-doubao-style';
    style.textContent = STYLE;
    document.head.appendChild(style);
  }

  function init() {
    injectStyle();
    scanPdfLinks();

    const observer = new MutationObserver(() => {
      scanPdfLinks();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
